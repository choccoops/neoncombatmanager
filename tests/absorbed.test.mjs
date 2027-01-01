/** What Diwako's Core Additions did, as this module's own: DV display, poor weapon check, hit marks, Create Cover, and living beside it. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, registerSettings, settle, asGM, chat, notes, dice, worldSettings } from "./helpers/foundry.mjs";
import { CPRAttackRoll, attackRoll } from "./helpers/cpr-rolls.mjs";

const M = "cpr-neon-combat-manager";
const DIWAKO = "diwako-cpred-additions";
const Settings = await registerSettings();
const { Dv } = await import("../scripts/arsenal/dv.js");
const { DvDisplay, DV_HOOK } = await import("../scripts/arsenal/dv-display.js");
const { Diwako, storedValue } = await import("../scripts/arsenal/diwako.js");
const { Quality, isPoor, fumbled, recovers, spareFumble } = await import("../scripts/arsenal/quality.js");
const { HitMarks, outcomes } = await import("../scripts/arsenal/hit-marks.js");
const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
const { Lights } = await import("../scripts/lights/lights.js");
const { CreateCover, PRESETS, pieceSpec, pieceFor } = await import("../scripts/cover/create.js");
const { coverHp, pieceBlocksSight } = await import("../scripts/cover/data.js");
const { rectData } = await import("../scripts/arsenal/place.js");

const emitted = [];
game.socket.emit = (name, msg) => emitted.push(msg);
const diwako = (on) => (on ? game.modules.set(DIWAKO, { id: DIWAKO, active: true }) : game.modules.delete(DIWAKO));

const TABLES = {
  "DV Rifle": [{ range: [0, 6], description: "17" }, { range: [7, 12], description: "16" }, { range: [13, 50], description: "15" }],
  "Autofire (Rifle 4)": [{ range: [0, 12], description: "22" }, { range: [13, 25], description: "20" }, { range: [26, 999], description: "-1" }],
  "DV Grenade": [{ range: [0, 6], description: "16" }, { range: [7, 50], description: "15" }],
  "Autofire (SMG 3)": [{ range: [0, 50], description: "19" }]
};
game.tables = { getName: (n) => (TABLES[n] ? { results: TABLES[n] } : null) };

const scene = { id: "s1", grid: { size: 100, distance: 2, units: "m" }, flags: {}, regions: [], tokens: new Map() };
let labels;
class Text {
  constructor(text, style) {
    Object.assign(this, { text, style, anchor: { set: (x, y) => (this.anchored = [x, y]) }, position: { set: (x, y) => (this.at = [x, y]) } });
    labels.push(this);
  }
  destroy() {
    this.destroyed = true;
  }
}
foundry.canvas.containers.PreciseText = Text;
CONFIG.canvasTextStyle = { clone: () => ({}) };

const placeable = (id, x, y, actor, extra = {}) => {
  const doc = { id, name: `Token ${id}`, x, y, width: 1, height: 1, elevation: 0, flags: {}, parent: scene, actor, ...extra };
  const t = { id, name: doc.name, x, y, w: 100, h: 100, document: doc, actor, center: { x: x + 50, y: y + 50 } };
  doc.object = t;
  scene.tokens.set(id, doc);
  return t;
};
const gun = (extra = {}) => ({ _id: "g", name: "Ajax", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "assaultRifle", dvTable: "DV Rifle", dvAutofireTable: "", fireModes: { autoFire: 4, suppressiveFire: true }, description: { value: "" }, installedItems: { list: ["u"] }, ...extra } });
const underbarrel = { _id: "u", name: "Underbarrel GL", type: "itemUpgrade", system: { isRanged: true, dvTable: "DV Grenade", weaponType: "grenadeLauncher", installedItems: { list: [] } } };

beforeEach(async () => {
  asGM(true);
  labels = [];
  emitted.length = 0;
  chat.length = 0;
  notes.length = 0;
  diwako(false);
  game.combat = null;
  game.user.targets = new Set();
  scene.tokens.clear();
  DvDisplay.clear();
  Dv.clear();
  Lights.seen.clear();
  globalThis.canvas = { scene, dimensions: { size: 100, distance: 2 }, grid: { size: 100 }, controls: { addChild() {} }, tokens: { controlled: [], get: (id) => scene.tokens.get(id)?.object ?? null } };
  await Settings.set("dvOnlyInCombat", false);
});

/* ---------------------------------------- */
/*  The DV service and display              */
/* ---------------------------------------- */

