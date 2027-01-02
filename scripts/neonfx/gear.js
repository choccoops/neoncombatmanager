import { diceSettled } from "../arsenal/dice-wait.js";
import { MODULE_ID, LANG, HOOKS } from "../constants.js";
import { Compat } from "../compat.js";
import { CPR } from "../cpr.js";
import { Cards } from "../combat/cards.js";
import { Quality } from "../arsenal/quality.js";
import { Conditions } from "../conditions/engine.js";
import { Registry } from "../conditions/registry.js";
import { Cover } from "../cover/cover.js";
import { L, esc, slug, countsAs } from "../util.js";
import { fittedCount } from "./enhancements.js";
import { Uses } from "./uses.js";
import { Defence, USE } from "./defence.js";
import { dazzleOf, dazzleBlock, DAZZLE_RANGE, hasChrome, chromeCount, chromeNamed, wornUpgrades, coolSeconds, fightReminders, HOUR, SOFTWARE, softwareChip, softwareOf } from "./gear-data.js";

/**
 * What chrome and armor upgrades let their bearer do (2070 Item Compendium): the actions on the
 * Action HUD, the cards they post and the buttons on them. A check a target makes is theirs to
 * roll from the card (Cyberpunk RED's own roll); damage is rolled from a card button as the
 * system's damage card and applied from there.
 */
export const ROCKET = "rocketBoost";
export const ASSAULT = "assaultStyle";
const SYNAPTIC_SKILLS = ["athletics", "concentration", "perception", "stealth"];
const hub = () => game.modules?.get?.("cpr-neon-hub")?.api?.items?.chromeArmor ?? null;
const now = () => Number(game.time?.worldTime) || 0;
const tokenOf = (actor, token = null) => token?.object ?? token ?? actor?.getActiveTokens?.()?.[0] ?? null;
const target = (tok) => [...(game.user?.targets ?? [])].find((t) => t.id !== tok?.id) ?? null;
const reach = (a, b) => {
  try {
    return a?.center && b?.center ? Compat.measure(a.center, b.center) : null;
  } catch {
    return null;
  }
};

/** Did a Death Save fail, from its roll card's summary and the roller's BODY? A 10 always fails. */
export const deathSaveFailed = (r, body) => Number(r?.initial) === 10 || Number(r?.total) >= Number(body);

/** Is a roll card's roll one a Synaptic Accelerator can take again: a natural 1 on Initiative, Athletics, Concentration, Perception or Stealth? */
export function synapticRoll(r, skillName = "") {
  if (Number(r?.initial) !== 1) return null;
  if (r.kind === "initiative") return { what: "initiative" };
  if (r.kind === "skill" && SYNAPTIC_SKILLS.includes(slug(skillName))) return { what: "skill", skill: skillName };
  return null;
}

/** The uses the gear here counts (scripts/neonfx/uses.js). */
export const GEAR_USES = {
  secondHeart: { per: "fight" },
  detox: { per: "day" },
  rocket: { per: "day", max: 3 },
  knife: { per: "fight" },
  shockTip: (items) => ({ per: "cooldown", cooldown: coolSeconds(items, "Shock Tip Cyberfinger", HOUR) }),
  synaptic: (items) => ({ per: "cooldown", cooldown: coolSeconds(items, "Synaptic Accelerator", 4 * HOUR) }),
  kairos: (items) => ({ per: "cooldown", cooldown: coolSeconds(items, "Kairos 6-M", 60) }),
  scarab: (items) => ({ per: "cooldown", cooldown: coolSeconds(items, "Scarab", HOUR) }),
  trauma: (items) => ({ per: "day", max: Math.max(1, chromeCount(items, /^trauma response nanomatrix\b/i)) })
};

/** Neon Hub's popup weapon mounts (api.items.popupMounts), when it's there. */
const popupApi = () => {
  const mod = game.modules?.get?.("cpr-neon-hub");
  return mod?.active === false ? null : mod?.api?.items?.popupMounts ?? null;
};
/** A character's installed popup mounts: [{ mount, kind, limb, weapon }]. */
const popupMounts = (actor) => {
  try {
    return popupApi()?.mounts?.(actor) ?? [];
  } catch {
    return [];
  }
};

