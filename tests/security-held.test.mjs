/**
 * Control Nodes held after a Deep Dive is over (Neon At Home 1.30's record: a Virus left in a root
 * node keeps them): Security reads them through Neon At Home's API, feature-detected. A runner on the
 * record works the node's devices and pilots its tokens as a live holder does, with NET Actions
 * counted as in the field; a take-back in Neon At Home lets them go at once. Without Neon At Home, or
 * with its API throwing, everything is as before.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, asGM, testUsers } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const HOME = "cpr-neon-at-home";
const Settings = await registerSettings();
const D = await import("../scripts/security/security-data.js");
const P = await import("../scripts/security/pilot-data.js");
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

function world() {
  const scene = { id: "lab", name: "Biotechnica Lab", active: true, grid: { size: 100, units: "m", distance: 2 }, tiles: new Docs(), tokens: new Docs(), walls: new Docs(), flags: {} };
  const token = (id) => {
    const doc = {
      id, name: id, x: 0, y: 0, width: 1, height: 1, elevation: 0, rotation: 0, parent: scene, actorLink: false, actorId: "drone",
      actor: { id: `syn-${id}`, name: id, system: { derivedStats: { hp: { value: 20, max: 20 } } }, ownership: { default: 0 } },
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

/** Neon At Home, as far as Security reads it: its record of nodes held after a dive (mutable), or an API that throws. */
function fakeHome({ throws = false } = {}) {
  const record = [];
  game.modules.set(HOME, { id: HOME, active: true, api: { heldNodes: () => { if (throws) throw new Error("boom"); return record; } } });
  return record;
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
    game.modules.delete(HOME);
    for (const a of game.actors) if (a.flags?.[HOME]) delete a.flags[HOME];
    asGM(true);
  }
}

const cam = (scene) => D.cleanDevice(scene.tiles.get("cam").flags[M].security);
const pilotOf = (doc) => Pilot.of(doc)?.actor ?? null;

test("held after a dive (pure): the record read, and a live dive's floor the record gives someone else", () => {
  assert.deepEqual(D.persistentHolds([{ actorId: "x", arch: "Item.a", floor: "a5", dv: 14 }, { actor: "y", arch: "Item.a", floor: "3B" }, { arch: "Item.a" }, null]), [{ actor: "x", arch: "Item.a", floor: "a5" }, { actor: "y", arch: "Item.a", floor: "b3" }]);
  assert.deepEqual(D.persistentHolds("nope"), []);
  const dive = { arch: "Item.a", floors: { a5: { controlled: true }, a3: { controlled: true } } };
  assert.deepEqual(D.heldFloors(D.trimDive(dive, "me", [{ actor: "x", arch: "Item.a", floor: "a5" }])), ["a3"], "the record is the truth");
  assert.deepEqual(D.heldFloors(D.trimDive(dive, "x", [{ actor: "x", arch: "Item.a", floor: "a5" }])), ["a5", "a3"], "their own");
  assert.equal(D.trimDive(null, "x", [{ actor: "x", arch: "Item.a", floor: "a5" }]), null);
  // a holder on the record pilots as in the field, after the dives
  const link = P.cleanLink({ arch: "Item.a", archFloor: "a5" });
  assert.deepEqual(P.holders(link, { held: [{ actor: "x", arch: "Item.a", floor: "a5" }, { actor: "z", arch: "Item.a", floor: "a3" }] }), [{ actor: "x", route: "field" }]);
  assert.deepEqual(P.holders(link, { dives: [{ actor: "x", dive: { arch: "Item.a", floors: { a5: { controlled: true } } } }], held: [{ actor: "x", arch: "Item.a", floor: "a5" }] }), [{ actor: "x", route: "dive" }], "diving back in: the dive's Turn counts");
});

