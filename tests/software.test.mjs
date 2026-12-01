/** Options chosen on fitted gear (variants), Combat Software's charged attacks, and the leftovers that ride a weapon's switches. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, asGM, missingKeys, notes, chat } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const HUB = "cpr-neon-hub";
const SYS = "cyberpunk-red-core";
const Settings = await registerSettings();
game.socket.emit = () => {};
globalThis.canvas ??= { ready: true, scene: { id: "sc1" }, dimensions: { size: 100, distance: 2 }, grid: { size: 100 }, tokens: { placeables: [], controlled: [], get: () => null }, walls: { placeables: [] } };

const { ATTACHMENTS, attachmentRules, mergeSpecials, gateHolds, variantOf, variantFlag, recentHit, volleyPlan } = await import("../scripts/arsenal/attachments-data.js");
const { Attachments, fightKey, FIGHT } = await import("../scripts/arsenal/attachments.js");
const { Rebuilds } = await import("../scripts/arsenal/rebuilds.js");
const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
const { Equipped, TOWER, STRAIN } = await import("../scripts/arsenal/equipped.js");
const { softwareOf, towerCarried, wornUpgrades, SOFTWARE } = await import("../scripts/neonfx/gear-data.js");
const { Uses } = await import("../scripts/neonfx/uses.js");
const { Gear } = await import("../scripts/neonfx/gear.js");
const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { catalog } = await import("../scripts/hud/catalog.js");
Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Registry.refresh();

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

const weapon = (id, name, system = {}, fitted = []) => ({ _id: id, name, type: "weapon", system: { isRanged: true, equipped: "equipped", handsReq: 1, quality: "standard", fireModes: { autoFire: 0 }, installedItems: { list: fitted }, ...system } });
const upgrade = (id, name, variant = null, scope = HUB) => ({ _id: id, name, type: "itemUpgrade", system: { type: "weapon", modifiers: {}, installedItems: { list: [] } }, flags: variant ? { [scope]: { variant } } : {} });
const chrome = (id, name, system = {}, flags = {}) => ({ _id: id, name, type: "cyberware", system: { isInstalled: true, installedItems: { list: [] }, ...system }, flags });
function crew(name, items) {
  const actor = makeActor({ name }, items);
  for (const i of actor.items) i.actor = actor;
  actor.isOwner = true;
  return actor;
}
const text = (key, name) => `${name}|${key}`;
const fold = (base, ups, ctx = {}) => {
  const { rules, twoHandSwitch } = attachmentRules(ups, { base, ...ctx });
  return mergeSpecials(base, rules, text, { twoHandSwitch });
};
const TUNING = "Weapon Tuning";
const BLADE = "Bladesmith (Barbed / Guided / Serrated / Sharpened / Volatile)";
const BURST = "Burst Mod Internals (Bimodal / Fixed / Selective)";

beforeEach(async () => {
  asGM(true);
  notes.length = 0;
  chat.length = 0;
  game.combat = null;
  game.time.worldTime = 0;
  game.user.targets = new Set();
  for (const [k, v] of Object.entries({ arsenalRebuilds: true, arsenalRebuildConditions: true, conditionChat: "off" })) await Settings.set(k, v);
});

test("one helper reads the option chosen on fitted gear: this module's flag, else Neon Hub's, else the one word the name keeps", () => {
  assert.equal(variantFlag({ flags: { [HUB]: { variant: "Sharpened " } } }), "sharpened");
  assert.equal(variantFlag({ flags: { [HUB]: { variant: "padded" }, [M]: { variant: "multilayered" } } }), "multilayered", "this module's own wins");
  assert.equal(variantFlag({ flags: {} }), null);
  assert.equal(variantOf({ name: BLADE }), null, "the pack's entry names all five: nothing chosen");
  assert.equal(variantOf({ name: "Bladesmith (Volatile)" }), "volatile");
  assert.equal(variantOf({ name: BURST, variant: "fixed" }), "fixed");
  // A choice of several words holds for each; a list asks for any; null asks for none.
  const tuned = { name: TUNING, variant: "dmgminus slot ablation heavy" };
  assert.equal(gateHolds({ variant: "ablation" }, {}, tuned), true);
  assert.equal(gateHolds({ variant: "hitplus" }, {}, tuned), false);
  assert.equal(gateHolds({ variant: ["fixed", "bimodal"] }, {}, { name: BURST, variant: "bimodal" }), true);
  assert.equal(gateHolds({ variant: null }, {}, { name: BURST }), true);
  assert.equal(gateHolds({ variant: null }, {}, tuned), false);
  // What reads it elsewhere goes through the same helper: weapons, worn armor.
  const solo = crew("Solo", [weapon("w1", "Katana", { isRanged: false }, ["u1"]), upgrade("u1", BLADE, "barbed"),
    { _id: "a1", name: "Jacket", type: "armor", system: { equipped: "equipped", installedItems: { list: ["u2"] } } }, { ...upgrade("u2", "Nanoweave Rebuild (Insulated / Multilayered / Padded)", "padded"), system: { type: "armor" } }]);
  assert.equal(Rebuilds.upgradesOf(solo.items.get("w1"), solo)[0].variant, "barbed");
  assert.equal(wornUpgrades([...solo.items])[0].variant, "padded");
});

test("Weapon Tuning: each row's choice is its own rule, and the +3 damage and the slot stay Neon Hub's", () => {
  const sp = fold(null, [{ name: TUNING, variant: "dmgminus hitplus ablation reload" }], { ranged: true });
  assert.deepEqual(sp, { attackMod: 1, damageMod: -3, ablate: { extra: 1, charged: null }, reload: { move: null, actions: 2 } });
  const other = fold(null, [{ name: TUNING, variant: "hitminus slot dmgplus heavy" }], { ranged: true });
  assert.deepEqual(other, { attackMod: -1, heldPenalty: { body: null, arms: 0, value: -1, stats: ["ref", "dex", "move"] } }, "no +3 here: the upgrade's own modifier carries it");
  // On top of a card that reloads slowly already.
  assert.equal(fold({ reload: { actions: 2, move: null } }, [{ name: TUNING, variant: "dmgminus slot dmgplus reload" }]).reload.actions, 3);
  assert.deepEqual(fold(null, [{ name: TUNING }], {}).remind.map((r) => r.on), ["attack"], "not chosen yet: it says so, and counts nothing");
});

test("a tuned gun on the rolls: −1 to hit by its name, −3 after the multiplier, 1 more SP, and its weight on whoever holds it", async () => {
  const solo = crew("Tuner", [weapon("w1", "Copperhead", { weaponType: "assaultRifle", damage: "5d6", fireModes: { autoFire: 4 }, magazine: { value: 25, max: 25 } }, ["u1"]), upgrade("u1", TUNING, "dmgminus hitminus ablation heavy")]);
  const gun = solo.items.get("w1");
  const atk = new CPRAttackRoll([]);
  Arsenal.preDialog(gun, atk);
  assert.deepEqual(atk.mods.map((m) => [m.id, m.value]), [[`${M}-special`, -1]]);
  const dmg = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(gun, dmg);
  assert.deepEqual(dmg.mods.map((m) => [m.id, m.value, m.source]), [[`${M}-tuning`, -3, "Weapon Tuning"]]);
  assert.equal(dmg.rollCardExtraArgs.ablationValue, 2);
  assert.deepEqual([Arsenal.pending.tag.damageMod, Arsenal.pending.tag.ablate], [-3, 1]);
  await Equipped.sync(solo);
  const strain = Conditions.effects(solo, STRAIN)[0];
  assert.deepEqual(strain.changes.map((c) => [c.key, Number(c.value)]).sort(), [["system.stats.dex.value", -1], ["system.stats.move.value", -1], ["system.stats.ref.value", -1]]);
  gun.system.equipped = "carried";
  await Equipped.sync(solo);
  assert.equal(Conditions.has(STRAIN, solo), false, "stowed, the weight is off");
});

test("a Bladesmith's edge: Sharpened takes 1 more SP with the first hit each Round, Volatile offers the fire, the rest are said on the roll they belong to", async () => {
  const melee = { ranged: false };
  assert.deepEqual(fold(null, [{ name: BLADE, variant: "sharpened" }], melee), { firstAblate: 1 });
  assert.deepEqual(fold(null, [{ name: BLADE, variant: "volatile" }], melee).effect, { id: "onFireMild" });
  assert.deepEqual(fold(null, [{ name: BLADE, variant: "barbed" }], melee).remind.map((r) => [r.on, r.text]), [["crit", `${BLADE}|bladesmithBarbed`]]);
  assert.deepEqual(fold(null, [{ name: BLADE, variant: "serrated" }], melee).remind.map((r) => r.on), ["crit"]);
  assert.deepEqual(fold(null, [{ name: BLADE, variant: "guided" }], melee).remind.map((r) => r.on), ["attack"]);
  assert.equal(fold(null, [{ name: BLADE, variant: "sharpened" }], { ranged: true }), null, "an edge is for a blade");
  const solo = crew("Edge", [weapon("w1", "Katana", { isRanged: false, weaponType: "heavyMelee", damage: "3d6" }, ["u1"]), upgrade("u1", BLADE, "sharpened")]);
  const blade = solo.items.get("w1");
  game.combat = makeCombat([solo], { round: 3 });
  const first = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(blade, first);
  assert.deepEqual([first.rollCardExtraArgs.ablationValue, Arsenal.pending.tag.firstAblate], [2, 1]);
  const second = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(blade, second);
  assert.deepEqual([second.rollCardExtraArgs.ablationValue, Arsenal.pending.tag.firstAblate], [1, undefined], "the second hit this Round: no more");
  game.combat.round = 4;
  const next = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(blade, next);
  assert.equal(next.rollCardExtraArgs.ablationValue, 2, "a new Round");
});

test("Burst Mod Internals: a Burst Fire switch (Fixed is always on), three rounds named, Armor-Piercing on a full burst only, no Autofire for Fixed and Bimodal", async () => {
  const gun = (variant, mag = 12) => crew(`B-${variant}`, [weapon("w1", "Lexington", { weaponType: "heavyPistol", damage: "3d6", fireModes: { autoFire: 3 }, magazine: { value: mag, max: 12 } }, ["u1"]), upgrade("u1", BURST, variant)]);
  // Selective: a switch, every mode kept.
  const sel = gun("selective");
  const w = sel.items.get("w1");
  assert.deepEqual(Attachments.buttons(w, sel).map((b) => [b.key, b.on]), [["sw:w1:burst", false]]);
  assert.ok(catalog(sel).weapons[0].buttons.some((b) => b.key === "auto:w1"), "Autofire stays");
  let atk = new CPRAttackRoll([]);
  Arsenal.preDialog(w, atk);
  await Arsenal.preRoll(w, atk);
  assert.equal(Arsenal.pending.tag.burst, undefined, "switch off: a plain shot");
  assert.equal(await Arsenal.toggle(sel, w, "switch", { id: "burst" }), true);
  assert.equal(sel.flags[M].arsenal.w1.sw.burst, true, "a plain boolean, where Neon Hub reads it");
  atk = new CPRAttackRoll([]);
  Arsenal.preDialog(w, atk);
  await Arsenal.preRoll(w, atk);
  assert.deepEqual(Arsenal.pending.tag.burst, { rounds: 3, short: false, damage: null });
  let dmg = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(w, dmg);
  assert.deepEqual([dmg.rollCardExtraArgs.ablationValue, Arsenal.pending.tag.ap], [2, true]);
  assert.equal(sel.flags[M].arsenal.w1.sw.burst, true, "it stays on until switched off");
  // Short of three rounds: a normal shot that empties the magazine, and not Armor-Piercing.
  w.system.magazine.value = 2;
  atk = new CPRAttackRoll([]);
  Arsenal.preDialog(w, atk);
  await Arsenal.preRoll(w, atk);
  assert.deepEqual(Arsenal.pending.tag.burst, { rounds: 2, short: true, damage: null });
  dmg = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(w, dmg);
  assert.equal(dmg.rollCardExtraArgs.ablationValue, 1);
  // Fixed: no switch, every Single Shot a burst, no Autofire. Bimodal: the switch, no Autofire. Not chosen: the switch.
  const fixed = gun("fixed");
  const fw = fixed.items.get("w1");
  assert.deepEqual(Attachments.buttons(fw, fixed), []);
  assert.ok(!catalog(fixed).weapons[0].buttons.some((b) => b.key === "auto:w1"));
  atk = new CPRAttackRoll([]);
  Arsenal.preDialog(fw, atk);
  await Arsenal.preRoll(fw, atk);
  assert.equal(Arsenal.pending.tag.burst.rounds, 3);
  const bi = gun("bimodal");
  assert.deepEqual([Attachments.buttons(bi.items.get("w1"), bi).length, catalog(bi).weapons[0].buttons.some((b) => b.key === "auto:w1")], [1, false]);
  assert.equal(Attachments.buttons(gun(null).items.get("w1")).length, 1);
  // A gun that fires bursts already: the two rounds add on.
  assert.equal(fold({ burst: { rounds: 3, every: false, short: "refuse", shortDamage: null } }, [{ name: BURST, variant: "fixed" }], { ranged: true, mode: "single" }).burst.rounds, 5);
});

test("Combat Software: the chip runs one enhancement, chosen on it or kept in its name", async () => {
  const CHIP = "Combat Software (Data Tunnelling / Launch Capacity Override / Limiter Removal / Spatial Mapping / Vulnerability Analytics)";
  assert.equal(softwareOf([chrome("c", CHIP)]), null, "nothing chosen");
  assert.equal(softwareOf([chrome("c", CHIP, {}, { [M]: { variant: "spatial" } })]), "spatial");
  assert.equal(softwareOf([chrome("c", "Combat Software (Limiter Removal)")]), "limiter");
  assert.equal(softwareOf([chrome("c", CHIP, { isInstalled: false }, { [M]: { variant: "spatial" } })]), null, "not installed");
  assert.deepEqual(Object.keys(SOFTWARE).sort(), ["launch", "limiter", "spatial", "tunnelling", "vulnerability"]);
  // From the HUD: the chip's entry asks, and keeps the answer on the chip.
  const borg = crew("Chipped", [chrome("c", CHIP)]);
  const entry = catalog(borg).chrome.find((e) => e.key === "gear:software:c");
  assert.deepEqual([entry.alert, entry.sub], [true, ""]);
  Gear._choose = async () => "limiter";
  assert.equal(await Gear.run(borg, ["software", "c"]), "limiter");
  assert.equal(softwareOf([...borg.items]), "limiter");
  assert.equal(catalog(borg).chrome.find((e) => e.key === "gear:software:c").sub, "Limiter Removal");
});

test("Limiter Removal: charged after a hit in the last 2 Rounds, once a fight, 3d6 more and a DV19 Athletics fall on the next damage", async () => {
  assert.equal(recentHit({ combat: "c", damageRound: 3 }, { combat: "c", round: 5 }), true);
  assert.equal(recentHit({ combat: "c", damageRound: 2 }, { combat: "c", round: 5 }), false);
  assert.equal(recentHit({ combat: "x", damageRound: 5 }, { combat: "c", round: 5 }), false, "another fight's hit");
  assert.equal(recentHit({}, { combat: null }), true, "outside a fight nothing is counted");
  const arm = (chip) => crew("Gorilla", [
    chrome("g1", "Gorilla Arm", { isWeapon: true, isRanged: false, weaponType: "heavyMelee", weaponSkill: "Brawling", damage: "3d6", installedItems: { list: ["e1"] } }),
    { ...upgrade("e1", "Limiter Removal"), system: { type: "cyberware", modifiers: {}, installedItems: { list: [] } } },
    ...(chip ? [chrome("c1", `Combat Software (${chip})`)] : [])
  ]);
  assert.deepEqual(Attachments.buttons(arm(null).items.get("g1")), [], "no chip, no charge");
  assert.deepEqual(Attachments.buttons(arm("Spatial Mapping").items.get("g1")), [], "the wrong chip");
  const borg = arm("Limiter Removal");
  const fist = borg.items.get("g1");
  game.combat = makeCombat([borg], { round: 2 });
  assert.equal(await Arsenal.toggle(borg, fist, "switch", { id: "limiter" }), null);
  assert.match(notes.at(-1)[1], /only after a hit with it in the last 2 Rounds/);
  await Arsenal.preRoll(fist, new CPRDamageRoll("3d6")); // a hit this Round
  game.combat.round = 4;
  assert.equal(await Arsenal.toggle(borg, fist, "switch", { id: "limiter" }), true);
  assert.match(chat.at(-1).content, /takes the limiters off Gorilla Arm/);
  assert.equal(Uses.plan(borg, fightKey("limiter"), FIGHT).ready, true, "not spent until the attack is made");
  const atk = new CPRAttackRoll([]);
  Arsenal.preDialog(fist, atk);
  await Arsenal.preRoll(fist, atk);
  assert.deepEqual(Arsenal.pending.tag.switches, ["limiter"]);
  assert.equal(Uses.plan(borg, fightKey("limiter"), FIGHT).ready, false);
  const dmg = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(fist, dmg);
  assert.equal(dmg.formula, "6d6");
  assert.deepEqual(Arsenal.pending.tag.effect, { id: "prone", dv: 19, skill: "Athletics" });
  const after = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(fist, after);
  assert.equal(after.formula, "3d6", "one attack's worth");
  assert.equal(await Arsenal.toggle(borg, fist, "switch", { id: "limiter" }), null);
  assert.match(notes.at(-1)[1], /has been used this fight/);
  assert.equal(Attachments.buttons(fist, borg)[0].off, true);
});

test("Launch Capacity Override: a reload an Action longer; with its chip and a full load, a charge that fires all 5 as one 14×14 m explosion, dodged at −2", async () => {
  const LCO = "Launch Capacity Override";
  const grenades = { ranged: true, explosive: true };
  assert.deepEqual(fold(null, [{ name: LCO }], { ...grenades, software: null, sw: [] }), { reload: { move: null, actions: 2 } }, "no chip: only the slower reload");
  assert.deepEqual(fold(null, [{ name: LCO }], { ...grenades, software: "limiter", sw: [] }).switches, undefined, "the wrong chip");
  assert.deepEqual(fold(null, [{ name: LCO }], { ...grenades, software: "launch", sw: [] }).switches.map((s) => [s.id, s.once, s.needs, s.rounds, s.fight]), [["volley", true, "loaded", 5, undefined]]);
  const on = fold(null, [{ name: LCO }], { ...grenades, software: "launch", sw: ["volley"], mode: "single" });
  assert.deepEqual([on.volley.rounds, on.volley.size, on.volley.dodge, on.remind.map((r) => r.on)], [5, 14, -2, ["damage"]]);
  assert.equal(fold(null, [{ name: LCO }], { ...grenades, software: "launch", sw: ["volley"], mode: "autofire" }).volley, undefined, "a ROF 1 attack");
  // The explosion: a full load, a Single Shot, a weapon that bursts in a square.
  const rule = { rounds: 5, size: 14, dodge: -2 };
  const square = { shape: "rect", size: 10 };
  assert.deepEqual(volleyPlan(rule, { area: square, mode: "single", before: 5 }), { rounds: 5, size: 14, dodge: -2 });
  assert.deepEqual(volleyPlan(rule, { area: square, mode: "single", before: 3 }), { short: true, had: 3, rounds: 5 });
  assert.deepEqual(volleyPlan(rule, { area: square, mode: "single", left: 5 }), { rounds: 5, size: 14, dodge: -2 }, "the magazine as it reads, when the count before the shot isn't known");
  assert.equal(volleyPlan(rule, { area: null, before: 5 }), null);
  assert.equal(volleyPlan(rule, { area: { shape: "cone", size: 6 }, before: 5 }), null);
  assert.equal(volleyPlan(null, { area: square, before: 5 }), null);
  // On a character: a Projectile Launch System with the enhancement in it and the chip running.
  const borg = crew("Barrage", [
    chrome("p1", "Projectile Launch System", { isWeapon: true, isRanged: true, weaponType: "grenadeLauncher", weaponSkill: "Heavy Weapons", damage: "6d6", magazine: { value: 3, max: 1 }, installedItems: { list: ["e1"] } }),
    { ...upgrade("e1", LCO), system: { type: "cyberware", modifiers: { magazine: { type: "modifier", value: 4 } }, installedItems: { list: [] } } },
    chrome("c1", "Combat Software (Launch Capacity Override)")
  ]);
  const tube = borg.items.get("p1");
  assert.deepEqual(Attachments.buttons(tube, borg).map((b) => [b.key, b.on]), [["sw:p1:volley", false]]);
  assert.equal(await Arsenal.toggle(borg, tube, "switch", { id: "volley" }), null);
  assert.match(notes.at(-1)[1], /fires all 5 at once/);
  tube.system.magazine.value = 5;
  assert.equal(await Arsenal.toggle(borg, tube, "switch", { id: "volley" }), true);
  assert.match(chat.at(-1).content, /Barrage charges Projectile Launch System/);
  const atk = new CPRAttackRoll([]);
  Arsenal.preDialog(tube, atk);
  tube.system.magazine.value = 4; // Cyberpunk RED took the shot's round
  await Arsenal.preRoll(tube, atk);
  assert.deepEqual(Arsenal.pending.tag.volley, { rounds: 5, size: 14, dodge: -2 });
  assert.deepEqual(Arsenal.pending.tag.switches, ["volley"]);
  assert.equal(tube.system.magazine.value, 0, "the rest of the load went with it");
  assert.deepEqual(Attachments.buttons(tube, borg).map((b) => b.on), [false], "the charge is spent with the shot");
  const dmg = new CPRDamageRoll("6d6");
  await Arsenal.preRoll(tube, dmg);
  assert.equal(dmg.formula, "6d6", "the damage is the grenades' own, rolled for each target");
  assert.match(JSON.stringify(Arsenal.pending.tag), /roll this damage again for each target/i);
  // The next shot is an ordinary one.
  tube.system.magazine.value = 5;
  const next = new CPRAttackRoll([]);
  Arsenal.preDialog(tube, next);
  await Arsenal.preRoll(tube, next);
  assert.equal(Arsenal.pending.tag.volley, undefined);
  assert.equal(tube.system.magazine.value, 5);
});

test("Spatial Mapping, Data Tunnelling and Vulnerability Analytics: each behind its chip, each with its dice", async () => {
  const soft = (id, more = {}) => ({ software: id, sw: [], ...more });
  const on = (id, sw, more = {}) => ({ software: id, sw: [sw], ...more });
  assert.equal(fold(null, [{ name: "Spatial Mapping" }], soft("spatial", { leaper: false })), null, "no Jump Boosters or Reinforced Tendons");
  assert.deepEqual(fold(null, [{ name: "Spatial Mapping" }], soft("spatial", { leaper: true })).switches.map((s) => [s.id, s.once, s.fight, s.needs]), [["leap", true, true, "recentHit"]]);
  const leap = fold(null, [{ name: "Spatial Mapping" }], on("spatial", "leap", { leaper: true }));
  assert.deepEqual([leap.dice, leap.ablate.extra], [2, 2]);
  const wire = fold(null, [{ name: "Data Tunnelling" }], on("tunnelling", "tunnel"));
  assert.deepEqual([wire.dice, wire.switches[0].needs, wire.remind.map((r) => r.on)], [1, undefined, ["damage"]]);
  const spot = fold(null, [{ name: "Vulnerability Analytics" }], on("vulnerability", "weakSpot", { explosive: false, mode: "single" }));
  assert.deepEqual([spot.attackMod, spot.dice, spot.ablate.extra, spot.remind.map((r) => r.on)], [-4, 2, 2, ["autofire", "crit"]]);
  assert.equal(fold(null, [{ name: "Vulnerability Analytics" }], on("vulnerability", "weakSpot", { explosive: false, mode: "aimed" })).attackMod, undefined, "not on an Aimed Shot");
  assert.equal(fold(null, [{ name: "Vulnerability Analytics" }], soft("vulnerability", { explosive: true })), null);
  // In the eye, it rides whatever weapon the wielder attacks with.
  const eye = crew("Analyst", [
    weapon("w1", "Lexington", { weaponType: "heavyPistol", damage: "3d6" }),
    chrome("s1", "Targeting Scope", { installedItems: { list: ["e1"] } }),
    { ...upgrade("e1", "Vulnerability Analytics"), system: { type: "cyberware", modifiers: {}, installedItems: { list: [] } } },
    chrome("c1", "Combat Software (Vulnerability Analytics)")
  ]);
  const gun = eye.items.get("w1");
  assert.deepEqual(Attachments.buttons(gun, eye).map((b) => b.key), ["sw:w1:weakSpot"]);
  assert.equal(await Arsenal.toggle(eye, gun, "switch", { id: "weakSpot" }), true);
  const atk = new CPRAttackRoll([]);
  Arsenal.preDialog(gun, atk);
  assert.deepEqual(atk.mods.map((m) => m.value), [-4]);
  await Arsenal.preRoll(gun, atk);
  const dmg = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(gun, dmg);
  assert.deepEqual([dmg.formula, dmg.rollCardExtraArgs.ablationValue], ["5d6", 3]);
  assert.ok(Arsenal.pending.tag.critFitted.some((t) => /three times/.test(t)));
});

test("leftovers: a Tower Style shield weighs on whoever carries it; Blazing Fury is a switch on bare hands; Twin-Linked and a Gun Shield Mount say their rule", async () => {
  const shield = (equipped) => [{ _id: "s1", name: "Bulletproof Shield", type: "armor", system: { isShield: true, equipped, installedItems: { list: ["t1"] } } }, { ...upgrade("t1", "Tower Style"), system: { type: "armor" } }];
  assert.equal(towerCarried(shield("equipped")), "Bulletproof Shield");
  assert.equal(towerCarried(shield("carried")), "Bulletproof Shield");
  assert.equal(towerCarried(shield("owned")), null);
  const tank = crew("Tank", shield("equipped"));
  await Equipped.sync(tank);
  assert.deepEqual(Conditions.effects(tank, TOWER)[0].changes.map((c) => [c.key, Number(c.value)]), [["system.stats.ref.value", -1], ["system.stats.dex.value", -1], ["system.stats.move.value", -1]]);
  tank.items.get("s1").system.equipped = "owned";
  await Equipped.sync(tank);
  assert.equal(Conditions.has(TOWER, tank), false);

  const brawler = crew("Fury", [weapon("f1", "Unarmed", { isRanged: false, weaponType: "unarmed", weaponSkill: "Brawling", damage: "2d6" }), weapon("w2", "Lexington", { weaponType: "heavyPistol" }), chrome("h1", "Blazing Fury Cyberhands")]);
  const fist = brawler.items.get("f1");
  assert.deepEqual(Attachments.buttons(fist, brawler).map((b) => b.key), ["sw:f1:fury"]);
  assert.deepEqual(Attachments.buttons(brawler.items.get("w2"), brawler), [], "not for a gun");
  await Arsenal.toggle(brawler, fist, "switch", { id: "fury" });
  const atk = new CPRAttackRoll([]);
  Arsenal.preDialog(fist, atk);
  assert.deepEqual(atk.mods.map((m) => m.value), [-4]);
  await Arsenal.preRoll(fist, atk);
  // No Evasion roll to read and nobody says the margin (the test's dialog answers nothing): the rule is said, the dice stand.
  await Arsenal.preRoll(fist, new CPRDamageRoll("2d6"));
  assert.ok(Arsenal.pending.tag.fitted.some((t) => /halve this damage/.test(t)));

  const twins = crew("Twins", [weapon("w1", "Ajax", {}, ["u1"]), weapon("w2", "Lexington", {}, ["u2"]), upgrade("u1", "Twin-Linked"), upgrade("u2", "Twin-Linked")]);
  assert.deepEqual(Attachments.specials(twins.items.get("w1"), twins).switches.map((x) => x.id), ["linked"], "a switch, with another one in hand");
  twins.items.get("w2").system.equipped = "carried";
  assert.equal(Attachments.specials(twins.items.get("w1"), twins), null, "one in hand: nothing to link");
  const mount = crew("Mount", [weapon("w1", "Ajax", {}, ["u1"]), upgrade("u1", "Gun Shield Mount")]);
  assert.deepEqual(Attachments.specials(mount.items.get("w1"), mount).switches.map((s) => [s.id, s.card]), [["gunShield", true]]);
  // Porcupine Hands: one volley, then spent until reloaded.
  const hands = crew("Spines", [chrome("p1", "Porcupine Hands")]);
  assert.equal(catalog(hands).chrome.find((e) => e.key === "gear:porcupine").label, "Porcupine Hands");
  await Gear.run(hands, ["porcupine"]);
  assert.match(chat.at(-1).content, /lets the Porcupine Hands go/);
  assert.equal(catalog(hands).chrome.find((e) => e.key === "gear:porcupine").alert, true);
  await Gear.run(hands, ["porcupine"]);
  assert.equal(hands.flags[M].porcupineSpent, false);
});

test("every attachment the table names still matches, and no string these rules use is missing", () => {
  for (const def of ATTACHMENTS) assert.doesNotThrow(() => new RegExp(def.match, "i"), def.id);
  const keys = [];
  for (const def of ATTACHMENTS) for (const r of def.rules) {
    for (const x of r.set?.remind ?? []) keys.push(`Arsenal.Attachment.${x.key}`);
    if (r.set?.switch) keys.push(`Arsenal.Switch.${r.set.switch.id}`);
    if (r.set?.switch?.card) keys.push(`Arsenal.SwitchCard.${r.set.switch.id}.Title`, `Arsenal.SwitchCard.${r.set.switch.id}.Body`);
    if (r.set?.switch?.needs) keys.push(`Arsenal.SwitchNeeds.${r.set.switch.needs}`);
  }
  keys.push("Arsenal.SwitchNeeds.fight", "Arsenal.Note.firstAblate", "Arsenal.Note.damageMod", "Arsenal.Mod.fitted", "Gear.Hud.Software", "Gear.Hud.Porcupine", "Gear.Hud.PorcupineReload", "Gear.Card.Porcupine.Title", "Gear.Card.Porcupine.Body", "Gear.Card.PorcupineReload.Title", "Gear.Card.PorcupineReload.Body", "Hack.Card.CritRolled");
  for (const k of keys) game.i18n.localize(`NEONCOMBAT.${k}`);
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});
