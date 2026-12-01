/** A Linked Attack (Twin-Linked guns fired as one) and a Blazing Fury's damage, by how far it beat the Evasion. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, asGM, missingKeys, notes, chat, registry } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const SYS = "cyberpunk-red-core";
const Settings = await registerSettings();
game.socket.emit = () => {};
globalThis.canvas ??= { ready: true, scene: { id: "sc1" }, dimensions: { size: 100, distance: 2 }, grid: { size: 100 }, tokens: { placeables: [], controlled: [], get: () => null }, walls: { placeables: [] } };

const { furyDamage } = await import("../scripts/arsenal/attachments-data.js");
const { Attachments } = await import("../scripts/arsenal/attachments.js");
const { linkPlan, d6Of, damageWeight, Twin } = await import("../scripts/arsenal/twin.js");
const { Rebuilds } = await import("../scripts/arsenal/rebuilds.js");
const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
const { Defense, FURY_MISS } = await import("../scripts/arsenal/defense.js");
const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { Compat } = await import("../scripts/compat.js");
const { catalog } = await import("../scripts/hud/catalog.js");
const { Socket } = await import("../scripts/socket.js");
Socket.on("arsenalConditions", (data) => Arsenal.conditionsAsGM(data));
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
/** Cyberpunk RED's damage roll, as far as its sum goes: the dice, times an Autofire's multiplier, plus what's added. */
class CPRDamageRoll {
  constructor(formula, extra = {}) {
    this.formula = formula;
    this.mods = [];
    this.rollCardExtraArgs = { ablationValue: 1 };
    this.bonusDamage = 5;
    this.initialRoll = 0;
    Object.assign(this, extra);
  }
  addMod(list) {
    this.mods.push(...list);
  }
  totalMods() {
    return this.mods.reduce((n, m) => n + Number(m.value), 0);
  }
  _computeBase() {
    return this.initialRoll * (this.isAutofire ? this.autofireMultiplier : 1) + this.totalMods();
  }
  rolled(n) {
    this.initialRoll = n;
    this.resultTotal = this._computeBase();
    return this.resultTotal;
  }
}

const weapon = (id, name, system = {}, fitted = []) => ({ _id: id, name, type: "weapon", system: { isRanged: true, equipped: "equipped", handsReq: 1, quality: "standard", weaponSkill: "Handgun", damage: "3d6", magazine: { value: 8, max: 8 }, fireModes: { autoFire: 0 }, installedItems: { list: fitted }, ...system } });
const upgrade = (id, name) => ({ _id: id, name, type: "itemUpgrade", system: { type: "weapon", modifiers: {}, installedItems: { list: [] } }, flags: {} });
const chrome = (id, name) => ({ _id: id, name, type: "cyberware", system: { isInstalled: true, installedItems: { list: [] } }, flags: {} });
const skill = (name, level) => ({ _id: `sk${name.replace(/\W/g, "")}`, name, type: "skill", system: { level, stat: "ref" } });
function crew(name, items) {
  const actor = makeActor({ name }, items);
  for (const i of actor.items) i.actor = actor;
  actor.isOwner = true;
  return actor;
}
/** A Heavy Pistol and an Assault Rifle, a Twin-Linked on each. */
const pair = (name = "Twins", rifle = {}, pistol = {}) => crew(name, [
  weapon("w1", "Lexington", { weaponType: "heavyPistol", weaponSkill: "Handgun", damage: "3d6", ...pistol }, ["u1"]),
  weapon("w2", "Ajax", { weaponType: "assaultRifle", weaponSkill: "Shoulder Arms", damage: "5d6", magazine: { value: 25, max: 25 }, fireModes: { autoFire: 4 }, ...rifle }, ["u2"]),
  upgrade("u1", "Twin-Linked"), upgrade("u2", "Twin-Linked"), skill("Handgun", 4), skill("Shoulder Arms", 6), skill("Autofire", 5)
]);

beforeEach(async () => {
  asGM(true);
  game.user.targets = new Set();
  game.combat = null;
  notes.length = 0;
  for (const [k, v] of Object.entries({ arsenalRebuilds: true, arsenalRebuildConditions: true })) await Settings.set(k, v);
});

