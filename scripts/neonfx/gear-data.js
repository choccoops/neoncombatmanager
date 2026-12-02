/**
 * Chrome, armor upgrades and vehicle upgrades with a rule of their own (2070 Item Compendium), by
 * name: what each one is, and the sums it asks for. Pure: items in ({ id, name, type, system:
 * { isInstalled, equipped, installedItems: { list } }, flags }), data out. What runs them is in
 * defence.js (what's done to the bearer), gear.js (what the bearer does) and timed.js (durations
 * and cooldowns).
 */
import { fittedCount } from "./enhancements.js";
import { variantOf, variantFlag } from "../arsenal/attachments-data.js";
import { countsAs } from "../util.js";

export const HOUR = 3600;
// A piece goes by what it counts as: a Corpochrome model by its base piece's name (a Dynalar PX-12 Coolant is a Newton Module).
const text = (i) => countsAs(i).trim();
const isChrome = (i) => i?.type === "cyberware" && i.system?.isInstalled !== false;

/** How many installed pieces of chrome carry a name. */
export const chromeCount = (items, re) => [...(items ?? [])].filter((i) => isChrome(i) && re.test(text(i))).length;
export const hasChrome = (items, re) => chromeCount(items, re) > 0;
/** The first installed piece of chrome of a name, or null. */
export const chromeNamed = (items, re) => [...(items ?? [])].find((i) => isChrome(i) && re.test(text(i))) ?? null;

/**
 * The upgrades fitted to armor and shields that are worn: [{ id, name, variant, item, host: { id, name, shield, body, head, item } }].
 * A variant is the choice made on an upgrade that covers several (a flag, or the one word its name keeps).
 */
export function wornUpgrades(items = [], words = ["insulated", "multilayered", "padded"]) {
  const list = [...(items ?? [])];
  const byId = new Map(list.map((i) => [i.id ?? i._id, i]));
  const out = [];
  for (const a of list) {
    if (a?.type !== "armor" || a.system?.equipped !== "equipped") continue;
    const host = { id: a.id ?? a._id, name: a.name, shield: !!a.system?.isShield, body: !a.system?.isShield && a.system?.isBodyLocation !== false, head: !a.system?.isShield && !!a.system?.isHeadLocation, item: a };
    for (const id of a.system?.installedItems?.list ?? []) {
      const u = byId.get(id);
      if (u?.type !== "itemUpgrade") continue;
      out.push({ id, name: u.name, variant: variantOf({ name: u.name, variant: variantFlag(u) }, words), item: u, host });
    }
  }
  return out;
}

/** Is an upgrade of a name fitted to worn armor (where: "shield" | "body" | "head" | null for any)? */
export const wearing = (items, re, where = null) => wornUpgrades(items).some((u) => re.test(text(u)) && (!where || u.host[where]));

/**
 * A Tower Style shield that's carried (in hand or slung, not left at home) and still whole: its name,
 * or null. Whoever carries one is 1 down on REF, DEX and MOVE.
 */
export function towerCarried(items = []) {
  const list = [...(items ?? [])];
  const byId = new Map(list.map((i) => [i.id ?? i._id, i]));
  for (const a of list) {
    if (a?.type !== "armor" || !a.system?.isShield || !["equipped", "carried"].includes(a.system?.equipped)) continue;
    if ((a.system?.installedItems?.list ?? []).some((id) => byId.get(id)?.type === "itemUpgrade" && /^tower style\b/i.test(text(byId.get(id))))) return a.name;
  }
  return null;
}

/* ---------------------------------------- */
/*  Combat Software                         */
/* ---------------------------------------- */

/** The enhancements a Combat Software chip can run, by the word the chip's choice is kept as. */
export const SOFTWARE = {
  tunnelling: "Data Tunnelling",
  launch: "Launch Capacity Override",
  limiter: "Limiter Removal",
  spatial: "Spatial Mapping",
  vulnerability: "Vulnerability Analytics"
};

