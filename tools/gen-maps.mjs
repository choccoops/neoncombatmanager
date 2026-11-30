// Write the Neon Combat Manager Maps compendium (packs/_source/maps): ready-made scenes. The
// highway comes twice: with the road running past (a chase) and standing still (ordinary vehicle
// combat); and theater-of-the-mind backdrops with no grid, for what nobody planned. Run with `npm run build:packs` (this, then tools/build-packs.mjs).
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const out = path.join(root, "packs", "_source", "maps");
const MODULE_ID = "cpr-neon-combat-manager";
const id = (s) => createHash("sha256").update(`ncm-map:${s}`).digest("base64").replace(/[^A-Za-z0-9]/g, "").slice(0, 16);

globalThis.foundry ??= { utils: {} };
globalThis.game ??= { i18n: { localize: (k) => k, format: (k) => k }, modules: new Map() };
const { sceneData, SPEEDS } = await import("../scripts/maps/chase-map.js");

const ASSETS = `modules/${MODULE_ID}/assets/maps`;
const MAPS = [
  { key: "highway-chase", name: "Night City Highway (chase: the road runs)", speed: SPEEDS.chase },
  { key: "highway-still", name: "Night City Highway (vehicle combat: standing)", speed: SPEEDS.stopped }
];
/** Theater of the mind: a backdrop and no grid, for a scene nobody planned. [file key, name] */
export const BACKDROPS = [
  ["street", "Back Street"],
  ["bar", "Dive Bar"],
  ["lobby", "Corporate Lobby"],
  ["megabuilding", "Megabuilding Floor"],
  ["combat-zone", "Combat Zone"],
  ["badlands", "Badlands Roadside"],
  ["ripperdoc", "Ripperdoc Clinic"],
  ["warehouse", "Dockside Warehouse"],
  ["market", "Night Market"],
  ["rooftop", "Rooftop"],
  ["nightclub", "Nightclub"],
  ["ncart", "NCART Station"]
];
const TOM = { width: 1920, height: 1080 };

