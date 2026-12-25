import { MODULE_ID, SYSTEM_ID, NEON_HUB_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Far } from "../senses/far.js";
import { Levels } from "../senses/levels.js";
import { Settings } from "../settings.js";
import { autofireTable } from "./kinds.js";
import { rangeBetween } from "../chase/rules.js";
import { Diwako, DIWAKO_ID } from "./diwako.js";
import { L } from "../util.js";

export { DIWAKO_ID };
/** Neon Hub's 2070 range tables (2070 Core Rules Ch07). */
export const HUB_DV_PACK = `${NEON_HUB_ID}.dv-tables-2070`;

/**
 * The DV a range table gives at a distance, pure: the result whose range holds it, as a number;
 * null past the table's end or when the result isn't a number.
 * @param {object[]} results - [{ range: [lo, hi], text|description|name }]
 */
export function dvFromResults(results, distance) {
  const d = Math.max(0, Math.round(Number(distance) || 0));
  const r = (results ?? []).find((x) => Array.isArray(x.range) && d >= x.range[0] && d <= x.range[1]);
  if (!r) return null;
  const n = parseInt(String(r.description ?? r.text ?? r.name ?? "").replace(/<[^>]+>/g, ""), 10);
  return Number.isFinite(n) ? n : null;
}

/** CPR's words for weapon types (what the DV display shows with weapon names off). */
export const TYPE_KEYS = {
  assaultRifle: "assaultRifle", bow: "bowsAndCrossbows", grenadeLauncher: "grenadeLauncher", heavyMelee: "heavyMeleeWeapon",
  heavyPistol: "heavyPistol", heavySmg: "heavySmg", lightMelee: "lightMeleeWeapon", martialArts: "martialArts", medMelee: "mediumMeleeWeapon",
  medPistol: "mediumPistol", rocketLauncher: "rocketLauncher", shotgun: "shotgun", smg: "smg", sniperRifle: "sniperRifle",
  thrownWeapon: "thrownWeapon", unarmed: "unarmed", vHeavyMelee: "veryHeavyMeleeWeapon", vHeavyPistol: "veryHeavyPistol"
};

/**
 * The lines of a DV display, pure: each ranged weapon's DV at this distance, its underbarrel
 * weapons (with theirs), and its Autofire table when it can fire one. One line per name (or per
 * type, with names off).
 * @param {object[]} weapons - { name, weaponType, table, autofire, upgrades: [same] }
 * @param {(table: string) => number|null} dvAt - the DV of a table at this distance
 */
