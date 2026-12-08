/** Tokens tied to a Control Node: piloted by whoever holds the node, and handed back when they lose it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeActor, makeCombat, registerSettings, asGM, testUsers, lang, root } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const HOME = "cpr-neon-at-home";
const Settings = await registerSettings();
const P = await import("../scripts/security/pilot-data.js");
const D = await import("../scripts/security/security-data.js");
const { Security } = await import("../scripts/security/security.js");
const { Pilot } = await import("../scripts/security/pilot.js");
const { Cards } = await import("../scripts/combat/cards.js");

const { getProperty, setProperty } = foundry.utils;
const applyPath = (doc, path, value) => {
  const parts = path.split(".");
  const last = parts.at(-1);
  if (last.startsWith("-=")) {
    const parent = getProperty(doc, parts.slice(0, -1).join("."));
    if (parent) delete parent[last.slice(2)];
  } else setProperty(doc, path, value === null || value === undefined ? value : JSON.parse(JSON.stringify(value)));
};

class Docs extends Map { [Symbol.iterator]() { return this.values(); } }

/** A scene with tokens that update as Foundry's do (dotted paths, "-=" deletes). */
function world() {
  const scene = { id: "lab", name: "Biotechnica Lab", active: true, grid: { size: 100, units: "m", distance: 2 }, tiles: new Docs(), tokens: new Docs(), walls: new Docs(), flags: {} };
  const token = (id, { actor = null, actorLink = false, x = 0, y = 0, hp = 20, base = null } = {}) => {
    const synthetic = actor ?? { id: `syn-${id}`, name: id, system: { derivedStats: { hp: { value: hp, max: 20 } } }, ownership: { default: 0 } };
    const doc = {
      id, name: id, x, y, width: 1, height: 1, elevation: 0, rotation: 0, parent: scene, actorLink, actorId: actorLink ? actor?.id : base?.id ?? "drone", actor: synthetic,
      texture: { src: `${id}.png` }, delta: { ownership: null }, flags: {}, sight: { enabled: false, range: 0 },
      async update(u) {
        for (const [k, v] of Object.entries(u)) applyPath(this, k, v);
        return this;
      },
      async setFlag(m, k, v) { return this.update({ [`flags.${m}.${k}`]: v }); },
      async unsetFlag(m, k) { return this.update({ [`flags.${m}.-=${k}`]: null }); }
    };
    scene.tokens.set(id, doc);
    return doc;
  };
  const tile = (id, data) => {
    const doc = { id, x: 0, y: 0, width: 100, height: 100, rotation: 0, hidden: false, parent: scene, texture: { src: "" }, flags: { [M]: { security: data } }, async setFlag(m, k, v) { (this.flags[m] ??= {})[k] = v; } };
    scene.tiles.set(id, doc);
    return doc;
  };
  return { scene, token, tile };
}

async function withWorld(fn) {
  asGM(true);
  await Settings.set("security", true);
  await Settings.set("securityPilots", true);
  const w = world();
  const posted = [];
  const prev = { post: Cards.post, scenes: game.scenes, fx: Security.fx, canvas: globalThis.canvas, combat: game.combat };
  Cards.post = async (c) => { posted.push(c); };
  Security.fx = () => {};
  game.scenes = Object.assign([w.scene], { get: (id) => (id === w.scene.id ? w.scene : null), active: w.scene });
  globalThis.canvas = { ...(prev.canvas ?? {}), scene: w.scene, dimensions: { size: 100, distance: 2 }, grid: null, ready: false };
  try {
    await fn({ ...w, posted });
  } finally {
    Cards.post = prev.post;
    Security.fx = prev.fx;
    game.scenes = prev.scenes;
    globalThis.canvas = prev.canvas;
    game.combat = prev.combat;
    for (const a of game.actors) if (a.flags?.[HOME]) delete a.flags[HOME];
    asGM(true);
  }
}