test("a Linked Attack on paper: the lowest Skill, 1 for each d6 of the others, what each spends, and why it can't be", () => {
  assert.equal(d6Of("5d6"), 5);
  assert.equal(d6Of("2d6 + 1d6"), 3);
  assert.ok(damageWeight("5d6") > damageWeight("4d6+2"));
  const pistol = { id: "p", name: "Pistol", explosive: false, magazine: 8, rounds: 1, autofire: 0, damage: "3d6", skill: { name: "Handgun", level: 4 } };
  const rifle = { id: "r", name: "Rifle", explosive: false, magazine: 25, rounds: 1, autofire: 4, damage: "5d6", skill: { name: "Shoulder Arms", level: 6 } };
  // The book's example: a Heavy Pistol and an Assault Rifle, 5d6+3.
  assert.deepEqual(linkPlan(rifle, [pistol]), { ok: true, names: ["Pistol"], bonus: 3, skill: { name: "Handgun", level: 4, drop: -2 }, spend: [{ id: "p", name: "Pistol", rounds: 1 }] });
  assert.deepEqual(linkPlan(pistol, [rifle]), { ok: false, why: "bigger", name: "Rifle" }, "the biggest gun's damage is the one rolled");
  assert.equal(linkPlan(rifle, []).why, "alone");
  assert.equal(linkPlan(rifle, [pistol], { mode: "suppressive" }).why, "suppressive");
  assert.deepEqual(linkPlan(rifle, [pistol], { mode: "autofire" }), { ok: false, why: "mode", name: "Pistol" });
  assert.deepEqual(linkPlan(rifle, [{ ...pistol, explosive: true }]), { ok: false, why: "mixed", name: "Pistol" });
  assert.deepEqual(linkPlan(rifle, [{ ...pistol, magazine: 0 }]), { ok: false, why: "empty", name: "Pistol", rounds: 1, has: 0 });
  // Autofire: the highest rating fires, each other gun's 2d6 count 2, and the Autofire Skill is everyone's.
  const smg = { id: "s", name: "SMG", explosive: false, magazine: 30, rounds: 10, autofire: 3, damage: "2d6", skill: { name: "Handgun", level: 4 } };
  const auto = linkPlan({ ...rifle, rounds: 10 }, [smg], { mode: "autofire" });
  assert.deepEqual([auto.bonus, auto.skill.drop, auto.spend[0].rounds], [2, 0, 10]);
  assert.equal(linkPlan(smg, [{ ...rifle, rounds: 10 }], { mode: "autofire" }).why, "bigger");
  assert.deepEqual(linkPlan({ ...rifle, rounds: 10 }, [{ ...smg, magazine: 6 }], { mode: "autofire" }), { ok: false, why: "empty", name: "SMG", rounds: 10, has: 6 });
  // Three guns: every other one counts.
  assert.equal(linkPlan(rifle, [pistol, { ...pistol, id: "p2", name: "Other", damage: "2d6" }]).bonus, 5);
});

