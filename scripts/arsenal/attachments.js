import { LANG, MODULE_ID } from "../constants.js";
import { L } from "../util.js";
import { CPR } from "../cpr.js";
import { Conditions } from "../conditions/engine.js";
import { specialsOf } from "./specials.js";
import { Rebuilds } from "./rebuilds.js";
import { classify } from "./kinds.js";
import { loadedAmmo } from "./aa.js";
import { attachmentRules, mergeSpecials, liveSwitches, recentHit, variantFlag } from "./attachments-data.js";
import { softwareOf, hasChrome } from "../neonfx/gear-data.js";
import { Uses } from "../neonfx/uses.js";

/**
 * A weapon's rules as it stands: its card's own (scripts/arsenal/specials.js), with what each
 * attachment and enhancement fitted to it adds (scripts/arsenal/attachments-data.js), for the
 * moment asked about. Attachments inside a holder count like any other.
 */
const SPEEDWARE = /\b(kerenzikov|sandevistan|speedware)\b/i;
const TELEOPTICS = /\btele-?optics\b/i;
/** The cyberware enhancement, not the Rangefinder Scope that goes on a gun. */
const RANGEFINDER = /^rangefinder(?! scope)\b/i;
const installed = (i) => i?.type === "cyberware" && i.system?.isInstalled !== false;
/** Enhancements that ride every attack of the one they're in, from the chrome that holds them. */
const ACTOR_WIDE = [{ name: /^vulnerability analytics\b/i, host: /targeting scope/i }];
/** Chrome that is a rule for the wielder's own attacks. */
const ACTOR_CHROME = [/^blazing fury cyberhands\b/i];
const TWIN = /^twin-?linked\b/i;
/** A once-a-fight switch's count on its bearer (scripts/neonfx/uses.js). */
export const FIGHT = { per: "fight" };
export const fightKey = (id) => `sw-${id}`;

/** Is an item something Neon Arsenal reads as a weapon: a weapon, weapon chrome, or an attachment set up as a second weapon (an underbarrel)? */
export function isArm(item) {
  if (item?.type === "weapon" || item?.type === "cyberware") return true;
  return item?.type === "itemUpgrade" && !!item.system?.modifiers?.secondaryWeapon?.configured;
}