const pilotOf = (doc) => Pilot.of(doc)?.actor ?? null;
const titles = (posted) => posted.map((c) => c.title);

test("units on a node (pure): the link, who holds the node, who pilots", () => {
  assert.equal(P.cleanLink({}), null);
  assert.deepEqual(P.cleanLink({ arch: "Item.a", archFloor: "5A", controllers: ["x", "x"] }), { arch: "Item.a", archFloor: "a5", node: 10, controllers: ["x"], barred: [] }, "a device's shape, with a drone's DV");
  assert.equal(P.cleanLink({ arch: "Item.a", node: 13 }).node, 13);
  const link = P.cleanLink({ arch: "Item.a", archFloor: "a5" });
  assert.equal(P.sameNode(link, D.cleanDevice({ kind: "camera", arch: "Item.a", archFloor: "a5" })), true);
  assert.equal(P.sameNode(link, D.cleanDevice({ kind: "camera", arch: "Item.a", archFloor: "a3" })), false);
  assert.equal(P.sameNode(link, D.cleanDevice({ kind: "camera", arch: "Item.a" })), true, "a device on any of its nodes");
  assert.equal(P.sameNode(link, D.cleanDevice({ kind: "camera", arch: "Item.b", archFloor: "a5" })), false);
  assert.equal(P.diveHolds(link, { arch: "Item.a", floors: { a5: { controlled: true } } }), true);
  assert.equal(P.diveHolds(link, { arch: "Item.a", floors: { a5: { eyed: true } } }), false);
  // Who holds it: the field first (from the token, then from a device on the node), then the dives.
  const devices = [D.cleanDevice({ kind: "camera", arch: "Item.a", archFloor: "a5", controllers: ["dev", "diver"], divers: ["diver"] })];
  const dives = [{ actor: "diver", dive: { arch: "Item.a", floors: { a5: { controlled: true } } } }, { actor: "late", dive: { arch: "Item.a", floors: { a5: { controlled: true } } } }];
  assert.deepEqual(P.holders({ ...link, controllers: ["deck"] }, { devices, dives }), [{ actor: "deck", route: "field" }, { actor: "dev", route: "field" }, { actor: "diver", route: "dive" }, { actor: "late", route: "dive" }]);
  assert.deepEqual(P.holders({ ...link, barred: ["dev", "diver"] }, { devices, dives }).map((h) => h.actor), ["late"], "the ones made to let go are left out");
  assert.deepEqual(P.holders(null, { devices, dives }), []);
  assert.deepEqual(P.holders(link, { links: [P.cleanLink({ arch: "Item.a", archFloor: "a5", controllers: ["twin"] }), P.cleanLink({ arch: "Item.a", archFloor: "a3", controllers: ["no"] })] }), [{ actor: "twin", route: "field" }], "taken from another token on the same node");
  // Who pilots: whoever has it keeps it; a second runner on the node doesn't take it.
  const list = [{ actor: "a", route: "dive" }, { actor: "b", route: "field" }];
  assert.equal(P.choosePilot(null, list).actor, "a");
  assert.equal(P.choosePilot({ actor: "b" }, list).actor, "b");
  assert.equal(P.choosePilot({ actor: "gone" }, list).actor, "a");
  assert.equal(P.choosePilot({ actor: "a" }, list, { enabled: false }), null);
  assert.equal(P.choosePilot({ actor: "a" }, list, { alive: false }), null);
  assert.deepEqual(P.stillBarred({ barred: ["a", "b"] }, ["b"]), ["b"]);
  // Ownership raised, and exactly that put back.
  assert.deepEqual(P.granted({ default: 0, gm: 3 }, ["p"]), { default: 0, gm: 3, p: 3 });
  assert.deepEqual(P.granted(null, ["p"]), { default: 0, p: 3 });
  assert.deepEqual(P.priorLevels({ default: 0, p: 1 }, ["p", "q"]), { p: 1, q: null });
  assert.deepEqual(P.restoreUpdate("delta.ownership", { p: 1, q: null }), { "delta.ownership.p": 1, "delta.ownership.-=q": null });
  // When a move costs a NET Action.
  assert.equal(P.stampOf({ route: "field" }), "", "no encounter: nothing counted");
  assert.equal(P.stampOf({ route: "field", combat: { id: "c", round: 2, turn: 1 } }), "c:2:1");
  assert.equal(P.stampOf({ route: "dive", dive: { round: 3 } }), "dive:3");
  assert.deepEqual(P.netActions({ turn: { used: 1, total: 3 } }), { used: 1, total: 3, left: 2 });
  assert.deepEqual(P.netActions(null), { used: 0, total: 0, left: 0 });
});

