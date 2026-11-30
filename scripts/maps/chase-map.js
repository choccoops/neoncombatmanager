import { MODULE_ID, LANG } from "../constants.js";
import { L } from "../util.js";
import { Compat } from "../compat.js";

/**
 * The chase map: a stretch of Night City highway that never ends. The road runs up the map, the
 * way vehicle tokens are drawn (nose up). One tile, as big as the scene, whose picture tiles top to
 * bottom; theripper93's Tile Scroll (its flags on the tile) slides the picture down under the
 * tokens, so the vehicles hold their places while the road runs past. Without
 * Tile Scroll it's the same map, standing still.
 *
 * Everything that reads plain data is pure (the tests import it).
 */
export const TILE_SCROLL = "tile-scroll";
export const CHASE_MAP = {
  img: `modules/${MODULE_ID}/assets/maps/chase-highway.webp`,
  /** The picture, in pixels: two mirrored halves, so its top and bottom edges meet. */
  width: 1152,
  height: 4096,
  /** Pixels a square; a square is 2 m/yds, so the road is about 30 m across and the map 128 m long. */
  grid: 64
};

/**
 * How fast the road runs past, as Tile Scroll's speed: the map's length goes by every (10 / n)
 * seconds. Kept slow: a road that streams past is hard to look at for a whole chase.
 */
export const SPEEDS = { stopped: 0, cruising: 0.3, chase: 0.6, flatOut: 1.2 };
/** Tile Scroll's direction that slides the picture down the map (the vehicles drive up it). */
export const ROAD_RUNS = 270;

/** Tile Scroll's flags for a road running past at a speed: the vehicles drive up the map. */
export function scrollFlags(speed = SPEEDS.chase) {
  const n = Math.max(0, Number(speed) || 0);
  return { enableScroll: n > 0, scrollSpeed: n, scrollDirection: ROAD_RUNS, repeatx: 1, repeaty: 1, enableRotate: false };
}

/**
 * The Scene to create.
 * @param {object} [o] - { name, speed, map: CHASE_MAP-like }
 */
export function sceneData({ name = "Chase: Night City Highway", speed = SPEEDS.chase, map = CHASE_MAP } = {}) {
  return {
    name,
    width: map.width,
    height: map.height,
    padding: 0,
    backgroundColor: "#07070b",
    grid: { type: 1, size: map.grid, distance: 2, units: "m" },
    tokenVision: false,
    fog: { exploration: false },
    environment: { globalLight: { enabled: true }, darknessLevel: 0 },
    initial: { x: map.width / 2, y: map.height - map.width / 2, scale: 0.6 },
    tiles: [{
      texture: { src: map.img },
      x: 0, y: 0, width: map.width, height: map.height,
      sort: 0, locked: true,
      flags: { [TILE_SCROLL]: scrollFlags(speed), [MODULE_ID]: { chaseRoad: true } }
    }],
    flags: { [MODULE_ID]: { chaseMap: true } }
  };
}

/** The road tiles on a scene (as plain data or documents). */
export const roadTiles = (scene) => [...(scene?.tiles ?? [])].filter((t) => !!t.flags?.[MODULE_ID]?.chaseRoad);

export const ChaseMap = {
  /** Is Tile Scroll there to run the road? */
  get scrolls() {
    return !!game.modules.get(TILE_SCROLL)?.active;
  },

  /** GM: make the highway scene (and say so when the road will stand still). */
  async create(options = {}) {
    if (!game.user?.isGM) return null;
    const scene = await Scene.create(sceneData(options));
    if (!this.scrolls) ui.notifications?.warn(L(`${LANG}.ChaseMap.NoScroll`));
    else ui.notifications?.info(L(`${LANG}.ChaseMap.Made`, { name: scene?.name ?? "" }));
    return scene;
  },

  /** GM: ask how fast the road should run, and set it. */
  async pickSpeed(scene = canvas?.scene) {
    if (!game.user?.isGM) return 0;
    if (!roadTiles(scene).length) {
      ui.notifications?.warn(L(`${LANG}.ChaseMap.NotChase`));
      return 0;
    }
    const pick = await Compat.DialogV2.wait({
      window: { title: L(`${LANG}.ChaseMap.Speed.Title`) },
      content: `<p>${L(`${LANG}.ChaseMap.Speed.Hint`)}</p>`,
      buttons: Object.keys(SPEEDS).map((k) => ({ action: k, label: L(`${LANG}.ChaseMap.Speed.${k}`) })),
      rejectClose: false
    });
    return pick && pick in SPEEDS ? this.speed(SPEEDS[pick], scene) : 0;
  },

  /**
   * GM: how fast the road runs past on a chase scene: a number, or "stopped", "cruising", "chase", "flatOut".
   * @returns {Promise<number>} how many tiles changed
   */
  async speed(speed = SPEEDS.chase, scene = canvas?.scene) {
    if (!game.user?.isGM || !scene) return 0;
    const n = typeof speed === "string" ? SPEEDS[speed] ?? SPEEDS.chase : speed;
    const updates = roadTiles(scene).map((t) => ({ _id: t.id ?? t._id, [`flags.${TILE_SCROLL}`]: scrollFlags(n) }));
    if (updates.length) await scene.updateEmbeddedDocuments("Tile", updates);
    return updates.length;
  }
};
