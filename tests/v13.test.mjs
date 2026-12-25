/** Foundry v13's own API through scripts/compat.js: moves with corners, undo, displacement, scene tools, a cover piece's own walls. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerSettings } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
await registerSettings();
const { Compat } = await import("../scripts/compat.js");
const { Cover } = await import("../scripts/cover/cover.js");

test("a move about to happen is heard once, with where it ends and whether it's undone", () => {
  const heard = [];
  let answer = true;
  const id = Compat.onPreMove((doc, to, options, userId, movement) => (heard.push([to, options.isUndo, options[M]?.free ?? false, !!movement]), answer));
  const doc = { x: 0, y: 0 };
  const move = { origin: { x: 0, y: 0 }, destination: { x: 100, y: 0 }, pending: { waypoints: [{ x: 300, y: 0 }] }, chain: [], method: "dragging" };
  assert.equal(Hooks.call("preMoveToken", doc, move, { [M]: { free: true } }), true);
  assert.deepEqual(heard, [[{ x: 300, y: 0 }, false, true, true]], "the end of the whole move, not of its first leg");
  Hooks.call("preMoveToken", doc, { ...move, chain: ["m1"] }, {});
  assert.equal(heard.length, 1, "the rest of a move already asked about");
  Hooks.call("preMoveToken", doc, { ...move, destination: { x: 0, y: 0 }, pending: { waypoints: [] } }, {});
  assert.equal(heard.length, 1, "up or down only");
  Hooks.call("preMoveToken", doc, { ...move, method: "undo" }, {});
  assert.equal(heard[1][1], true);
  answer = false;
  assert.equal(Hooks.call("preMoveToken", doc, move, {}), false, "and can be refused");
  Hooks.off("preMoveToken", id);
});

test("a token that has moved: with its path when that's the move the update was", () => {
  const heard = [];
  const id = Compat.onMoved((doc, changed, options, userId, movement) => heard.push([movement, options.isUndo]));
  const m = { origin: { x: 0, y: 0 }, passed: { waypoints: [{ x: 0, y: 200 }, { x: 200, y: 200 }] }, method: "undo" };
  const doc = { x: 200, y: 200, width: 1, height: 1, movement: m, parent: { grid: { size: 100 } } };
  Hooks.callAll("updateToken", doc, { x: 200 }, {}, "u");
  assert.deepEqual(heard, [[m, true]]);
  Hooks.callAll("updateToken", doc, { name: "x" }, {}, "u");
  assert.equal(heard.length, 1);
  Hooks.callAll("updateToken", { ...doc, x: 900 }, { x: 900 }, {}, "u");
  assert.deepEqual(heard[1], [null, false], "an older move's path isn't this one's");
  assert.deepEqual(Compat.pathOf(doc, m), [{ x: 50, y: 50 }, { x: 50, y: 250 }, { x: 250, y: 250 }]);
  Hooks.off("updateToken", id);
});

test("displacing a token is a move without a walk; scene tools are put on by name, with onChange alone", () => {
  const calls = [];
  Compat.displace({ move: (to, o) => calls.push([to, o]) }, { x: 5, y: 6 }, { [M]: { free: true } });
  assert.deepEqual(calls, [[{ x: 5, y: 6, action: "displace" }, { showRuler: false, [M]: { free: true } }]]);
  const controls = { tokens: { tools: {} } };
  let n = 0;
  Compat.addSceneTools(controls, [{ name: "neon", title: "T", icon: "i", onClick: () => n++ }]);
  assert.equal(controls.tokens.tools.neon.onClick, undefined);
  controls.tokens.tools.neon.onChange();
  assert.equal(n, 1);
  Compat.addSceneTools({}, [{ name: "x" }]);
});

test("a muzzle flash doesn't count as light for the visibility penalties", () => {
  const saved = globalThis.canvas;
  const lamp = { object: { document: { flags: {} } } };
  globalThis.canvas = { effects: { lightSources: new Map([["a", lamp], ["b", { object: { document: { flags: { [M]: { flash: true } } } } }], ["c", { sourceId: `${M}.light.x`, object: null }]]) } };
  assert.deepEqual(Compat.lightSources(), [lamp]);
  globalThis.canvas = saved;
});

test("a cover piece drags through its own walls, not through the map's, and they're back afterwards", () => {
  const edge = (token) => ({ move: 20, object: { document: { flags: token ? { [M]: { piece: { token, i: 0 } } } : {} } } });
  const own = edge("p1");
  const map = edge(null);
  const other = edge("p2");
  const savedCanvas = globalThis.canvas;
  const savedToken = CONFIG.Token;
  globalThis.canvas = { edges: new Map([["a", own], ["b", map], ["c", other]]) };
  const seen = [];
  class Token {
    constructor(document) {
      this.document = document;
    }
    checkCollision() {
      return [];
    }
    constrainMovementPath(path) {
      seen.push([own.move, map.move, other.move]);
      if (path === "throw") throw new Error("x");
      return [path, false];
    }
  }
  CONFIG.Token = { objectClass: Token };
  Cover.wrapCollision();
  const piece = new Token({ id: "p1", flags: { [M]: { cover: { hp: 5 } } } });
  assert.deepEqual(piece.constrainMovementPath([1]), [[1], false]);
  assert.throws(() => piece.constrainMovementPath("throw"));
  new Token({ id: "p1", flags: {} }).constrainMovementPath([1]);
  assert.deepEqual(seen, [[0, 20, 20], [0, 20, 20], [20, 20, 20]]);
  assert.equal(own.move, 20);
  CONFIG.Token = savedToken;
  globalThis.canvas = savedCanvas;
});