test("a Deep Dive pilots every token on its node; a second runner doesn't take them; Jacking Out hands them on, then back", async () => {
  await withWorld(async ({ scene, token, posted }) => {
    const drone = makeActor({ name: "Drone", type: "mook", hasPlayerOwner: false });
    drone.ownership = { default: 0 };
    const a = token("Wasp-1");
    const b = token("Wasp-2");
    const c = token("Guard");
    const runner = makeActor({ name: "Sable", owners: [testUsers.player.id] });
    const other = makeActor({ name: "Vex", owners: [] });

    // Linking: two drones on floor a5, a guard on a3, by the GM only.
    asGM(false);
    assert.equal(await Pilot.setLink(a, { arch: "Item.arch1", archFloor: "A5" }), null, "a player can't tie a token");
    asGM(true);
    await Pilot.setLink(a, { arch: "Item.arch1", archFloor: "A5" });
    await Pilot.setLink(b, { arch: "Item.arch1", archFloor: "a5", node: 12 });
    await Pilot.setLink(c, { arch: "Item.arch1", archFloor: "a3" });
    assert.deepEqual([Pilot.link(a).archFloor, Pilot.link(b).node, Pilot.link(c).archFloor], ["a5", 12, "a3"]);
    assert.deepEqual(Pilot.unitsAt("Item.arch1", "a5").map((u) => u.doc.id), ["Wasp-1", "Wasp-2"], "several tokens on one node");
    assert.equal(posted.length, 0, "nobody holds it: nothing handed over");

    // The runner takes a5 in the dive.
    runner.flags[HOME] = { dive: { arch: "Item.arch1", name: "Lab subnet", floors: { a5: { controlled: true } }, turn: { used: 0, total: 3 }, round: 1, log: [] } };
    await Security.dived(runner);
    assert.deepEqual([pilotOf(a), pilotOf(b), pilotOf(c)], [runner.id, runner.id, null]);
    assert.equal(Pilot.of(a).route, "dive");
    assert.deepEqual(a.delta.ownership, { default: 0, [testUsers.player.id]: 3 }, "the runner's player owns this token only");
    assert.deepEqual(drone.ownership, { default: 0 }, "not the actor every drone is made from");
    assert.deepEqual(c.delta.ownership, null);
    assert.equal(posted.length, 2, "one line a token");
    assert.match(posted[0].title, /Sable.*Wasp-1/);
    assert.deepEqual(posted[0].whisper.sort(), [testUsers.gm.id, testUsers.player.id].sort(), "to the runner and the GM");

    // What the Deep Dive screen lists for a5, in a device's shape.
    const listed = Security.devicesOn("Item.arch1", "a5", runner);
    assert.deepEqual(listed.map((x) => [x.tile, x.held, x.camera, x.canTurn, x.kind]), [["Wasp-1", true, true, false, "unit"], ["Wasp-2", true, true, false, "unit"]]);
    const shape = ["scene", "sceneName", "tile", "name", "kind", "kindLabel", "img", "working", "on", "held", "camera", "turned", "canTurn"];
    for (const k of shape) assert.ok(k in listed[0], `the device's ${k}`);
    assert.deepEqual(Security.devicesOn("Item.arch1", "a5", other).map((x) => x.held), [false, false], "not held by someone else");

    // A second runner on the same node: the first keeps them.
    other.flags[HOME] = { dive: { arch: "Item.arch1", name: "Lab subnet", floors: { a5: { controlled: true } } } };
    await Security.dived(other);
    assert.deepEqual([pilotOf(a), pilotOf(b)], [runner.id, runner.id]);
    assert.equal(posted.length, 2);

    // The first Jacks Out: theirs no more; the one still on the node has them.
    delete runner.flags[HOME].dive;
    await Security.dived(runner);
    assert.deepEqual([pilotOf(a), pilotOf(b)], [other.id, other.id]);
    assert.equal(a.delta.ownership, null, "the token's own override put back as it was: none");
    assert.deepEqual(titles(posted).slice(2).map((t) => /no longer/.test(t) ? "end" : "start"), ["end", "start", "end", "start"]);

    // And they Jack Out too: back to the GM.
    delete other.flags[HOME].dive;
    await Security.dived(other);
    assert.deepEqual([pilotOf(a), pilotOf(b), a.delta.ownership, b.delta.ownership], [null, null, null, null]);

    // Untied: it's an ordinary token again.
    await Pilot.setLink(c, null);
    assert.equal(c.flags[M][P.NODE_FLAG], undefined);
    assert.deepEqual(Pilot.unitsAt("Item.arch1", "a3"), []);
    void scene;
  });
});