test("the DV report: every ranged weapon to hand, its Autofire and its underbarrel, with distance and height", async () => {
  const shooter = makeActor({ name: "Rogue" }, [gun(), underbarrel, { _id: "h", name: "Holstered", type: "weapon", system: { ...gun().system, equipped: "carried" } }]);
  const from = placeable("a", 0, 0, shooter);
  const to = placeable("b", 300, 0, makeActor({ name: "Ganger" }), { elevation: 8 });
  canvas.tokens.controlled = [from];
  const r = await Dv.report(to);
  assert.deepEqual([r.from.id, r.to.id, r.across, r.up, r.distance, r.units], ["a", "b", 6, 8, 10, "m"], "6 m off and 8 up is 10");
  assert.equal(r.weapons.length, 1, "what's holstered isn't to hand");
  const [w] = r.weapons;
  assert.deepEqual([w.name, w.dv, w.upgrades[0].name, w.upgrades[0].dv], ["Ajax", 16, "Underbarrel GL", 15]);
  assert.equal(await Dv.report(from), null, "not to yourself");
  canvas.tokens.controlled = [];
  assert.equal(await Dv.report(to), null, "nobody selected");
  assert.equal((await Dv.report(to.document, { from: from.document })).distance, 10, "documents will do");
});

test("Autofire: its own table's DV, no line past its reach, and an underbarrel's too", async () => {
  const { autofireTable } = await import("../scripts/arsenal/kinds.js");
  const rows = [{ name: "Ajax", weaponType: "assaultRifle", table: "DV Rifle", autofire: "Autofire (Rifle 4)", upgrades: [{ name: "Under SMG", weaponType: "smg", table: "DV Grenade", autofire: "Autofire (SMG 3)" }] }];
  const at = async (d) => {
    const report = { weapons: [] };
    for (const r of rows) {
      const one = async (w) => ({ ...w, dv: await Dv.hitAt(w.table, d), autofire: { table: w.autofire, dv: await Dv.hitAt(w.autofire, d) } });
      report.weapons.push({ ...(await one(r)), upgrades: [await one(r.upgrades[0])] });
    }
    return Dv.textOf(report).lines.map((l) => `${l.label}=${l.dv}`);
  };
  assert.deepEqual(await at(10), ["Ajax=16", "Under SMG=15", "Under SMG (Autofire)=19", "Ajax (Autofire)=22"]);
  assert.deepEqual(await at(30), ["Ajax=15", "Under SMG=15", "Under SMG (Autofire)=19"], "CPR's -1 is out of range");
  assert.equal(typeof autofireTable(gun()), "string");
});

test("an unlinked token's own gun is read, not the actor's it came from", async () => {
  makeActor({ id: "mook", name: "Mook" }, []);
  const own = { id: "mook", isToken: true, name: "Mook", items: new Map([["x", { id: "x", name: "Found Gun", type: "weapon", system: { ...gun().system, installedItems: { list: [] }, fireModes: {} } }]]) };
  own.items[Symbol.iterator] = function* () {
    yield* this.values();
  };
  const r = await Dv.report(placeable("b", 300, 0, null), { from: placeable("a", 0, 0, own) });
  assert.deepEqual(r.weapons.map((w) => w.name), ["Found Gun"]);
});