test("the link is a switch on the pair: one roll from the biggest gun, with the lowest Skill, the others' rounds spent and their dice on the damage", async () => {
  const twins = pair();
  const pistol = twins.items.get("w1");
  const rifle = twins.items.get("w2");
  assert.deepEqual(Attachments.buttons(rifle, twins).map((b) => [b.key, b.on]), [["sw:w2:linked", false]]);
  assert.ok(catalog(twins).weapons.some((w) => (w.buttons ?? []).some((b) => b.key === "sw:w2:linked")), "on the Action HUD");
  // Off: each gun is its own.
  const plain = new CPRAttackRoll([]);
  Arsenal.preDialog(rifle, plain);
  await Arsenal.preRoll(rifle, plain);
  assert.equal(Arsenal.pending.tag.twin, undefined);
  assert.equal(pistol.system.magazine.value, 8);
  // On for one is on for both.
  assert.equal(await Arsenal.toggle(twins, rifle, "switch", { id: "linked" }), true);
  assert.equal(Attachments.buttons(pistol, twins)[0].on, true);
  const atk = new CPRAttackRoll([]);
  const done = Arsenal.preDialog(rifle, atk);
  assert.equal(done.twin.bonus, 3);
  assert.deepEqual(atk.mods.map((m) => [m.id, m.value, m.source]), [[`${M}-twin`, -2, "Linked Attack: lowest Skill (Handgun 4)"]]);
  assert.equal(atk.handleRollDialog, undefined, "nothing in the way of the roll");
  await Arsenal.preRoll(rifle, atk);
  const tag = Arsenal.pending.tag;
  assert.deepEqual(tag.twin, { names: ["Lexington"], bonus: 3, spent: [{ name: "Lexington", rounds: 1 }], skill: "Handgun", level: 4 });
  assert.equal(pistol.system.magazine.value, 7, "the pistol fired too");
  // The damage: the rifle's 5d6 with 3 on top, as a named modifier.
  const dmg = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(rifle, dmg);
  assert.equal(dmg.formula, "5d6");
  assert.deepEqual(dmg.mods.map((m) => [m.value, m.source]), [[3, "Linked Attack"]]);
  assert.equal(dmg.rolled(17), 20);
  assert.deepEqual(Arsenal.pending.tag.twin, { bonus: 3, names: ["Lexington"] });
  // Switched off again (from the other gun): the next attack is the rifle's alone, and so is its damage.
  assert.equal(await Arsenal.toggle(twins, pistol, "switch", { id: "linked" }), false);
  const alone = new CPRAttackRoll([]);
  Arsenal.preDialog(rifle, alone);
  await Arsenal.preRoll(rifle, alone);
  assert.equal(pistol.system.magazine.value, 7);
  const d2 = new CPRDamageRoll("5d6");
  await Arsenal.preRoll(rifle, d2);
  assert.deepEqual(d2.mods, []);
  assert.deepEqual([...missingKeys].filter((k) => /Twin|twin|linked/.test(k)), []);
});

test("a Linked Attack that can't be is refused with a notice: an empty gun, the smaller gun, a mode they don't share", async () => {
  const twins = pair("Refused", {}, { magazine: { value: 0, max: 8 } });
  const pistol = twins.items.get("w1");
  const rifle = twins.items.get("w2");
  await Arsenal.toggle(twins, rifle, "switch", { id: "linked" });
  const dry = new CPRAttackRoll([]);
  const done = Arsenal.preDialog(rifle, dry);
  assert.match(done.refused, /Lexington has 0 of the 1 rounds/);
  assert.deepEqual([notes.at(-1)[0], /Lexington has 0 of the 1 rounds/.test(notes.at(-1)[1])], ["warn", true]);
  assert.equal(await dry.handleRollDialog(), false, "the roll stops at its dialog");
  assert.deepEqual(dry.mods, []);
  // A roll made with no dialog goes on as the rifle's own shot, and says so; nothing is spent for the pistol.
  await Arsenal.preRoll(rifle, dry);
  assert.match(Arsenal.pending.tag.twinRefused, /Reload it/);
  assert.equal(Arsenal.pending.tag.twin, undefined);
  assert.equal(pistol.system.magazine.value, 0);
  // Loaded, but fired from the pistol: the rifle's damage is the one rolled.
  pistol.system.magazine.value = 8;
  const small = new CPRAttackRoll([]);
  assert.match(Arsenal.preDialog(pistol, small).refused, /Make it with Ajax/);
  assert.equal(await small.handleRollDialog(), false);
  // Autofire: the pistol has none. Suppressive Fire: not one attack at one target.
  twins.flags[SYS] = { "firetype-w2": "autofire" };
  assert.match(Arsenal.preDialog(rifle, new CPRAutofireRoll([])).refused, /Lexington has no Autofire/);
  assert.match(Arsenal.preDialog(rifle, new CPRSuppressiveFireRoll([])).refused, /not Suppressive Fire/);
  // One of the pair put away: no link, no switch, nothing refused.
  pistol.system.equipped = "carried";
  const solo = new CPRAttackRoll([]);
  assert.equal(Arsenal.preDialog(rifle, solo), null);
  assert.equal(solo.handleRollDialog, undefined);
});