export const Attachments = {
  /** The fight's clock as a switch reads it: { combat, round, turn, myTurn }. */
  now(actor) {
    const c = game.combat?.started ? game.combat : null;
    if (!c) return { combat: null, round: 0, turn: 0, myTurn: null };
    const order = c.turns ?? [];
    const mine = order.findIndex((t) => (t.actor?.id ?? t.actorId) === actor?.id);
    return { combat: c.id, round: Number(c.round) || 0, turn: Number(c.turn) || 0, myTurn: mine >= 0 ? mine : null };
  },

  /**
   * What the gates go by, from the weapon and its wielder. `moment` adds what only a roll knows:
   * { ammo, charged, head, leg, ricochet, mode, damage } (left out, a gate on it doesn't hold).
   */
  context(item, actor = item?.actor, moment = {}, upgrades = Rebuilds.upgradesOf(item, actor), base = specialsOf(item)) {
    const { ammo = loadedAmmo(item, actor), damage = false, ...rest } = moment;
    const info = classify(item, ammo, upgrades);
    const s = item?.system ?? {};
    const state = Rebuilds.state(actor, item);
    const sw = liveSwitches(state, this.now(actor), { damage });
    const hands = Number(s.handsReq) || 1;
    const skill = s.weaponSkill ? CPR.skill(actor, s.weaponSkill) : null;
    const all = [...(actor?.items ?? [])];
    const clock = this.now(actor);
    // A pair kept as two items (both Mantis Blades): a hit with either counts.
    const pair = all.filter((i) => i.id === item?.id || (i.type === item?.type && i.name === item?.name));
    return {
      base,
      twoHands: !!state.twoHands,
      hands,
      gripped: hands >= 2 || !!state.twoHands,
      // Excellent Quality, or a card that makes it so in two hands.
      excellent: String(s.quality ?? "").toLowerCase() === "excellent" || (base?.twoHanded?.attack ?? 0) > 0,
      flavor: info.flavor ?? null,
      ammoType: info.ammoType || null,
      ammoVariety: info.ammoVariety || null,
      ranged: !!info.ranged,
      explosive: !!info.explosive,
      weaponType: String(s.weaponType ?? ""),
      itemType: String(item?.type ?? ""),
      speedware: [...(actor?.items ?? [])].some((i) => i.type === "cyberware" && i.system?.isInstalled !== false && SPEEDWARE.test(i.name ?? "")),
      sw,
      steady: sw.includes("deployed") || (!!actor && Conditions.has("prone", actor)),
      skilled: (Number(skill?.system?.level) || 0) >= 7,
      software: softwareOf(all),
      recentHit: pair.some((i) => recentHit(Rebuilds.state(actor, i).mem, clock)),
      leaper: hasChrome(all, /jump boosters?\b|reinforced tendons\b/i),
      twinned: all.some((i) => i.id !== item?.id && i.type === "weapon" && i.system?.equipped === "equipped" && Rebuilds.upgradesOf(i, actor).some((u) => TWIN.test(u.name ?? ""))),
      ...rest
    };
  },

  /** A reminder's line, in the module's words, opened by the attachment's name. */
  text(key, name) {
    return L(`${LANG}.Arsenal.Attachment.${key}`, { name: name ?? "" });
  },

  /**
   * The weapon's rules with its attachments': what specialsOf gives, and more (or null).
   * @param {object} [moment] - { ammo, charged, head, leg, ricochet, mode, damage }: what the roll knows
   */
  specials(item, actor = item?.actor, moment = {}) {
    const base = specialsOf(item);
    const upgrades = [...Rebuilds.upgradesOf(item, actor), ...this.actorUpgrades(actor)];
    if (!upgrades.length) return base;
    const { rules, twoHandSwitch } = attachmentRules(upgrades, this.context(item, actor, moment, upgrades, base));
    return mergeSpecials(base, rules, (key, name) => this.text(key, name), { twoHandSwitch });
  },

  /**
   * What the wielder's own chrome adds to every weapon they attack with, as the table reads an
   * attachment: an enhancement fitted to chrome that isn't a weapon (Vulnerability Analytics in a
   * Targeting Scope), and chrome that is a rule for their attacks (Blazing Fury Cyberhands).
   */
  actorUpgrades(actor) {
    const items = [...(actor?.items ?? [])];
    if (!items.length) return [];
    const out = [];
    for (const w of ACTOR_WIDE) {
      const inside = new Set(items.filter((i) => installed(i) && w.host.test(i.name ?? "")).flatMap((h) => h.system?.installedItems?.list ?? []));
      const up = items.find((i) => i.type === "itemUpgrade" && inside.has(i.id) && w.name.test(String(i.name ?? "").trim()));
      if (up) out.push({ name: up.name, ...(variantFlag(up) ? { variant: variantFlag(up) } : {}), actorWide: true });
    }
    for (const re of ACTOR_CHROME) {
      const piece = items.find((i) => installed(i) && re.test(String(i.name ?? "").trim()));
      if (piece) out.push({ name: piece.name, actorWide: true });
    }
    return out;
  },

  /**
   * The bands a shooter's own chrome gives every ranged weapon: TeleOptics' +1 to Single and Aimed
   * Shots from 51 m (from 26 m with a Rangefinder in them). The same group as a Sniping Scope: one counts.
   */
  actorBands(actor) {
    const items = [...(actor?.items ?? [])];
    const eyes = items.filter((i) => installed(i) && TELEOPTICS.test(i.name ?? ""));
    if (!eyes.length) return [];
    const inEyes = new Set(eyes.flatMap((e) => e.system?.installedItems?.list ?? []));
    const finder = items.some((i) => i.type === "itemUpgrade" && inEyes.has(i.id) && RANGEFINDER.test(String(i.name ?? "").trim()));
    return [{ min: finder ? 26 : 51, modes: ["single", "aimed"], group: "far", value: 1, name: finder ? `${eyes[0].name} (${L(`${LANG}.Arsenal.Rangefinder`)})` : eyes[0].name }];
  },

  /** The switches a weapon's attachments give it, as HUD buttons: [{ key, label, icon, on, off? }]. */
  buttons(item, actor = item?.actor, sp = this.specials(item, actor)) {
    if (!sp?.switches?.length) return [];
    const on = liveSwitches(Rebuilds.state(actor, item), this.now(actor));
    return sp.switches.map((s) => {
      // Once a fight: spent, it's there to see and can't be flipped on.
      const spent = !!s.fight && !on.includes(s.id) && !Uses.plan(actor, fightKey(s.id), FIGHT).ready;
      return { key: `sw:${item.id}:${s.id}`, label: L(`${LANG}.Arsenal.Switch.${s.id}`), icon: "fa-solid fa-toggle-on", on: on.includes(s.id), ...(spent ? { off: true } : {}) };
    });
  },

  /**
   * Flip one of a weapon's own switches. Returns the new state, or null (not offered, or it can't be now).
   * Others hear of it on `<module>.weaponSwitch` (actor, item, id, on): Neon Hub's Folding Structure does.
   */
  async toggleSwitch(actor, item, id, { lastFired = false } = {}) {
    const def = this.specials(item, actor)?.switches?.find((s) => s.id === id);
    if (!def) return null;
    const state = Rebuilds.state(actor, item);
    const now = this.now(actor);
    const on = !liveSwitches(state, now).includes(id);
    if (on && def.needs === "firedLast" && !lastFired) {
      ui.notifications?.warn(L(`${LANG}.Arsenal.SwitchNeeds.firedLast`, { weapon: item.name, name: def.name }));
      return null;
    }
    if (on && def.needs === "recentHit" && !this.context(item, actor).recentHit) {
      ui.notifications?.warn(L(`${LANG}.Arsenal.SwitchNeeds.recentHit`, { weapon: item.name, name: def.name }));
      return null;
    }
    if (on && def.needs === "loaded" && (Number(item.system?.magazine?.value) || 0) < (Number(def.rounds) || 1)) {
      ui.notifications?.warn(L(`${LANG}.Arsenal.SwitchNeeds.loaded`, { weapon: item.name, name: def.name, rounds: Number(def.rounds) || 1 }));
      return null;
    }
    if (on && def.fight && !Uses.plan(actor, fightKey(id), FIGHT).ready) {
      ui.notifications?.warn(L(`${LANG}.Arsenal.SwitchNeeds.fight`, { weapon: item.name, name: def.name }));
      return null;
    }
    const sw = { ...(state.sw ?? {}) };
    // Off is written, not left out: an update merges into what's stored.
    sw[id] = on ? (def.untilTurn ? { combat: now.combat, round: now.round } : true) : false;
    await Rebuilds.setState(actor, item, { sw });
    Hooks.callAll(`${MODULE_ID}.weaponSwitch`, actor, item, id, on);
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return on;
  },

  /** Is someone held where they are by a weapon in hand (a Bipod deployed): no Move Action, no dodging ranged attacks. */
  pinned(actor) {
    const all = actor?.flags?.[MODULE_ID]?.arsenal ?? {};
    for (const [id, st] of Object.entries(all)) {
      if (!Object.values(st?.sw ?? {}).some(Boolean)) continue;
      const item = actor.items?.get?.(id);
      if (!item || !(item.type === "weapon" ? item.system?.equipped === "equipped" : item.system?.isInstalled !== false)) continue;
      const on = liveSwitches(st, this.now(actor));
      if (this.specials(item, actor)?.switches?.some((s) => s.pinned && on.includes(s.id))) return true;
    }
    return false;
  }
};