const folder = (key, name, sort) => {
  const _id = id(`folder:${key}`);
  return { _id, _key: `!folders!${_id}`, name, type: "Scene", folder: null, sorting: "m", sort, color: null, description: "", flags: {} };
};
const FOLDERS = { vehicles: folder("vehicles", "Vehicles & Chases", 100), tom: folder("tom", "Theater of the Mind", 200), test: folder("test", "Test Ranges", 300) };

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const f of Object.values(FOLDERS)) await writeFile(path.join(out, `folder_${f._id}.json`), `${JSON.stringify(f, null, 2)}\n`);
let sort = 0;
for (const m of MAPS) {
  const _id = id(m.key);
  const data = sceneData({ name: m.name, speed: m.speed });
  const doc = {
    _id,
    _key: `!scenes!${_id}`,
    ...data,
    thumb: `${ASSETS}/chase-highway-thumb.webp`,
    navigation: false,
    folder: FOLDERS.vehicles._id,
    sort: (sort += 100),
    ownership: { default: 0 },
    tiles: data.tiles.map((t, i) => {
      const tid = id(`${m.key}:tile:${i}`);
      return { _id: tid, _key: `!scenes.tiles!${_id}.${tid}`, ...t };
    }),
    flags: { [MODULE_ID]: { ...data.flags[MODULE_ID], map: m.key } }
  };
  await writeFile(path.join(out, `${m.key}_${_id}.json`), `${JSON.stringify(doc, null, 2)}\n`);
}
// A long straight stretch of Badlands road in daylight, for trying scopes and how far tokens see:
// one picture three times end to end, drawn at twice its size, with the range marked up the side.
export const RANGE = { key: "badlands-range", name: "Badlands Long Range (test range)", grid: 64, metres: 2, tile: { width: 2304, height: 8192 }, tiles: 3, line: 10, marks: [0, 25, 50, 100, 150, 200, 300, 400, 500, 600, 700] };
{
  const r = RANGE;
  const _id = id(r.key);
  const width = r.tile.width;
  const height = r.tile.height * r.tiles;
  const px = (m) => (m / r.metres) * r.grid;
  const tiles = Array.from({ length: r.tiles }, (_, i) => {
    const tid = id(`${r.key}:tile:${i}`);
    return { _id: tid, _key: `!scenes.tiles!${_id}.${tid}`, texture: { src: `${ASSETS}/badlands-range.webp` }, x: 0, y: i * r.tile.height, width: r.tile.width, height: r.tile.height, sort: 0, locked: true, flags: {} };
  });
  // The firing line is 10 m up from the bottom edge; each mark is that far beyond it.
  const drawings = r.marks.flatMap((m) => {
    const y = Math.round(height - px(r.line + m));
    const lid = id(`${r.key}:line:${m}`);
    const tid = id(`${r.key}:text:${m}`);
    const base = { fillType: 1, fillColor: m ? "#05d9e8" : "#f3e600", strokeWidth: 0, locked: true };
    return [
      { _id: lid, _key: `!scenes.drawings!${_id}.${lid}`, ...base, x: 0, y: y - 3, shape: { type: "r", width, height: 6 }, fillAlpha: m ? 0.35 : 0.8 },
      { _id: tid, _key: `!scenes.drawings!${_id}.${tid}`, ...base, x: 16, y: y - 84, shape: { type: "r", width: 420, height: 76 }, fillColor: "#07070b", fillAlpha: 0.6,
        text: m ? `${m} m` : "FIRING LINE", fontSize: 48, textColor: m ? "#05d9e8" : "#f3e600", textAlpha: 1 }
    ];
  });
  const doc = {
    _id,
    _key: `!scenes!${_id}`,
    name: r.name,
    width,
    height,
    padding: 0,
    backgroundColor: "#c9a36b",
    grid: { type: 1, size: r.grid, distance: r.metres, units: "m" },
    // Token vision on and daylight everywhere: what a token sees is down to its own sight and its scope.
    tokenVision: true,
    fog: { exploration: false },
    environment: { globalLight: { enabled: true }, darknessLevel: 0 },
    initial: { x: width / 2, y: height - width / 2, scale: 0.4 },
    thumb: `${ASSETS}/badlands-range-thumb.webp`,
    navigation: false,
    folder: FOLDERS.test._id,
    sort: (sort += 100),
    ownership: { default: 0 },
    tiles,
    drawings,
    flags: { [MODULE_ID]: { map: r.key, range: { line: r.line, marks: r.marks } } }
  };
  await writeFile(path.join(out, `${r.key}_${_id}.json`), `${JSON.stringify(doc, null, 2)}\n`);
}
for (const [key, name] of BACKDROPS) {
  const _id = id(`tom:${key}`);
  const doc = {
    _id,
    _key: `!scenes!${_id}`,
    name,
    width: TOM.width,
    height: TOM.height,
    padding: 0,
    backgroundColor: "#07070b",
    background: { src: `${ASSETS}/tom/${key}.webp` },
    // No grid: nobody counts squares in a scene that's only a backdrop.
    grid: { type: 0, size: 100, distance: 2, units: "m" },
    tokenVision: false,
    fog: { exploration: false },
    environment: { globalLight: { enabled: true }, darknessLevel: 0 },
    initial: { x: TOM.width / 2, y: TOM.height / 2, scale: 0.6 },
    thumb: `${ASSETS}/tom/${key}-thumb.webp`,
    navigation: false,
    folder: FOLDERS.tom._id,
    sort: (sort += 100),
    ownership: { default: 0 },
    flags: { [MODULE_ID]: { map: `tom-${key}`, backdrop: true } }
  };
  await writeFile(path.join(out, `tom-${key}_${_id}.json`), `${JSON.stringify(doc, null, 2)}\n`);
}
console.log(`wrote ${MAPS.length + BACKDROPS.length + 1} maps`);
