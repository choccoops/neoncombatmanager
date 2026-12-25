import { MODULE_ID, LANG, SYSTEM_ID } from "../constants.js";
import { CPR } from "../cpr.js";
import { Settings } from "../settings.js";
import { Compat } from "../compat.js";
import { Conditions } from "../conditions/engine.js";
import { Carousel } from "../combat/carousel.js";
import { Links } from "../comms/links.js";
import { Cloak } from "../senses/cloak.js";
import { Levels } from "../senses/levels.js";
import { Cover } from "../cover/cover.js";
import { Vehicles } from "../vehicle-source.js";
import { nameShown } from "../chase/occupants-data.js";
import { loadedAmmo } from "../arsenal/aa.js";
import { Dv, TYPE_KEYS } from "../arsenal/dv.js";
import { L } from "../util.js";
import * as D from "./hover-data.js";

/**
 * What the table knows about a token, and what a user may know of it (the rules are in
 * hover-data.js). Everything is read off the token's own actor, so an unlinked token answers for
 * itself, and through the module's own readers: CPR, Conditions, Cover, Links and the DV service.
 */

/** Item flag (under the module scope): the GM keeps this weapon or armor off the panel for those it doesn't belong to. */
export const CONCEALED_FLAG = "concealed";

const T = (k, d) => L(`${LANG}.HoverInfo.${k}`, d);
const docOf = (t) => t?.document ?? t;
const has = (actor, user, level) => !!actor?.testUserPermission?.(user, level);
const concealed = (item) => !!item?.flags?.[MODULE_ID]?.[CONCEALED_FLAG];
export const typeLabel = (t) => game.i18n.localize(`CPR.global.weaponType.${TYPE_KEYS[t] ?? t}`);

/** May a user be told anything about a token? See hover-data.js `gate`. */
export function gateOf(token, { from = null, user = game.user, visible = user === game.user ? token?.visible !== false : false } = {}) {
  const doc = docOf(token);
  const actor = token?.actor ?? doc?.actor;
  return D.gate({
    gm: !!user?.isGM, owner: has(actor, user, "OWNER"), hidden: !!doc?.hidden, secret: Number(doc?.disposition) === -2, visible,
    cloaked: Cloak.mode !== "off" && Cloak.cloaked(actor), seen: !!from && Cloak.seen(token, from)
  });
}

/** What a token is, for the panel. */
export function kindOf(actor) {
  if (!actor) return "thing";
  if (actor.flags?.[MODULE_ID]?.cover) return "cover";
  if (actor.type === "container") return "container";
  if (Vehicles.isVehicle(actor)) return "vehicle";
  if (["blackIce", "demon"].includes(actor.type) || actor.flags?.[MODULE_ID]?.securityDevice) return "machine";
  return CPR.isMeat(actor) ? "person" : "thing";
}

/** A character's Skill base before the die: the STAT, the level and what always adds to it. */
export function skillBase(actor, skillName, bonusKey, stat = "tech") {
  if (!actor) return null;
  return CPR.stat(actor, stat) + (Number(CPR.skill(actor, skillName)?.system?.level) || 0) + (Number(actor.bonuses?.[bonusKey]) || 0);
}

/** Who a user looks with: the token they have selected, if it's theirs, else their character. */
export const observerOf = (from, user) => (has(from?.actor, user, "OWNER") ? from.actor : user?.character ?? null);

const fittedOn = (item, actor) => {
  try {
    const list = [...(item.getInstalledItems?.("itemUpgrade") ?? [])];
    if (list.length) return list;
  } catch {
    /* it takes nothing */
  }
  return [...(item.system?.installedItems?.list ?? [])].map((id) => actor?.items?.get(id)).filter((u) => u?.type === "itemUpgrade");
};