/** A Combat Software chip that's installed (one runs at a time: the first), or null. */
export const softwareChip = (items) => chromeNamed(items, /^combat software\b/i);

/**
 * What the installed Combat Software runs: a key of SOFTWARE, from the chip's `variant` flag or the
 * one enhancement its name keeps ("Combat Software (Limiter Removal)"); null with no chip, or no choice.
 */
export function softwareOf(items = []) {
  const chip = softwareChip(items);
  if (!chip) return null;
  const v = variantOf({ name: chip.name, variant: variantFlag(chip) }, Object.keys(SOFTWARE));
  return v && SOFTWARE[v] ? v : null;
}

/* ---------------------------------------- */
/*  Critical Injuries                       */
/* ---------------------------------------- */

const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
const among = (list, name) => list.some((n) => same(n, name));

/** Chrome that keeps a Critical Injury off its bearer. refund: Bonus Damage given back; ask: only for the limb it's in. */
export const CRIT_GUARDS = [
  { id: "neuralLink", chrome: /^advanced neural link\b/i, injuries: ["Crushed Windpipe", "Whiplash"], refund: 5 },
  { id: "racerBracer", chrome: /racerbracer/i, injuries: ["Whiplash"] },
  { id: "reinforced", chrome: /^reinforced cyberlimb upgrade\b/i, injuries: ["Broken Arm", "Broken Leg"], ask: true }
];
/** Titanium Bones: once a day, one of these has no effect (its Bonus Damage stays). */
export const TITANIUM = ["Broken Arm", "Broken Leg", "Broken Ribs", "Dismembered Arm", "Dismembered Leg", "Spinal Injury"];
/** A Countershell takes 5 off the Bonus Damage of these as they land. */
export const COUNTERSHELL = ["Collapsed Lung", "Broken Ribs", "Foreign Object", "Foreign Object (H)", "Torn Muscle", "Concussion", "Whiplash", "Cracked Skull"];
export const COUNTERSHELL_REFUND = 5;
/** Critical Injuries to the head, for a Crumple Shell. */
export const HEAD_INJURIES = ["Lost Eye", "Brain Injury", "Damaged Eye", "Concussion", "Broken Jaw", "Foreign Object (H)", "Whiplash", "Cracked Skull", "Damaged Ear", "Crushed Windpipe", "Lost Ear"];

/**
 * What a character's chrome does about a Critical Injury that has just landed, pure:
 *   immune    { by, refund }: it doesn't land (and that much Bonus Damage comes back)
 *   ask       { by }: it doesn't land if it was the limb the chrome is in (someone has to say)
 *   refund    HP a Countershell gives back
 *   shrug     Titanium Bones can make it nothing, if today's use is still there
 *   crumple   a Crumple Shell can take its Bonus Damage, if this fight's use is still there
 * @param {object[]} items
 * @param {string} injury - the Critical Injury's name, as the system's item has it
 */
export function critPlan(items = [], injury = "") {
  const out = { immune: null, ask: null, refund: 0, shrug: false, crumple: false };
  const guards = CRIT_GUARDS.filter((g) => among(g.injuries, injury)).map((g) => ({ g, piece: chromeNamed(items, g.chrome) })).filter((x) => x.piece);
  const sure = guards.filter((x) => !x.g.ask).sort((a, b) => (b.g.refund || 0) - (a.g.refund || 0))[0];
  if (sure) {
    out.immune = { id: sure.g.id, by: sure.piece.name, refund: sure.g.refund || 0 };
    return out;
  }
  const limb = guards.find((x) => x.g.ask);
  if (limb) out.ask = { id: limb.g.id, by: limb.piece.name };
  if (among(COUNTERSHELL, injury) && hasChrome(items, /^countershell\b/i)) out.refund = COUNTERSHELL_REFUND;
  if (among(TITANIUM, injury) && hasChrome(items, /^titanium bones\b/i)) out.shrug = true;
  if (among(HEAD_INJURIES, injury) && fittedCount(items, /^crumple shell\b/i, /cyberskull/i) > 0) out.crumple = true;
  return out;
}

