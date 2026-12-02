/** Attachments that ask for a choice, a distance or a moment: switches, bands, Initiative in hand, retries, and the enhancements with a rule of their own. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, settle, asGM, missingKeys, chat, dice } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const SYS = "cyberpunk-red-core";
const Settings = await registerSettings();
game.socket.emit = () => {};
globalThis.canvas ??= { ready: true, scene: { id: "sc1" }, dimensions: { size: 100, distance: 2 }, grid: { size: 100 }, tokens: { placeables: [], controlled: [], get: () => null }, walls: { placeables: [] } };

const { ATTACHMENTS, attachmentDef, attachmentRules, mergeSpecials, gateHolds, bandMod, switchLive, liveSwitches, reliefOf, lowDieBonus, heavyFormula } = await import("../scripts/arsenal/attachments-data.js");
const { Attachments, isArm } = await import("../scripts/arsenal/attachments.js");
const { parseSpecials } = await import("../scripts/arsenal/specials.js");
const { Rebuilds, attackMods, traitsOf } = await import("../scripts/arsenal/rebuilds.js");
const { Arsenal, retryFormula, smartRetry } = await import("../scripts/arsenal/arsenal.js");
const { Equipped, EDGE, edgeOf } = await import("../scripts/arsenal/equipped.js");
const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { coverFor } = await import("../scripts/cover/data.js");
const { fallPlan } = await import("../scripts/senses/climb-data.js");
const { Enhancements, fittedCount, fittedTo, softLanding, DEFENZIKOV, PAINDUCER } = await import("../scripts/neonfx/enhancements.js");
const { OS, RAGE_CRASH, RAGE_COOLDOWN } = await import("../scripts/neonfx/os.js");
const { NeonRuler } = await import("../scripts/ruler/ruler.js");
const { catalog } = await import("../scripts/hud/catalog.js");
const { Run } = await import("../scripts/hud/run.js");
Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Registry.refresh();
// The retry and the Equalizer post their die as a roll message.
Roll.prototype.toMessage ??= async function (data = {}) {
  return ChatMessage.create({ ...data, rolls: [this] });
};

class CPRAttackRoll {
  constructor(mods = []) {
    this.mods = [...mods];
    this.rollCardExtraArgs = {};
    this.resultTotal = 14;
  }
  addMod(list) {
    this.mods.push(...list);
  }
}
class CPRAimedAttackRoll extends CPRAttackRoll {}
class CPRAutofireRoll extends CPRAttackRoll {}
class CPRDamageRoll {
  constructor(formula, extra = {}) {
    this.formula = formula;
    this.mods = [];
    this.rollCardExtraArgs = { ablationValue: 1 };
    this.bonusDamage = 5;
    Object.assign(this, extra);
  }
}

const desc = (rule) => ({ value: `<p>${rule}</p><p><strong>Class:</strong> x</p>` });
const weapon = (id, name, system = {}, fitted = []) => ({ _id: id, name, type: "weapon", system: { isRanged: true, equipped: "equipped", handsReq: 1, quality: "standard", fireModes: { autoFire: 0 }, installedItems: { list: fitted }, ...system } });
const upgrade = (id, name, extra = {}) => ({ _id: id, name, type: "itemUpgrade", system: { type: "weapon", modifiers: {}, installedItems: { list: extra.holds ?? [] }, ...(extra.system ?? {}) }, flags: extra.flags ?? {} });
const chrome = (id, name, fitted = [], system = {}) => ({ _id: id, name, type: "cyberware", system: { isInstalled: true, installedItems: { list: fitted }, ...system } });
function crew(name, items, data = {}) {
  const actor = makeActor({ name, ...data }, items);
  for (const i of actor.items) i.actor = actor;
  actor.isOwner = true;
  return actor;
}
/** A gun with these attachments on it, in the hands of someone standing at the origin. */
function armed(names, system = {}, more = []) {
  const actor = crew("Shooter", [weapon("w1", system.name ?? "Rifle", system, names.map((_, i) => `u${i}`)), ...names.map((n, i) => upgrade(`u${i}`, n)), ...more]);
  actor.getActiveTokens = () => [{ id: "t0", actor, center: { x: 0, y: 0 } }];
  return { actor, gun: actor.items.get("w1") };
}
/** Someone to shoot at, `metres` away (a square is 2 m). */
const targetAt = (metres, actor = makeActor({ name: "Target" })) => {
  game.user.targets = new Set([{ id: "tt", name: "Target", actor, center: { x: metres * 50, y: 0 } }]);
  return actor;
};
const modOf = (roll, id) => roll.mods.find((m) => m.id === `${M}-${id}`)?.value ?? 0;
const attack = (gun, Roll = CPRAttackRoll, mods = []) => {
  const roll = new Roll(mods);
  Arsenal.preDialog(gun, roll);
  return roll;
};
const text = (key, name) => `${name}|${key}`;
const fold = (base, names, ctx = {}) => {
  const ups = names.map((n) => (typeof n === "string" ? { name: n } : n));
  const { rules, twoHandSwitch } = attachmentRules(ups, { base, ...ctx });
  return mergeSpecials(base, rules, text, { twoHandSwitch });
};

beforeEach(async () => {
  asGM(true);
  game.user.targets = new Set();
  game.combat = null;
  chat.length = 0;
  for (const [k, v] of Object.entries({ arsenalRebuilds: true, arsenalRebuildConditions: true, chromeCards: true })) await Settings.set(k, v);
});

