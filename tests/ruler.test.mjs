/** The movement ruler: Move and Run bands, the path walked this Turn, Foundry's token ruler in the bands' colours. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, settle, asGM, missingKeys, notes } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const Settings = await registerSettings();
const { reach, bandOf, COLORS } = await import("../scripts/ruler/ruler-core.js");
const { NeonRuler } = await import("../scripts/ruler/ruler.js");
const { Turns } = await import("../scripts/combat/turns.js");
const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
Registry.refresh();

// Two metres a square, 100 pixels a square, as Cyberpunk RED's scenes are.
const metres = (a, b) => (Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / 100) * 2;

beforeEach(() => {
  asGM(true);
  game.combats.clear();
  globalThis.canvas = null;
});

test("a Move Action is MOVE × 2 m/yds and a Run as much again; Prone and Grappled don't move", () => {
  assert.deepEqual(reach(5), { move: 10, run: 20, why: null });
  assert.deepEqual(reach(5, { prone: true }), { move: 0, run: 0, why: "prone" });
  assert.deepEqual(reach(5, { grappled: true }), { move: 0, run: 0, why: "grappled" });
  assert.deepEqual(reach(4, { noMove: true }), { move: 0, run: 8, why: "noMove" }, "a lost Move Action leaves the Run");
  assert.equal(bandOf(10, reach(5)), "move");
  assert.equal(bandOf(10.5, reach(5)), "run");
  assert.equal(bandOf(21, reach(5)), "over");
});

test("a character's reach follows MOVE now and their conditions", async () => {
  const actor = makeActor({ name: "Stop Sign", system: { stats: { move: { value: 6 } } } });
  const token = { id: "t1", actor, document: { id: "t1", parent: null, actor } };
  assert.deepEqual(NeonRuler.reachFor(token), { move: 12, run: 24, why: null });
  await Conditions.add("prone", actor);
  assert.equal(NeonRuler.reachFor(token).why, "prone");
  await Conditions.remove("prone", actor);
  assert.equal(NeonRuler.reachFor(token).move, 12);
});

test("the path walked this Turn is recorded on the combatant, for every client's ruler", async () => {
  const actor = makeActor({ name: "Fury" });
  const combat = makeCombat([actor]);
  const cb = combat.combatant;
  cb.tokenId = "tok1";
  cb.token = { id: "tok1", x: 0, y: 0, width: 1, height: 1, parent: { grid: { size: 100 } } };
  cb.parent = combat;
  game.combats.set(combat.id, combat);
  Turns.resetMove(cb);
  await settle();
  assert.deepEqual(cb.flags[M].path, { points: [{ x: 50, y: 50 }], metres: 0, noMove: false });
  globalThis.canvas = { dimensions: { size: 100, distance: 2 }, grid: { size: 100 } };
  const token = { id: "tok1", x: 200, y: 0, width: 1, height: 1, parent: { id: null, grid: { size: 100 } } };
  Turns.onMove(token, { x: 200 });
  await settle();
  assert.deepEqual(cb.flags[M].path.points, [{ x: 50, y: 50 }, { x: 250, y: 50 }]);
  assert.equal(cb.flags[M].path.metres, 4);
  const h = NeonRuler.historyFor({ id: "tok1", document: { id: "tok1", parent: { id: null } } });
  assert.equal(h.metres, 4);
  assert.equal(h.points.length, 2);
  // Not their Turn: nothing counts.
  combat.turn = 5;
  assert.deepEqual(NeonRuler.historyFor({ id: "tok1", document: { id: "tok1", parent: { id: null } } }), { points: [], metres: 0 });
  // A lost Move Action shows in the reach.
  combat.turn = 0;
  cb.flags[M].path.noMove = true;
  assert.equal(NeonRuler.reachFor({ id: "tok1", actor, document: { id: "tok1", parent: { id: null }, actor } }).why, "noMove");
});

test("Foundry's own token ruler is coloured by the bands, counting from where the token stands", async () => {
  class TokenRuler {
    _getGridHighlightStyle() {
      return { color: 0x123456, alpha: 0.5 };
    }
    _getSegmentStyle() {
      return { width: 4, color: 0x123456 };
    }
    _getWaypointLabelContext(waypoint) {
      return waypoint.hidden ? undefined : { cssClass: "secondary" };
    }
  }
  globalThis.CONFIG.Token = { rulerClass: TokenRuler };
  assert.ok(NeonRuler.install());
  assert.ok(!NeonRuler.install(), "once");
  const ruler = new CONFIG.Token.rulerClass();
  ruler.token = { actor: makeActor({ system: { stats: { move: { value: 5 } } } }), document: { id: "x", parent: null } };
  const at = (distance, more = {}) => ({ measurement: { distance }, ...more });
  assert.deepEqual(ruler._getGridHighlightStyle(at(8)), { color: COLORS.move, alpha: 0.5 });
  assert.equal(ruler._getGridHighlightStyle(at(16)).color, COLORS.run);
  assert.equal(ruler._getSegmentStyle(at(30)).color, COLORS.over);
  assert.equal(ruler._getGridHighlightStyle(at(2, { stage: "passed" })).color, 0x123456, "the walked part keeps Foundry's look");
  assert.equal(ruler._getWaypointLabelContext(at(16)).cssClass, "secondary ncm-band-run");
  assert.equal(ruler._getWaypointLabelContext(at(16, { hidden: true })), undefined, "a waypoint without a label stays without");
  // 12 m of the drawn path is already walked: Foundry counts it in, the band doesn't count it twice.
  const passed = at(12, { stage: "passed" });
  assert.equal(NeonRuler.bandAt(ruler.token, at(20, { stage: "planned", previous: passed })), "move");
  delete globalThis.CONFIG.Token;
});

test("a drag with corners is measured along them, and a move being undone is never held", async () => {
  const actor = makeActor({ name: "Fury", system: { stats: { move: { value: 3 } } } });
  const combat = makeCombat([actor]);
  const cb = [...combat.combatants][0];
  const doc = { id: cb.tokenId, name: "Fury", actor, x: 0, y: 0, width: 1, height: 1, parent: { id: "sc", grid: { size: 100 } } };
  const saved = { of: NeonRuler.combatantOf, run: Object.getOwnPropertyDescriptor(NeonRuler, "runTaken") };
  NeonRuler.combatantOf = () => ({ id: cb.id, parent: { started: true, combatant: { id: cb.id }, round: 1 }, flags: {} });
  Object.defineProperty(NeonRuler, "runTaken", { value: false, configurable: true });
  await Settings.set("trackMovement", true);
  await Settings.set("movementLimit", "block");
  asGM(false);
  // Two squares away as the crow flies, sixteen metres round the corner: MOVE 3 runs 12.
  const round = { origin: { x: 0, y: 0 }, destination: { x: 200, y: 0 }, passed: { waypoints: [{ x: 0, y: 400 }, { x: 200, y: 400 }, { x: 200, y: 0 }] }, pending: { waypoints: [] }, chain: [] };
  assert.equal(NeonRuler.limit(doc, { x: 200, y: 0 }, {}, null), true, "straight there");
  const setting = Settings.get("movementLimit");
  assert.equal(NeonRuler.limit(doc, { x: 200, y: 0 }, {}, round), setting === "off" ? true : false, "round the corner");
  assert.equal(NeonRuler.limit(doc, { x: 200, y: 0 }, { isUndo: true }, round), true);
  asGM(true);
  assert.equal(NeonRuler.limit(doc, { x: 200, y: 0 }, {}, round), true, "a GM's always goes");
  NeonRuler.combatantOf = saved.of;
  Object.defineProperty(NeonRuler, "runTaken", saved.run);
});

test("the ruler's text is all in the language file", () => {
  assert.deepEqual([...missingKeys].filter((k) => k.includes("Ruler")), []);
});