test("the display: beside whoever is pointed at or targeted, by this player's settings, and gone after", async () => {
  DvDisplay.init();
  const shooter = makeActor({ name: "Rogue" }, [gun({ fireModes: {}, installedItems: { list: [] } })]);
  const to = placeable("b", 300, 0, makeActor({ name: "Ganger" }));
  canvas.tokens.controlled = [placeable("a", 0, 0, shooter)];
  const heard = [];
  const id = Hooks.on(DV_HOOK, (token, report, state) => heard.push([token.id, report?.weapons.length ?? null, state.hovered, state.targeted]));
  Hooks.callAll("hoverToken", to, true);
  await settle();
  const [label] = labels;
  assert.equal(label.text, "DV 17: Ajax");
  assert.deepEqual([label.at, label.anchored], [[415, 0], [0, 0]], "on the right");
  // It goes with the token.
  to.x = 500;
  Hooks.callAll("refreshToken", to, {});
  assert.deepEqual(label.at, [615, 0]);
  // Targeted, it stays when the pointer leaves.
  game.user.targets = new Set([to]);
  Hooks.callAll("targetToken", game.user, to, true);
  Hooks.callAll("hoverToken", to, false);
  await settle();
  assert.equal(labels.filter((l) => !l.destroyed).length, 1);
  game.user.targets = new Set();
  Hooks.callAll("targetToken", game.user, to, false);
  await settle();
  assert.equal(labels.filter((l) => !l.destroyed).length, 0);
  assert.deepEqual(heard[0], ["b", 1, true, false]);
  assert.deepEqual(heard.at(-1), ["b", null, false, false], "and whoever listens is told");
  // The pointer passes over quickly: nothing's left behind by the look still being read.
  Hooks.callAll("hoverToken", to, true);
  Hooks.callAll("hoverToken", to, false);
  await settle();
  assert.equal(labels.filter((l) => !l.destroyed).length, 0);
  // Left, types for names, only in combat.
  await Settings.set("dvPosition", "left");
  await Settings.set("dvWeaponNames", false);
  await DvDisplay.look(Object.assign(to, { x: 300 }));
  DvDisplay.hovered = to;
  await DvDisplay.look(to);
  assert.deepEqual([labels.at(-1).text, labels.at(-1).at, labels.at(-1).anchored], ["DV 17: CPR.global.weaponType.assaultRifle", [285, 0], [1, 0]]);
  await Settings.set("dvOnlyInCombat", true);
  await DvDisplay.look(to);
  assert.equal(labels.filter((l) => !l.destroyed).length, 0);
  await Settings.set("dvPosition", "right");
  await Settings.set("dvWeaponNames", true);
  Hooks.off(DV_HOOK, id);
});

test("another display can take the labels' place; Diwako's, while it's on, has it too", async () => {
  canvas.tokens.controlled = [placeable("a", 0, 0, makeActor({ name: "Rogue" }, [gun()]))];
  const to = placeable("b", 300, 0, null);
  DvDisplay.hovered = to;
  let reports = 0;
  const id = Hooks.on(DV_HOOK, (t, r) => r && reports++);
  const release = DvDisplay.claim("tactical");
  await settle();
  assert.equal(labels.length, 0);
  assert.ok(reports > 0, "but the report goes out");
  release();
  await settle();
  assert.equal(labels.filter((l) => !l.destroyed).length, 1);
  diwako(true);
  await DvDisplay.look(to);
  assert.equal(labels.filter((l) => !l.destroyed).length, 0);
  Hooks.off(DV_HOOK, id);
});

/* ---------------------------------------- */
/*  Poor weapons, Fumble Recovery           */
/* ---------------------------------------- */

const rolled = async (...faces) => {
  dice.push(...faces);
  const roll = CPRAttackRoll.create("Attack", 8);
  await roll.evaluate();
  return roll;
};
const solo = (value = 1) => ({ _id: "r", name: "Solo", type: "role", system: {}, value });
const withRole = (actor, value) => {
  const role = actor.items.get("r");
  role.getRoleMods = (key, on) => (key === "fumbleRecovery" && on ? [{ value }] : []);
  return actor;
};