test("in the field: Interface against the node's DV from a deck in reach, or a device on the same node; the GM takes it back", async () => {
  await withWorld(async ({ token, tile, posted }) => {
    const runner = makeActor({ name: "Sable", owners: [testUsers.player.id] });
    const deck = token("Sable", { actor: runner, actorLink: true, x: 0, y: 0 });
    const drone = token("Wasp", { x: 500, y: 0 });
    const far = token("Far", { x: 5000, y: 0 });
    await Pilot.setLink(drone, { arch: "Item.arch1", archFloor: "a5", node: 10 });
    await Pilot.setLink(far, { arch: "Item.arch1", archFloor: "a5" });

    assert.deepEqual(await Pilot._take({ scene: "lab", token: "Sable", unit: "Wasp", total: 10 }, testUsers.gm.id), { ok: false }, "it has to beat the DV");
    assert.equal(pilotOf(drone), null);
    assert.equal(await Pilot._take({ scene: "lab", token: "Sable", unit: "Far", total: 20 }, testUsers.gm.id), null, "out of reach");
    assert.deepEqual(await Pilot._take({ scene: "lab", token: "Sable", unit: "Wasp", total: 11 }, testUsers.gm.id), { ok: true });
    assert.deepEqual([pilotOf(drone), Pilot.of(drone).route, Pilot.link(drone).controllers], [runner.id, "field", [runner.id]]);
    assert.equal(pilotOf(far), runner.id, "it's the node they took: everything on it");

    // Its cost: a line for the table, once a Turn for its moves, every roll.
    posted.length = 0;
    assert.equal(await Pilot._spend({ scene: "lab", token: "Wasp" }, "nobody"), null, "only its pilot's rolls count");
    assert.deepEqual(await Pilot._spend({ scene: "lab", token: "Wasp" }, testUsers.player.id), { route: "field", spent: false, what: "Cost" });
    assert.match(posted.at(-1).title, /NET Actions/);
    assert.equal(await Pilot.moved(drone, testUsers.player.id), null, "no encounter: moves aren't counted");
    const combat = makeCombat([runner]);
    game.combat = combat;
    // In an encounter the field counts too: the runner's NET Actions a Round (no Netrunner role here: 2).
    const MOD = "cpr-neon-combat-manager";
    const NET = "securityPilotNet";
    let r = await Pilot.moved(drone, testUsers.player.id);
    assert.deepEqual([r.what, r.spent, runner.flags[MOD][NET].used], ["FieldSpent", true, 1]);
    assert.match(posted.at(-1).title, /1 of 2 left/);
    assert.equal(await Pilot.moved(drone, testUsers.player.id), null, "once a Turn");
    assert.equal(await Pilot.moved(drone, testUsers.gm.id), null, "the GM moving it isn't its pilot");
    assert.equal((await Pilot._spend({ scene: "lab", token: "Wasp" }, testUsers.player.id)).what, "FieldSpent", "a roll");
    assert.equal(runner.flags[MOD][NET].used, 2);
    // None left this Round: the player's client refuses the roll and a new Turn's move; the GM's counts nothing more.
    asGM(false);
    assert.equal(Pilot.mayRoll(drone), false);
    assert.equal(Pilot.mayMove(drone, { x: 100 }), true, "a move in a Turn already paid for");
    combat.turn = 1;
    assert.equal(Pilot.mayMove(drone, { x: 100 }), false, "the next Turn's move, nothing to pay for it");
    asGM(true);
    r = await Pilot._spend({ scene: "lab", token: "Wasp" }, testUsers.player.id);
    assert.deepEqual([r.what, r.spent, runner.flags[MOD][NET].used], ["FieldNone", false, 2]);
    // A new Round: the count starts again.
    combat.round += 1;
    asGM(false);
    assert.equal(Pilot.mayRoll(drone), true);
    asGM(true);
    r = await Pilot.moved(drone, testUsers.player.id);
    assert.deepEqual([r.what, runner.flags[MOD][NET].used], ["FieldSpent", 1]);
    assert.match(posted.at(-1).title, /1 of 2 left/);
    game.combat = null;
    asGM(false);
    assert.equal(Pilot.mayRoll(drone), true, "outside an encounter nothing is counted");
    asGM(true);

    // The GM takes it back: let go, and not handed back while they still hold the node.
    posted.length = 0;
    await Pilot.setLink(drone, { arch: "Item.arch1", archFloor: "a5" }, { takeBack: true });
    assert.deepEqual([pilotOf(drone), Pilot.link(drone).barred, Pilot.link(drone).controllers, drone.delta.ownership], [null, [runner.id], [], null]);
    assert.match(posted[0].title, /no longer pilots Wasp/);
    // The runner retakes the node: theirs again.
    await Pilot._take({ scene: "lab", token: "Sable", unit: "Wasp", total: 11 }, testUsers.gm.id);
    assert.deepEqual([pilotOf(drone), Pilot.link(drone).barred], [runner.id, []]);

    // They let go themselves.
    assert.equal(await Pilot._let({ scene: "lab", token: "Wasp", unit: "Wasp" }, testUsers.player.id), null, "it's the runner who lets go");
    assert.deepEqual(await Pilot._let({ scene: "lab", token: "Sable", unit: "Wasp" }, testUsers.gm.id), { ok: true });
    assert.equal(pilotOf(drone), null);

    // A device on the same node, taken in the field: the drone comes with it.
    await Pilot.setLink(drone, null);
    await Pilot.setLink(drone, { arch: "Item.arch1", archFloor: "a5" });
    assert.equal(pilotOf(drone), runner.id, "they still hold the node through the other drone");
    await Pilot._let({ scene: "lab", token: "Sable", unit: "Far" }, testUsers.gm.id);
    await Pilot._let({ scene: "lab", token: "Sable", unit: "Wasp" }, testUsers.gm.id);
    await Pilot.setLink(drone, null);
    await Pilot.setLink(far, null);
    tile("cam", { kind: "camera", arch: "Item.arch1", archFloor: "a5", controllers: [runner.id] });
    await Pilot.setLink(drone, { arch: "Item.arch1", archFloor: "a5" });
    assert.deepEqual([pilotOf(drone), Pilot.of(drone).route], [runner.id, "field"]);
    void deck;
  });
});

