/** What's fitted to a weapon adds to its rules: the attachment table, its gates, holders, and the small data edits beside it. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, registerSettings, settle, asGM, missingKeys } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const SYS = "cyberpunk-red-core";
const Settings = await registerSettings();
game.socket.emit = () => {};
globalThis.canvas ??= { ready: true, scene: { id: "sc1" }, dimensions: { size: 100, distance: 2 }, grid: { size: 100 }, tokens: { placeables: [], controlled: [], get: () => null }, walls: { placeables: [] } };

const { ATTACHMENTS, attachmentDef, attachmentName, attachmentRules, mergeSpecials, gateHolds, variantOf } = await import("../scripts/arsenal/attachments-data.js");
const { Attachments } = await import("../scripts/arsenal/attachments.js");
const { parseSpecials, specialMods, CAPACITY } = await import("../scripts/arsenal/specials.js");
const { Rebuilds, GUN_LINK, LINK } = await import("../scripts/arsenal/rebuilds.js");
const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { CPR } = await import("../scripts/cpr.js");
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
class CPRSuppressiveFireRoll extends CPRAttackRoll {}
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
const upgrade = (id, name, extra = {}) => ({ _id: id, name, type: "itemUpgrade", system: { type: "weapon", modifiers: {}, installedItems: { list: extra.holds ?? [] } }, flags: extra.flags ?? {} });
function crew(name, items) {
  const actor = makeActor({ name }, items);
  for (const i of actor.items) i.actor = actor;
  return actor;
}
const text = (key, name) => `${name}|${key}`;
const fold = (base, names, ctx = {}) => {
  const ups = names.map((n) => (typeof n === "string" ? { name: n } : n));
  const { rules, twoHandSwitch } = attachmentRules(ups, { base, ...ctx });
  return mergeSpecials(base, rules, text, { twoHandSwitch });
};

beforeEach(async () => {
  asGM(true);
  game.user.targets = new Set();
  for (const [k, v] of Object.entries({ arsenalRebuilds: true, arsenalRebuildConditions: true })) await Settings.set(k, v);
});

test("the table knows the pack's names, whatever the case, a quality in front or a variant after; near names are someone else's", () => {
  const pack = ["Auto-Compensator", "Bleedout", "Buffer Stock", "Firecracker", "Foregrip", "Hackatomy", "Haemocide", "Headhopper", "Headtoll", "K.O.", "Kneel!", "Mag Coupler",
    "Match Trigger", "Multi-Ammo Selector", "Multi-Purpose Muzzle Device", "Shuffler", "Slice 'Em Up", "Solvent", "Supercharger", "Vivisector", "Zenith", "Critochet", "Pyro",
    "Swiss Cheese", "Severance", "Oppressor", "Cyclone", "Improved Silencer", "Covert Build", "Elegant Speed", "Serrated Edge", "Spring Loaded", "Quick-Draw Servo",
    "Modified Plating (Electric / Thermal / Toxic)"];
  for (const n of pack) assert.ok(attachmentDef(n), n);
  assert.equal(new Set(pack.map((n) => attachmentDef(n).id)).size, pack.length, "each its own entry");
  assert.equal(new Set(ATTACHMENTS.map((d) => d.id)).size, ATTACHMENTS.length);
  assert.equal(attachmentDef("FOREGRIP (Excellent)").id, "foregrip");
  assert.equal(attachmentDef("Excellent Quality Foregrip").id, "foregrip");
  assert.equal(attachmentDef("Slice ’Em Up").id, "sliceEmUp", "a curly quote");
  assert.equal(attachmentDef("K.O. (Poor)").id, "ko");
  assert.equal(attachmentName("  Poor   Zenith "), "zenith");
  for (const n of ["Tangled Foregrip", "Silencer", "Slice 'N Dice", "Pyrotechnic Launcher", "Kobold Grip", "Smartgun Link", "Zenithal Sight", ""]) assert.equal(attachmentDef(n), null, n);
  // Every reminder has its words.
  for (const d of ATTACHMENTS) for (const r of d.rules) {
    for (const x of r.set.remind ?? []) assert.notEqual(game.i18n.localize(`NEONCOMBAT.Arsenal.Attachment.${x.key}`), `NEONCOMBAT.Arsenal.Attachment.${x.key}`, x.key);
    if (r.set.check) assert.notEqual(game.i18n.localize(`NEONCOMBAT.Arsenal.Attachment.${r.set.check.key}`), `NEONCOMBAT.Arsenal.Attachment.${r.set.check.key}`);
  }
  for (const k of ["Note.fitted", "Note.critFitted", "Note.gunNoLink", "ReloadRule.half"]) assert.notEqual(game.i18n.localize(`NEONCOMBAT.Arsenal.${k}`), `NEONCOMBAT.Arsenal.${k}`, k);
});

test("gates: a rule holds only when the moment says so, and one it can't answer doesn't", () => {
  assert.ok(gateHolds({}, {}));
  assert.ok(gateHolds({ twoHands: true }, { twoHands: true }) && !gateHolds({ twoHands: true }, {}));
  assert.ok(gateHolds({ flavor: "smart", ammoType: "smart" }, { flavor: "smart", ammoType: "smart" }));
  assert.ok(!gateHolds({ flavor: "smart", ammoType: "smart" }, { flavor: "smart", ammoType: "basic" }));
  assert.ok(gateHolds({ leg: false }, { leg: false }) && !gateHolds({ leg: false }, { leg: true }) && !gateHolds({ leg: false }, {}), "an attack roll has no location yet");
  assert.ok(gateHolds({ hands: 1, excellent: false }, { hands: 1, excellent: false }) && !gateHolds({ hands: 1, excellent: false }, { hands: 2, excellent: false }));
  assert.ok(gateHolds({ ammoVariety: ["shotgunShell"] }, { ammoVariety: "shotgunShell" }) && !gateHolds({ ammoVariety: "shotgunShell" }, { ammoVariety: "shotgunSlug" }));
  assert.ok(gateHolds({ hostHas: "throughCover" }, { base: { throughCover: true } }) && !gateHolds({ hostHas: "throughCover" }, { base: null }));
  assert.ok(gateHolds({ with: "laser sight" }, { names: ["foregrip", "laser sight"] }, { name: "Foregrip" }) && !gateHolds({ with: "laser sight" }, { names: ["foregrip"] }, { name: "Foregrip" }));
  assert.ok(gateHolds({ without: "improved silencer" }, { names: ["covert build"] }, { name: "Covert Build" }) && !gateHolds({ without: "improved silencer" }, { names: ["covert build", "improved silencer"] }, { name: "Covert Build" }));
  assert.ok(gateHolds({ notWeaponType: "bow" }, { weaponType: "shotgun" }) && !gateHolds({ notWeaponType: "bow" }, { weaponType: "bow" }));
  assert.equal(variantOf({ name: "Modified Plating (Electric / Thermal / Toxic)" }), null, "not chosen");
  assert.equal(variantOf({ name: "Modified Plating (Thermal)" }), "thermal");
  assert.equal(variantOf({ name: "Modified Plating (Electric / Thermal / Toxic)", variant: "Thermal" }), "thermal", "a flag on the item");
});

test("folding: numbers add to the card's, Aimed Shot dice take the best attachment, ablation stacks, booleans switch on", () => {
  assert.equal(mergeSpecials(null, []), null);
  const base = parseSpecials(desc("Ablates 2 extra SP (3 charged). Critical Injuries deal +3 Bonus Damage (8). +1 to Aimed Shots and Autofire.").value);
  assert.equal(mergeSpecials(base, []), base, "nothing fitted: the card's own, untouched");
  const out = fold(base, ["Auto-Compensator", "Multi-Purpose Muzzle Device", "Bleedout", "Serrated Edge", "Spring Loaded", "Firecracker", "Zenith", "Quick-Draw Servo", "Match Trigger"]);
  assert.equal(out.autofireMod, 3, "the card's +1 and one each");
  assert.equal(out.critBonus, 8);
  assert.deepEqual(out.ablate, { extra: 5, charged: 6 });
  assert.equal(out.firstShot, 2);
  assert.equal(out.aimedDodge, -1);
  assert.equal(out.throughCover, true);
  assert.deepEqual(base.ablate, { extra: 2, charged: 3 }, "the card's own rules aren't written over");
  // Headtoll and Headhopper: the best of them, on top of the card's own; Headhopper only with Improved Smart rounds in a Smart gun.
  assert.equal(fold(null, ["Headtoll", "Headhopper"], { flavor: "smart", ammoType: "smart" }).aimedDice, 1, "they don't stack");
  assert.equal(fold({ aimedDice: 1 }, ["Headtoll"]).aimedDice, 2);
  assert.equal(fold(null, ["Headhopper"], { flavor: "smart", ammoType: "basic" }), null);
  assert.equal(fold(null, ["Headhopper"], { flavor: "power", ammoType: "smart" }), null);
  // Haemocide, a Supercharger (never dearer than a free charge), a Multi-Ammo Selector.
  assert.deepEqual(fold(null, ["Haemocide"]), { attackMod: -2, noAimed: true });
  assert.equal(specialMods(fold({ attackMod: -1 }, ["Haemocide"]), { name: "x" })[0].value, -3);
  assert.equal(fold(null, ["Supercharger"]).chargeCost, "half");
  assert.equal(fold({ chargeCost: "free" }, ["Supercharger"]).chargeCost, "free");
  assert.equal(fold(null, ["Multi-Ammo Selector"]).mixed, 3);
  assert.equal(fold({ mixed: 2 }, ["Multi-Ammo Selector"]).mixed, 5, "added to the gun's own");
});

test("folding: two hands, reloads, checks and effects, and the reminders by the roll that brings them up", () => {
  // Buffer Stock: with the switch on, one more Autofire die and the lowest dropped; off, the switch is still offered.
  assert.equal(fold(null, ["Buffer Stock"], { twoHands: true }).autofireDrop, "3d6dl1");
  assert.equal(fold({ autofireDrop: "3d6dl1" }, ["Buffer Stock"], { twoHands: true }).autofireDrop, "4d6dl1");
  assert.deepEqual(fold(null, ["Buffer Stock"], { twoHands: false }), { twoHandSwitch: true });
  // A Foregrip: a one-handed gun is Excellent in two hands; one that is already gets +1 to Aimed Shots and Autofire; a two-handed gun only with a Laser Sight.
  assert.deepEqual(fold(null, ["Foregrip"], { hands: 1, excellent: false }).twoHanded, { attack: 1, aimed: 0, autofire: 0 });
  assert.deepEqual(fold(null, ["Foregrip"], { hands: 1, excellent: true }).twoHanded, { attack: 0, aimed: 1, autofire: 1 });
  assert.equal(fold(null, ["Foregrip"], { hands: 2, excellent: false }), null);
  assert.deepEqual(fold(null, ["Foregrip", "Laser Sight"], { hands: 2, excellent: false }).twoHanded, { attack: 0, aimed: 1, autofire: 1 });
  const fine = parseSpecials(desc("Excellent Quality two-handed.").value);
  assert.deepEqual(fold(fine, ["Foregrip"], { hands: 1, excellent: true }).twoHanded, { attack: 1, aimed: 1, autofire: 1 }, "Excellent Quality's +1 once");
  // Reloads: a Mag Coupler's Move Action reload; a Shuffler only on top of one.
  assert.deepEqual(fold(null, ["Mag Coupler"]).reload, { actions: 1, move: "twoHanded" });
  assert.equal(fold(null, ["Shuffler"]), null, "nothing to shuffle");
  assert.deepEqual(fold(null, ["Shuffler", "Mag Coupler"]).reload, { actions: 2, move: "twoHanded", half: true }, "whichever was fitted first");
  assert.deepEqual(fold(parseSpecials(desc("With one hand free, reload by giving up your Move Action.").value), ["Shuffler", "Mag Coupler"]).reload, { actions: 2, move: "oneHand", half: true }, "the card's own way stays");
  // K.O.: a hit to the head; its check and the Prone button, unless the card has its own. BODY requirements go up by 1.
  assert.equal(fold(null, ["K.O."], { head: false }), null);
  const ko = fold(null, ["K.O."], { head: true });
  assert.deepEqual(ko.check, { dv: 13, skill: "Athletics", text: "K.O.|ko", fitted: true });
  assert.deepEqual(ko.effect, { id: "prone", dv: 13, skill: "Athletics", own: true });
  const burns = fold(parseSpecials(desc("Sets what it damages Strongly On Fire.").value), ["K.O."], { head: true });
  assert.equal(burns.effect.id, "onFireStrong");
  assert.equal(fold(parseSpecials(desc("BODY 13+ (or 11+ and Prone) unless mounted.").value), ["K.O."]).bodyReq.body, 14);
  assert.equal(fold(parseSpecials(desc("BODY 13+ (or 11+ and Prone) unless mounted.").value), ["K.O."]).bodyReq.proneBody, 12);
  // Reminders, each on its roll.
  const on = (names, ctx) => (fold(null, names, ctx)?.remind ?? []).map((r) => `${r.on}:${r.text}`);
  assert.deepEqual(on(["Slice 'Em Up", "Hackatomy", "Kneel!"], { leg: false }), ["crit:Slice 'Em Up|sliceEmUp", "crit:Hackatomy|hackatomy"]);
  assert.deepEqual(on(["Hackatomy", "Kneel!"], { leg: true }), ["crit:Kneel!|kneel"]);
  assert.deepEqual(on(["Vivisector"], { ammoVariety: "shotgunSlug" }), []);
  assert.deepEqual(on(["Vivisector"], { ammoVariety: "shotgunShell" }), ["crit:Vivisector|vivisector"]);
  assert.deepEqual(on(["Critochet"], { ricochet: false }), []);
  assert.deepEqual(on(["Critochet"], { ricochet: true }), ["crit:Critochet|critochet"]);
  assert.deepEqual(on(["Solvent"], { excellent: false }), [], "Excellent Quality only");
  assert.deepEqual(on(["Solvent"], { excellent: true }), ["damage:Solvent|solvent"]);
  assert.deepEqual(on(["Severance", "Oppressor", "Cyclone", "Improved Silencer"]), ["aimedDamage:Severance|severance", "suppressive:Oppressor|oppressor", "damage:Cyclone|cyclone", "attack:Improved Silencer|improvedSilencer"]);
  assert.deepEqual(on(["Covert Build"], { ranged: true, explosive: false, weaponType: "heavyPistol" }), ["attack:Covert Build|improvedSilencer"]);
  assert.deepEqual(on(["Covert Build"], { ranged: true, explosive: false, weaponType: "bow" }), []);
  assert.deepEqual(on(["Covert Build", "Improved Silencer"], { ranged: true, explosive: false, weaponType: "heavyPistol" }), ["attack:Improved Silencer|improvedSilencer"], "said once");
  assert.deepEqual(on(["Elegant Speed"], { speedware: true }), ["attack:Elegant Speed|elegantSpeed"]);
  assert.deepEqual(on(["Elegant Speed"], { speedware: false }), []);
  assert.ok(fold(null, ["Firecracker"]).remind === undefined && fold({ throughCover: true }, ["Firecracker"], {}).remind[0].on === "damage", "double damage to cover where the rounds already carried through");
  // Pyro and Swiss Cheese give up the Power Rebuild's Bonus Damage; Pyro's fire waits for a Critical Injury.
  const pyro = fold(null, ["Pyro"]);
  assert.ok(pyro.noPowerBonus && pyro.effect.crit && pyro.effect.id === "onFireMild" && pyro.remind[0].on === "crit");
  const swiss = fold(null, ["Swiss Cheese"]);
  assert.ok(swiss.noPowerBonus && !swiss.ablate && swiss.remind[0].on === "crit", "a line, not a number: the SP ablated is set before the dice");
  // Modified Plating: Thermal ablates 1 more; unchosen, a line.
  assert.deepEqual(fold(null, ["Modified Plating (Thermal)"]), { ablate: { extra: 1, charged: null } });
  assert.equal(fold(null, ["Modified Plating (Electric / Thermal / Toxic)"]).remind[0].on, "damage");
  assert.equal(fold(null, ["Modified Plating (Toxic)"]), null);
});

test("what's fitted inside a holder counts, however deep, and once", () => {
  const solo = crew("Fury", [
    weapon("w1", "Lexington", { weaponType: "heavyPistol" }, ["u1", "u2", "a1"]),
    upgrade("u1", "Magrail Kit", { holds: ["u3", "u4"] }),
    upgrade("u2", "Bleedout"),
    upgrade("u3", "Zenith"),
    upgrade("u4", "Variable Scope Mount", { holds: ["u5", "u1"] }),
    upgrade("u5", "Sniping Scope", { flags: { "cpr-neon-at-home": { rebuildTier: "Upgraded" } } }),
    { _id: "a1", name: "Basic Ammo", type: "ammo", system: { variety: "heavyPistol", type: "basic", amount: 9 } },
    upgrade("u9", "Headtoll")
  ]);
  const list = Rebuilds.upgradesOf(solo.items.get("w1"), solo);
  assert.deepEqual(list.map((u) => [u.name, u.inside ?? null]), [["Magrail Kit", null], ["Zenith", "Magrail Kit"], ["Variable Scope Mount", "Magrail Kit"], ["Sniping Scope", "Variable Scope Mount"], ["Bleedout", null]]);
  assert.equal(list.find((u) => u.name === "Sniping Scope").tier, "Upgraded");
  const sp = Attachments.specials(solo.items.get("w1"), solo);
  assert.deepEqual(sp, { critBonus: 5, firstShot: 1, bands: [{ min: 51, modes: ["single", "aimed"], group: "far", value: 1, scope: true, name: "Sniping Scope" }] }, "the one in the kit, the one on the gun, the scope in the mount; not the one in the bag");
  assert.equal(Attachments.specials(crew("Bare", [weapon("w1", "Lexington")]).items.get("w1")), null);
});

test("on the rolls: an attachment's modifier by the weapon's name, its dice and ablation on the damage, its lines on the card that brings them up", async () => {
  const fury = crew("Fury", [
    weapon("w1", "Ajax", { weaponType: "assaultRifle", damage: "5d6", handsReq: 2, fireModes: { autoFire: 4, suppressiveFire: true }, magazine: { value: 25, max: 25 } }, ["u1", "u2", "u3", "u4", "u5"]),
    upgrade("u1", "Auto-Compensator"), upgrade("u2", "Buffer Stock"), upgrade("u3", "Oppressor"), upgrade("u4", "Headtoll"), upgrade("u5", "Improved Silencer")
  ]);
  fury.isOwner = true;
  const gun = fury.items.get("w1");
  const single = new CPRAttackRoll([]);
  Arsenal.preDialog(gun, single);
  assert.equal(single.mods.length, 0, "a Single Shot: nothing");
  await Arsenal.preRoll(gun, single);
  assert.deepEqual(Arsenal.pending.tag.fitted, ["Improved Silencer: silenced. Hearing the shot takes −2 to Perception (−4 with Subsonic ammo)."]);
  fury.flags[SYS] = { "firetype-w1": "autofire" };
  const auto = new CPRAutofireRoll([]);
  Arsenal.preDialog(gun, auto);
  assert.deepEqual(auto.mods.map((m) => [m.id, m.value, m.source]), [[`${M}-special`, 1, "Ajax"]]);
  // Autofire damage: 2d6 as ever until the Two hands switch is on; then 3d6, the lowest dropped.
  const d1 = new CPRDamageRoll("2d6", { isAutofire: true });
  await Arsenal.preRoll(gun, d1);
  assert.equal(d1.formula, "2d6");
  const { catalog } = await import("../scripts/hud/catalog.js");
  assert.ok(catalog(fury).weapons[0].buttons.some((b) => b.key === "2h:w1"), "the switch is offered for the stock");
  assert.equal(await Arsenal.toggle(fury, gun, "twoHands"), true);
  const d2 = new CPRDamageRoll("2d6", { isAutofire: true });
  await Arsenal.preRoll(gun, d2);
  assert.equal(d2.formula, "3d6dl1");
  assert.equal(Arsenal.pending.tag.dropLowest, "3d6dl1");
  // Suppressive Fire: the Oppressor's line. An Aimed Shot's damage: Headtoll's die.
  fury.flags[SYS] = { "firetype-w1": "suppressive" };
  await Arsenal.preRoll(gun, new CPRSuppressiveFireRoll([]));
  assert.ok(Arsenal.pending.tag.fitted.some((t) => t.startsWith("Oppressor:")));
  fury.flags[SYS] = { "firetype-w1": "aimed" };
  const d3 = new CPRDamageRoll("5d6", { location: "head" });
  await Arsenal.preRoll(gun, d3);
  assert.equal(d3.formula, "6d6");
  assert.equal(Arsenal.pending.tag.aimedDice, 1);

  // Chrome with enhancements: a Mantis Blade that's Spring Loaded and Serrated, with a K.O. and a Severance on it.
  const borg = crew("Borg", [
    { _id: "c1", name: "Mantis Blades", type: "cyberware", system: { isWeapon: true, isInstalled: true, isRanged: false, weaponType: "heavyMelee", damage: "3d6", installedItems: { list: ["e1", "e2", "e3", "e4", "e5"] } } },
    upgrade("e1", "Spring Loaded"), upgrade("e2", "Serrated Edge"), upgrade("e3", "K.O."), upgrade("e4", "Severance"), upgrade("e5", "Haemocide")
  ]);
  borg.isOwner = true;
  const blade = borg.items.get("c1");
  const swing = new CPRAttackRoll([]);
  Arsenal.preDialog(blade, swing);
  assert.equal(swing.mods[0].value, -2, "Haemocide");
  const { Run } = await import("../scripts/hud/run.js");
  assert.ok(!catalog(borg).weapons[0].buttons.some((b) => b.key === "aim:c1"), "and no Aimed Shots");
  assert.equal(await Run.action(borg, "aim:c1"), null);
  const cut = new CPRDamageRoll("3d6");
  await Arsenal.preRoll(blade, cut);
  assert.equal(cut.rollCardExtraArgs.ablationValue, 3, "1, and 1 more from each");
  assert.equal(Arsenal.pending.tag.effect, undefined, "not at the head: no K.O.");
  assert.equal(Arsenal.pending.tag.fitted, undefined);
  // (Haemocide rules out Aimed Shots; without it, an Aimed Shot at the head brings both up.)
  blade.system.installedItems.list = ["e1", "e2", "e3", "e4"];
  borg.flags[SYS] = { "firetype-c1": "aimed" };
  const head = new CPRDamageRoll("3d6", { location: "head" });
  await Arsenal.preRoll(blade, head);
  assert.deepEqual(Arsenal.pending.tag.effect, { id: "prone", dv: 13, skill: "Athletics", own: true });
  assert.equal(Arsenal.pending.tag.fitted.length, 2, "Severance on an Aimed Shot's damage, and the K.O.'s check");
  assert.ok(Arsenal.pending.tag.fitted.some((t) => t.startsWith("K.O.:")) && Arsenal.pending.tag.fitted.some((t) => t.startsWith("Severance:")));
  assert.equal(Arsenal.pending.tag.check, undefined, "not said as the weapon's own rule");
});

test("Power Rebuild mods: Pyro and Swiss Cheese trade its +5 Bonus Damage away; Critochet speaks up after a ricochet", async () => {
  const mk = (name, fitted) => {
    const a = crew(name, [weapon("w1", "Overture (Power)", { weaponType: "vHeavyPistol", damage: "4d6" }, fitted.map((_, i) => `u${i}`)), ...fitted.map((n, i) => upgrade(`u${i}`, n))]);
    a.isOwner = true;
    return a;
  };
  const plain = mk("Plain", []);
  const d0 = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(plain.items.get("w1"), d0);
  assert.equal(d0.bonusDamage, 10, "a Power gun's +5");
  const pyro = mk("Pyro", ["Pyro", "Critochet"]);
  const gun = pyro.items.get("w1");
  const d1 = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(gun, d1);
  assert.equal(d1.bonusDamage, 5, "given up");
  assert.equal(Arsenal.pending.tag.critBonus, 0, "so no Power crit on the card");
  assert.deepEqual(Arsenal.pending.tag.effect, { id: "onFireMild", crit: true });
  assert.deepEqual(Arsenal.pending.tag.critFitted.map((t) => t.split(":")[0]), ["Pyro"], "no ricochet: Critochet keeps quiet");
  // A ricochet, then its damage.
  await Rebuilds.toggleRicochet(pyro, gun);
  await Arsenal.preRoll(gun, new CPRAttackRoll([]));
  assert.equal(Arsenal.pending.tag.ricochet, true);
  assert.equal(Rebuilds.state(pyro, gun).ricochet, false, "the switch goes off");
  await Arsenal.preRoll(gun, new CPRDamageRoll("4d6"));
  assert.deepEqual(Arsenal.pending.tag.critFitted.map((t) => t.split(":")[0]), ["Pyro", "Critochet"]);
  await Arsenal.preRoll(gun, new CPRAttackRoll([]));
  await Arsenal.preRoll(gun, new CPRDamageRoll("4d6"));
  assert.deepEqual(Arsenal.pending.tag.critFitted.map((t) => t.split(":")[0]), ["Pyro"], "the next, straight shot");
  // With the Rebuild traits switched off there's no +5 to give up, and nothing goes below the plain 5.
  await Settings.set("arsenalRebuilds", false);
  const d2 = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(mk("Swiss", ["Swiss Cheese"]).items.get("w1"), d2);
  assert.equal(d2.bonusDamage, 5);
});

test("a link on the gun: a Smartgun Link or an Integrated Smartlink; the built-in one needs the shooter's own link", async () => {
  assert.ok(GUN_LINK.test("Smartgun Link") && GUN_LINK.test("Integrated Smartlink") && GUN_LINK.test("integrated smart link") && !GUN_LINK.test("Advanced Smartlink") && !GUN_LINK.test("Neuroport"));
  assert.ok(!LINK.test("Integrated Smartlink"), "it doesn't link anyone by itself");
  const mk = (name, link, chrome = []) => {
    const a = crew(name, [weapon("w1", "Lexington", { weaponType: "heavyPistol" }, ["u1"]), upgrade("u1", link), ...chrome]);
    a.isOwner = true;
    return a;
  };
  const port = { _id: "n1", name: "Neuroport", type: "cyberware", system: { isInstalled: true } };
  const linked = mk("Linked", "Integrated Smartlink", [port]);
  await Arsenal.preRoll(linked.items.get("w1"), new CPRAttackRoll([]));
  assert.equal(Arsenal.pending.tag.smartLink, true);
  assert.equal(Arsenal.pending.tag.gunNoLink, undefined);
  const loose = mk("Loose", "Integrated Smartlink");
  await Arsenal.preRoll(loose.items.get("w1"), new CPRAttackRoll([]));
  assert.equal(Arsenal.pending.tag.smartLink, false);
  assert.equal(Arsenal.pending.tag.gunNoLink, true);
  const old = mk("Old", "Smartgun Link");
  await Arsenal.preRoll(old.items.get("w1"), new CPRAttackRoll([]));
  assert.equal(Arsenal.pending.tag.smartLink, true, "as before");
  assert.equal(Arsenal.pending.tag.gunNoLink, undefined);
});

test("capacity attachments: the four magazines and a battery weapon's", () => {
  for (const n of ["Extended Magazine", "Drum Magazine", "Backpack Magazine", "Belt Box", "Belt-Box", "Expanded Battery"]) assert.ok(CAPACITY.test(n), n);
  for (const n of ["Smartgun Link", "Flared Magwell", "Mag Coupler", "2nd Amendment Blind Box Magazine", "Multi-Ammo Selector"]) assert.ok(!CAPACITY.test(n), n);
});

test("armor SP as the system soaks with it: an upgrade's SP counts, by adding or by override, less the ablation", () => {
  const armor = (upgrades, place = { sp: 11, ablation: 0 }) => ({ _id: "ar1", name: "Light Armorjack", type: "armor", system: { bodyLocation: { ...place }, headLocation: { ...place } }, upgrades });
  const worn = (item, tracked = 11) => {
    const a = makeActor({ name: "Worn", system: { externalData: { currentArmorBody: { value: tracked, id: "ar1" }, currentArmorHead: { value: tracked, id: "ar1" } } } }, [item]);
    const it = a.items.get("ar1");
    it.getTotalUpgradeValues = (key) => item.upgrades?.[key] ?? { type: "modifier", value: 0 };
    return a;
  };
  assert.deepEqual(CPR.armor(makeActor({ name: "Plain" })), { head: 11, body: 11 }, "no armor item to ask: the tracked value");
  assert.deepEqual(CPR.armor(worn(armor({}))), { head: 11, body: 11 });
  assert.deepEqual(CPR.armor(worn(armor({ bodySp: { type: "modifier", value: 1 }, headSp: { type: "modifier", value: 1 } }))), { head: 12, body: 12 }, "Carbon Plated");
  assert.deepEqual(CPR.armor(worn(armor({ bodySp: { type: "modifier", value: 1 } }, { sp: 11, ablation: 3 }), 8)), { head: 8, body: 9 });
  assert.equal(CPR.armor(worn(armor({ bodySp: { type: "modifier", value: 1 } }, { sp: 11, ablation: 12 }), 0)).body, 0, "ablated through the upgrade too");
  assert.equal(CPR.armor(worn(armor({ bodySp: { type: "override", value: 15 } }, { sp: 11, ablation: 2 }), 9)).body, 13);
  const broken = worn(armor({}));
  broken.items.get("ar1").getTotalUpgradeValues = () => { throw new Error("no"); };
  assert.equal(CPR.armor(broken).body, 11);
});

test("chrome that makes its bearer immune, or heals more: Brimstone Coating, Level Damper, a Universal Booster; a Cyber-Mask is breathing gear", async () => {
  const { BY_ID } = await import("../scripts/conditions/data.js");
  for (const id of ["onFireMild", "onFireStrong", "onFireDeadly"]) assert.deepEqual(BY_ID[id].immune, { items: ["Brimstone Coating"] }, id);
  for (const id of ["deaf", "qhSonicShock"]) assert.deepEqual(BY_ID[id].immune, { items: ["Level Damper"] }, id);
  const chrome = (id, name) => ({ _id: id, name, type: "cyberware", system: { isInstalled: true } });
  const borg = makeActor({ name: "Borg", system: { derivedStats: { hp: { value: 20, max: 40 } } } }, [chrome("c1", "FBC Brimstone Coating"), chrome("c2", "Level Damper"), chrome("c3", "Universal Booster")]);
  await Conditions.add(["onFireStrong", "deaf", "qhSonicShock"], borg);
  await settle();
  assert.deepEqual(Conditions.active(borg).map((c) => c.id), []);
  await Conditions.add("speedheal", borg);
  await settle();
  assert.equal(borg.system.derivedStats.hp.value, 36, "6 BODY + 5 WILL, and 5 more");
  const meat = makeActor({ name: "Meat", system: { derivedStats: { hp: { value: 20, max: 40 } } } });
  await Conditions.add(["onFireMild", "deaf", "speedheal"], meat);
  await settle();
  assert.deepEqual(Conditions.active(meat).map((c) => c.id).sort(), ["deaf", "onFireMild", "speedheal"]);
  assert.equal(meat.system.derivedStats.hp.value, 31);

  const { breathingGear, Sources } = await import("../scripts/environment/sources.js");
  assert.ok(Settings.list("gearBreathing").includes("Cyber-Mask"));
  assert.deepEqual(breathingGear(["Nasal Filters", "Anti-Smog Breathing Mask", "Anti-Smog Mask"]), ["Nasal Filters", "Anti-Smog Breathing Mask", "Anti-Smog Mask", "Cyber-Mask"], "a world still on the old list");
  assert.deepEqual(breathingGear(["Nasal Filters"]), ["Nasal Filters"], "a GM's own list is theirs");
  const masked = makeActor({ name: "Masked" }, [chrome("c1", "Cyber-Mask")]);
  assert.equal(Sources.gear(masked).breathing, true);
  await Settings.set("gearBreathing", "Nasal Filters, Anti-Smog Breathing Mask, Anti-Smog Mask");
  assert.equal(Sources.gear(masked).breathing, true);
  await Settings.set("gearBreathing", "Nasal Filters");
  assert.equal(Sources.gear(masked).breathing, false);
  await Settings.set("gearBreathing", "Nasal Filters, Anti-Smog Breathing Mask, Anti-Smog Mask, Cyber-Mask");
});

test("sight read from a card: LL/IR/UV is all three; what a cloak hides from isn't what its wearer sees", async () => {
  const { modesOf } = await import("../scripts/senses/senses-data.js");
  const card = (name, t) => ({ name, description: `<p>${t}</p>` });
  assert.deepEqual(modesOf(card("Cockatrice Optics", "A pair of cybereyes, each with 2 slots and fixed Color Shift, Image Enhance and LL/IR/UV (removing them destroys the eyes).")), ["lowlight", "infrared", "uv"]);
  assert.deepEqual(modesOf(card("FBC Chameleon Coating", "FBC only. After 1 minute still (10 Rounds with 2 installs, 3 Rounds with 3), cloak from all sight incl. LL/IR/UV. Only watchers at Alert or higher may try a DV17 Perception Check to spot you.")), []);
  assert.deepEqual(modesOf(card("Optical Camo", "2 slots. Activate as an Action: hidden from all sight, LL/IR/UV included, for 1 minute.")), []);
  assert.deepEqual(modesOf(card("Low Light / Infrared / UV", "Cybereye option.")), ["lowlight", "infrared", "uv"]);
  assert.deepEqual(modesOf(card("Infrared Nightvision Scope", "See heat through the gun.")), ["infrared"]);
  assert.deepEqual(modesOf(card("Smart Glasses", "Hold a cloak over one arm. Built-in Low Light / Infrared / UV.")), ["lowlight", "infrared", "uv"], "only the sentence about hiding is left out");
  assert.deepEqual(modesOf(card("IR/UV Laser Sight", "Seen only with IR or UV.")), []);
});

test("vehicle and deck one-liners: Hardwired Locks, a Crash Control System, a KRASH Barrier, Hardened Circuitry", async () => {
  const { securityDv, driverKit } = await import("../scripts/chase/rides.js");
  assert.deepEqual([securityDv(["Security Upgrade", "Hardwired Locks"]), securityDv(["Hardwired Locks", "Security Upgrade (Advanced)"]), securityDv(["Hardwired Locks"]), securityDv(["Security Upgrade"])], [17, 23, null, 15]);
  assert.equal(driverKit(["Security Upgrade (Complex)", "Hardwired Locks"]).security, 19);
  const ChaseRules = await import("../scripts/chase/rules.js");
  assert.ok(ChaseRules.crashControl(["NOS", "Crash Control System"]) && ChaseRules.crashControl("Combat Plow Crash Control System") && !ChaseRules.crashControl(["NOS"]) && !ChaseRules.crashControl());
  const HackRules = await import("../scripts/hack/rules.js");
  assert.equal(HackRules.holdsOn(["QKRASH Net", "KRASH Barrier"]), "KRASH Barrier");
  assert.equal(HackRules.holdsOn(["QKRASH Net", "Qkrash Barrier"]), null);
  assert.equal(HackRules.holdsOn([]), null);
  const hw = [{ type: "itemUpgrade", name: "Hardened Circuitry" }];
  assert.equal(HackRules.shieldAgainst("qkrash", hw), "Hardened Circuitry");
  assert.equal(HackRules.shieldAgainst("poisonpointers", hw), "Hardened Circuitry");
  assert.equal(HackRules.shieldAgainst("overheat", hw), null);
  assert.equal(HackRules.shieldAgainst("qkrash", [{ type: "itemUpgrade", name: "Override Lock" }]), null);
  for (const k of ["Ride.Card.CrashControl", "Chase.Card.CrashControl", "Hack.Card.Barrier"]) assert.notEqual(game.i18n.localize(`NEONCOMBAT.${k}`), `NEONCOMBAT.${k}`, k);
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});