test("a fumble is the natural 1, not a 10 that explodes into a 1", async () => {
  assert.equal(fumbled(await rolled(1, 5)), true);
  assert.equal(fumbled(await rolled(1, 10)), true);
  assert.equal(fumbled(await rolled(10, 1)), false);
  assert.equal(fumbled(await rolled(5)), false);
  assert.equal(fumbled({ terms: [{ faces: 10, results: [{ result: 1, active: true }] }] }), true, "a saved roll, with no penalty die");
  assert.equal(fumbled(null), false);
});

test("poor: CPR's own quality, or the name", () => {
  assert.ok(isPoor({ system: { quality: "poor" } }) && isPoor({ name: "Assault Rifle (Poor, Tech)" }));
  assert.ok(!isPoor({ name: "Poor Man's Rifle", system: { quality: "standard" } }) && !isPoor(null));
});

test("a poor weapon's natural 1 says what happens, to whoever saw the roll; not for Fumble Recovery", async () => {
  const poor = (critFailEffect) => gun({ quality: "poor", critFailEffect });
  const card = async (effect, faces, extra = {}, role = null) => {
    chat.length = 0;
    const actor = makeActor({ name: "Mook" }, [poor(effect), ...(role ? [solo()] : [])]);
    if (role) withRole(actor, role);
    await Quality.onCard({ rolls: [await rolled(...faces)], speaker: {}, whisper: [], ...extra }, { kind: "attack", actorId: actor.id, itemId: "g", tokenId: null });
    return chat[0] ?? null;
  };
  assert.match((await card("jammed", [1, 4])).content, /jams/);
  assert.match((await card("destroyed", [1, 4])).content, /breaks and can/);
  assert.match((await card("destroyedBeyondRepair", [1, 4])).content, /beyond repair/);
  const coin = await card("coinToss", [1, 4]);
  assert.match(coin.content, /data-ncm-action="arsenal-coin"/);
  assert.equal(coin.whisper, undefined, "a public roll's is public");
  assert.deepEqual((await card("jammed", [1, 4], { whisper: ["gm1"] })).whisper, ["gm1"]);
  assert.deepEqual((await card("jammed", [1, 4], { whisper: ["gm1", "pl1"], blind: true })).whisper, ["gm1"], "a blind one's is the GM's");
  assert.equal(await card("jammed", [10, 1]), null);
  assert.equal(await card("jammed", [6]), null);
  assert.equal(await card("jammed", [1, 4], {}, 1), null);
  assert.ok(await card("jammed", [1, 4], {}, 0), "the ability with no points in it");
  await Settings.set("arsenalPoorCheck", false);
  assert.equal(await card("jammed", [1, 4]), null);
  await Settings.set("arsenalPoorCheck", true);
  diwako(true);
  assert.equal(await card("jammed", [1, 4]), null, "Diwako's says it");
});

test("the coin is tossed once, in the open", async () => {
  const btn = { dataset: { weapon: "Ajax" }, disabled: false };
  dice.push(1);
  await Quality.toss(btn, makeActor({ name: "Mook" }));
  assert.equal(btn.disabled, true);
  assert.match(chat[0].content, /Heads for the Ajax/);
});