/* ---------------------------------------- */
/*  Hits from close by, and shields         */
/* ---------------------------------------- */

export const PROXI_RANGE = 6;

/**
 * What a ProxiShield takes off a hit, pure: { off, ablateOff, spend }.
 * One install: the first hit each Round from within 6 m is 1 less before armor; two: the first two.
 * With a Peripheral Inverse every such hit is 2 less. An Ablative Grid in the ProxiShield: the
 * first of them each Round ablates 1 less SP.
 * @param {object} hit - { distance: metres from the attacker (null: not known, nothing happens), used: such hits already cut this Round }
 */
export function proxiPlan(items = [], { distance = null, used = 0 } = {}) {
  const none = { off: 0, ablateOff: 0, spend: false };
  const n = Math.min(2, chromeCount(items, /^proxishield\b/i));
  if (!n || distance === null || distance === undefined || !Number.isFinite(Number(distance)) || Number(distance) > PROXI_RANGE) return none;
  const inverse = hasChrome(items, /^peripheral inverse\b/i);
  const first = !(Number(used) > 0);
  const grid = first && fittedCount(items, /^ablative grid\b/i, /proxishield/i) > 0 ? 1 : 0;
  if (inverse) return { off: 2, ablateOff: grid, spend: true };
  if (Number(used) >= n) return none;
  return { off: 1, ablateOff: grid, spend: true };
}

/** Ammo the system's damage card calls explosive. */
export const isExplosive = (ammoVariety) => ["grenade", "rocket"].includes(String(ammoVariety ?? ""));

/**
 * What comes off the first HP a shield loses each Round, from what's fitted to it: an Armored
 * Hide 1, Tower Style 2 (4 from an Explosive). Each fitted one counts.
 * @param {string[]} names - the upgrades on the shield
 */
export function shieldRelief(names = [], { explosive = false } = {}) {
  let off = 0;
  for (const n of names) {
    if (/^armored hide\b/i.test(String(n ?? ""))) off += 1;
    else if (/^tower style\b/i.test(String(n ?? ""))) off += explosive ? 4 : 2;
  }
  return off;
}

/* ---------------------------------------- */
/*  Weapons                                 */
/* ---------------------------------------- */

/** BODY as a weapon's BODY requirement counts it: Clutch Padding adds 1 an install (3 at most); with an Isometric Stabilizer, 3. */
export function weaponBody(items = [], body = 0) {
  const pads = Math.min(3, chromeCount(items, /^clutch padding\b/i));
  if (!pads) return Number(body) || 0;
  return (Number(body) || 0) + (hasChrome(items, /^isometric stabilizer\b/i) ? 3 : pads);
}

/**
 * A damage formula whose dice are rolled again while they show a 1: "4d6" -> "4d6rr1" (Foundry
 * rerolls the die until it isn't one). A formula that already drops or rerolls dice is left alone.
 */
export function rerollOnes(formula) {
  return String(formula ?? "").replace(/(\d+)d(\d+)(?![a-z0-9])/i, (m, n, d) => `${n}d${d}rr1`);
}

/** Do a character's Initiative bonuses come to 4 or more while speedware runs (what Mantis Blades ask for)? conditions: resolved, with rawChanges. */
export function speedBoost(conditions = []) {
  const running = conditions.filter((c) => c?.chrome?.kind === "sandevistan" || c?.id === "chromeKerenzikov");
  if (!running.length) return false;
  const bonus = conditions.reduce((sum, c) => sum + (c.rawChanges ?? []).filter((ch) => ch.key === "bonuses.initiative").reduce((s, ch) => s + (Number(ch.value) || 0), 0), 0);
  return bonus >= 4;
}

/* ---------------------------------------- */
/*  Dazzle                                  */
/* ---------------------------------------- */

export const DAZZLE_RANGE = 25;