export const Gear = {
  init() {
    Hooks.on("createChatMessage", (message, options, userId) => this.onRoll(message, userId).catch((err) => console.error(`${MODULE_ID} | gear`, err)));
    Hooks.on("updateCombat", (combat, changed) => {
      if (!Compat.isActiveGM || !("round" in (changed ?? {})) || !combat?.started || Number(combat.round) !== 1 || Number(combat.previous?.round) > 1) return;
      this.fightStarts(combat).catch((err) => console.error(`${MODULE_ID} | gear reminders`, err));
    });
    Hooks.on(HOOKS.turnStart, (combat, combatant) => {
      if (Compat.isActiveGM && combatant?.actor) this.turnStart(combatant.actor).catch((err) => console.error(`${MODULE_ID} | gear`, err));
    });
    Hooks.on("updateWorldTime", () => {
      if (Compat.isActiveGM) this.tick().catch((err) => console.error(`${MODULE_ID} | gear`, err));
    });
    Hooks.on(HOOKS.conditionAdded, (actor, c) => {
      if (Compat.isActiveGM && (c?.category === "quickhack" || c?.id === "emp")) this.hardenedBus(actor, c).catch(() => null);
    });
  },

  items: (actor) => [...(actor?.items ?? [])],

  /* ---------------------------------------- */
  /*  The Action HUD                          */
  /* ---------------------------------------- */

  /** The entries a character's gear adds to the HUD's Chrome group. */
  entries(actor, token = null) {
    const items = this.items(actor);
    if (!items.length) return [];
    const out = [];
    const worn = wornUpgrades(items);
    const add = (id, label, icon, more = {}) => out.push({ key: `gear:${id}`, run: `gear:${id}`, label, icon, ...more });
    const left = (key, rule) => Uses.plan(actor, key, rule);
    const dz = dazzleOf(items);
    if (dz) add("dazzle", L(`${LANG}.Gear.Hud.Dazzle`, { dv: dz.dv }), "fa-solid fa-sun", { sub: dz.name });
    if (hasChrome(items, /gang jazzler/i)) add("jazzler", L(`${LANG}.Gear.Hud.Jazzler`), "fa-solid fa-bolt");
    if (fittedCount(items, /^crumple shell\b/i, /cyberskull/i)) {
      const p = left(USE.crumple.key, USE.crumple.rule);
      add("crumple", L(`${LANG}.Gear.Hud.CrumpleShell`), "fa-solid fa-helmet-safety", { sub: `${p.left}/${p.max}`, off: !p.ready });
    }
    if (fittedCount(items, /^detox cycle\b/i, /toxin binders/i)) {
      const p = left("detox", GEAR_USES.detox);
      add("detox", L(`${LANG}.Gear.Hud.Detox`), "fa-solid fa-vial", { sub: `${p.left}/${p.max}`, off: !p.ready });
    }
    if (hasChrome(items, /^kairos 6-?m\b/i)) add("kairos", L(`${LANG}.Gear.Hud.Kairos`), "fa-solid fa-hourglass-half", { off: !left("kairos", GEAR_USES.kairos(items)).ready });
    for (const piece of items.filter((i) => i.type === "cyberware" && i.system?.isInstalled !== false && /^(?:axolotl|newton module)\b/i.test(countsAs(i)))) {
      const chosen = piece.flags?.[MODULE_ID]?.target ?? "";
      add(`pick:${piece.id}`, L(`${LANG}.Gear.Hud.Pick`, { name: piece.name }), "fa-solid fa-link", { sub: chosen, alert: !chosen });
    }
    if (worn.some((u) => /^rocket boosters\b/i.test(u.name)) || fittedCount(items, /^rocket boosters\b/i, /./)) {
      const p = left("rocket", GEAR_USES.rocket);
      add("rocket", L(`${LANG}.Gear.Hud.Rocket`), "fa-solid fa-rocket", { sub: `${p.left}/${p.max}`, off: !p.ready, on: Conditions.has(ROCKET, actor) });
    }
    // A Combat Software chip: which enhancement it runs (swapping chips is an Action).
    const chip = softwareChip(items);
    if (chip) {
      const runs = softwareOf(items);
      add(`software:${chip.id}`, L(`${LANG}.Gear.Hud.Software`), "fa-solid fa-microchip", { sub: runs ? SOFTWARE[runs] : "", alert: !runs });
    }
    // Popup weapon mounts (Neon Hub links the weapon they hold): which weapon is in each; empty ones stand out.
    for (const m of popupMounts(actor)) add(`popup:${m.mount.id}`, m.mount.name, "fa-solid fa-hand-point-up", { sub: m.weapon?.name ?? L(`${LANG}.Gear.Hud.PopupEmpty`), alert: !m.weapon });
    // Porcupine Hands: one volley, then spent until they're reloaded.
    if (hasChrome(items, /^porcupine hands\b/i)) {
      const spent = !!actor.flags?.[MODULE_ID]?.porcupineSpent;
      add("porcupine", L(`${LANG}.Gear.Hud.${spent ? "PorcupineReload" : "Porcupine"}`), "fa-solid fa-hand-sparkles", { alert: spent });
    }
    if (worn.some((u) => /^breaching shoulder armor\b/i.test(u.name))) add("breach", L(`${LANG}.Gear.Hud.Breach`), "fa-solid fa-person-through-window");
    const thrown = this.thrownShield(worn);
    if (thrown) add("throw", L(`${LANG}.Gear.Hud.Throw`, { formula: thrown.formula }), "fa-solid fa-compact-disc", { sub: thrown.shield });
    if (worn.some((u) => /^combat knife\b/i.test(u.name))) {
      const p = left("knife", GEAR_USES.knife);
      add("knife", L(`${LANG}.Gear.Hud.Knife`), "fa-solid fa-utensils", { sub: `${p.left}/${p.max}`, off: !p.ready });
    }
    if (worn.some((u) => /^assault style\b/i.test(u.name) && u.host.shield && Number(u.host.item.system?.shieldHitPoints?.value) > 0)) {
      add("interpose", L(`${LANG}.Gear.Hud.Interpose`), "fa-solid fa-shield", { sub: String(Number(actor.flags?.[MODULE_ID]?.interposed) || "") });
    }
    for (const a of this.deployables(items)) add(`deploy:${a.id}`, L(`${LANG}.Gear.Hud.${a.system?.equipped === "equipped" ? "Stow" : "Deploy"}`, { name: a.name }), "fa-solid fa-suitcase");
    // Skin armor (Neon Hub's chrome armor): a Scarab's surge, the Nanomatrix, a Fleshweave's rest.
    if (hub()) {
      if (hasChrome(items, /^scarab\b/i)) add("scarab", L(`${LANG}.Gear.Hud.Scarab`), "fa-solid fa-shield-virus", { off: !left("scarab", GEAR_USES.scarab(items)).ready, on: !!actor.flags?.[MODULE_ID]?.scarab });
      if (hasChrome(items, /^trauma response nanomatrix\b/i)) {
        const p = left("trauma", GEAR_USES.trauma(items));
        add("trauma", L(`${LANG}.Gear.Hud.Trauma`), "fa-solid fa-kit-medical", { sub: `${p.left}/${p.max}`, off: !p.ready });
      }
      if (hasChrome(items, /^sycust fleshweave\b/i)) add("fleshweave", L(`${LANG}.Gear.Hud.Fleshweave`), "fa-solid fa-bed");
    }
    return out;
  },

  /** A shield in hand that can be thrown: { shield, formula, half, mod, name }, or null. */
  thrownShield(worn) {
    const live = worn.filter((u) => u.host.shield && Number(u.host.item.system?.shieldHitPoints?.value) > 0);
    const free = live.find((u) => /^freedom style\b/i.test(u.name));
    if (free) return { shield: free.host.name, formula: "4d6", half: false, mod: -2, name: free.name };
    const light = live.find((u) => /^lightweight frame\b/i.test(u.name));
    return light ? { shield: light.host.name, formula: "3d6", half: true, mod: 0, name: light.name } : null;
  },

  /** Armor (worn or stowed) that packs away: a Deployable Armor upgrade fitted to it. */
  deployables(items) {
    const byId = new Map(items.map((i) => [i.id, i]));
    return items.filter((a) => a.type === "armor" && (a.system?.installedItems?.list ?? []).some((id) => /^deployable armor\b/i.test(String(byId.get(id)?.name ?? ""))));
  },

  /** Run a HUD entry: "gear:<what>[:<item id>]". */
  async run(actor, [what, id], { token = null } = {}) {
    if (!actor?.isOwner) return null;
    const tok = tokenOf(actor, token);
    const items = this.items(actor);
    switch (what) {
      case "dazzle":
        return this.dazzle(actor, tok);
      case "jazzler":
        return this.jazzler(actor, tok);
      case "crumple":
        return Defence.crumple(actor);
      case "detox":
        return this.detox(actor);
      case "kairos":
        return this.use(actor, "kairos", GEAR_USES.kairos(items), "Kairos");
      case "pick":
        return this.pick(actor, actor.items.get(id));
      case "software":
        return this.software(actor, actor.items.get(id));
      case "popup": {
        // Neon Hub asks which carried weapon goes in the mount (or takes the one in it out).
        const mount = actor.items.get(id);
        const out = mount ? await popupApi()?.pick?.(mount) : null;
        Hooks.callAll(`${MODULE_ID}.refreshUI`);
        return out ?? null;
      }
      case "porcupine":
        return this.porcupine(actor, tok);
      case "rocket":
        return this.rocket(actor);
      case "breach":
        return this.breach(actor, tok);
      case "throw":
        return this.throwShield(actor);
      case "knife":
        return (await this.use(actor, "knife", GEAR_USES.knife, "Knife", [this._damage(L(`${LANG}.Gear.Card.KnifeName`), "1d6")])) ?? null;
      case "interpose":
        return this.interpose(actor);
      case "deploy":
        return this.deploy(actor, actor.items.get(id));
      case "scarab":
        return this.scarab(actor);
      case "trauma":
        return this.skinRepair(actor, "trauma", GEAR_USES.trauma(items), "Trauma");
      case "fleshweave":
        return this.skinRepair(actor, null, null, "Fleshweave", "Sycust Fleshweave");
      default:
        return null;
    }
  },

  card(actor, key, data = {}, { buttons = [], tone = "cyan", whisper = null, gmOnly = false, flags = {} } = {}) {
    return Cards.post({ actor, kicker: L(`${LANG}.Gear.Kicker`), title: L(`${LANG}.Gear.Card.${key}.Title`, { name: esc(actor?.name ?? ""), ...data }), body: `<p>${L(`${LANG}.Gear.Card.${key}.Body`, data)}</p>`, tone, buttons, whisper, gmOnly, flags });
  },

  /** Spend one of a thing's uses and say so; null when there's none left. */
  async use(actor, key, rule, card, buttons = []) {
    if (!(await Uses.spend(actor, key, rule))) {
      ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: L(`${LANG}.Gear.Card.${card}.Title`, { name: actor.name }) }));
      return null;
    }
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return this.card(actor, card, {}, { buttons });
  },

  _damage(title, formula, { half = false, targets = [] } = {}) {
    return { action: "gear-damage", label: L(`${LANG}.Hack.Card.DamageButton`, { formula }), icon: "fa-solid fa-dice-d6", owner: true, data: { title, formula, half: half ? "1" : "", targets: targets.join(",") } };
  },

  /* ---------------------------------------- */
  /*  Light in the eyes, a hand on the throat */
  /* ---------------------------------------- */

  /** A flash at whoever is targeted, within 25 m: they resist (DV15, or 13) or their eye is no good for a minute. */
  async dazzle(actor, tok) {
    const dz = dazzleOf(this.items(actor));
    const t = target(tok);
    if (!dz) return null;
    if (!t?.actor) return void ui.notifications?.warn(L(`${LANG}.Gear.NeedTarget`)) ?? null;
    const d = reach(tok, t);
    if (d !== null && d > DAZZLE_RANGE) return void ui.notifications?.warn(L(`${LANG}.Gear.TooFar`, { name: t.name, metres: DAZZLE_RANGE })) ?? null;
    const block = dazzleBlock(this.items(t.actor), Conditions.active(t.actor).map((c) => c.id));
    if (block) {
      await this.card(actor, "DazzleBlocked", { target: esc(t.name), by: L(`${LANG}.Gear.Block.${block}`), chrome: esc(dz.name) });
      return { blocked: block };
    }
    await Cards.post({
      actor: t.actor, kicker: L(`${LANG}.Gear.Kicker`), tone: "yellow",
      title: L(`${LANG}.Gear.Card.Dazzle.Title`, { name: esc(actor.name), target: esc(t.name) }),
      body: `<p>${L(`${LANG}.Gear.Card.Dazzle.Body`, { chrome: esc(dz.name), dv: dz.dv })}</p>`,
      buttons: [{ action: "resist", label: L(`${LANG}.Card.Resist`, { dv: dz.dv }), icon: "fa-solid fa-dice-d10", data: { dv: dz.dv, adds: "dazzled" } }]
    });
    return { dv: dz.dv, target: t.id };
  },

  /** A Gang Jazzler's battery into whoever is held (or targeted): DV13 or out for a minute. */
  async jazzler(actor, tok) {
    const { Hold } = await import("../combat/hold.js");
    const t = (tok ? Hold.held(tok) : null) ?? target(tok);
    if (!t?.actor) return void ui.notifications?.warn(L(`${LANG}.Gear.NeedTarget`)) ?? null;
    await Cards.post({
      actor: t.actor, kicker: L(`${LANG}.Gear.Kicker`), tone: "yellow",
      title: L(`${LANG}.Gear.Card.Jazzler.Title`, { name: esc(actor.name), target: esc(t.name) }),
      body: `<p>${L(`${LANG}.Gear.Card.Jazzler.Body`)}</p>`,
      buttons: [{ action: "resist", label: L(`${LANG}.Card.Resist`, { dv: 13 }), icon: "fa-solid fa-dice-d10", data: { dv: 13, adds: "unconscious", duration: 60 } }]
    });
    return { target: t.id };
  },

  /** A Shock Tip's charge into whoever a Brawling hit landed on (from the damage card, `message`: for whoever that was for). */
  async shockTip(actor, tokenIds = [], occupants = {}, message = null) {
    const items = this.items(actor);
    if (!actor?.isOwner || !hasChrome(items, /^shock tip cyberfinger\b/i)) return null;
    if (!(await Uses.spend(actor, "shockTip", GEAR_USES.shockTip(items)))) return void ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: "Shock Tip Cyberfinger" })) ?? null;
    for (const id of tokenIds) {
      let t = globalThis.canvas?.tokens?.get?.(id);
      // A vehicle's token that stood for someone aboard it: the shock is theirs.
      const who = occupants?.[id]?.uuid ? await fromUuid(occupants[id].uuid) : null;
      if (who) t = { name: occupants[id].name, actor: who.actor ?? who };
      if (!t?.actor) continue;
      await Cards.post({
        actor: t.actor, kicker: L(`${LANG}.Gear.Kicker`), tone: "yellow",
        title: L(`${LANG}.Gear.Card.ShockTip.Title`, { name: esc(actor.name), target: esc(t.name) }),
        body: `<p>${L(`${LANG}.Gear.Card.ShockTip.Body`)}</p>`,
        buttons: [{ action: "resist", label: L(`${LANG}.Card.Resist`, { dv: 13 }), icon: "fa-solid fa-dice-d10", data: { dv: 13, adds: "shockTipped", from: message?.id } }],
        ...Quality.reach(message)
      });
    }
    return true;
  },

  /* ---------------------------------------- */
  /*  Uses                                    */
  /* ---------------------------------------- */

  /** A Detox Cycle (once a day): one drug's effect ends now. */
  async detox(actor) {
    const drugs = Conditions.active(actor).filter((c) => c.category === "drug" && !c.addiction);
    if (!drugs.length) return void ui.notifications?.info(L(`${LANG}.Gear.NoDrug`, { name: actor.name })) ?? null;
    if (!Uses.plan(actor, "detox", GEAR_USES.detox).ready) return void ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: L(`${LANG}.Gear.Hud.Detox`) })) ?? null;
    const id = drugs.length === 1 ? drugs[0].id : await this._choose(L(`${LANG}.Gear.Hud.Detox`), drugs.map((c) => ({ id: c.id, label: c.name })));
    if (!id) return null;
    await Uses.spend(actor, "detox", GEAR_USES.detox);
    await Conditions.remove(id, actor);
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return this.card(actor, "Detox", { condition: esc(Registry.get(id)?.name ?? id) });
  },

  async _choose(title, options) {
    return Compat.DialogV2.wait({
      window: { title }, classes: ["neon-combat", "ncm-dialog"], content: "",
      buttons: options.map((o, i) => ({ action: `o${i}`, label: o.label, callback: () => o.id })),
      rejectClose: false
    });
  },

  /** An Axolotl or a Newton Module: which other piece of chrome it's set on (kept on the item). */
  async pick(actor, piece) {
    if (!piece) return null;
    const { Switches } = await import("./switches.js");
    const names = [...new Set([...Switches.of(actor).map((s) => s.label), ...this.items(actor).filter((i) => i.type === "cyberware" && i.system?.isInstalled !== false && i.id !== piece.id).map((i) => i.name)])];
    const name = await this._choose(L(`${LANG}.Gear.Hud.Pick`, { name: piece.name }), names.sort().map((n) => ({ id: n, label: n })));
    if (!name) return null;
    await piece.update({ [`flags.${MODULE_ID}.target`]: name });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return name;
  },

  /** A Combat Software chip: which enhancement it runs, kept on the chip as its `variant`. */
  async software(actor, chip) {
    if (!chip) return null;
    const id = await this._choose(L(`${LANG}.Gear.Hud.Software`), Object.entries(SOFTWARE).map(([key, label]) => ({ id: key, label })));
    if (!id || !SOFTWARE[id]) return null;
    await chip.update({ [`flags.${MODULE_ID}.variant`]: id });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return id;
  },

  /**
   * Porcupine Hands: the one volley they hold, at everyone within 10 m. The attack is the
   * bearer's own Autofire roll (the card says what counts in it); its damage is rolled from the
   * card. Pressed again once spent: they're reloaded.
   */
  async porcupine(actor, tok) {
    if (actor.flags?.[MODULE_ID]?.porcupineSpent) {
      await actor.update({ [`flags.${MODULE_ID}.porcupineSpent`]: false });
      Hooks.callAll(`${MODULE_ID}.refreshUI`);
      return this.card(actor, "PorcupineReload");
    }
    const near = (globalThis.canvas?.tokens?.placeables ?? []).filter((t) => t.actor && t.id !== tok?.id && (reach(tok, t) ?? Infinity) <= 10);
    await actor.update({ [`flags.${MODULE_ID}.porcupineSpent`]: true });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    const list = near.length ? near.map((t) => esc(t.name)).join(", ") : L(`${LANG}.Gear.Card.Porcupine.NoOne`);
    return this.card(actor, "Porcupine", { list }, { tone: "red", buttons: near.length ? [this._damage(L(`${LANG}.Gear.Card.Porcupine.Name`), "2d6", { targets: near.map((t) => t.id) })] : [] });
  },

  /* ---------------------------------------- */
  /*  Armor                                   */
  /* ---------------------------------------- */

  /** Rocket Boosters (three a day): MOVE 10 until the Turn ends, and one Brawling attack that halves SP and floors. */
  async rocket(actor) {
    if (Registry.get(ROCKET)?.disabled) return null;
    if (!(await Uses.spend(actor, "rocket", GEAR_USES.rocket))) return void ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: L(`${LANG}.Gear.Hud.Rocket`) })) ?? null;
    const combat = game.combat?.started ? game.combat : null;
    await Conditions.add(ROCKET, actor, combat ? {} : { duration: 3 });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return this.card(actor, "Rocket", { left: Uses.plan(actor, "rocket", GEAR_USES.rocket).left });
  },

  /** Breaching Shoulder Armor: 3d6 into the cover between the wearer and what they target. */
  async breach(actor, tok) {
    const t = target(tok);
    if (!tok || !t) return void ui.notifications?.warn(L(`${LANG}.Gear.NeedTarget`)) ?? null;
    const cover = Cover.isCover?.(t.document ?? t) ? Cover.forShot(tok, t) ?? null : Cover.forShot(tok, t);
    if (!cover?.kind) return void ui.notifications?.warn(L(`${LANG}.Gear.NoCover`, { name: t.name })) ?? null;
    return this.card(actor, "Breach", { cover: esc(cover.label ?? "") }, { buttons: [{ action: "gear-breach", label: L(`${LANG}.Hack.Card.DamageButton`, { formula: "3d6" }), icon: "fa-solid fa-dice-d6", owner: true }], flags: { gear: { cover } } });
  },

  /** A shield thrown: the rule, and its damage to roll (the attack itself is the thrower's to make). */
  async throwShield(actor) {
    const s = this.thrownShield(wornUpgrades(this.items(actor)));
    if (!s) return null;
    const ids = [...(game.user?.targets ?? [])].map((t) => t.id);
    return this.card(actor, s.half ? "ThrowLight" : "ThrowFreedom", { shield: esc(s.shield) }, { buttons: [this._damage(s.shield, s.formula, { half: s.half, targets: ids })] });
  },

  /** Assault Style: the shield goes in the way of a shot at someone beside them; each one costs MOVE next Turn. */
  async interpose(actor) {
    const n = (Number(actor.flags?.[MODULE_ID]?.interposed) || 0) + 1;
    await actor.update({ [`flags.${MODULE_ID}.interposed`]: n });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return this.card(actor, "Interpose", { n });
  },

  /** Deployable Armor: on, or back in its case. */
  async deploy(actor, armor) {
    if (!armor) return null;
    const on = armor.system?.equipped !== "equipped";
    await armor.update({ "system.equipped": on ? "equipped" : "carried" });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return this.card(actor, on ? "Deployed" : "Stowed", { armor: esc(armor.name) });
  },

  /* ---------------------------------------- */
  /*  Skin armor (Neon Hub's chrome armor)    */
  /* ---------------------------------------- */

  /** A Scarab's surge: +2 SP on the skin armor until the bearer's next Turn, then an hour's cooldown. */
  async scarab(actor) {
    const api = hub();
    if (!api?.bonus) return void ui.notifications?.warn(L(`${LANG}.Gear.NoHub`)) ?? null;
    if (!(await Uses.spend(actor, "scarab", GEAR_USES.scarab(this.items(actor))))) return void ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: "Scarab" })) ?? null;
    await api.bonus(actor, "scarab", 2, { source: "Scarab" });
    await actor.update({ [`flags.${MODULE_ID}.scarab`]: { combat: game.combat?.started ? game.combat.id : null, until: now() + 3 } });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return this.card(actor, "Scarab");
  },

  async _scarabOff(actor) {
    await hub()?.bonus?.(actor, "scarab", 0, { source: "Scarab" });
    await actor.update({ [`flags.${MODULE_ID}.-=scarab`]: null });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
  },

  /** The skin armor's SP back to full: a Trauma Response Nanomatrix (uses a day), or a Fleshweave's ten minutes of rest. */
  async skinRepair(actor, key, rule, card, source = null) {
    const api = hub();
    if (!api?.repair) return void ui.notifications?.warn(L(`${LANG}.Gear.NoHub`)) ?? null;
    if (key && !(await Uses.spend(actor, key, rule))) return void ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: L(`${LANG}.Gear.Hud.${card}`) })) ?? null;
    await api.repair(actor, source ? { source } : {});
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    const sp = api.sp?.(actor) ?? {};
    return this.card(actor, card, { head: sp.head ?? "?", body: sp.body ?? "?" });
  },

  /* ---------------------------------------- */
  /*  The fight's clock                       */
  /* ---------------------------------------- */

  /** A fight begins: what each one's gear asks the table to remember, said once to them. */
  async fightStarts(combat) {
    const seen = new Set();
    let n = 0;
    for (const c of combat.combatants ?? []) {
      const actor = c.actor;
      if (!actor || seen.has(actor)) continue;
      seen.add(actor);
      const keys = fightReminders(this.items(actor));
      if (!keys.length) continue;
      await Cards.note(actor, `<ul>${keys.map((k) => `<li>${L(`${LANG}.Gear.Remind.${k}`)}</li>`).join("")}</ul>`, { title: L(`${LANG}.Gear.Remind.Title`, { name: esc(actor.name) }) });
      n++;
    }
    return n;
  },

  /** Their Turn starts: a Scarab's surge is over; shots taken on an Assault Style shield cost MOVE this Turn. */
  async turnStart(actor) {
    if (actor.flags?.[MODULE_ID]?.scarab) await this._scarabOff(actor);
    const n = Number(actor.flags?.[MODULE_ID]?.interposed) || 0;
    if (n > 0) {
      await actor.update({ [`flags.${MODULE_ID}.-=interposed`]: null });
      if (!Registry.get(ASSAULT)?.disabled) await Conditions.add(ASSAULT, actor, { changes: [{ key: "system.stats.move.value", value: -n }, { key: "system.stats.move.value", value: 2, mode: 4 }], name: `${Registry.get(ASSAULT)?.name ?? ASSAULT} (−${n})` });
    }
  },

  /** World time moved with no fight on: a Scarab's surge runs out. */
  async tick() {
    if (game.combat?.started) return;
    for (const actor of game.actors ?? []) {
      const s = actor.flags?.[MODULE_ID]?.scarab;
      if (s && now() >= (Number(s.until) || 0)) await this._scarabOff(actor);
    }
  },

  /** A Chameleon Coating drops once its wearer has moved 2 m or more in a Round (the active GM, from the Turn's movement). */
  async moved(actor, metres) {
    if (!(Number(metres) >= 2) || !actor || !Conditions.has("chromeCloak", actor) || !hasChrome(this.items(actor), /chameleon coating/i)) return false;
    await Conditions.remove("chromeCloak", actor);
    await Cards.note(actor, `<p>${L(`${LANG}.Gear.CloakDropped`, { name: esc(actor.name) })}</p>`);
    return true;
  },

  /** A quickhack or EMP landed on someone with a Hardened Bus: the reminder. */
  async hardenedBus(actor, c) {
    if (!fittedCount(this.items(actor), /^hardened bus\b/i, /./)) return null;
    return Cards.note(actor, `<p>${L(`${LANG}.Gear.Remind.hardenedBusNow`, { condition: esc(c.name) })}</p>`);
  },

  /* ---------------------------------------- */
  /*  Rolls                                   */
  /* ---------------------------------------- */

  /** A roll card is posted (the roller's client): a failed Death Save with a Second Heart, a natural 1 with a Synaptic Accelerator. */
  async onRoll(message, userId) {
    if (userId !== game.user.id) return null;
    const r = message.flags?.[MODULE_ID]?.roll;
    const actor = r?.actorId ? game.actors?.get?.(r.actorId) : null;
    if (!actor) return null;
    await diceSettled(message);
    if (r.kind === "deathSave" && deathSaveFailed(r, CPR.stat(actor, "body"))) return this.secondHeart(actor, message);
    const items = this.items(actor);
    const again = hasChrome(items, /^synaptic accelerator\b/i) ? synapticRoll(r, r.itemId ? actor.items.get(r.itemId)?.name : "") : null;
    if (again && Uses.plan(actor, "synaptic", GEAR_USES.synaptic(items)).ready) {
      return this.card(actor, "Synaptic", {}, { ...this.offered(actor, message), buttons: [{ action: "gear-reroll", label: L(`${LANG}.Gear.Card.Synaptic.Button`), icon: "fa-solid fa-rotate-right", owner: true, data: { ...again, from: message.id } }] });
    }
    return null;
  },

  /** Who an offer about a roll is for: its character's players and the GM, or whoever the roll's card (`message`) was kept to. */
  offered(actor, message = null) {
    const kept = message ? Quality.audience(message) : null;
    return kept ? Quality.reach(message) : { whisper: Cards.owners(actor) };
  },

  /**
   * A Death Save failed: a Second Heart (the first time in a fight, while it isn't Damaged) offers
   * to pass it instead, or to stabilize. True when the offer was made (the choice is the player's).
   * @param {ChatMessage} [message] - the Death Save's card
   */
  async secondHeart(actor, message = null) {
    const heart = chromeNamed(this.items(actor), /^second heart\b/i);
    if (!heart || heart.flags?.[MODULE_ID]?.damaged || !Uses.plan(actor, "secondHeart", GEAR_USES.secondHeart).ready) return false;
    const surge = fittedCount(this.items(actor), /^cardiac surge\b/i, /second heart/i) > 0;
    const b = (action, key, icon) => ({ action, label: L(`${LANG}.Gear.Card.SecondHeart.${key}`), icon, owner: true, data: { item: heart.id, from: message?.id } });
    await this.card(actor, "SecondHeart", { surge: surge ? L(`${LANG}.Gear.Card.SecondHeart.Surge`) : "" }, {
      tone: "red", ...this.offered(actor, message),
      buttons: [b("gear-heart-pass", "Pass", "fa-solid fa-heart-pulse"), b("gear-heart-stabilize", "Stabilize", "fa-solid fa-bed-pulse"), b("gear-heart-no", "No", "fa-solid fa-skull")]
    });
    return true;
  },

  async _heart(actor, btn, how) {
    const heart = actor.items.get(btn.dataset.item);
    if (!heart || !(await Uses.spend(actor, "secondHeart", GEAR_USES.secondHeart))) return null;
    // What came of it is for whoever the Death Save was for.
    const reach = Quality.reach(game.messages?.get?.(btn.dataset.from) ?? null);
    const lines = [];
    if (how === "pass") {
      // A passed Death Save, as the system counts one: the next is a point harder.
      await actor.update({ "system.derivedStats.deathSave.penalty": CPR.deathSave(actor).penalty + 1 });
      lines.push(L(`${LANG}.Gear.Card.SecondHeart.Passed`, { name: esc(actor.name) }));
    } else {
      await Conditions.add("stabilized", actor);
      lines.push(L(`${LANG}.Gear.Card.SecondHeart.Stabilized`, { name: esc(actor.name) }));
    }
    if (fittedCount(this.items(actor), /^cardiac surge\b/i, /second heart/i) > 0) {
      const rolled = await Conditions.roll("1d6", actor, reach);
      const back = await CPR.healHP(actor, rolled.total);
      lines.push(L(`${LANG}.Gear.Card.SecondHeart.Surged`, { roll: esc(Conditions.shown("1d6", rolled)), n: back }));
    }
    await heart.update({ [`flags.${MODULE_ID}.damaged`]: true });
    lines.push(L(`${LANG}.Gear.Card.SecondHeart.Damaged`));
    return Cards.note(actor, `<ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`, { ...reach, whisper: reach.whisper ?? [] });
  },

  /** GM: a Second Heart is mended (it works again). */
  async repairHeart(actor) {
    const heart = chromeNamed(this.items(actor), /^second heart\b/i);
    if (!heart) return false;
    await heart.update({ [`flags.${MODULE_ID}.-=damaged`]: null });
    return true;
  },

  /** A card's button. */
  async click(message, btn, event, actor) {
    const d = btn.dataset;
    if (!actor?.isOwner) return ui.notifications?.warn(L(`${LANG}.Error.NotOwner`));
    switch (d.ncmAction) {
      case "gear-heart-pass":
      case "gear-heart-stabilize":
        btn.disabled = true;
        return this._heart(actor, btn, d.ncmAction === "gear-heart-pass" ? "pass" : "stabilize");
      case "gear-heart-no":
        btn.disabled = true;
        return Conditions.add("dead", actor);
      case "gear-reroll": {
        const items = this.items(actor);
        if (!(await Uses.spend(actor, "synaptic", GEAR_USES.synaptic(items)))) return ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: "Synaptic Accelerator" }));
        btn.disabled = true;
        if (d.what === "initiative") {
          const cb = [...(game.combat?.combatants ?? [])].find((c) => c.actor === actor || c.actorId === actor.id);
          return cb ? CPR.rollInitiative(game.combat, [cb.id]) : null;
        }
        return CPR.skillCheck(actor, d.skill, { event, ...Quality.reach(game.messages?.get?.(d.from) ?? null) });
      }
      case "gear-damage": {
        const ids = String(d.targets ?? "").split(",").filter(Boolean);
        const tokens = ids.length ? (globalThis.canvas?.tokens?.placeables ?? []).filter((t) => ids.includes(t.id)) : [...(game.user?.targets ?? [])];
        return CPR.damageCard(actor, { title: d.title, formula: d.formula, targets: tokens, net: false, halfArmor: !!d.half });
      }
      case "gear-breach": {
        const cover = message.flags?.[MODULE_ID]?.gear?.cover;
        if (!cover || !(await import("../socket.js")).Socket.ready()) return null;
        btn.disabled = true;
        const roll = await new Roll("3d6").evaluate();
        await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: L(`${LANG}.Gear.Card.Breach.Flavor`, { cover: esc(cover.label ?? "") }) });
        return Cover.damage(cover, roll.total, { message: message.id });
      }
      default:
        return null;
    }
  }
};