test("a runner on the record after Jacking Out: the node's devices and tokens are theirs, NET Actions as in the field; a take-back lets go of both", async () => {
  await withWorld(async ({ scene, token, tile, posted }) => {
    const record = fakeHome();
    const runner = makeActor({ name: "Sable", owners: [testUsers.player.id] });
    tile("cam", { kind: "camera", arch: "Item.arch1", archFloor: "a5" });
    const drone = token("Wasp");
    await Pilot.setLink(drone, { arch: "Item.arch1", archFloor: "a5" });
    assert.equal(pilotOf(drone), null);

    // Jacked out with a Virus in the root node: Neon At Home's record has a5 as theirs.
    record.push({ actorId: runner.id, arch: "Item.arch1", floor: "a5", via: "virus", dv: 14 });
    await Security.dived(runner);
    assert.deepEqual([cam(scene).controllers, cam(scene).divers], [[runner.id], [runner.id]], "the camera is theirs, as a diver's");
    assert.match(posted.find((c) => c.title.includes("Sable"))?.title ?? "", /Sable/);
    assert.deepEqual([pilotOf(drone), Pilot.of(drone).route], [runner.id, "field"], "no dive to count against: the field's NET Actions");
    // switching it and looking through it, from anywhere
    assert.deepEqual(Security.feeds(runner).map((f) => f.tile), ["cam"]);
    const r = await Security._toggle({ scene: "lab", tile: "cam", actor: runner.id }, testUsers.player.id);
    assert.deepEqual(r, { on: false });
    assert.equal(Security.devicesOn("Item.arch1", "a5", runner).find((x) => x.tile === "cam").held, true);

    // In an encounter its moves come off the runner's NET Actions for the Round, as in the field.
    game.combat = makeCombat([runner]);
    const moved = await Pilot.moved(drone, testUsers.player.id);
    assert.deepEqual([moved.what, moved.spent, runner.flags[M].securityPilotNet.used], ["FieldSpent", true, 1]);
    game.combat = null;

    // Someone diving now with a5 controlled doesn't take it: the record says whose it is.
    const other = makeActor({ name: "Vex", owners: [] });
    other.flags[HOME] = { dive: { arch: "Item.arch1", name: "Lab", floors: { a5: { controlled: true } } } };
    await Security.dived(other);
    assert.deepEqual([cam(scene).controllers, pilotOf(drone)], [[runner.id], runner.id]);
    delete other.flags[HOME].dive;

    // The sysadmins take it back in Neon At Home: the record changes, its hook syncs, both let go.
    posted.length = 0;
    record.length = 0;
    await Security.syncDives();
    assert.deepEqual([cam(scene).controllers, cam(scene).divers, pilotOf(drone), drone.delta.ownership], [[], [], null, null]);
    assert.ok(posted.some((c) => /no longer pilots Wasp/.test(c.title)), "the runner's line, as when a dive ends");
  });
});

test("without Neon At Home, before its 1.30, or with its API throwing: a live dive works as before", async () => {
  for (const setup of [() => game.modules.delete(HOME), () => game.modules.set(HOME, { id: HOME, active: true, api: {} }), () => fakeHome({ throws: true }), () => game.modules.set(HOME, { id: HOME, active: false, api: { heldNodes: () => [{ actorId: "x", arch: "Item.arch1", floor: "a5" }] } })]) {
    await withWorld(async ({ scene, token, tile }) => {
      setup();
      const warn = console.warn;
      console.warn = () => {};
      try {
        assert.deepEqual(Security.homeHolds(), []);
        const runner = makeActor({ name: "Sable", owners: [testUsers.player.id] });
        tile("cam", { kind: "camera", arch: "Item.arch1", archFloor: "a5" });
        const drone = token("Wasp");
        await Pilot.setLink(drone, { arch: "Item.arch1", archFloor: "a5" });
        runner.flags[HOME] = { dive: { arch: "Item.arch1", name: "Lab", floors: { a5: { controlled: true } }, turn: { used: 0, total: 3 }, round: 1, log: [] } };
        await Security.dived(runner);
        assert.deepEqual([cam(scene).controllers, pilotOf(drone), Pilot.of(drone).route], [[runner.id], runner.id, "dive"]);
        delete runner.flags[HOME].dive;
        await Security.dived(runner);
        assert.deepEqual([cam(scene).controllers, pilotOf(drone)], [[], null], "Jacked Out: let go");
      } finally {
        console.warn = warn;
      }
    });
  }
});