/**
 * The light a character can throw in someone's eyes, pure: { dv, name } for the hardest to resist, or null.
 * A Flashbulb, DV15; a pair of Hello Cutie Sparkle-ize, DV15; four or more Laser Pointer Cyberfingers, DV13.
 */
export function dazzleOf(items = []) {
  const list = [...(items ?? [])];
  const named = (re) => list.find((i) => isChrome(i) && re.test(text(i)))?.name ?? "";
  const out = [];
  if (hasChrome(list, /^flashbulb(?! beacon)\b/i)) out.push({ dv: 15, name: named(/^flashbulb(?! beacon)\b/i) });
  if (chromeCount(list, /sparkle-?ize/i) >= 2) out.push({ dv: 15, name: named(/sparkle-?ize/i) });
  if (chromeCount(list, /^laser pointer cyberfinger\b/i) >= 4) out.push({ dv: 13, name: named(/^laser pointer cyberfinger\b/i) });
  return out.sort((a, b) => b.dv - a.dv)[0] ?? null;
}

/** Why a flash does nothing to someone: "antiDazzle", "optiShield" (while it's out), or null. */
export function dazzleBlock(items = [], conditionIds = []) {
  if (hasChrome(items, /anti-?dazzle/i)) return "antiDazzle";
  if ([...conditionIds].includes("chromeOptiShield")) return "optiShield";
  return null;
}

/* ---------------------------------------- */
/*  Durations and cooldowns                 */
/* ---------------------------------------- */

/**
 * Chrome whose "(active)" switch runs for a time and then cools down: rounds it runs (null: until
 * switched off), cooldown in seconds, and a piece of chrome or an enhancement that makes it run longer.
 */
export const TIMED = [
  { id: "adrenaline", match: /^adrenaline convertor\b/i, rounds: 2, cooldown: 1800, longer: { chrome: /^adreno-trigger\b/i, rounds: 4 } },
  { id: "reflexTuner", match: /^reflex tuner\b/i, rounds: null, cooldown: HOUR, longer: { chrome: /^revulsor\b/i, rounds: 2 } }
];

export const timedDef = (name) => TIMED.find((t) => t.match.test(text({ name }))) ?? null;

const targetOf = (i) => String(i?.flags?.["cpr-neon-combat-manager"]?.target ?? "").trim().toLowerCase();
const aims = (i, name) => !!targetOf(i) && targetOf(i) === String(name ?? "").trim().toLowerCase();

/** Does an Axolotl double this piece's running time (the piece chosen on it)? */
export const stretched = (items, name) => [...(items ?? [])].some((i) => isChrome(i) && /^axolotl\b/i.test(text(i)) && aims(i, name));

/**
 * How long a timed switch runs, in Rounds (null: until switched off): the table's, longer with what makes it so, doubled by an Axolotl set on it.
 * `as`: the piece it counts as, when that isn't its name (a Corpochrome model's base piece).
 */
export function runRounds(items = [], name = "", as = name) {
  const def = timedDef(as);
  if (!def) return null;
  const base = def.longer && hasChrome(items, def.longer.chrome) ? def.longer.rounds : def.rounds;
  if (!base) return null;
  return base * (stretched(items, name) ? 2 : 1);
}

/**
 * A cooldown as a character's chrome leaves it, in seconds: halved by each Newton Module set on
 * that piece (three at most), and by a Quantum Tuner (which needs a Newton Module, and doesn't
 * count for itself or the module); never under a Round.
 */
export function coolSeconds(items = [], name = "", base = 0, round = 3, as = name) {
  const secs = Math.max(0, Number(base) || 0);
  if (!secs) return 0;
  const list = [...(items ?? [])];
  const newtons = list.filter((i) => isChrome(i) && /^newton module\b/i.test(text(i)));
  let halves = Math.min(3, newtons.filter((i) => aims(i, name)).length);
  if (newtons.length && hasChrome(list, /^quantum tuner\b/i) && !/^(?:quantum tuner|newton module)\b/i.test(String(as ?? "").trim())) halves += 1;
  return Math.max(round, Math.ceil(secs / 2 ** halves));
}