test("from a Deep Dive, working a unit is a NET Action off the dive's Turn; none left, the roll and the move wait", async () => {
  await withWorld(async ({ token, posted }) => {
    const runner = makeActor({ name: "Sable", owners: [testUsers.player.id] });
    const drone = token("Wasp");
    await Pilot.setLink(drone, { arch: "Item.arch1", archFloor: "a5" });
    runner.flags[HOME] = { dive: { arch: "Item.arch1", floors: { a5: { controlled: true } }, turn: { used: 1, total: 3 }, round: 2, log: [{ t: 0, text: "Jacked In." }] } };
    await Pilot.sync();
    assert.equal(Pilot.of(drone).route, "dive");
    posted.length = 0;
    const r = await Pilot._spend({ scene: "lab", token: "Wasp" }, testUsers.player.id);
    assert.deepEqual([r.spent, runner.flags[HOME].dive.turn.used, runner.flags[HOME].dive.log.length], [true, 2, 2], "as Neon At Home's Operate: the Turn's count and its log");
    assert.match(posted.at(-1).title, /1 of 3 left/);
    assert.equal((await Pilot.moved(drone, testUsers.player.id)).spent, true, "its first move this dive Turn");
    assert.equal(runner.flags[HOME].dive.turn.used, 3);
    assert.equal(await Pilot.moved(drone, testUsers.player.id), null);
    // None left: the player's client refuses the next roll; the GM's client won't take one.
    asGM(false);
    assert.equal(Pilot.mayRoll(drone), false);
    assert.equal(Pilot.mayMove(drone, { x: 100 }), true, "a move in a Turn already paid for");
    runner.flags[HOME].dive.round = 3;
    assert.equal(Pilot.mayMove(drone, { x: 100 }), false, "a new Turn's move, with nothing to pay for it");
    assert.equal(Pilot.mayMove(drone, { name: "x" }), true, "not a move");
    asGM(true);
    assert.equal(Pilot.mayRoll(drone), true, "the GM rolls as they like");
    assert.equal((await Pilot._spend({ scene: "lab", token: "Wasp" }, testUsers.player.id)).what, "NoneLeft");
    assert.equal(runner.flags[HOME].dive.turn.used, 3);
  });
});

