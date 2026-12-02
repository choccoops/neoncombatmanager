/** Corpochrome: a brand-name model counts as its base piece wherever chrome is known by name (Neon Hub's flags.cpr-neon-hub.countsAs). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeActor, registerSettings } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
await registerSettings();
game.socket.emit = () => {};
globalThis.canvas ??= { ready: true, scene: { id: "sc1", tokens: new Map() }, dimensions: { size: 100, distance: 2 }, grid: { size: 100 }, tokens: { placeables: [], controlled: [], get: () => null }, walls: { placeables: [] } };

const { countsAs } = await import("../scripts/util.js");
const G = await import("../scripts/neonfx/gear-data.js");
const { fittedCount } = await import("../scripts/neonfx/enhancements.js");
const { Timed } = await import("../scripts/neonfx/timed.js");
const Rules = await import("../scripts/hack/rules.js");
const { CPR } = await import("../scripts/cpr.js");
const { Climb } = await import("../scripts/senses/climb.js");

const HUB = "cpr-neon-hub";
const corpo = (base) => ({ [HUB]: { countsAs: base, corpochrome: { base, option: "hl" } } });
const chrome = (id, name, { base = null, fitted = [], flags = {} } = {}) => ({ _id: id, id, name, type: "cyberware", system: { isInstalled: true, installedItems: { list: fitted } }, flags: { ...(base ? corpo(base) : {}), ...flags } });
const upgrade = (id, name) => ({ _id: id, id, name, type: "itemUpgrade", system: { installedItems: { list: [] } }, flags: {} });

test("countsAs: the flag's base piece, else the item's own name (no Neon Hub needed)", () => {
  assert.equal(countsAs(chrome("h", "Fenghuang Hu Shén-II", { base: "Adrenaline Convertor" })), "Adrenaline Convertor");
  assert.equal(countsAs(chrome("a", "Adrenaline Convertor")), "Adrenaline Convertor");
  assert.equal(countsAs(null), "");
});

test("a Fenghuang Hu Shén-II runs and cools down as an Adrenaline Convertor; a Dynalar PX-12 Coolant halves it as a Newton Module", async () => {
  const hu = chrome("hu", "Fenghuang Hu Shén-II", { base: "Adrenaline Convertor" });
  assert.equal(G.timedDef(countsAs(hu))?.id, "adrenaline");
  assert.equal(G.runRounds([hu], hu.name, countsAs(hu)), 2);
  assert.equal(G.runRounds([hu, chrome("t", "Adreno-Trigger")], hu.name, countsAs(hu)), 4, "an Adreno-Trigger works with it");
  const axo = chrome("x", "Axolotl", { flags: { [M]: { target: hu.name } } });
  assert.equal(G.runRounds([hu, axo], hu.name, countsAs(hu)), 4, "an Axolotl set on it by its own name");
  const coolant = chrome("c", "Dynalar PX-12 Coolant", { base: "Newton Module", flags: { [M]: { target: hu.name } } });
  assert.equal(G.coolSeconds([hu, coolant], hu.name, 1800, 3, countsAs(hu)), 900);
  assert.equal(G.coolSeconds([hu, coolant, chrome("q", "Quantum Tuner")], "Sandevistan", 3600), 1800, "a Coolant is the Newton Module a Quantum Tuner needs");
  assert.equal(G.coolSeconds([coolant, chrome("q", "Quantum Tuner")], coolant.name, 3600, 3, countsAs(coolant)), 3600, "the Tuner doesn't count for the module itself");
  assert.deepEqual(G.fightReminders([hu, chrome("t", "Adreno-Trigger")]), ["adrenoTrigger"]);
  // On a character: it starts, runs its two Rounds, and then can't start again for half an hour (halved by the Coolant).
  const actor = makeActor({ name: "Exec" }, [hu, coolant]);
  const item = actor.items.get("hu");
  assert.equal(await Timed.started(actor, item), 2);
  assert.equal(await Timed.stopped(actor, item), 900);
  assert.equal(Timed.cooling(actor, item), 900);
});

test("a Knee Mounting in a Kendachi Opti-Blade, a Kohama MZ for Limb Seize, Superlegs and Infiniti for falls", () => {
  const blade = chrome("b", "Kendachi Opti-Blade", { base: "Popup Melee Weapon", fitted: ["k"] });
  assert.equal(fittedCount([blade, upgrade("k", "Knee Mounting")], /^knee mounting\b/i, /popup melee weapon/i), 1);
  assert.deepEqual(G.fightReminders([blade, upgrade("k", "Knee Mounting")]), ["kneeMounting"]);
  assert.equal(Rules.meetsNeed("limbseize", [chrome("k", "Arasaka Kohama MZ", { base: "Cyberarm" })]), true);
  assert.equal(Rules.meetsNeed("limbseize", [chrome("k", "Arasaka Kohama MZ")]), false, "by its own name it isn't one");
  const who = (...items) => makeActor({ name: "Runner" }, items);
  assert.equal(Climb.legs(who(chrome("l", "Jinguji Superlegs", { base: "Wyzard Romanova Cyberlegs" }))), true, "a pair sold as one");
  const infiniti = who(chrome("i", "Biodyne WR-098 Infiniti", { base: "Rocklin Augmentics Skydrivers" }));
  assert.equal(Climb.legs(infiniti), true);
  assert.equal(Climb.shorter(infiniti), 4, "a fall 4 m/yds shorter, as Skydrivers");
  assert.equal(CPR.hasGear(infiniti, ["Skydrivers"]), true);
  assert.equal(CPR.hasGear(infiniti, ["Biodyne WR-098 Infiniti"]), true, "its own name still works");
  assert.equal(Climb.shorter(who(chrome("i", "Biodyne WR-098 Infiniti"))), 0, "no flag, no base piece");
});