test("linked Autofire: each gun spends its burst, and the others' 2d6 count 2 each before the multiplier", async () => {
  const twins = crew("Auto", [
    weapon("w1", "Slaught", { weaponType: "smg", weaponSkill: "Handgun", damage: "2d6", magazine: { value: 30, max: 30 }, fireModes: { autoFire: 3 } }, ["u1"]),
    weapon("w2", "Ajax", { weaponType: "assaultRifle", weaponSkill: "Shoulder Arms", damage: "5d6", magazine: { value: 25, max: 25 }, fireModes: { autoFire: 4 } }, ["u2"]),
    upgrade("u1", "Twin-Linked"), upgrade("u2", "Twin-Linked"), skill("Autofire", 5)
  ]);
  const smg = twins.items.get("w1");
  const rifle = twins.items.get("w2");
  // The system's own count of what an attack spends (Neon Hub's attachments change it there).
  smg.bulletConsumption = (roll) => (roll instanceof CPRAutofireRoll ? 10 : 1);
  twins.flags[SYS] = { "firetype-w2": "autofire" };
  await Arsenal.toggle(twins, rifle, "switch", { id: "linked" });
  const atk = new CPRAutofireRoll([]);
  assert.equal(Arsenal.preDialog(rifle, atk).twin.bonus, 2);
  assert.deepEqual(atk.mods, [], "everyone fires with the Autofire Skill");
  await Arsenal.preRoll(rifle, atk);
  assert.equal(smg.system.magazine.value, 20);
  assert.deepEqual(Arsenal.pending.tag.twin.spent, [{ name: "Slaught", rounds: 10 }]);
  const dmg = new CPRDamageRoll("2d6", { isAutofire: true, autofireMultiplier: 3, autofireMultiplierMax: 4 });
  await Arsenal.preRoll(rifle, dmg);
  assert.equal(dmg.formula, "2d6 + 2", "in the dice, so the multiplier takes it too");
  assert.deepEqual(dmg.mods, []);
});

test("a Blazing Fury's damage on paper: halved (round up), times the margin, the multiplier no more than half the Skill (round up)", () => {
  assert.deepEqual(furyDamage(7, 3, 6), { half: 4, mult: 3, cap: 3, total: 12 });
  assert.deepEqual(furyDamage(7, 9, 6), { half: 4, mult: 3, cap: 3, total: 12 }, "capped");
  assert.deepEqual(furyDamage(8, 2, 7), { half: 4, mult: 2, cap: 4, total: 8 });
  assert.deepEqual(furyDamage(5, 1, 1), { half: 3, mult: 1, cap: 1, total: 3 });
  assert.equal(furyDamage(6, 0, 4).mult, 1, "a hit is a hit");
});