test("Fumble Recovery's workaround: on by default, a Solo's 1 is a 1 and a 10 still explodes; off, the system's dice stand", async () => {
  assert.equal(Settings.def("fumbleRecoveryFix").default, true);
  assert.equal(Settings.get("fumbleRecoveryFix"), true, "a world that never touched it");
  const actor = withRole(makeActor({ name: "Solo" }, [solo()]), 1);
  assert.equal(recovers(actor), true);
  const roll = async (...faces) => {
    dice.push(...faces);
    const r = CPRAttackRoll.create("Attack", 8);
    const did = Quality.preRoll(actor, r);
    await r.evaluate();
    dice.length = 0;
    return [did, r.total];
  };
  assert.deepEqual(await roll(1, 6), [true, 1]);
  assert.deepEqual(await roll(10, 6), [true, 16]);
  assert.equal(Quality.preRoll(makeActor({ name: "Fixer" }), CPRAttackRoll.create("Attack", 8)), false, "nobody else's");
  const done = await rolled(4);
  assert.equal(spareFumble(done), false, "not once it's rolled");
  // A system that spares the roll itself: no penalty die to stop, so nothing changes twice.
  const mended = CPRAttackRoll.create("Attack", 8);
  mended.dice[0].red = async function () {
    for (const r of this.results) if (r.result === 1) r.cprProcessed = true;
  };
  assert.equal(Quality.preRoll(actor, mended), true);
  dice.push(1, 6);
  await mended.evaluate();
  assert.equal(mended.total, 1);
  dice.length = 0;
  await Settings.set("fumbleRecoveryFix", false);
  assert.deepEqual(await roll(1, 6), [false, -5], "0.93.2: the second d10 comes off");
  await Settings.set("fumbleRecoveryFix", true);
});

/* ---------------------------------------- */
/*  Hits, misses and flashes on a card      */
/* ---------------------------------------- */

test("who was hit and who was missed", () => {
  assert.deepEqual(outcomes({ total: 15, targets: ["a", "b", "c", "d"], hits: [{ dv: 14 }, { dv: 15 }, { dv: null }, { dv: 10, floor: true }] }), [{ id: "a", hit: true }, { id: "b", hit: false }]);
  assert.deepEqual(outcomes({ mode: "suppressive", total: 15, targets: ["a"], hits: [{ dv: 14 }] }), []);
});

test("the table's hit sounds and miss marks: by their settings, to everyone but a whispered roll's", async () => {
  const played = [];
  foundry.audio = { AudioHelper: { play: (d, push) => played.push([d.src, push]) } };
  await Settings.set("fxVolume", 0.5);
  const a = { total: 15, targets: ["a", "b"], hits: [{ dv: 14 }, { dv: 20 }] };
  assert.equal(HitMarks.onAttack(a), null, "an empty list and no marks: nothing");
  await Settings.set("arsenalHitSounds", ["one.ogg", "two.ogg"]);
  assert.deepEqual(HitMarks.onAttack(a, { rand: () => 0.9 }), { sound: "two.ogg", missed: [] });
  assert.deepEqual(played, [["two.ogg", false]]);
  assert.equal(emitted.filter((m) => m.action === "arsenalMarks").length, 1);
  assert.equal(HitMarks.sound("https://elsewhere.example/x.ogg"), false, "only what the GM listed");
  await Settings.set("arsenalMissMark", true);
  const text = [];
  canvas.interface = { createScrollingText: (at, t) => text.push(t) };
  const b = placeable("b", 0, 0, null);
  b.visible = true;
  assert.deepEqual(HitMarks.onAttack(a, { whispered: true, rand: () => 0 }).missed, ["b"]);
  assert.deepEqual(text, ["MISS"]);
  assert.equal(emitted.filter((m) => m.action === "arsenalMarks").length, 1);
  await Settings.set("arsenalMissMark", false);
  await Settings.set("arsenalHitSounds", []);
});

test("without Automated Animations a shot still flashes, once, from its card", async () => {
  const played = [];
  const was = Lights.play;
  Lights.play = (p, o) => played.push([p.id, o.at.id, o.key]);
  const actor = makeActor({ name: "Rogue" }, [gun()]);
  placeable("a", 0, 0, actor);
  placeable("b", 300, 0, null);
  const tag = { kind: "attack", weapon: "assaultRifle", ranged: true, mode: "single", actorId: actor.id, itemId: "g", tokenId: "a", targets: ["b"], hits: [], total: 12, dv: null };
  await Arsenal.onCard({ id: "m1", flags: { [M]: { arsenal: tag } }, rolls: [], whisper: [] }, game.user.id);
  assert.deepEqual(played, [["assaultRifle", "a", "m1:assaultRifle"]]);
  // Another client's card isn't this one's to light.
  await Arsenal.onCard({ id: "m2", flags: { [M]: { arsenal: tag } }, rolls: [], whisper: [] }, "pl1");
  assert.equal(played.length, 1);
  Lights.play = was;
});