/** The weapons an actor has to hand (a vehicle: the guns on its seats, and a suit's built-in ones), as hover-data.js reads them. */
export function weaponsOf(actor) {
  const mounted = Vehicles.isVehicle(actor) ? new Set([...Vehicles.seats(actor).flatMap((s) => s.guns), ...Vehicles.builtIn(actor).map((i) => i.id)]) : null;
  return [...(actor?.items ?? [])]
    .filter((i) => mounted?.has(i.id) || (i.type === "weapon" && i.system?.equipped === "equipped") || (i.type === "cyberware" && i.system?.isWeapon && i.system?.isInstalled))
    .map((i) => {
      const s = i.system;
      const max = Number(s.magazine?.max) || 0;
      let room = max;
      try {
        room = Number(i.getMagazineCapacity?.()) || max;
      } catch {
        /* the item's own figure */
      }
      return {
        name: i.name, weaponType: s.weaponType ?? "", ranged: !!s.isRanged, hands: Number(s.handsReq) || 1, heavy: /heavy weapons/i.test(s.weaponSkill ?? ""),
        cyber: i.type === "cyberware", concealed: concealed(i),
        bladed: !!s.isRanged && fittedOn(i, actor).some((u) => u.system?.modifiers?.secondaryWeapon?.configured && !u.system.isRanged),
        ammo: s.isRanged && max ? { value: Number(s.magazine.value) || 0, max: room, type: loadedAmmo(i, actor)?.name ?? "" } : null
      };
    });
}

/** The armor on an actor, as hover-data.js reads it: worn alone, and with chrome armor counted. */
export function armorOf(actor) {
  const worn = CPR.armor(actor, { chrome: false });
  const full = CPR.armorFull(actor, { chrome: false });
  const all = CPR.armor(actor);
  const allFull = CPR.armorFull(actor);
  const read = (loc, key) => {
    const item = actor?.items?.get?.(actor.system?.externalData?.[key]?.id ?? "");
    return { name: item?.name ?? "", concealed: concealed(item), sp: worn[loc], full: full[loc], total: { sp: all[loc], full: allFull[loc] } };
  };
  const held = [...(actor?.items ?? [])].find((i) => i.type === "armor" && i.system?.isShield && i.system?.equipped === "equipped");
  return {
    body: read("body", "currentArmorBody"), head: read("head", "currentArmorHead"),
    shield: held ? { name: held.name, concealed: concealed(held), hp: held.system.shieldHitPoints } : null
  };
}

const healthOf = (actor) => Vehicles.facts(actor)?.sdp ?? (["blackIce", "demon"].includes(actor?.type) ? actor.system?.stats?.rez : CPR.hp(actor));

/** Do a user's Biomon Links show them this character's vitals now? A link is the character's: not every token struck from them. */
function linkedTo(actor, user) {
  if (!actor || actor.isToken) return false;
  const link = Links.of(actor);
  return !!link && Links.watchers(link).some((u) => u.id === user?.id) && !!Links.vitals(actor)?.signal;
}

/** The cover between two tokens, as this user may hear of it: nothing they can't see gives itself away. */
export function coverBetween(from, token, { user = game.user, full = false } = {}) {
  const ref = Cover.forShot(from, token);
  if (!ref || ref.self) return null;
  const hp = { hp: ref.hp, max: ref.max };
  if (ref.kind === "wall") return { label: ref.label, ...hp };
  const doc = docOf(token)?.parent?.tokens?.get?.(ref.id);
  if (!doc || !gateOf(doc.object ?? doc, { from, user }).open) return null;
  const owner = !!user?.isGM || has(doc.actor, user, "OWNER");
  const named = nameShown({ gm: !!user?.isGM, owner, displayName: doc.displayName });
  if (ref.kind === "piece") {
    const flag = doc.actor?.flags?.[MODULE_ID]?.cover ?? {};
    return { label: named ? ref.label : Cover.label({ kind: "wall", material: flag.material, thickness: flag.thickness ?? "thick" }), ...hp };
  }
  if (ref.kind === "glass") return { label: Cover.label({ kind: "wall", material: "glass", thickness: ref.thickness }), ...(full || owner ? hp : {}) };
  // A ride's SP and SDP are its owner's to know.
  return owner ? { label: ref.label, ...hp } : { label: named ? doc.name : T("Vehicle") };
}