test("handed back every way: destroyed, deleted, a scene change, the setting off, and a reload that missed it", async () => {
  await withWorld(async ({ scene, token, posted }) => {
    const runner = makeActor({ name: "Sable", owners: [testUsers.player.id] });
    runner.flags[HOME] = { dive: { arch: "Item.arch1", floors: { a5: { controlled: true } }, turn: { used: 0, total: 3 } } };
    // A named android: a linked token. Its actor's ownership is what's lent.
    const android = makeActor({ name: "Kei", type: "mook", hasPlayerOwner: false });
    android.ownership = { default: 0, [testUsers.gm.id]: 3 };
    const kei = token("Kei", { actor: android, actorLink: true });
    const drone = token("Wasp");
    drone.delta.ownership = { default: 2 };
    await Pilot.setLink(kei, { arch: "Item.arch1", archFloor: "a5" });
    await Pilot.setLink(drone, { arch: "Item.arch1", archFloor: "a5" });
    const own = () => [android.ownership[testUsers.player.id], drone.delta.ownership[testUsers.player.id]];
    assert.deepEqual(own(), [3, 3]);
    assert.equal(drone.delta.ownership.default, 2, "its own override kept underneath");
    assert.ok(android.flags[M][P.GRANT_FLAG], "the actor remembers what to put back");

    // Destroyed: let go; mended: theirs again.
    drone.actor.system.derivedStats.hp.value = 0;
    await Pilot.sync();
    assert.deepEqual([pilotOf(drone), drone.delta.ownership], [null, { default: 2 }], "exactly what it had");
    drone.actor.system.derivedStats.hp.value = 5;
    await Pilot.sync();
    assert.equal(pilotOf(drone), runner.id);

    // The players moved to another scene: nothing handed out here.
    game.scenes.active = null;
    scene.active = false;
    await Pilot.sync();
    assert.deepEqual([pilotOf(kei), pilotOf(drone), android.ownership[testUsers.player.id], android.flags[M][P.GRANT_FLAG]], [null, null, undefined, undefined]);
    assert.deepEqual(android.ownership, { default: 0, [testUsers.gm.id]: 3 });
    game.scenes.active = scene;
    scene.active = true;
    await Pilot.sync();
    assert.deepEqual(own(), [3, 3]);

    // The setting off: every one handed back; on: as before.
    await Settings.set("securityPilots", false);
    await Pilot.sync();
    assert.deepEqual([pilotOf(kei), pilotOf(drone), android.ownership[testUsers.player.id], drone.delta.ownership], [null, null, undefined, { default: 2 }]);
    await Settings.set("securityPilots", true);
    await Settings.set("security", false);
    await Pilot.sync();
    assert.deepEqual([pilotOf(kei), pilotOf(drone)], [null, null], "nor with Security off");
    await Settings.set("security", true);
    await Pilot.sync();
    assert.deepEqual(own(), [3, 3]);

    // A reload that missed the Jack Out (the GM was away): set right on the next check.
    delete runner.flags[HOME].dive;
    await Pilot.sync();
    assert.deepEqual([pilotOf(kei), pilotOf(drone), android.ownership[testUsers.player.id], drone.delta.ownership], [null, null, undefined, { default: 2 }]);
    // The android's token deleted while it was lent, with nobody to see it go: its actor is still put back.
    runner.flags[HOME] = { dive: { arch: "Item.arch1", floors: { a5: { controlled: true } }, turn: { used: 0, total: 3 } } };
    await Pilot.sync();
    assert.equal(android.ownership[testUsers.player.id], 3);
    scene.tokens.delete("Kei");
    await Pilot.sync();
    assert.deepEqual([android.ownership[testUsers.player.id], android.flags[M][P.GRANT_FLAG]], [undefined, undefined]);

    // Deleted as it happens: the runner and the GM are told.
    posted.length = 0;
    await Pilot.gone(drone);
    assert.match(posted.at(-1).title, /Wasp is gone/);
  });
});