export function dvLines(weapons, dvAt, { names = true, typeLabel = (t) => t, autofireLabel = "(Autofire)" } = {}) {
  const seen = new Set();
  const out = [];
  const add = (w, table, auto = false) => {
    if (!table) return;
    const dv = dvAt(table);
    if (dv === null || dv === undefined || dv < 0) return;
    let label = names ? w.name : typeLabel(w.weaponType);
    const key = `${names ? w.name : w.weaponType}${auto ? "|auto" : ""}`;
    if (auto) label = `${label} ${autofireLabel}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ label, dv });
  };
  for (const w of weapons) {
    add(w, w.table);
    for (const u of w.upgrades ?? []) {
      add(u, u.table);
      if (u.autofire) add(u, u.autofire, true);
    }
    if (w.autofire) add(w, w.autofire, true);
  }
  return out;
}

/**
 * DV tables, read the way Cyberpunk RED reads them (a world table by name first, then the
 * compendium set in CPR's settings), with Neon Hub's 2070 tables and CPR's own as fallbacks.
 * The DV service: what someone's weapons need to hit a token (report), for the DV display
 * (dv-display.js) and whatever else shows it. A gun's Autofire goes by its own table (a 2070 card
 * names it: "Autofire (Machine Pistol 4)").
 */
export const Dv = {
  cache: new Map(),

  packs() {
    let configured = null;
    try {
      configured = game.settings.get(SYSTEM_ID, "dvRollTableCompendium");
    } catch {
      /* not this system */
    }
    return [configured, HUB_DV_PACK, `${SYSTEM_ID}.internal_dv-tables`, `${SYSTEM_ID}.dv-tables`].filter(Boolean).map((id) => game.packs?.get(id)).filter(Boolean);
  },

  /** A table's results by name (cached; cleared when tables or CPR's settings change). */
  async results(name) {
    if (!name) return null;
    if (this.cache.has(name)) return this.cache.get(name);
    let table = game.tables?.getName?.(name) ?? null;
    if (!table) {
      for (const pack of this.packs()) {
        const id = pack.index?.getName?.(name)?._id ?? [...(pack.index ?? [])].find((e) => e.name === name)?._id;
        if (!id) continue;
        table = await pack.getDocument(id);
        if (table) break;
      }
    }
    const results = table ? [...(table.results ?? [])].map((r) => ({ range: r.range, text: r.text, description: r.description, name: r.name })) : null;
    this.cache.set(name, results);
    return results;
  },

  async at(name, distance) {
    return dvFromResults(await this.results(name), distance);
  },

  /** Metres between two tokens, as CPR measures for range tables. */
  distance(a, b) {
    return this.source(a, b).value;
  },

  /** The distance, and what it goes by: { value, by: "link" (linked areas) | "band" (a chase) | "levels" (floors, heights) | "grid" }. */
  source(a, b) {
    const ca = Levels.centre(a) ?? a;
    const cb = Levels.centre(b) ?? b;
    if (!ca || !cb) return { value: 0, by: "grid" };
    // Between two linked areas (a rooftop and the plaza it overlooks, drawn side by side): the
    // distance the GM gave the link, not the squares between where they were drawn.
    const linked = Far.distance(a, b);
    if (linked !== null) return { value: linked, by: "link" };
    // Two vehicles in a chase: the range band between them, not the squares their tokens are
    // drawn apart (a band on the map is five squares, whatever its range).
    const chase = game.combat?.flags?.[MODULE_ID]?.chase;
    const band = chase && a?.id && b?.id ? rangeBetween(chase, a.id, b.id) : null;
    if (band !== null) return { value: band, by: "band" };
    // Floors and heights: across the plan and up, together (scripts/senses/levels.js).
    const real = Levels.distance(a, b);
    if (real !== null) return { value: real, by: "levels" };
    return { value: Compat.measure(ca, cb), by: "grid" };
  },

  /** A token's elevation (a clone's from another floor: the real one's), or a point's. */
  height(thing) {
    const real = Levels.real(thing);
    return Number((real?.document ?? real)?.elevation) || 0;
  },

  /** The DV a weapon's attack faces at a distance (Autofire uses its Autofire table). */
  async forWeapon(weapon, distance, { autofire = false } = {}) {
    const table = autofire ? autofireTable(weapon) : String(weapon?.system?.dvTable ?? "");
    let dv = await this.at(table, distance);
    if ((dv === null || dv < 0) && autofire) dv = await this.at(String(weapon?.system?.dvTable ?? ""), distance);
    return dv;
  },

  clear() {
    this.cache.clear();
  },

  /* ---------------------------------------- */
  /*  The DV service                          */
  /* ---------------------------------------- */

  /** Does Diwako's module still run its own display? Ours stands back, and hands it our numbers. */
  get diwako() {
    return Diwako.owns("dv");
  },

  diwakoSetting(key, fallback) {
    return Diwako.setting(key, fallback);
  },

  /** This player's choices for the display: Diwako's while its display runs, else ours. */
  prefs() {
    if (this.diwako) {
      return {
        show: !!this.diwakoSetting("showDVDisplay", true), onlyInCombat: !!this.diwakoSetting("dvDisplayOnlyInCombat", true),
        right: this.diwakoSetting("dvDisplayPosition", "left") === "right", names: this.diwakoSetting("showWeaponNamesInDvDisplay", true) !== false
      };
    }
    return { show: !!Settings.get("dvShow"), onlyInCombat: !!Settings.get("dvOnlyInCombat"), right: Settings.get("dvPosition") !== "left", names: Settings.get("dvWeaponNames") !== false };
  },

  /**
   * Hand Diwako's DV display our numbers: its hover text, its settings and its place beside the
   * token stay Diwako's. The display is a Token method Diwako adds at init (showDVDisplay).
   */
  installDisplay() {
    if (!this.diwako || !Settings.get("arsenalDvDisplay")) return false;
    const proto = CONFIG.Token?.objectClass?.prototype;
    if (!proto || typeof proto.showDVDisplay !== "function" || proto.showDVDisplay[`${MODULE_ID}DV`]) return false;
    const original = proto.showDVDisplay;
    const self = this;
    const show = async function () {
      try {
        return await self.showOn(this, original);
      } catch (err) {
        console.warn(`${MODULE_ID} | DV display`, err);
        return original.call(this);
      }
    };
    show[`${MODULE_ID}DV`] = true;
    proto.showDVDisplay = show;
    return true;
  },

  /** The Autofire table a weapon can fire on, or "" when it can't. */
  autoOf(item) {
    const m = item.system?.fireModes;
    return Number(m?.autoFire) > 0 || !!m?.suppressiveFire ? autofireTable(item) : "";
  },

  /** Is there a magazine with nothing in it? */
  isEmpty(item) {
    const mag = item.system?.magazine;
    return Number(mag?.max) > 0 && !(Number(mag.value) > 0);
  },

  /** What one weapon shows: { id, name, weaponType, table, autofire, empty, upgrades: [the same] }. */
  rowOf(item, actor) {
    const s = item.system ?? {};
    // CPR's own reader where it answers; it asks the item's actor, so a mook's token has its own.
    let fitted = [];
    try {
      fitted = [...(item.getInstalledItems?.("itemUpgrade") ?? [])];
    } catch {
      /* it takes nothing */
    }
    if (!fitted.length) fitted = [...(s.installedItems?.list ?? [])].map((id) => actor?.items?.get(id)).filter((u) => u?.type === "itemUpgrade");
    const upgrades = fitted
      .filter((u) => u?.system?.isRanged && u.system?.dvTable)
      .map((u) => ({ id: u.id, name: u.name, weaponType: u.system.weaponType, table: u.system.dvTable, autofire: this.autoOf(u), empty: this.isEmpty(u) }));
    return { id: item.id, name: item.name, weaponType: s.weaponType, table: s.dvTable, autofire: this.autoOf(item), empty: this.isEmpty(item), upgrades };
  },

  /** The ranged weapons an actor has to hand: equipped, or installed chrome, with a range table. */
  weaponsOf(actor) {
    return [...(actor?.items ?? [])].filter((i) => i.system?.isRanged && i.system?.dvTable
      && (i.system.equipped === "equipped" || (i.type === "cyberware" && i.system.isInstalled)));
  },

  /** The token this player is measuring from: the first they have selected. */
  shooter() {
    return canvas?.tokens?.controlled?.[0] ?? null;
  },

  /** Metres between two tokens, their difference in height (floors counted), what the map alone says, and what the distance goes by. */
  measure(from, to) {
    const { value, by } = this.source(from, to);
    const scene = (to?.document ?? to)?.parent ?? canvas?.scene;
    const height = (t) => (Levels.on ? Levels.place(Levels.real(t), scene)?.height : null) ?? this.height(t);
    return { distance: value, by, up: height(to) - height(from), across: Compat.measure(Levels.centre(from), Levels.centre(to)) };
  },

  /**
   * What each ranged weapon of `from` needs to hit `to`, whatever the display's settings say:
   * { from, to, distance, by, up, across, units, weapons: [{ id, name, weaponType, empty, table, dv, found, autofire: { table, dv, found } | null, upgrades: [the same] }] }
   * (dv: null past the table's reach; found: there is such a table; empty: nothing in the magazine), or null with nobody to measure between. Both are read off
   * the tokens themselves, so an unlinked token is asked what it carries, not the actor it came from.
   * @param {object} to - a token, or its document
   * @param {object} [o] - from: a token (default: this player's selected one)
   */
  async report(to, { from = this.shooter() } = {}) {
    const idOf = (t) => (t?.document ?? t)?.id ?? null;
    const actor = from?.actor;
    if (!to || !actor || idOf(from) === idOf(to)) return null;
    const m = this.measure(from, to);
    const at = async (table) => ({ table, dv: await this.hitAt(table, m.distance), found: !!(await this.results(table)) });
    const read = async (w) => ({
      id: w.id, name: w.name, weaponType: w.weaponType, empty: w.empty, ...(await at(w.table)),
      autofire: w.autofire ? await at(w.autofire) : null
    });
    const weapons = [];
    for (const item of this.weaponsOf(actor)) {
      const row = this.rowOf(item, actor);
      const upgrades = [];
      for (const u of row.upgrades) upgrades.push(await read(u));
      weapons.push({ ...(await read(row)), upgrades });
    }
    const units = String((from.document ?? from)?.parent?.grid?.units || canvas?.scene?.grid?.units || "m");
    return { from: { id: idOf(from), name: (from.document ?? from).name ?? "" }, to: { id: idOf(to), name: (to.document ?? to).name ?? "" }, ...m, units, weapons };
  },

  /** A table's DV at a distance, or null where it has none (CPR's tables say -1 out of range). */
  async hitAt(table, distance) {
    const dv = await this.at(table, distance);
    return dv === null || dv < 0 ? null : dv;
  },

  /** A report as this player's display words it: { text, lines, right }, or null when there's nothing to show. */
  textOf(report) {
    const { show, onlyInCombat, names, right } = this.prefs();
    if (!report || !show || (onlyInCombat && !game.combat?.started)) return null;
    const dvs = new Map();
    const plain = (w) => {
      dvs.set(w.table, w.dv);
      if (w.autofire) dvs.set(w.autofire.table, w.autofire.dv);
      return { name: w.name, weaponType: w.weaponType, table: w.table, autofire: w.autofire?.table ?? "" };
    };
    const rows = report.weapons.map((w) => ({ ...plain(w), upgrades: w.upgrades.map(plain) }));
    const lines = dvLines(rows, (t) => dvs.get(t), {
      names,
      typeLabel: (t) => game.i18n.localize(`CPR.global.weaponType.${TYPE_KEYS[t] ?? t}`),
      autofireLabel: L(`${LANG}.Arsenal.DvDisplay.Autofire`)
    });
    if (!lines.length) return null;
    return { text: lines.map((l) => L(`${LANG}.Arsenal.DvDisplay.Line`, { dv: l.dv, weapon: l.label })).join("\n"), lines, right };
  },

  /** What the DV display says about a token, for whoever this player has selected; null when it shows nothing. */
  async textFor(token) {
    const { show, onlyInCombat } = this.prefs();
    if (!show || (onlyInCombat && !game.combat?.started)) return null;
    return this.textOf(await this.report(token));
  },

  /**
   * Why the DV display shows what it does (or nothing) for a token, for the console:
   * `game.modules.get("cpr-neon-combat-manager").api.arsenal.dvWhy()` with the pointer over a
   * token and one of yours selected.
   */
  async why(token = canvas?.tokens?.hover ?? [...(game.user?.targets ?? [])][0] ?? null) {
    const proto = CONFIG.Token?.objectClass?.prototype;
    const from = this.shooter();
    const prefs = this.prefs();
    const out = {
      diwakoActive: this.diwako,
      ourSetting: !!Settings.get("arsenalDvDisplay"),
      ours: !this.diwako || !!proto?.showDVDisplay?.[`${MODULE_ID}DV`],
      showDVDisplay: prefs.show,
      onlyInCombat: prefs.onlyInCombat,
      combatStarted: !!game.combat?.started,
      selected: from?.name ?? null,
      token: token?.name ?? null,
      drawnApart: !!token?._ncmFan
    };
    if (!from || !token || from === token) return out;
    try {
      const report = await this.report(token);
      out.distance = report?.distance;
      out.mapDistance = report?.across;
      out.elevations = [this.height(from), this.height(token)];
      out.weapons = [];
      for (const w of report?.weapons ?? []) out.weapons.push({ name: w.name, table: w.table, found: !!(await this.results(w.table)), dv: w.dv, autofire: w.autofire, upgrades: w.upgrades });
      out.text = this.textOf(report)?.text ?? null;
    } catch (err) {
      out.error = String(err?.stack ?? err);
    }
    return out;
  },

  async showOn(token, original) {
    const prefs = this.prefs();
    if (!prefs.show || (prefs.onlyInCombat && !game.combat?.started)) return null;
    const box = token.dvDisplay;
    if (!box) return original.call(token);
    // Diwako hangs it on the canvas controls (over the tokens and the lighting), placed in the canvas's coordinates.
    const layer = canvas.controls ?? token;
    if (box.parent !== layer) layer.addChild(box);
    // A climber drawn apart on a ladder has its DVs drawn beside where it's drawn (scripts/senses/climb.js).
    if (token._ncmFan) {
      box.removeChildren().forEach((c) => c.destroy());
      return null;
    }
    const info = await this.textFor(token);
    if (!info) return null;
    box.removeChildren().forEach((c) => c.destroy());
    const style = CONFIG.canvasTextStyle.clone();
    style.align = info.right ? "left" : "right";
    const label = new Compat.PreciseText(info.text, style);
    label.anchor.set(1, 0);
    box.addChild(label);
    // Whatever was done to it before (a climber drawn smaller, since back to size): its own size, and seen.
    box.scale?.set?.(1);
    box.visible = true;
    box.alpha = 1;
    const at = layer === token ? { x: 0, y: 0 } : { x: token.x, y: token.y };
    if (info.right) box.position.set(at.x + token.w + box.width + 15, at.y);
    else box.position.set(at.x - 15, at.y);
    return info.lines;
  }
};