test("a silenced gun is known by what's fitted to it", async () => {
  const actor = makeActor({ name: "Rogue" }, [gun({ installedItems: { list: ["s"] } }), { _id: "s", name: "Improved Silencer", type: "itemUpgrade", system: { installedItems: { list: [] } } }]);
  const item = actor.items.get("g");
  item.actor = actor;
  await Arsenal.preRoll(item, attackRoll());
  assert.equal(Arsenal.pending.tag.silenced, true);
  Arsenal.pending = null;
});

/* ---------------------------------------- */
/*  Create Cover, the square                */
/* ---------------------------------------- */

test("Create Cover: the book's HP unless it's given; Plaster (Thin) is no cover; every preset is one of ours", () => {
  assert.deepEqual(pieceSpec({ name: " Car Door ", material: "steel", thickness: "thin", hp: "", width: "2", height: 0.1, hidden: 1 }), { name: "Car Door", material: "steel", thickness: "thin", hp: 25, width: 2, height: 0.5, sight: false, hidden: true });
  assert.equal(pieceSpec({ material: "steel", hp: 60 }).hp, 60);
  assert.equal(pieceSpec({ material: "plaster", thickness: "thin" }), null);
  assert.equal(pieceSpec({ material: "plaster", thickness: "thin", hp: 3 }).hp, 3);
  assert.equal(pieceSpec({ material: "cheese" }), null);
  assert.equal(pieceSpec({ material: "glass", sight: true }).sight, false, "you see through glass");
  for (const p of PRESETS) assert.notEqual(coverHp(p.material, p.thickness), null, p.name);
  const pieces = [{ name: "Blast Wall (Steel, Thick)", material: "steel", thickness: "thick" }, { name: "Engine Block (Steel, Thick)", material: "steel", thickness: "thick" }, { name: "Car Door (Steel, Thin)", material: "steel", thickness: "thin" }];
  assert.equal(pieceFor({ name: "Engine Block", material: "steel", thickness: "thick" }, pieces).name, pieces[1].name);
  assert.equal(pieceFor({ name: "Fridge", material: "steel", thickness: "thin" }, pieces).name, pieces[2].name);
  assert.equal(pieceFor({ name: "", material: "wood", thickness: "thin" }, pieces), null);
});

test("Create Cover makes one actor for a piece, and a token with its own name, size, HP and sight", async () => {
  const made = [];
  const actors = [];
  const doc = { id: "p1", name: "Car Door (Steel, Thin)", flags: { [M]: { cover: { material: "steel", thickness: "thin" } } } };
  game.packs.set(`${M}.cover`, { getDocuments: async () => [doc] });
  const was = [game.actors.fromCompendium, globalThis.Actor];
  game.actors.fromCompendium = (d) => ({ name: d.name, flags: structuredClone(d.flags) });
  globalThis.Actor = { create: async (data) => {
    const a = { ...data, id: `new${actors.length}`, getTokenDocument: async (t) => ({ toObject: () => t }) };
    actors.push(a);
    game.actors.set(a.id, a);
    return a;
  } };
  scene.createEmbeddedDocuments = async (type, list) => (made.push([type, ...list]), list);
  await CreateCover.create({ name: "Fridge", material: "steel", thickness: "thin", hp: 12, width: 1, height: 2, sight: true, hidden: true, at: { x: 200, y: 300 } });
  await CreateCover.create({ name: "Fridge", material: "steel", thickness: "thin", at: { x: 0, y: 0 } });
  assert.equal(actors.length, 1, "used again");
  const [type, t] = made[0];
  assert.deepEqual([type, t.name, t.x, t.y, t.width, t.height, t.hidden, t.actorLink, t.delta.system.derivedStats.hp], ["Token", "Fridge", 200, 300, 1, 2, true, false, { value: 12, max: 12 }]);
  assert.equal(pieceBlocksSight(t.delta), true);
  asGM(false);
  assert.equal(await CreateCover.create({ material: "steel", at: { x: 0, y: 0 } }), null);
  assert.equal(await CreateCover.open(), null);
  [game.actors.fromCompendium, globalThis.Actor] = was;
  game.packs.delete(`${M}.cover`);
});