test("a world that ties no token: nothing changes, and moves aren't stopped", async () => {
  await withWorld(async ({ token, posted }) => {
    const runner = makeActor({ name: "Sable", owners: [testUsers.player.id] });
    runner.flags[HOME] = { dive: { arch: "Item.arch1", floors: { a5: { controlled: true } } } };
    const t = token("Plain");
    assert.deepEqual(await Pilot.sync(), []);
    assert.deepEqual([t.flags, t.delta.ownership, posted.length], [{}, null, 0]);
    assert.deepEqual(Pilot.unitsOn("Item.arch1", "a5", runner), []);
    assert.deepEqual(Pilot.entries(t), []);
    Pilot.init();
    asGM(false);
    assert.equal(Hooks.call("preUpdateToken", t, { x: 100, y: 100 }, {}, testUsers.player.id), true, "an ordinary move goes through");
    asGM(true);
    assert.equal(Hooks.call("preUpdateToken", t, { x: 100 }, {}, testUsers.gm.id), true);
  });
});

test("piloted units: every string they use is in the language file", () => {
  const src = readFileSync(`${root}/scripts/security/pilot.js`, "utf8");
  const keys = [...src.matchAll(/\$\{LANG\}\.(Security\.[A-Za-z.]+)/g)].map((m) => m[1]).filter((k) => !k.endsWith("."));
  assert.ok(keys.length > 20);
  for (const k of keys) assert.equal(typeof getProperty(lang.NEONCOMBAT, k), "string", k);
  for (const w of ["Start", "End", "Lost", "Cost", "Spent", "NoneLeft", "FieldSpent", "FieldNone"]) assert.ok(getProperty(lang.NEONCOMBAT, `Security.Pilot.${w}`).includes("{name}") || w === "Lost", w);
  assert.equal(typeof lang.NEONCOMBAT.Settings.securityPilots.name, "string");
  assert.equal(Settings.get("securityPilots"), true, "on by default");
});