/** What a user may be told of a token, less what takes time (the DVs and the cover); null when it's nothing. */
export function baseOf(token, { from = null, user = game.user, visible } = {}) {
  const doc = docOf(token);
  const actor = token?.actor ?? doc?.actor ?? null;
  if (!doc) return null;
  const g = gateOf(token, { from, user, ...(visible === undefined ? {} : { visible }) });
  if (!g.open) return null;
  const gm = !!user?.isGM;
  const owner = has(actor, user, "OWNER");
  const gating = !!Settings.get("hoverSkill");
  const observer = observerOf(from, user);
  const tier = D.tiers({
    gm, owner, observer: has(actor, user, "OBSERVER"), gating,
    weapons: skillBase(observer, "Weaponstech", "weaponstech"), armor: skillBase(observer, "Basic Tech", "basicTech")
  });
  const word = (k) => T(`Word.${k}`);
  const never = { words: Settings.get("hoverNever"), exact: Settings.get("hoverNeverExact") };
  const kind = kindOf(actor);
  const full = tier.armor === "full";
  const named = gm || owner || tier.armor === "known" || nameShown({ displayName: doc.displayName });
  const snap = {
    tokenId: doc.id, name: named ? doc.name ?? actor?.name ?? null : null, tier: D.overall(tier), kind, intel: kind !== "container",
    // The edge of the panel: a secret disposition is the GM's to know.
    disposition: { "-2": gm ? "secret" : null, "-1": "hostile", 0: "neutral", 1: "friendly" }[String(Number(doc.disposition) || 0)] ?? null,
    tags: g.tags, health: null, armor: [], weapons: [], conditions: [], extra: [], range: null, dv: []
  };
  if (actor && snap.intel) {
    const all = Conditions.active(actor).filter((c) => c.mirror !== "wound").map((c) => ({ id: c.id, label: c.name, img: c.img }));
    const shown = Carousel.effects(actor).map((c) => ({ id: c.id, label: c.name, img: c.img }));
    snap.health = D.healthFor({
      tier: tier.armor, kind, vitals: kind === "person" && linkedTo(actor, user), npcHealth: Settings.get("npcHealth"), friendly: !!actor.hasPlayerOwner,
      hp: healthOf(actor), wound: kind === "person" ? CPR.woundState(actor) : null, spoofed: Conditions.has("qhVitalsSpoof", actor)
    });
    snap.conditions = D.conditionsFor(all, shown, { tier: tier.armor });
    if (kind === "cover") {
      const flag = actor.flags[MODULE_ID].cover;
      if (flag.material) snap.extra.push({ id: "material", label: L(`${LANG}.Cover.Material.label`), value: L(`${LANG}.Cover.Material.${flag.material}`) });
      snap.extra.push({ id: "thickness", label: L(`${LANG}.Cover.Thickness.label`), value: L(`${LANG}.Cover.Thickness.${flag.thickness ?? "thick"}`) });
    } else {
      snap.weapons = D.weaponLines(weaponsOf(actor), { tier: tier.weapons, never, typeLabel, word });
      // A ride's plating is no jacket: its SP is for those who run it.
      if (kind !== "vehicle" || full) snap.armor = D.armorLines(armorOf(actor), { tier: tier.armor, never, word });
      if (kind === "vehicle" && full) snap.extra.push({ id: "move", label: T("Move"), value: String(Vehicles.facts(actor)?.move ?? CPR.stat(actor, "move")), icon: "fa-gauge-high" });
    }
  }
  if (from && docOf(from).id !== doc.id) {
    const units = doc.parent?.grid?.units || canvas?.scene?.grid?.units || "m";
    snap.range = D.rangeOf(Dv.measure(from, token), units);
  }
  return snap;
}

/** The DV rows from `from` to a token, for a user who owns it: [] otherwise. */
export async function dvOf(token, { from = null, user = game.user } = {}) {
  if (!from || !has(from.actor, user, "OWNER") || kindOf(token?.actor) === "container") return [];
  return D.dvRows(await Dv.report(token, { from }), { names: Settings.get("dvWeaponNames") !== false, typeLabel });
}

/** Can a straight line between two tokens mean anything? Not across floors, nor between linked areas. */
export const lineBetween = (from, token, range) => !!from && !!range && range.by !== "link" && !Levels.apart(from, token);

/** Is this the system the rules are for? */
export const systemOk = () => game.system?.id === SYSTEM_ID;

/** The token this user has selected, when it's theirs. */
export function selected(user = game.user) {
  const t = Dv.shooter();
  return t && has(t.actor, user, "OWNER") ? t : null;
}

/** Is the pointer over where a token is drawn? */
export function underPointer(token) {
  const p = Compat.mousePosition;
  if (!p) return false;
  const b = Compat.tokenBox(token);
  return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
}