test("a rectangle is put down along its diagonal", () => {
  const d = rectData({ x: 100, y: 200 }, 300, 400, { size: 100, distance: 2 });
  assert.deepEqual([d.t, d.x, d.y, d.distance, Math.round(d.direction)], ["rect", 100, 200, 10, 53]);
});

/* ---------------------------------------- */
/*  Diwako's module                         */
/* ---------------------------------------- */

test("Diwako's settings come over once, off or on, only what was ever set, and theirs aren't touched", async () => {
  assert.deepEqual([storedValue('"left"'), storedValue("false"), storedValue(true), storedValue("left"), storedValue(null)], ["left", false, true, "left", undefined]);
  const was = game.settings.storage;
  const browser = { [`${DIWAKO}.dvDisplayPosition`]: '"left"', [`${DIWAKO}.showDVDisplay`]: "false" };
  worldSettings.set("1", { key: `${DIWAKO}.configured-sounds`, value: '["a.ogg","b.ogg"]' });
  worldSettings.set("2", { key: `${DIWAKO}.hideCoverTokenOnPlace`, value: true });
  const before = JSON.stringify([...worldSettings]);
  game.settings.storage = { get: (scope) => (scope === "client" ? { getItem: (k) => browser[k] ?? null } : worldSettings) };
  // A player's client: their own settings only.
  asGM(false);
  assert.deepEqual((await Diwako.carryOver()).sort(), ["dvPosition", "dvShow"]);
  assert.deepEqual([Settings.get("dvPosition"), Settings.get("dvShow"), Settings.get("diwakoCarried")], ["left", false, false]);
  asGM(true);
  await Diwako.ready();
  assert.deepEqual([Settings.get("arsenalHitSounds"), Settings.get("coverPlaceHidden"), Settings.get("arsenalPoorCheck")], [["a.ogg", "b.ogg"], true, true]);
  assert.ok(notes.some(([kind, m]) => kind === "info" && /took over 2/.test(m)));
  assert.equal(JSON.stringify([...worldSettings]), before);
  // Changed here since: not brought back.
  await Settings.set("arsenalHitSounds", []);
  assert.deepEqual(await Diwako.carryOver(), []);
  assert.deepEqual(Settings.get("arsenalHitSounds"), []);
  game.settings.storage = was;
  worldSettings.clear();
  await Settings.set("dvShow", true);
  await Settings.set("dvPosition", "right");
});

test("while Diwako's module is on, each thing happens once and the GM is told to turn it off", async () => {
  await Diwako.ready();
  assert.equal(notes.length, 0, "not on: nothing said");
  assert.deepEqual(["dv", "flashes", "poorCheck", "hitSounds", "missMark"].map((f) => Diwako.owns(f)), [false, false, false, false, false]);
  diwako(true);
  assert.deepEqual(["dv", "flashes", "poorCheck", "hitSounds", "missMark"].map((f) => Diwako.owns(f)), [true, false, true, false, false], "by its settings, and its flashes need DF Active Lights");
  await Diwako.ready();
  assert.ok(notes.some(([kind, m]) => kind === "warn" && /Turn that module off/.test(m)));
  notes.length = 0;
  asGM(false);
  await Diwako.ready();
  assert.equal(notes.length, 0, "the GM's business");
});