/* ---------------------------------------- */
/*  Vehicles                                */
/* ---------------------------------------- */

/**
 * What a vehicle's upgrades add to its driver's Check, pure: { value, parts: [{ name, value }] }.
 *   Racing / Offroad Tires   +1 to Maneuvers on pavement / off-road (the one chosen), on wheels
 *   Rapid Thrusters          +1 to Maneuvers in flight
 *   Improved Tires/Thrusters either bonus is +2
 *   Stunt Frame              +2 to Maneuvers on a bike ridden with Athletics
 *   Trailer Hitch            -2 to every driving Check on land while towing
 * @param {object[]} upgrades - { name, variant? } mounted on the vehicle
 * @param {object} ctx - what: "maneuver" | "position"; kind: "land" | "air" | "sea" | "bike";
 *   surface: "pavement" | "offroad"; towing
 */
export function rideMods(upgrades = [], { what = "maneuver", kind = "land", surface = "pavement", towing = false } = {}) {
  const list = [...(upgrades ?? [])].map((u) => (typeof u === "string" ? { name: u } : u));
  const find = (re) => list.find((u) => re.test(text(u)));
  const parts = [];
  const better = find(/^improved tires/i) ? 2 : 1;
  if (what === "maneuver") {
    const tires = find(/^racing\/?offroad tires|^(?:racing|offroad) tires/i);
    const grounded = kind === "land" || kind === "bike";
    if (tires && grounded) {
      const chosen = variantOf(tires, ["racing", "offroad"]);
      if (chosen && chosen === (surface === "offroad" ? "offroad" : "racing")) parts.push({ name: tires.name, value: better });
    }
    const thrusters = find(/^rapid thrusters\b/i);
    if (thrusters && kind === "air") parts.push({ name: thrusters.name, value: better });
    const frame = find(/^stunt frame\b/i);
    if (frame && kind === "bike") parts.push({ name: frame.name, value: 2 });
  }
  const hitch = find(/^trailer hitch\b/i);
  if (hitch && towing && kind === "land") parts.push({ name: hitch.name, value: -2 });
  return { value: parts.reduce((sum, p) => sum + p.value, 0), parts };
}

/** What the wheel gets from a vehicle's upgrades: { hitch, av4, camo, barbed }. */
export function wheelKit(names = []) {
  const has = (re) => names.some((n) => re.test(String(n ?? "")));
  return { hitch: has(/^trailer hitch\b/i), av4: has(/^av-?4 engine/i), camo: has(/^optical camo chassis\b/i), barbed: has(/^barbed wire trim\b/i) && has(/^combat plow/i) };
}

/* ---------------------------------------- */
/*  What's worth a word as a fight starts   */
/* ---------------------------------------- */

/** Rules the table runs, said once to whoever carries the gear as a fight begins: language keys under Gear.Remind. */
export function fightReminders(items = []) {
  const out = [];
  if (hasChrome(items, /^adreno-trigger\b/i) && hasChrome(items, /^adrenaline convertor\b/i)) out.push("adrenoTrigger");
  if (fittedCount(items, /^haptic lock\b/i, /subdermal grip/i)) out.push("hapticLock");
  if (fittedCount(items, /^prehensile servo\b/i, /combat tail/i)) out.push("prehensileServo");
  if (fittedCount(items, /^hardened bus\b/i, /./)) out.push("hardenedBus");
  if (fittedCount(items, /^knee mounting\b/i, /popup melee weapon/i)) out.push("kneeMounting");
  if (fittedCount(items, /^bionic joints\b/i, /linear frame/i)) out.push("bionicJoints");
  else if (fittedCount(items, /^siege actuators\b/i, /linear frame/i)) out.push("siegeActuators");
  if (wearing(items, /^mag boots\b/i)) out.push("magBoots");
  return out;
}
