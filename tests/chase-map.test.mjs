/** The chase map: a highway scene whose road Tile Scroll runs past the tokens. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { registerSettings, root, asGM, notes } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
await registerSettings();
const { ChaseMap, CHASE_MAP, SPEEDS, TILE_SCROLL, sceneData, scrollFlags, roadTiles } = await import("../scripts/maps/chase-map.js");

test("the scene: one locked tile as big as the map, 2 m squares, everyone sees the road", () => {
  const s = sceneData();
  assert.deepEqual([s.width, s.height, s.padding], [CHASE_MAP.width, CHASE_MAP.height, 0]);
  assert.deepEqual(s.grid, { type: 1, size: 64, distance: 2, units: "m" });
  assert.equal(s.width % s.grid.size, 0);
  assert.equal(s.height % s.grid.size, 0);
  assert.equal(s.tokenVision, false);
  const [tile] = s.tiles;
  assert.deepEqual([tile.x, tile.y, tile.width, tile.height, tile.locked], [0, 0, s.width, s.height, true]);
  assert.ok(existsSync(path.join(root, tile.texture.src.replace(`modules/${M}/`, ""))), "the picture ships with the module");
  assert.equal(roadTiles(s).length, 1);
});

test("the picture is the size the scene says, and its left and right edges meet", () => {
  // A WebP's size, from its VP8 header (lossy: 14 bits each at byte 26).
  const b = readFileSync(path.join(root, "assets/maps/chase-highway.webp"));
  assert.equal(b.toString("ascii", 12, 16), "VP8 ");
  assert.deepEqual([b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff], [CHASE_MAP.width, CHASE_MAP.height]);
});

test("Tile Scroll's flags: the road runs past toward the left, so the vehicles drive right", () => {
  assert.deepEqual(scrollFlags(SPEEDS.chase), { enableScroll: true, scrollSpeed: 5, scrollDirection: 0, repeatx: 1, repeaty: 1, enableRotate: false });
  assert.equal(scrollFlags(0).enableScroll, false, "stopped");
  assert.equal(scrollFlags(-3).scrollSpeed, 0);
  assert.equal(sceneData({ speed: SPEEDS.cruising }).tiles[0].flags[TILE_SCROLL].scrollSpeed, 2);
});

test("the GM makes the scene and changes the road's speed; a player can't", async () => {
  const made = [];
  globalThis.Scene = { create: async (d) => (made.push(d), { name: d.name }) };
  asGM(true);
  await ChaseMap.create({ name: "Run" });
  assert.equal(made[0].name, "Run");
  assert.ok(notes.some(([kind, text]) => kind === "warn" && /NoScroll|Tile Scroll/.test(String(text))), "said the road will stand still without Tile Scroll");
  const updates = [];
  const scene = { tiles: [{ id: "t1", flags: { [M]: { chaseRoad: true } } }, { id: "t2", flags: {} }], updateEmbeddedDocuments: async (t, u) => updates.push(...u) };
  assert.equal(await ChaseMap.speed("flatOut", scene), 1);
  assert.deepEqual(updates, [{ _id: "t1", [`flags.${TILE_SCROLL}`]: scrollFlags(SPEEDS.flatOut) }]);
  asGM(false);
  const before = made.length;
  assert.equal(await ChaseMap.create(), null);
  assert.equal(made.length, before);
});

test("the Maps compendium: the highway twice, running for a chase and standing for vehicle combat", () => {
  const manifest = JSON.parse(readFileSync(path.join(root, "module.json"), "utf8"));
  assert.ok(manifest.packs.some((p) => p.name === "maps" && p.type === "Scene" && p.path === "packs/maps"));
  assert.ok(manifest.packFolders[0].packs.includes("maps"));
  const dir = path.join(root, "packs/_source/maps");
  const all = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")));
  const docs = all.filter((d) => d.flags?.[M]?.chaseMap);
  assert.deepEqual(docs.map((d) => d.flags[M].map).sort(), ["highway-chase", "highway-still"]);
  for (const d of docs) {
    assert.equal(d._key, `!scenes!${d._id}`);
    assert.deepEqual([d.width, d.height, d.grid.size, d.grid.distance], [CHASE_MAP.width, CHASE_MAP.height, 64, 2]);
    assert.ok(existsSync(path.join(root, d.thumb.replace(`modules/${M}/`, ""))), "a thumbnail");
    const [tile] = d.tiles;
    assert.equal(tile._key, `!scenes.tiles!${d._id}.${tile._id}`);
    assert.ok(existsSync(path.join(root, tile.texture.src.replace(`modules/${M}/`, ""))));
    assert.equal(roadTiles(d).length, 1, "the road speed macro works on it");
  }
  const by = Object.fromEntries(docs.map((d) => [d.flags[M].map, d.tiles[0].flags[TILE_SCROLL]]));
  assert.deepEqual([by["highway-chase"].enableScroll, by["highway-chase"].scrollSpeed], [true, SPEEDS.chase]);
  assert.equal(by["highway-still"].enableScroll, false);
});

test("theater of the mind: twelve backdrops with no grid, in a folder of their own", () => {
  const dir = path.join(root, "packs/_source/maps");
  const all = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")));
  const folders = all.filter((d) => d._key.startsWith("!folders!"));
  assert.deepEqual(folders.map((f) => [f.name, f.type]).sort(), [["Theater of the Mind", "Scene"], ["Vehicles & Chases", "Scene"]]);
  const tom = folders.find((f) => f.name === "Theater of the Mind");
  const scenes = all.filter((d) => d.flags?.[M]?.backdrop);
  assert.deepEqual(scenes.map((d) => d.name).sort(), ["Back Street", "Badlands Roadside", "Combat Zone", "Corporate Lobby", "Dive Bar", "Dockside Warehouse", "Megabuilding Floor", "NCART Station", "Night Market", "Nightclub", "Ripperdoc Clinic", "Rooftop"]);
  for (const d of scenes) {
    assert.equal(d._key, `!scenes!${d._id}`);
    assert.equal(d.folder, tom._id);
    assert.equal(d.grid.type, 0, `${d.name}: no grid`);
    assert.deepEqual([d.width, d.height, d.padding, d.tokenVision], [1920, 1080, 0, false]);
    const b = readFileSync(path.join(root, d.background.src.replace(`modules/${M}/`, "")));
    assert.deepEqual([b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff], [1920, 1080], `${d.name}: the picture fills the scene`);
    assert.ok(existsSync(path.join(root, d.thumb.replace(`modules/${M}/`, ""))), `${d.name}: a thumbnail`);
  }
  assert.equal(new Set(all.map((d) => d._id)).size, all.length);
  for (const d of all.filter((x) => x.flags?.[M]?.chaseMap)) assert.equal(d.folder, folders.find((f) => f.name === "Vehicles & Chases")._id);
});

test("the Action HUD offers a gun that comes apart its Assemble or Break down, through Neon Hub", async () => {
  const { makeActor } = await import("./helpers/foundry.mjs");
  const { catalog } = await import("../scripts/hud/catalog.js");
  const { Run } = await import("../scripts/hud/run.js");
  const toggled = [];
  const hub = { api: { items: { modular: {
    state: (w) => (w.flags?.["cpr-neon-hub"]?.modular ? { apart: w.flags["cpr-neon-hub"].modular.apart, label: w.flags["cpr-neon-hub"].modular.apart ? "Put it together" : "Break it down", icon: "fa-solid fa-suitcase" } : null),
    toggle: async (w) => (toggled.push(w.name), { ok: true })
  } } } };
  const had = game.modules.get("cpr-neon-hub");
  game.modules.set("cpr-neon-hub", hub);
  asGM(true);
  const actor = makeActor({ name: "Lattice" }, [
    { _id: "st1", name: "Militech Stalker", type: "weapon", flags: { "cpr-neon-hub": { modular: { apart: true } } }, system: { equipped: "carried", isRanged: true } },
    { _id: "st2", name: "Militech Stalker (Excellent Quality)", type: "weapon", flags: { "cpr-neon-hub": { modular: { apart: false } } }, system: { equipped: "equipped", isRanged: true, magazine: { value: 5, max: 5 } } },
    { _id: "p1", name: "Pistol", type: "weapon", system: { equipped: "equipped", isRanged: true } }
  ]);
  const weapons = catalog(actor).weapons;
  const apart = weapons.find((e) => e.run === "modular:st1");
  assert.deepEqual([apart.label, apart.sub, apart.alert], ["Militech Stalker", "In pieces: put it together", true]);
  const held = weapons.find((e) => e.label === "Militech Stalker (Excellent Quality)");
  assert.ok(held.buttons.some((b) => b.key === "modular:st2" && b.label === "Break it down"));
  assert.ok(!weapons.find((e) => e.label === "Pistol").buttons.some((b) => b.key.startsWith("modular:")));
  await Run.action(actor, "modular:st1");
  assert.deepEqual(toggled, ["Militech Stalker"]);
  // Without Neon Hub there's nothing to offer.
  game.modules.delete("cpr-neon-hub");
  assert.ok(!catalog(actor).weapons.some((e) => String(e.run ?? "").startsWith("modular:")));
  if (had) game.modules.set("cpr-neon-hub", had);
  asGM(false);
});
