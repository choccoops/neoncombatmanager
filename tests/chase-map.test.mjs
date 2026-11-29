/** The chase map: a highway scene whose road Tile Scroll runs past the tokens. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