test("the table knows this batch by the pack's names, and every word it shows is in the language file", () => {
  const pack = ["Airburst Link", "Airstrike", "Bipod", "Cocking Lever", "Folding Structure", "Recoil Padding", "Pax", "Heavy Barrel", "Javelin", "Short Scope", "Glow Sights", "Long Scope", "Jue Long Scope",
    "Sniping Scope", "Kanetsugu Short Scope", "Saika Long Scope", "Chainsaw Grip", "Steadied Scope", "Sawn Off", "Rapid Fire", "Race Build", "Reflex Sight", "Low Latency", "Panorama", "Gambiteer",
    "Spinetickler", "Wallpuncher", "Angled Foregrip", "Rubber Grip", "Equalizer", "Precision Stock", "Breaching Muzzle"];
  for (const n of pack) assert.ok(attachmentDef(n), n);
  assert.equal(new Set(pack.map((n) => attachmentDef(n).id)).size, pack.length - 1, "each its own entry (a Jue is a Long Scope)");
  assert.equal(attachmentDef("Kanetsugu Short Scope").id, "kanetsugu");
  assert.equal(attachmentDef("Foregrip").id, "foregrip", "the plain one is still its own");
  for (const n of ["Gaki Sniping Scope", "Rangefinder Scope", "Paxton Grip", "Heavy Barrel Shroud Kit X1"].slice(0, 3)) assert.equal(attachmentDef(n), null, n);
  for (const d of ATTACHMENTS) for (const r of d.rules) {
    if (r.set.switch) assert.notEqual(game.i18n.localize(`NEONCOMBAT.Arsenal.Switch.${r.set.switch.id}`), `NEONCOMBAT.Arsenal.Switch.${r.set.switch.id}`, r.set.switch.id);
    if (r.set.switch?.card) assert.notEqual(game.i18n.localize(`NEONCOMBAT.Arsenal.SwitchCard.${r.set.switch.id}.Body`), `NEONCOMBAT.Arsenal.SwitchCard.${r.set.switch.id}.Body`);
    for (const x of r.set.remind ?? []) assert.notEqual(game.i18n.localize(`NEONCOMBAT.Arsenal.Attachment.${x.key}`), `NEONCOMBAT.Arsenal.Attachment.${x.key}`, x.key);
  }
  for (const k of ["Note.switches", "Note.lowDie", "Note.smartGivenUp", "Note.moreDice", "Note.heavyBarrel", "Note.capAdd", "Note.ammoAs", "Note.halfSP", "Note.springJoints", "Note.critSwap", "Mod.linkGivenUp",
    "AmmoAs.rubber", "Equalizer.Button", "Equalizer.Flavor", "RetryAp", "SwitchNeeds.firedLast", "Rangefinder"]) assert.notEqual(game.i18n.localize(`NEONCOMBAT.Arsenal.${k}`), `NEONCOMBAT.Arsenal.${k}`, k);
  for (const k of ["Cover.BreachButton", "Chrome.Card.RageCrash", "Climb.Fall.Soft"]) assert.notEqual(game.i18n.localize(`NEONCOMBAT.${k}`), `NEONCOMBAT.${k}`, k);
  for (const id of [EDGE, DEFENZIKOV, PAINDUCER, RAGE_CRASH]) assert.ok(Registry.get(id)?.name && !Registry.get(id).name.startsWith("NEONCOMBAT."), id);
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("bands: by distance, fire mode and grip; one of a group counts; a Held Action and a Steadied Scope change them", () => {
  const short = { max: 12, modes: ["single"], hands: 2, group: "short", value: 1, scope: true, name: "Short Scope" };
  const glow = { max: 12, modes: ["single"], hands: 2, group: "short", value: 1, name: "Glow Sights" };
  const long = { min: 13, max: 50, modes: ["single"], hands: 2, group: "long", value: 1, held: 2, scope: true, name: "Saika" };
  const shot = { distance: 10, mode: "single", gripped: true };
  assert.equal(bandMod([short], shot).value, 1);
  assert.deepEqual(bandMod([short, glow], shot), { value: 1, parts: [{ name: "Short Scope", value: 1 }] }, "two short sights don't add");
  assert.equal(bandMod([short, long], shot).value, 1, "the long one is out of its band");
  assert.equal(bandMod([short], { ...shot, distance: 12.4 }).value, 1, "to the metre");
  assert.equal(bandMod([short], { ...shot, distance: 13 }).value, 0);
  assert.equal(bandMod([short], { ...shot, gripped: false }).value, 0, "one hand");
  assert.equal(bandMod([short], { ...shot, mode: "aimed" }).value, 0);
  assert.equal(bandMod([short], { ...shot, distance: null }).value, 0, "no target, no band");
  assert.equal(bandMod([short], { ...shot, mode: "autofire" }).value, 0);
  assert.equal(bandMod([short, glow], { ...shot, mode: "autofire", extraModes: ["autofire"] }).value, 1, "a Steadied Scope: the scope's, not the sights'");
  assert.equal(bandMod([long], { ...shot, distance: 30 }).value, 1);
  assert.equal(bandMod([long], { ...shot, distance: 30, held: true }).value, 2, "+2 in all on a Held Action");
  // Chainsaw Grip: Autofire, or shells in any mode, once.
  const saw = [{ max: 12, modes: ["autofire"], group: "chainsaw", value: 1 }, { max: 12, ammoVariety: "shotgunShell", group: "chainsaw", value: 1 }];
  assert.equal(bandMod(saw, { distance: 8, mode: "autofire", ammoVariety: "shotgunShell" }).value, 1);
  assert.equal(bandMod(saw, { distance: 8, mode: "single", ammoVariety: "shotgunShell" }).value, 1);
  assert.equal(bandMod(saw, { distance: 8, mode: "single", ammoVariety: "shotgunSlug" }).value, 0);
  // A Sawn Off's second −2 past 50 m, beside a far sight's +1.
  const far = { min: 51, modes: ["single", "aimed"], group: "far", value: 1 };
  assert.equal(bandMod([{ min: 51, group: "sawnOff", value: -2 }, far, { ...far }], { distance: 60, mode: "aimed" }).value, -1);
  assert.equal(bandMod([{ min: 51, group: "sawnOff", value: -2 }], { distance: 50, mode: "single" }).value, 0);
});

test("switches, relief and the small sums", () => {
  assert.ok(switchLive(true, {}) && !switchLive(false, {}) && !switchLive(undefined, {}));
  const flipped = { combat: "c1", round: 2 };
  assert.ok(switchLive(flipped, { combat: "c1", round: 2, turn: 3, myTurn: 1 }), "the Round it was flipped in");
  assert.ok(switchLive(flipped, { combat: "c1", round: 3, turn: 0, myTurn: 1 }), "next Round, before their Turn");
  assert.ok(!switchLive(flipped, { combat: "c1", round: 3, turn: 1, myTurn: 1 }), "their Turn again: gone");
  assert.ok(!switchLive(flipped, { combat: "c2", round: 2, turn: 0, myTurn: 1 }) && !switchLive(flipped, { combat: null, round: 0 }));
  assert.deepEqual(liveSwitches({ sw: { a: true, b: false }, swFired: { c: true, d: false } }), ["a"]);
  assert.deepEqual(liveSwitches({ sw: { a: true, b: false }, swFired: { c: true, d: false } }, {}, { damage: true }), ["a", "c"]);
  assert.ok(gateHolds({ sw: "deployed" }, { sw: ["deployed"] }) && !gateHolds({ sw: "deployed" }, { sw: [] }) && !gateHolds({ sw: "deployed" }, {}));
  assert.ok(gateHolds({ mode: ["single", "aimed"] }, { mode: "aimed" }) && !gateHolds({ mode: "single" }, { mode: "autofire" }) && !gateHolds({ mode: "single" }, {}));
  // Relief: never more than the penalties it answers to.
  const mods = [{ value: -2, k: "armor" }, { value: -2, k: "wound" }, { value: -4, k: "other" }, { value: 3, k: "other" }];
  const kindOf = (m) => m.k;
  const angled = { value: 1, aimed: 2, of: ["armor", "wound", "injury"] };
  const rubber = { value: 1, of: "all", within: 50 };
  assert.equal(reliefOf(mods, [angled], { kindOf }), 1);
  assert.equal(reliefOf(mods, [angled], { kindOf, aimed: true }), 2);
  assert.equal(reliefOf([{ value: -1, k: "armor" }, { value: -8, k: "other" }], [angled], { kindOf, aimed: true }), 1, "only 1 of that kind to give back");
  assert.equal(reliefOf([{ value: -4, k: "other" }], [angled], { kindOf }), 0);
  assert.equal(reliefOf(mods, [rubber], { kindOf, distance: 40 }), 1);
  assert.equal(reliefOf(mods, [rubber], { kindOf, distance: 51 }), 0);
  assert.equal(reliefOf(mods, [rubber], { kindOf }), 0, "no target: it can't say");
  assert.equal(reliefOf([{ value: 2 }], [rubber], { distance: 5 }), 0, "nothing to give back");
  assert.equal(reliefOf([{ value: -1, k: "wound" }], [angled, rubber], { kindOf, distance: 5 }), 1, "two grips, one point of penalty");
  assert.deepEqual([1, 2, 3, 10].map(lowDieBonus), [2, 1, 0, 0]);
  assert.equal(heavyFormula("2d6"), "1d6 + 1d10");
  assert.equal(heavyFormula("3d6dl1"), "2d6dl1 + 1d10");
  assert.equal(heavyFormula("1d6"), "1d10");
  assert.equal(heavyFormula("4d6 + 2"), "4d6 + 2", "not a plain pool: left alone");
  // Improved Smart retries, by the weapon.
  assert.equal(retryFormula(-2, 1), "14 + 1d10 - 2 + 1");
  assert.equal(retryFormula(0, 0, 10), "10 + 1d10");
  assert.ok(smartRetry(10, 15) && !smartRetry(9, 15) && smartRetry(9, 15, 7) && smartRetry(8, 15, 7) && !smartRetry(7, 15, 7) && !smartRetry(16, 15, 7));
  // BODY asked for, wherever the card asks.
  const heavy = parseSpecials("BODY 8+ or a cyberarm. Without BODY 8+ or a cyberarm, firing gives you Torn Muscle. Without BODY 10+ or paired cyberarms, −1 DEX and MOVE while held.");
  const sawn = fold(heavy, ["Sawn Off", "Rapid Fire", "K.O."]);
  assert.equal(sawn.bodyReq.body, 15);
  assert.equal(sawn.recoil.body, 15);
  assert.equal(sawn.heldPenalty.body, 17);
  assert.equal(sawn.attackMod, -4, "−2 each");
  assert.equal(heavy.bodyReq.body, 8, "the card's own is untouched");
  // A grip that needs both hands brings the Two hands switch to a one-handed gun, and keeps it there.
  assert.equal(fold(null, ["Short Scope"], { hands: 1 }).twoHandSwitch, true);
  assert.equal(fold(null, ["Short Scope"], { hands: 1, twoHands: true }).twoHandSwitch, true);
  assert.equal(fold(null, ["Short Scope"], { hands: 2 }).twoHandSwitch, undefined);
  assert.equal(fold(null, ["Buffer Stock"], { hands: 1, twoHands: true }).twoHandSwitch, true, "still there to let go of");
  assert.equal(fold(null, ["Kanetsugu Short Scope", "Saika Long Scope"], { hands: 2 }).switches.length, 1, "one Held Action switch between them");
});

test("a Bipod: its switch on the HUD, +1 while deployed, mounted, and nowhere to go", async () => {
  const { actor, gun } = armed(["Bipod"], { description: desc("BODY 11+ unless mounted.") });
  const key = "sw:w1:deployed";
  assert.ok(catalog(actor).weapons[0].buttons.some((b) => b.key === key && !b.on));
  assert.equal(modOf(attack(gun), "special"), 0);
  await Arsenal.preRoll(gun, new CPRAttackRoll([]));
  assert.deepEqual(Arsenal.pending.tag.bodyShort, { need: 11, have: 6 });
  assert.equal(Attachments.pinned(actor), false);
  const heard = [];
  const hook = Hooks.on(`${M}.weaponSwitch`, (a, i, id, on) => heard.push([i.id, id, on]));
  assert.equal(await Run.action(actor, key), true);
  assert.deepEqual(heard, [["w1", "deployed", true]], "others can follow a switch");
  assert.ok(catalog(actor).weapons[0].buttons.some((b) => b.key === key && b.on));
  assert.equal(modOf(attack(gun), "special"), 1);
  await Arsenal.preRoll(gun, new CPRAttackRoll([]));
  assert.equal(Arsenal.pending.tag.bodyShort, undefined, "mounted");
  assert.deepEqual(Arsenal.pending.tag.switches, ["deployed"]);
  assert.equal(Attachments.pinned(actor), true);
  assert.equal(NeonRuler.reachFor({ actor }).why, "noMove");
  // Shot at: no dodge offered, whatever their REF.
  actor.system.stats.ref.value = 9;
  const other = armed([], { dvTable: "" });
  game.user.targets = new Set([{ id: "tb", name: "Shooter", actor, center: { x: 400, y: 0 } }]);
  await Arsenal.preRoll(other.gun, new CPRAttackRoll([]));
  assert.equal(Arsenal.pending.tag.hits[0].dodge, false);
  game.user.targets = new Set();
  // It stays until folded; stowing the gun frees its holder too.
  assert.equal(await Run.action(actor, key), false);
  assert.equal(Attachments.pinned(actor), false);
  assert.equal(modOf(attack(gun), "special"), 0);
  assert.equal(await Run.action(actor, "sw:w1:nope"), null, "not a switch this weapon has");
  Hooks.off(`${M}.weaponSwitch`, hook);
});

test("one-shot switches go off with the roll: a cocked lever, an Airstrike, an Airburst, Pax, a thrown Javelin", async () => {
  // Cocking Lever: +1d6 and 1 more SP on the next shot's damage, once.
  const { actor, gun } = armed(["Cocking Lever"], { weaponType: "bow", damage: "4d6" });
  const plain = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(gun, plain);
  assert.equal(plain.formula, "4d6");
  await Arsenal.toggle(actor, gun, "switch", { id: "cocked" });
  await Arsenal.preRoll(gun, new CPRAttackRoll([]));
  assert.deepEqual(Arsenal.pending.tag.switches, ["cocked"]);
  assert.ok(!catalog(actor).weapons[0].buttons.find((b) => b.key === "sw:w1:cocked").on, "off again once the shot is away");
  const loaded = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(gun, loaded);
  assert.equal(loaded.formula, "5d6");
  assert.equal(loaded.rollCardExtraArgs.ablationValue, 2);
  assert.equal(Arsenal.pending.tag.moreDice, 1);
  const next = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(gun, next);
  assert.equal(next.formula, "4d6", "spent");
  // A miss: the cocked shot is gone with the attack, and the next attack's damage doesn't get it.
  await Arsenal.toggle(actor, gun, "switch", { id: "cocked" });
  await Arsenal.preRoll(gun, new CPRAttackRoll([]));
  await Arsenal.preRoll(gun, new CPRAttackRoll([]));
  const later = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(gun, later);
  assert.equal(later.formula, "4d6");
  // Damage rolled straight from the HUD with the switch on: it counts, and goes.
  await Arsenal.toggle(actor, gun, "switch", { id: "cocked" });
  const direct = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(gun, direct);
  assert.equal(direct.formula, "5d6");
  assert.equal(liveSwitches(Rebuilds.state(actor, gun)).length, 0);

  // Airstrike, on a blade: +1d6, and a Critical Injury brings the Prone check up.
  const blade = crew("Jumper", [weapon("w1", "Katana", { isRanged: false, weaponType: "heavyMelee", damage: "3d6" }, ["u1", "u2"]), upgrade("u1", "Airstrike"), upgrade("u2", "Javelin")]);
  const sword = blade.items.get("w1");
  assert.deepEqual(catalog(blade).weapons[0].buttons.filter((b) => b.key.startsWith("sw:")).map((b) => b.key), ["sw:w1:airstrike", "sw:w1:thrown"]);
  await Arsenal.toggle(blade, sword, "switch", { id: "airstrike" });
  await Arsenal.preRoll(sword, new CPRAttackRoll([]));
  const leap = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(sword, leap);
  assert.equal(leap.formula, "4d6");
  assert.deepEqual(Arsenal.pending.tag.effect, { id: "prone", dv: 13, skill: "Athletics", crit: true });
  assert.ok(Arsenal.pending.tag.critFitted[0].startsWith("Airstrike:"));
  // Thrown: half the SP, once.
  await Arsenal.toggle(blade, sword, "switch", { id: "thrown" });
  await Arsenal.preRoll(sword, new CPRAttackRoll([]));
  assert.ok(Arsenal.pending.tag.fitted[0].startsWith("Javelin:"));
  const thrown = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(sword, thrown);
  assert.equal(thrown.rollCardExtraArgs.ignoreArmorPercent, 50);
  assert.equal(thrown.formula, "3d6", "the Airstrike was spent on the last one");
  const held = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(sword, held);
  assert.equal(held.rollCardExtraArgs.ignoreArmorPercent ?? 0, 0);

  // Airburst Link: −4 on an explosive shot; its Critical Injuries go to the Head table. Not offered on a rifle.
  assert.equal(armed(["Airburst Link"], { weaponType: "assaultRifle" }).actor && Attachments.specials(armed(["Airburst Link"], { weaponType: "assaultRifle" }).gun)?.switches, undefined);
  const boom = armed(["Airburst Link"], { weaponType: "grenadeLauncher", damage: "6d6" });
  boom.actor.getActiveTokens = () => []; // nobody on the map: no blast to place
  await Arsenal.toggle(boom.actor, boom.gun, "switch", { id: "airburst" });
  assert.equal(modOf(attack(boom.gun), "special"), -4);
  await Arsenal.preRoll(boom.gun, new CPRAttackRoll([]));
  assert.equal(modOf(attack(boom.gun), "special"), 0, "that shot only");
  await Arsenal.preRoll(boom.gun, new CPRDamageRoll("6d6"));
  assert.ok(Arsenal.pending.tag.critFitted[0].startsWith("Airburst Link:"));

  // Pax: the card goes by Rubber, and says the battery is spent.
  const pax = armed(["Pax"], { weaponType: "heavyPistol", damage: "3d6" });
  await Arsenal.toggle(pax.actor, pax.gun, "switch", { id: "pax" });
  await Arsenal.preRoll(pax.gun, new CPRAttackRoll([]));
  const soft = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(pax.gun, soft);
  assert.equal(soft.rollCardExtraArgs.ammoType, "rubber");
  assert.equal(Arsenal.pending.tag.ammoAs, "rubber");
  assert.ok(Arsenal.pending.tag.fitted[0].startsWith("Pax:"));
  const hard = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(pax.gun, hard);
  assert.equal(hard.rollCardExtraArgs.ammoType, undefined);
});

test("switches that stay: a folded stock, a Heavy Barrel on Autofire, Recoil Padding until the next Turn", async () => {
  const fold2 = armed(["Folding Structure"], { weaponType: "assaultRifle" });
  await Arsenal.toggle(fold2.actor, fold2.gun, "switch", { id: "folded" });
  assert.equal(modOf(attack(fold2.gun), "special"), -2);
  await Arsenal.preRoll(fold2.gun, new CPRAttackRoll([]));
  assert.equal(modOf(attack(fold2.gun), "special"), -2, "until it's unfolded");
  assert.equal(Rebuilds.state(fold2.actor, fold2.gun).sw.folded, true, "where Neon Hub can read it");

  // Heavy Barrel: Autofire only. −2, and one d6 of the damage a d10 on its own.
  const { actor, gun } = armed(["Heavy Barrel"], { weaponType: "assaultRifle", fireModes: { autoFire: 4 }, magazine: { value: 25, max: 25 } });
  await Arsenal.toggle(actor, gun, "switch", { id: "heavy" });
  assert.equal(modOf(attack(gun), "special"), 0, "a Single Shot: nothing");
  assert.equal(modOf(attack(gun, CPRAutofireRoll), "special"), -2);
  actor.flags[SYS] = { "firetype-w1": "autofire" };
  await Arsenal.preRoll(gun, new CPRAutofireRoll([]));
  assert.ok(Arsenal.pending.tag.fitted[0].startsWith("Heavy Barrel:"), "double the rounds, said");
  const burst = new CPRDamageRoll("2d6", { isAutofire: true });
  await Arsenal.preRoll(gun, burst);
  assert.equal(burst.formula, "1d6 + 1d10");
  assert.equal(Arsenal.pending.tag.heavyBarrel, "1d6 + 1d10");
  actor.flags[SYS] = {};
  const single = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(gun, single);
  assert.equal(single.formula, "5d6");

  // Recoil Padding: only the Round after firing; +1 until their next Turn; a card says what it cost.
  const pad = armed(["Recoil Padding"], { weaponType: "sniperRifle" });
  const other = makeActor({ name: "Other" });
  const combat = makeCombat([other, pad.actor], { round: 1, turn: 1 });
  game.combat = combat;
  assert.equal(await Arsenal.toggle(pad.actor, pad.gun, "switch", { id: "padded" }), null, "it hasn't fired yet");
  await Arsenal.preRoll(pad.gun, new CPRAttackRoll([]));
  combat.round = 2;
  assert.equal(await Arsenal.toggle(pad.actor, pad.gun, "switch", { id: "padded" }), true);
  assert.ok(chat.at(-1).content.includes("braces"), "the Move Action it cost, in chat");
  assert.equal(modOf(attack(pad.gun), "special"), 1);
  combat.round = 3;
  combat.turn = 0;
  assert.equal(modOf(attack(pad.gun), "special"), 1, "still, until their Turn");
  combat.turn = 1;
  assert.equal(modOf(attack(pad.gun), "special"), 0, "their next Turn: over");
  game.combat = null;
});

test("on the roll: a sight's band by the distance to the target, the shooter's TeleOptics, a Sawn Off, a Held Action", async () => {
  const { actor, gun } = armed(["Short Scope", "Glow Sights"], { weaponType: "heavyPistol" });
  targetAt(10);
  assert.equal(modOf(attack(gun), "band"), 0, "one hand");
  assert.ok(catalog(actor).weapons[0].buttons.some((b) => b.key === "2h:w1"), "the Two hands switch is offered");
  await Arsenal.toggle(actor, gun, "twoHands");
  const near = attack(gun);
  assert.equal(modOf(near, "band"), 1, "once, not twice");
  assert.equal(near.mods.find((m) => m.id === `${M}-band`).source, "Short Scope");
  assert.equal(modOf(attack(gun, CPRAimedAttackRoll), "band"), 0);
  targetAt(20);
  assert.equal(modOf(attack(gun), "band"), 0);
  game.user.targets = new Set();
  assert.equal(modOf(attack(gun), "band"), 0, "nobody targeted");

  // A Kanetsugu: +1 as a Short Scope, +2 in all on a Held Action shot, then back.
  const kan = armed(["Kanetsugu Short Scope", "Steadied Scope"], { weaponType: "assaultRifle", handsReq: 2, fireModes: { autoFire: 4 } });
  targetAt(8);
  assert.equal(modOf(attack(kan.gun), "band"), 1);
  assert.equal(modOf(attack(kan.gun, CPRAutofireRoll), "band"), 1, "steadied: on Autofire too");
  await Arsenal.toggle(kan.actor, kan.gun, "switch", { id: "held" });
  const heldShot = attack(kan.gun);
  assert.equal(modOf(heldShot, "band"), 2);
  await Arsenal.preRoll(kan.gun, heldShot);
  assert.equal(Arsenal.pending.tag.band, 2);
  assert.equal(modOf(attack(kan.gun), "band"), 1, "that shot only");

  // A Sawn Off: −2 always (the weapon's own line), −2 more past 50 m; a Chainsaw Grip up close on Autofire.
  const sawn = armed(["Sawn Off", "Chainsaw Grip"], { weaponType: "shotgun", handsReq: 2, fireModes: { autoFire: 3 } });
  targetAt(10);
  const close = attack(sawn.gun);
  assert.deepEqual([modOf(close, "special"), modOf(close, "band")], [-2, 0]);
  assert.equal(modOf(attack(sawn.gun, CPRAutofireRoll), "band"), 1);
  assert.ok(!catalog(sawn.actor).weapons[0].buttons.some((b) => b.key === "aim:w1"), "no Aimed Shots with the grip");
  targetAt(60);
  const out = attack(sawn.gun);
  assert.deepEqual([modOf(out, "special"), modOf(out, "band")], [-2, -2]);

  // TeleOptics: +1 to Single and Aimed Shots from 51 m; from 26 m with a Rangefinder in them; one with a Sniping Scope.
  const eyes = armed(["Sniping Scope"], { weaponType: "sniperRifle", handsReq: 2 }, [chrome("c1", "TeleOptics", ["e1"]), upgrade("e1", "Rangefinder")]);
  assert.deepEqual(Attachments.actorBands(eyes.actor).map((b) => [b.min, b.group]), [[26, "far"]]);
  targetAt(60);
  assert.equal(modOf(attack(eyes.gun), "band"), 1, "the scope and the eyes: one");
  assert.equal(modOf(attack(eyes.gun, CPRAimedAttackRoll), "band"), 1);
  targetAt(30);
  assert.equal(modOf(attack(eyes.gun), "band"), 1, "the Rangefinder's reach");
  eyes.actor.items.get("c1").system.installedItems.list = [];
  assert.equal(modOf(attack(eyes.gun), "band"), 0, "without it, from 51 m");
  assert.equal(Attachments.actorBands(eyes.actor)[0].min, 51);
  eyes.actor.items.get("c1").system.isInstalled = false;
  assert.deepEqual(Attachments.actorBands(eyes.actor), []);
  const scopeOnGun = armed(["Rangefinder Scope"], { weaponType: "sniperRifle" }, [chrome("c1", "TeleOptics", ["u0"])]);
  assert.equal(Attachments.actorBands(scopeOnGun.actor)[0].min, 51, "a Rangefinder Scope is the gun's, not the eyes'");
  const blade = crew("Blade", [weapon("w1", "Knife", { isRanged: false, weaponType: "lightMelee" }), chrome("c1", "TeleOptics")]);
  blade.getActiveTokens = () => [{ id: "t0", actor: blade, center: { x: 0, y: 0 } }];
  assert.equal(modOf(attack(blade.items.get("w1")), "band"), 0, "not for a knife");
});

test("Initiative while in hand: a Race Build, a Reflex Sight, Low Latency; the best weapon counts and stowing it ends it", async () => {
  assert.equal(edgeOf([2, undefined, 3, 1]), 3);
  assert.equal(edgeOf([]), 0);
  const actor = crew("Quick", [
    weapon("w1", "Lexington", { weaponType: "heavyPistol" }, ["u1", "u2"]), upgrade("u1", "Race Build"), upgrade("u2", "Reflex Sight"),
    weapon("w2", "Unity", { weaponType: "heavyPistol" }, ["u3"]), upgrade("u3", "Reflex Sight")
  ]);
  const init = () => Conditions.effects(actor, EDGE).map((e) => Number(e.changes.find((c) => c.key === "bonuses.initiative")?.value));
  await Equipped.sync(actor);
  assert.deepEqual(init(), [3], "+2 and +1 on the one gun; the other's +1 doesn't add");
  await Equipped.sync(actor);
  assert.equal(Conditions.effects(actor, EDGE).length, 1, "left alone when nothing changed");
  actor.items.get("w1").system.equipped = "carried";
  await Equipped.sync(actor);
  assert.deepEqual(init(), [1]);
  actor.items.get("w2").system.equipped = "carried";
  await Equipped.sync(actor);
  assert.deepEqual(init(), []);
  // Low Latency: +2 Initiative, and the Smart weapon's +1 is given up.
  const port = chrome("n1", "Neuroport");
  const smart = crew("Smart", [weapon("w1", "Ashura (Smart)", { weaponType: "sniperRifle" }, ["u1"]), upgrade("u1", "Low Latency"), port]);
  await Equipped.sync(smart);
  assert.equal(Number(Conditions.effects(smart, EDGE)[0].changes[0].value), 2);
  const gun = smart.items.get("w1");
  assert.equal(modOf(attack(gun), "smart"), 0, "no +1 on the roll");
  await Arsenal.preRoll(gun, new CPRAttackRoll([]));
  assert.equal(Arsenal.pending.tag.smartBonus, undefined);
  assert.equal(Arsenal.pending.tag.smartGivenUp, true);
  smart.items.get("u1").name = "Bleedout";
  assert.equal(modOf(attack(gun), "smart"), 1, "without it, as ever");
  // Where the +1 is in the gun's own modifier (Neon Hub's Smart guns), it comes out and stays out.
  const t = traitsOf("smart", []);
  assert.deepEqual(attackMods(t, { linked: true, baked: true, givenUp: true }, (k) => k).map((m) => m.value), [-1]);
  assert.deepEqual(attackMods(t, { linked: false, baked: true, givenUp: true }, (k) => k).map((m) => m.value), [-1], "once, not twice, without a link");
  assert.deepEqual(attackMods(t, { linked: true, baked: false, givenUp: true }, (k) => k), []);
  const hub = crew("Hub", [{ ...weapon("w1", "Ashura", { weaponType: "sniperRifle" }, ["u1"]), flags: { "cpr-neon-hub": { weaponType2070: "smart" } } }, upgrade("u1", "Panorama"), port]);
  const baked = attack(hub.items.get("w1"), CPRAttackRoll, [{ key: "bonuses.universalAttack", value: 1, source: "Ashura" }]);
  assert.deepEqual(baked.mods, [], "taken out of the gun's modifier, and not put back by name");
  // A Smartgun Link with a modifier of its own: Low Latency takes that off.
  const linked = crew("Linked", [weapon("w1", "Lexington", { weaponType: "heavyPistol" }, ["u1", "u2"]), upgrade("u1", "Smartgun Link", { system: { modifiers: { attackmod: { value: 1 } } } }), upgrade("u2", "Low Latency")]);
  assert.equal(modOf(attack(linked.items.get("w1")), "nolink"), -1);
  linked.items.get("u1").system.modifiers = {};
  assert.equal(modOf(attack(linked.items.get("w1")), "nolink"), 0, "nothing there to take off");
});

test("Improved Smart retries by the weapon: a Gambiteer's 10 with Armor-Piercing on the retried rounds, a Panorama's reach of 7", async () => {
  const smartAmmo = { _id: "a1", name: "Improved Smart Ammo", type: "ammo", system: { variety: "rifle", type: "smart", amount: 9 } };
  const mk = (mod) => {
    const a = crew("Seeker", [weapon("w1", "Ashura (Smart)", { weaponType: "sniperRifle", damage: "5d6" }, ["u1", "a1"]), upgrade("u1", mod), smartAmmo, chrome("n1", "Neuroport")]);
    return { actor: a, gun: a.items.get("w1") };
  };
  const pan = mk("Panorama");
  await Arsenal.preRoll(pan.gun, new CPRAttackRoll([]));
  assert.deepEqual(Arsenal.pending.tag.retry, { base: null, within: 7, ap: false });
  const card = (tag, total, dv) => ({ ...tag, total, dv });
  assert.ok(Arsenal.canRetry(card(Arsenal.pending.tag, 8, 15)), "a miss by 7");
  assert.ok(!Arsenal.canRetry(card(Arsenal.pending.tag, 7, 15)));
  assert.ok(!Arsenal.canRetry(card({ ...Arsenal.pending.tag, retry: undefined }, 8, 15)), "a plain Smart gun: 5");
  // Gambiteer.
  const gam = mk("Gambiteer");
  await Arsenal.preRoll(gam.gun, new CPRAttackRoll([]));
  assert.deepEqual(Arsenal.pending.tag.retry, { base: 10, within: null, ap: true });
  const flags = { [M]: { arsenal: card(Arsenal.pending.tag, 12, 15) } };
  const message = { flags, async setFlag() {} };
  dice.push(9);
  await Arsenal.smartRetry(message);
  assert.ok(chat.at(-1).flavor.includes("Armor-Piercing"), "10 + 9 beats 15");
  assert.equal(Rebuilds.state(gam.actor, gam.gun).retryAp, true);
  const d = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(gam.gun, d);
  assert.equal(d.rollCardExtraArgs.ablationValue, 2);
  assert.equal(Arsenal.pending.tag.ap, true);
  const d2 = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(gam.gun, d2);
  assert.equal(d2.rollCardExtraArgs.ablationValue, 1, "the retried rounds only");
  // A retry that misses, or a hit followed by a fresh attack: no Armor-Piercing left over.
  const again = { flags: { [M]: { arsenal: card({ ...flags[M].arsenal, retried: false }, 12, 25) } }, async setFlag() {} };
  dice.push(2);
  await Arsenal.smartRetry(again);
  assert.ok(!Rebuilds.state(gam.actor, gam.gun).retryAp);
  await Rebuilds.setState(gam.actor, gam.gun, { retryAp: true });
  await Arsenal.preRoll(gam.gun, new CPRAttackRoll([]));
  assert.equal(Rebuilds.state(gam.actor, gam.gun).retryAp, false);
});

test("Tech charges: a Spinetickler trades the Bonus Damage for EMP, a Wallpuncher adds a die, ablation, a layer of Thick cover and a point of Autofire", async () => {
  const tech = (mods, system = {}) => armed(mods, { name: "Rail (Tech)", weaponType: "assaultRifle", damage: "5d6", fireModes: { autoFire: 4 }, ...system });
  const spine = tech(["Spinetickler"]);
  const cold = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(spine.gun, cold);
  assert.equal(cold.bonusDamage, 5, "uncharged: nothing");
  assert.equal(Arsenal.pending.tag.critSwap, undefined);
  await Rebuilds.setState(spine.actor, spine.gun, { fired: true });
  const hot = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(spine.gun, hot);
  assert.equal(hot.bonusDamage, 0);
  assert.equal(Arsenal.pending.tag.critSwap, "emp");
  assert.deepEqual(Arsenal.pending.tag.effect, { id: "emp", crit: true }, "a button, when a Critical Injury comes up");
  assert.ok(Arsenal.pending.tag.critFitted[0].startsWith("Spinetickler:"));

  const wall = tech(["Wallpuncher"], { description: desc("Ablates 1 extra SP (3 charged).") });
  const w0 = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(wall.gun, w0);
  assert.deepEqual([w0.formula, w0.rollCardExtraArgs.ablationValue], ["5d6", 2]);
  await Rebuilds.setState(wall.actor, wall.gun, { fired: true });
  const w1 = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(wall.gun, w1);
  assert.deepEqual([w1.formula, w1.rollCardExtraArgs.ablationValue], ["6d6", 6], "a die more; 1 + the card's 3 + its 2");
  // Charged Autofire: no die, one more on the multiplier.
  await Rebuilds.setState(wall.actor, wall.gun, { fired: true });
  wall.actor.flags[SYS] = { "firetype-w1": "autofire" };
  const w2 = new CPRDamageRoll("2d6", { isAutofire: true, autofireMultiplierMax: 4 });
  await Arsenal.preRoll(wall.gun, w2);
  assert.deepEqual([w2.formula, w2.autofireMultiplierMax], ["2d6", 5]);
  // On the attack, the hit check counts it too.
  await Rebuilds.setState(wall.actor, wall.gun, { chargedUntil: 99999, fired: false });
  game.tables = { getName: () => ({ results: [{ range: [0, 100], text: "15" }] }) };
  targetAt(10);
  await Arsenal.preRoll(wall.gun, new CPRAutofireRoll([]));
  assert.equal(Arsenal.pending.tag.cap, 5);
  delete game.tables;
  // Cover: Thin as any charged shot, and the first Thick layer; a second stops it, and so does a vehicle.
  const wallAt = (x, thickness) => ({ kind: "wall", id: `w${x}`, c: [x, -100, x, 100], n: 1, hp: [20], thickness });
  const from = { x: 0, y: 0 };
  const to = { x: 1000, y: 0 };
  assert.equal(coverFor(from, to, { walls: [wallAt(300, "thick")], throughThin: true }).cover.id, "w300");
  assert.equal(coverFor(from, to, { walls: [wallAt(300, "thick")], throughThin: true, throughThick: 1 }), null);
  assert.equal(coverFor(from, to, { walls: [wallAt(300, "thin"), wallAt(500, "thick"), wallAt(700, "thick")], throughThin: true, throughThick: 1 }).cover.id, "w700");
});

test("grips and stocks on the roll: an Angled Foregrip, a Rubber Grip, a Precision Stock's low die, an Equalizer, a Breaching Muzzle", async () => {
  const wound = "CPR.rolls.modifiers.sources.woundStatePenalty";
  const skill = { _id: "s1", name: "Shoulder Arms", type: "skill", system: { level: 7, stat: "ref" } };
  const { actor, gun } = armed(["Angled Foregrip"], { weaponType: "assaultRifle", handsReq: 2, weaponSkill: "Shoulder Arms" }, [skill]);
  assert.equal(modOf(attack(gun, CPRAttackRoll, [{ value: -2, source: wound }]), "relief"), 1);
  assert.equal(modOf(attack(gun, CPRAimedAttackRoll, [{ value: -2, source: wound }, { value: -8, source: "Aimed Shot" }]), "relief"), 2);
  assert.equal(modOf(attack(gun, CPRAimedAttackRoll, [{ value: -8, source: "Aimed Shot" }]), "relief"), 0, "not that kind of penalty");
  actor.items.get("s1").system.level = 6;
  assert.equal(modOf(attack(gun, CPRAttackRoll, [{ value: -2, source: wound }]), "relief"), 0, "Skill 7 or more");
  assert.equal(Arsenal.penaltyKind(actor, { value: -2, source: wound }), "wound");
  assert.equal(Arsenal.penaltyKind(actor, { value: -2, source: "Darkness" }), "other");
  // A Critical Injury's penalty is told by the condition its modifier comes from.
  const [injury] = await Conditions.add("concussion", actor);
  assert.equal(Arsenal.penaltyKind(actor, { value: -2, id: `bonuses.allActions-${injury.id}` }), "injury");
  // Rubber Grip: 1 of whatever the roll carries, within 50 m.
  const rub = armed(["Rubber Grip"], { weaponType: "heavyPistol" });
  targetAt(20);
  assert.equal(modOf(attack(rub.gun, CPRAttackRoll, [{ value: -4, source: "Darkness" }]), "relief"), 1);
  assert.equal(modOf(attack(rub.gun), "relief"), 0);
  targetAt(60);
  assert.equal(modOf(attack(rub.gun, CPRAttackRoll, [{ value: -4, source: "Darkness" }]), "relief"), 0);
  game.user.targets = new Set();

  // Precision Stock: Prone (or on a Bipod), a Single Shot's 2 counts +1 and its 1 counts +2, after the fumble.
  const stock = armed(["Precision Stock", "Bipod"], { weaponType: "sniperRifle" });
  const shot = async (die, total) => {
    const roll = new CPRAttackRoll([]);
    roll.initialRoll = die;
    roll.resultTotal = total;
    await Arsenal.preRoll(stock.gun, roll);
    const m = { content: '<div class="rollcard"></div>', flags: {}, updateSource(u) { Object.assign(this.flags, u); } };
    Arsenal.tag(m, game.user.id);
    return m.flags[`flags.${M}.arsenal`];
  };
  assert.equal((await shot(1, 6)).lowDie, undefined, "standing, no Bipod: nothing");
  await Arsenal.toggle(stock.actor, stock.gun, "switch", { id: "deployed" });
  const fumble = await shot(1, 6);
  assert.deepEqual([fumble.lowDie, fumble.total], [2, 8], "the fumble's total, and 2 more");
  const two = await shot(2, 16);
  assert.deepEqual([two.lowDie, two.total], [1, 17]);
  const five = await shot(5, 19);
  assert.deepEqual([five.lowDie, five.total], [0, 19]);
  await Arsenal.toggle(stock.actor, stock.gun, "switch", { id: "deployed" });
  await Conditions.add("prone", stock.actor);
  assert.equal((await shot(2, 16)).total, 17, "Prone does as well");
  stock.actor.flags[SYS] = { "firetype-w1": "aimed" };
  assert.equal((await shot(2, 16)).lowDie, undefined, "Single Shots only");

  // Equalizer: offered on the damage card; its die is rolled in the open and the sum said, nothing applied.
  const eq = armed(["Equalizer"], { weaponType: "heavyPistol", damage: "3d6" });
  await Arsenal.preRoll(eq.gun, new CPRDamageRoll("3d6"));
  assert.equal(Arsenal.pending.tag.equalizer, true);
  const tag = { ...Arsenal.pending.tag };
  const msg = { content: '<div class="rollcard"><span class="total">9</span></div>', flags: { [M]: { arsenal: tag } }, async setFlag() {} };
  dice.push(4);
  const out = await Arsenal.equalize(msg);
  assert.equal(out.die, 4);
  assert.equal(out.total, out.damage + 4);
  assert.ok(chat.at(-1).flavor.startsWith("Equalizer"));
  assert.equal(await Arsenal.equalize(msg), null, "once a card");
  assert.equal(Attachments.specials(armed(["Equalizer"], { weaponType: "grenadeLauncher" }).gun)?.equalizer, undefined, "not on explosives");

  // Breaching Muzzle: shells carry through cover; the ×2 is a button beside the cover's own.
  const shell = { _id: "a1", name: "Shells", type: "ammo", system: { variety: "shotgunShell", type: "basic", amount: 4 } };
  const slug = { _id: "a1", name: "Slugs", type: "ammo", system: { variety: "shotgunSlug", type: "basic", amount: 4 } };
  const breachWith = (ammo) => {
    const a = crew("Breacher", [weapon("w1", "Shotgun", { weaponType: "shotgun" }, ["u1", "a1"]), upgrade("u1", "Breaching Muzzle"), ammo]);
    return Attachments.specials(a.items.get("w1"), a);
  };
  assert.equal(breachWith(shell).throughCover, true);
  assert.equal(breachWith(slug).throughCover, undefined);
  assert.equal(breachWith(slug).coverBreach, 2);
});

test("enhancements with a rule of their own: Rage Governor, Defenzikov, Soft Landing, Painducer, Spring Joints", async () => {
  // Fitted means in chrome of the right name that is itself installed.
  const body = [chrome("k1", "Kerenzikov", ["e1"]), upgrade("e1", "Defenzikov"), upgrade("e2", "Defenzikov"), chrome("x1", "Sandevistan", ["e3"]), upgrade("e3", "Defenzikov")];
  assert.equal(fittedCount(body.map((i) => ({ ...i, id: i._id })), /^defenzikov\b/i, /kerenzikov/i), 1, "not the loose one, nor the one in the wrong chrome");
  const fast = crew("Fast", body);
  assert.equal(fittedTo(fast, /^defenzikov\b/i, /kerenzikov/i), true);
  fast.items.get("k1").system.isInstalled = false;
  assert.equal(fittedTo(fast, /^defenzikov\b/i, /kerenzikov/i), false);
  fast.items.get("k1").system.isInstalled = true;

  // Defenzikov: on in a fight's first Round, for that Round.
  const slow = crew("Slow", []);
  const combat = makeCombat([fast, slow], { round: 1 });
  assert.equal(await Enhancements.firstRound(combat), 1);
  const [fx] = Conditions.effects(fast, DEFENZIKOV);
  assert.deepEqual(fx.changes.map((c) => [c.key, Number(c.value)]), [["bonuses.universalDamageReduction", 2]]);
  assert.equal(Registry.get(DEFENZIKOV).duration, 3, "one Round");
  assert.equal(Conditions.has(DEFENZIKOV, slow), false);
  assert.equal(await Enhancements.firstRound(combat), 0, "not twice");

  // Rage Governor: half an hour, and the crash.
  const rager = crew("Rager", [chrome("b1", "Berserk", ["e1"]), upgrade("e1", "Rage Governor")]);
  const bare = crew("Bare", [chrome("b1", "Berserk")]);
  const berserk = Registry.all().find((c) => c.chrome?.kind === "berserk" && !c.chrome.os);
  game.time.worldTime = 1000;
  await OS.ended(rager, berserk);
  await OS.ended(bare, berserk);
  assert.equal(OS.cool(rager, "berserk").until, 1000 + RAGE_COOLDOWN);
  assert.equal(OS.cool(bare, "berserk").until, 1000 + 3600);
  // Without an Operating System the hour counts from when it started; with one, from when it stops (Ch05).
  const early = crew("Early", [chrome("b1", "Berserk")]);
  await OS._keep(early, "berserk", { until: 0, early: 0, at: 400 });
  await OS.ended(early, berserk);
  assert.equal(OS.cool(early, "berserk").until, 400 + 3600);
  const withOs = crew("WithOS", [chrome("b1", "Berserk", ["o1"]), upgrade("o1", "Biodyne ‘Berserker’ OS")]);
  await OS._keep(withOs, "berserk", { until: 0, early: 0, at: 400 });
  await OS.ended(withOs, Registry.get("chromeBerserker"));
  assert.equal(OS.cool(withOs, "berserk").until, 1000 + 3600);
  assert.ok(Conditions.has(RAGE_CRASH, rager) && !Conditions.has(RAGE_CRASH, bare));
  assert.deepEqual(Registry.get(RAGE_CRASH).rawChanges.map((c) => [c.key, c.value]), [["bonuses.allActions", -2]]);
  assert.equal(Registry.get(RAGE_CRASH).duration, 9, "3 Rounds");

  // Soft Landing: on both Jump Boosters, a fall of 10 or less is nothing.
  assert.deepEqual(fallPlan({ height: 10 }), { counted: 10, dice: "2d6", spared: "" });
  assert.deepEqual(fallPlan({ height: 10, soft: true }), { counted: 10, dice: "", spared: "soft" });
  assert.equal(fallPlan({ height: 11, soft: true }).spared, "");
  assert.equal(fallPlan({ height: 9, soft: true }).spared, "short");
  const legs = (n, host = "Jump Booster") => [chrome("j1", host, ["s1"]), upgrade("s1", "Soft Landing"), ...(n > 1 ? [chrome("j2", host, ["s2"]), upgrade("s2", "Soft Landing")] : [])].map((i) => ({ ...i, id: i._id }));
  assert.equal(softLanding(legs(2)), true);
  assert.equal(softLanding(legs(1)), false, "one leg");
  assert.equal(softLanding(legs(1, "Jump Boosters")), true, "a pair kept as one item");
  assert.equal(softLanding([]), false);

  // Painducer: while Mortally Wounded, what Mortally Wounded takes beyond Seriously Wounded comes back.
  const tough = crew("Tough", [chrome("p1", "Pain Editor", ["e1"]), upgrade("e1", "Painducer")]);
  assert.equal(await Enhancements.syncPainducer(tough), false);
  tough.system.derivedStats.hp.value = 0;
  tough._setWoundState();
  assert.equal(await Enhancements.syncPainducer(tough), true);
  const given = () => Conditions.effects(tough, PAINDUCER)[0].changes.filter((c) => Number(c.value)).map((c) => [c.key, Number(c.value)]);
  assert.deepEqual(given(), [["bonuses.allActions", 2]], "2 of the −4; no MOVE to give back where none was taken");
  await Conditions.add("mortallyWounded", tough);
  await Enhancements.syncPainducer(tough);
  assert.deepEqual(given(), [["bonuses.allActions", 2], ["system.stats.move.value", 6]], "and the MOVE Mortally Wounded took");
  await Enhancements.syncPainducer(tough);
  assert.equal(Conditions.effects(tough, PAINDUCER).length, 1);
  tough.system.derivedStats.hp.value = 10;
  tough._setWoundState();
  await Enhancements.syncPainducer(tough);
  assert.equal(Conditions.has(PAINDUCER, tough), false, "back on their feet");
  const plain = crew("Plain", [chrome("p1", "Pain Editor")]);
  plain.system.derivedStats.hp.value = 0;
  plain._setWoundState();
  assert.equal(await Enhancements.syncPainducer(plain), false);

  // Spring Joints: once a Round, a Brawling or Martial Arts hit takes 1 more SP.
  const frame = crew("Frame", [
    weapon("w1", "Unarmed", { isRanged: false, weaponType: "unarmed", damage: "3d6" }), weapon("w2", "Bat", { isRanged: false, weaponType: "medMelee", damage: "2d6" }),
    chrome("f1", "Implanted Linear Frame ß (Beta)", ["e1"]), upgrade("e1", "Spring Joints")
  ]);
  game.combat = makeCombat([frame], { round: 1 });
  const hit = async (id) => {
    const r = new CPRDamageRoll("3d6");
    await Arsenal.preRoll(frame.items.get(id), r);
    return r.rollCardExtraArgs.ablationValue;
  };
  assert.equal(await hit("w2"), 1, "not with a bat");
  assert.equal(await hit("w1"), 2);
  assert.equal(Arsenal.pending.tag.springJoints, true);
  assert.equal(await hit("w1"), 1, "once a Round");
  game.combat.round = 2;
  assert.equal(await hit("w1"), 2);
  game.combat = null;
});

test("an attachment set up as a second weapon (an underbarrel) is read as a weapon: its DV, its own rules, its area", async () => {
  const under = upgrade("u1", "Micromissile Underbarrel", {
    system: {
      modifiers: { secondaryWeapon: { configured: true } }, isRanged: true, weaponType: "rocketLauncher", weaponSkill: "Heavy Weapons", damage: "5d6", dvTable: "DV Missile Launcher",
      magazine: { value: 3, max: 3 }, fireModes: { autoFire: 0 }, handsReq: 2, description: desc("Its rockets count as Improved Smart, deal 5d6, and burst in a 6×6m area.")
    },
    flags: { "cpr-neon-hub": { weaponType2070: "smart" } }
  });
  const plain = upgrade("u2", "Foregrip");
  const actor = crew("Grenadier", [weapon("w1", "Ajax", { weaponType: "assaultRifle", handsReq: 2 }, ["u1", "u2"]), under, plain, chrome("n1", "Neuroport")]);
  actor.getActiveTokens = () => [{ id: "t0", actor, center: { x: 0, y: 0 } }];
  const tube = actor.items.get("u1");
  assert.ok(isArm(tube) && isArm(actor.items.get("w1")) && !isArm(actor.items.get("u2")) && !isArm(actor.items.get("n1").system.isWeapon ? null : { type: "gear" }));
  assert.equal(parseSpecials(tube.system.description.value).area, 6, "the card's own area, read through the words between");
  // Listed with the weapons in hand (where the system doesn't list them itself), and gone when the host is stowed.
  assert.deepEqual(catalog(actor).weapons.filter((w) => w.buttons).map((w) => w.label), ["Ajax", "Micromissile Underbarrel"]);
  // Its attack: the Smart +1 by name before the dialog, and a tag of its own.
  const roll = attack(tube, CPRAttackRoll, [{ key: "bonuses.universalAttack", value: 1, source: "Micromissile Underbarrel" }]);
  assert.deepEqual(roll.mods.map((m) => [m.id, m.value]), [[`${M}-smart`, 1]], "taken out of its own modifier and shown by name, as for any Smart gun");
  actor.getActiveTokens = () => []; // off the map: no blast to place
  game.tables = { getName: (n) => (n === "DV Missile Launcher" ? { results: [{ range: [0, 100], text: "17" }] } : null) };
  const { Dv } = await import("../scripts/arsenal/dv.js");
  Dv.clear();
  assert.equal(await Dv.forWeapon(tube, 40), 17);
  await Arsenal.preRoll(tube, roll);
  const tag = Arsenal.pending.tag;
  assert.deepEqual([tag.itemId, tag.weapon, tag.flavor, tag.explosive, tag.area], ["u1", "missileLauncher", "smart", true, true]);
  // Its damage roll is tagged too.
  await Arsenal.preRoll(tube, new CPRDamageRoll("5d6"));
  assert.deepEqual([Arsenal.pending.tag.kind, Arsenal.pending.tag.itemId], ["damage", "u1"]);
  // A plain attachment is still nothing to roll.
  Arsenal.pending = null;
  assert.equal(Arsenal.preDialog(actor.items.get("u2"), new CPRAttackRoll([])), null);
  await Arsenal.preRoll(actor.items.get("u2"), new CPRAttackRoll([]));
  assert.equal(Arsenal.pending, null);
  actor.items.get("w1").system.equipped = "carried";
  assert.deepEqual(catalog(actor).weapons.filter((w) => w.buttons).map((w) => w.label), []);
  delete game.tables;
  Dv.clear();
  await settle();
});
