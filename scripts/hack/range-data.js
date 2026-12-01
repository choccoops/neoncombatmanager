/**
 * How far a quickhack reaches, pure (tests import it). Core Rules ch.10, "Range by Connection": to
 * a Neuroport or vehicle a hand-held deck reaches 6m (8m with a Range Upgrade), a deck in a
 * Cybersuite 50m, a direct connection is a 2m tether; each Orbital Air Sigbooster adds 10m (Item
 * Compendium). Line of sight to the target is required. "You stay connected until ejected, out of
 * range, you leave, or they die."
 *
 * Neon At Home works the same numbers out for its deck screen (rigRange in its data/netrun.js);
 * its answer is used when that module is on, this mirror of it when it isn't.
 */

/** The world setting's values: refuse, warn and go ahead, or leave it to the table. */
export const RANGE_MODES = ["enforce", "warn", "off"];

/** Metres to a Neuroport or vehicle, by how the deck connects. */
export const PORT_RANGE = { suite: 50, hand: 6, upgraded: 8, sigbooster: 10, tether: 2 };

/**
 * A deck's reach to a Neuroport or vehicle, in metres.
 * @param {"suite"|"hand"|"arm"} link - in a Cybersuite, else hand-held (a deck in a cyberarm reaches as a hand-held one)
 * @param {object} o - rangeUpgrade: one is slotted; sigboosters: how many are
 */
export function portRange(link, { rangeUpgrade = false, sigboosters = 0 } = {}) {
  const base = link === "suite" ? PORT_RANGE.suite : rangeUpgrade ? PORT_RANGE.upgraded : PORT_RANGE.hand;
  return base + PORT_RANGE.sigbooster * Math.max(0, Math.floor(Number(sigboosters) || 0));
}

/** The same, from the names of the deck's Hardware. */
export function portRangeOf(link, hardware = []) {
  return portRange(link, { rangeUpgrade: hardware.some((n) => /range upgrade/i.test(n ?? "")), sigboosters: hardware.filter((n) => /sigbooster/i.test(n ?? "")).length });
}

/**
 * The point of a token's box nearest another point, for measuring between the edges of large
 * tokens: the box is drawn in by half a square, so a token one square across is its centre.
 * @param {{ x, y, w, h }} box - the token's, in pixels
 * @param {{ x, y }} to
 * @param {number} inset - half a grid square, in pixels
 */
export function nearPoint(box, to, inset = 0) {
  const ix = Math.min(inset, box.w / 2);
  const iy = Math.min(inset, box.h / 2);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return { x: clamp(to.x, box.x + ix, box.x + box.w - ix), y: clamp(to.y, box.y + iy, box.y + box.h - iy) };
}

/**
 * The distance between two tokens' nearest edges, from the distance between their centres as the
 * module measures it (heights and floors counted) and the two distances across the map.
 * @param {number} measured - centre to centre, everything counted
 * @param {number} centre - centre to centre across the map
 * @param {number} edge - nearest squares across the map
 */
export function edgeDistance(measured, centre, edge) {
  const d = Math.max(0, Number(measured) || 0);
  const c = Math.max(0, Number(centre) || 0);
  const e = Math.max(0, Math.min(c, Number(edge) || 0));
  // A chase's range band or a linked area's distance stands as it is: it isn't the map's.
  if (d < c - 1e-6) return d;
  return Math.sqrt(Math.max(0, d * d - c * c) + e * e);
}

/**
 * Can the deck reach: { ok, why: "range"|"sight"|null, over (metres past its range) }.
 * @param {object} o - distance, range: metres; sight: nothing stands between; same: on the one
 *   vehicle (the runner aboard the target, or aboard with them)
 */
export function reachVerdict({ distance = 0, range = 0, sight = true, same = false } = {}) {
  if (same) return { ok: true, why: null, over: 0 };
  const over = Math.round((Number(distance) - Number(range)) * 10) / 10;
  if (over > 0) return { ok: false, why: "range", over };
  if (!sight) return { ok: false, why: "sight", over: 0 };
  return { ok: true, why: null, over: 0 };
}

/**
 * What ends a link, by the book's list: the target died ("dead"), the cord of a direct connection
 * came out ("cord": the runner jacked in aboard the vehicle and is no longer aboard it), or they're
 * out of range ("range"). Losing sight ends nothing (null): it only stops the next step.
 * @param {object} o - dead; direct: the link was made plugged in; plugged: the runner still is; reach: reachVerdict's answer
 */
export function linkEnds({ dead = false, direct = false, plugged = false, reach = null } = {}) {
  if (dead) return "dead";
  if (direct && !plugged) return "cord";
  return reach && !reach.ok && reach.why === "range" ? "range" : null;
}

/** Metres for a card or the HUD: whole, or to one decimal. */
export const metres = (n) => String(Math.round((Number(n) || 0) * 10) / 10);