test("a Blazing Fury reads its margin off the Evasion roll that answered it; a dodge leaves the attacker recovering", async () => {
  const brawler = crew("Fury", [weapon("f1", "Unarmed", { isRanged: false, weaponType: "unarmed", weaponSkill: "Brawling", damage: "2d6" }), chrome("h1", "Blazing Fury Cyberhands"), skill("Brawling", 6)]);
  const victim = makeActor({ name: "Rico" });
  const scene = { id: "sc1", tokens: new Map([["b", { id: "b", name: "Fury", actor: brawler }], ["r", { id: "r", name: "Rico", uuid: "Scene.sc1.Token.r", actor: victim }]]) };
  scene.tokens.get("r").parent = scene;
  game.scenes.set("sc1", scene);
  registry.set("Scene.sc1.Token.r", scene.tokens.get("r"));
  const combat = makeCombat([brawler, victim]);
  game.combat = combat;
  const fist = brawler.items.get("f1");
  const swing = async (messageId) => {
    await Arsenal.toggle(brawler, fist, "switch", { id: "fury" });
    const atk = new CPRAttackRoll([]);
    Arsenal.preDialog(fist, atk);
    assert.deepEqual(atk.mods.map((m) => m.value), [-4]);
    await Arsenal.preRoll(fist, atk);
    const a = { ...Arsenal.pending.tag, total: 17, tokenId: "b", targets: ["r"] };
    assert.equal(a.fury, true);
    Arsenal.pending = null;
    await Arsenal.onCard({ id: messageId, flags: { [M]: { arsenal: a } } }, game.user.id);
    return a;
  };
  // A hit by 5 with Brawling 6: 2d6 comes up 7, halved to 4, times 3 (half the Skill).
  const a1 = await swing("m1");
  assert.deepEqual(Rebuilds.state(brawler, fist).fury, { message: "m1", total: 17 });
  assert.equal(await Defense.resolve(null, { target: "Scene.sc1.Token.r", attack: 17, evasion: 12, message: "m1", fury: "1", source: "b", scene: "sc1" }), "hit");
  assert.deepEqual(chat.at(-1).flags[M].defended, { attack: "m1", target: "r", outcome: "hit", by: 5 });
  assert.equal(Conditions.has(FURY_MISS, brawler), false);
  let asked = 0;
  const realWait = Compat.DialogV2.wait;
  foundry.applications.api.DialogV2.wait = async () => {
    asked++;
    return 2;
  };
  const dmg = new CPRDamageRoll("2d6");
  await Arsenal.preRoll(fist, dmg);
  assert.equal(asked, 0, "the margin is known: nobody is asked");
  assert.equal(dmg.rolled(7), 12);
  assert.deepEqual({ margin: Arsenal.pending.tag.fury.margin, mult: Arsenal.pending.tag.fury.mult, cap: Arsenal.pending.tag.fury.cap }, { margin: 5, mult: 3, cap: 3 });
  // The card's sum, from the dice as they fell.
  const sent = {};
  Arsenal.tag({ content: '<div class="rollcard"></div>', updateSource: (u) => Object.assign(sent, u) }, game.user.id);
  const f = sent[`flags.${M}.arsenal`].fury;
  assert.deepEqual([f.rolled, f.half, f.mult, f.total], [7, 4, 3, 12]);
  assert.equal(a1.switches.includes("fury"), true);

  // No Evasion roll to read (nobody targeted): the roller is asked, once.
  await swing("m2");
  const d2 = new CPRDamageRoll("2d6");
  await Arsenal.preRoll(fist, d2);
  assert.equal(asked, 1);
  assert.equal(d2.rolled(9), 10, "5 × 2");
  assert.equal(Arsenal.pending.tag.fury.asked, true);

  // Dodged: the condition lands on the attacker through the conditions engine, and stays through their next Turn.
  await swing("m3");
  assert.equal(await Defense.resolve(null, { target: "Scene.sc1.Token.r", attack: 17, evasion: 19, message: "m3", fury: "1", source: "b", scene: "sc1" }), "dodged");
  assert.equal(Conditions.has(FURY_MISS, brawler), true);
  assert.equal(Conditions.effects(brawler, FURY_MISS)[0].flags[M].skipTurn, true, "their Turn under way isn't the next");
  const d3 = new CPRDamageRoll("2d6");
  await Arsenal.preRoll(fist, d3);
  assert.equal(asked, 1);
  assert.equal(d3.rolled(7), 7, "nothing to multiply: it was dodged");
  assert.equal(Arsenal.pending.tag.fury.dodged, true);
  const def = Registry.get(FURY_MISS);
  assert.ok(def.endsTurn && def.remindOnce && def.hud === false);
  // An ordinary punch afterwards forgets the Fury.
  const jab = new CPRAttackRoll([]);
  Arsenal.preDialog(fist, jab);
  await Arsenal.preRoll(fist, jab);
  assert.equal(Rebuilds.state(brawler, fist).fury, null);
  const d4 = new CPRDamageRoll("2d6");
  await Arsenal.preRoll(fist, d4);
  assert.equal(d4.rolled(7), 7);
  foundry.applications.api.DialogV2.wait = realWait;
  game.combat = null;
  assert.deepEqual([...missingKeys].filter((k) => /fury|Fury/.test(k)), []);
});
