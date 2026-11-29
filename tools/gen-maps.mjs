// Write the Neon Combat Manager Maps compendium (packs/_source/maps): ready-made scenes. The
// highway comes twice: with the road running past (a chase) and standing still (ordinary vehicle
// combat). Run with `npm run build:packs` (this, then tools/build-packs.mjs).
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

const MAPS = [
  { key: "highway-chase", name: "Night City Highway (chase: the road runs)", speed: SPEEDS.chase },
  { key: "highway-still", name: "Night City Highway (vehicle combat: standing)", speed: SPEEDS.stopped }
];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
let sort = 0;
for (const m of MAPS) {
  const _id = id(m.key);
  const data = sceneData({ name: m.name, speed: m.speed });
  const doc = {
    _id,
    _key: `!scenes!${_id}`,
    ...data,
    thumb: `modules/${MODULE_ID}/assets/maps/chase-highway-thumb.webp`,
    navigation: false,
    folder: null,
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
console.log(`wrote ${MAPS.length} maps`);
