/** What the audit against Foundry 13.351 found, held to: hooks that can be stopped, who sent a message, the chat's own box, moves past walls. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerSettings } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
await registerSettings();
const { stoppers } = await import("../tools/stoppable.mjs");
const { Compat } = await import("../scripts/compat.js");
const { Socket } = await import("../scripts/socket.js");
const { Chat } = await import("../scripts/chat/chat.js");
const { Hands } = await import("../scripts/hud/hands.js");
const { Flash } = await import("../scripts/arsenal/flash.js");
const { Cover } = await import("../scripts/cover/cover.js");
const { Security } = await import("../scripts/security/security.js");

test("npm run check finds a listener that could stop one of Foundry's hooks by accident", () => {
  const lines = (src) => stoppers(src).map((s) => s.line);
  assert.deepEqual(lines('Hooks.on("canvasReady", () => this.on && this.draw());'), [1]);
  assert.deepEqual(lines('Hooks.on("canvasReady", () => { this.draw(); });'), []);
  assert.deepEqual(lines('Hooks.on("canvasReady", async () => this.draw());'), [], "a Promise never stops a hook");
  assert.deepEqual(lines('Hooks.on("updateActor", () => this.draw());'), [], "that hook can't be stopped");
  assert.deepEqual(lines('Hooks.on("preCreateItem", (i) => check(i)); // may cancel: not theirs'), []);
  assert.deepEqual(lines('for (const h of ["updateToken", "canvasReady"]) Hooks.on(h, () => soon());'), [1]);
  assert.deepEqual(lines("Compat.onPreMove((doc) => this.ask(doc));"), [1]);
});

test("the socket goes by who the server says sent it, not by what the message says", async () => {
  const users = game.users;
  const me = game.user;
  const gm = { id: "gm", isGM: true, active: true };
  const player = { id: "p1", isGM: false, active: true };
  const list = [gm, player];
  game.users = Object.assign(list, { get: (id) => list.find((u) => u.id === id), activeGM: gm });
  const emitted = [];
  const emit = game.socket.emit;
  game.socket.emit = (name, msg) => emitted.push(msg);
  try {
    game.user = gm;
    let from = null;
    Socket.on("auditWho", (data, userId) => (from = userId));
    await Socket._receive({ type: "request", id: "r1", action: "auditWho", data: {}, from: "gm" }, "p1");
    assert.equal(from, "p1");
    assert.equal(emitted.at(-1).to, "p1");
    // An answer is a GM's to give.
    game.user = player;
    let got = null;
    Socket.pending.set("r2", { resolve: (v) => (got = v), reject: () => null });
    await Socket._receive({ type: "response", id: "r2", to: "p1", result: "forged" }, "p2");
    assert.equal(got, null);
    await Socket._receive({ type: "response", id: "r2", to: "p1", result: "real" }, "gm");
    assert.equal(got, "real");
  } finally {
    game.users = users;
    game.user = me;
    game.socket.emit = emit;
    Socket.handlers.delete("auditWho");
  }
});

test("repairing and tagging cover is taken from a GM only", async () => {
  Cover.init();
  const users = game.users;
  const repair = Cover.repairAsGM;
  const tag = Cover.tagAsGM;
  let n = 0;
  Cover.repairAsGM = Cover.tagAsGM = () => ++n;
  game.users = { get: (id) => ({ id, isGM: id === "gm" }) };
  try {
    for (const a of ["coverRepair", "coverTag"]) {
      assert.equal(await Socket.handlers.get(a)({}, "p1"), 0);
      assert.ok(await Socket.handlers.get(a)({}, "gm"));
    }
    assert.equal(n, 2);
  } finally {
    Object.assign(Cover, { repairAsGM: repair, tagAsGM: tag });
    game.users = users;
  }
});

test("Up in an empty chat box edits your last message, and stops Foundry's own recall only then", () => {
  const { lastMine, editLast } = Chat;
  let edits = 0;
  Chat.editLast = () => (edits++, null);
  try {
    const event = (key, value = "") => ({ key, target: { value }, preventDefault() { this.stopped = true; } });
    Chat.lastMine = () => ({ id: "m" });
    const up = event("ArrowUp");
    const options = { recordPending: true };
    assert.equal(Chat.onChatInput(up, options), false);
    assert.deepEqual([up.stopped, options.recordPending, edits], [true, false, 1]);
    assert.equal(Chat.onChatInput(event("ArrowUp", "typing"), {}), true);
    assert.equal(Chat.onChatInput(event("Enter"), {}), true);
    Chat.lastMine = () => null;
    assert.equal(Chat.onChatInput(event("ArrowUp"), {}), true, "nothing of yours to edit");
    assert.equal(edits, 1);
  } finally {
    Object.assign(Chat, { lastMine, editLast });
  }
});

test("dropping an Item on the canvas answers at once: a Promise would let Foundry carry on", () => {
  assert.equal(Hands.onCanvasDrop({ tokens: { placeables: [] } }, { type: "Item", x: 0, y: 0 }), true);
  assert.equal(Hands.onCanvasDrop({}, { type: "Actor" }), true);
});

test("lights.flash takes a token by itself, without reading its deprecated target", () => {
  const fire = Flash.fire;
  let got = null;
  Flash.fire = (token, target) => (got = [token, target]);
  const token = { document: {}, get target() { throw new Error("Token#target is deprecated"); } };
  try {
    Flash.api(token, "muzzle");
    assert.deepEqual(got.map((x) => x === token), [true, false]);
    Flash.api({ token, target: "t" });
    assert.equal(got[1], "t");
  } finally {
    Flash.fire = fire;
  }
});

test("a camera looked through with no token answers what Foundry asks of a viewer", () => {
  const o = Security.onlooker({ id: "cam", name: "CAM 01", d: { range: 20 }, tile: { elevation: 3 } });
  // DetectionMode.testVisibility and the vision source, 13.351.
  assert.equal(o.document.detectionModes.find((m) => m.id === "lightPerception").enabled, true);
  assert.equal(o.document.hasStatusEffect("blind"), false);
  assert.equal(o.getLightRadius(Infinity), Infinity);
  assert.ok(o.getLightRadius(2) > 0);
  assert.equal(o.document.elevation, 3);
});

test("what fails while drawing a frame fails once, and a move already settled isn't held to the walls", () => {
  const savedCanvas = globalThis.canvas;
  const savedPixi = globalThis.PIXI;
  const error = console.error;
  const on = new Set();
  let errors = 0;
  globalThis.PIXI = { ...savedPixi, UPDATE_PRIORITY: { OBJECTS: 1 } };
  globalThis.canvas = { app: { ticker: { add: (f) => on.add(f), remove: (f) => on.delete(f) } } };
  console.error = () => errors++;
  try {
    const stop = Compat.everyFrame(() => null);
    for (const f of on) f();
    assert.equal(on.size, 1);
    stop();
    assert.equal(on.size, 0);
    Compat.everyFrame(() => { throw new Error("x"); });
    for (const f of [...on]) f();
    assert.deepEqual([on.size, errors], [0, 1]);
  } finally {
    console.error = error;
    globalThis.canvas = savedCanvas;
    globalThis.PIXI = savedPixi;
  }
  const way = { constrainOptions: { ignoreWalls: true, ignoreCost: true } };
  assert.deepEqual(Compat.unblocked("a", "b"), { movement: { a: way, b: way } });
});
