/**
 * Hot Pursuit: chases (2070 Core Rules ch.11), pure (tests import it). The chase is played on the
 * scene: the vehicles' tokens stand a band of map squares apart for every chase square between them.
 *
 * A chase is a line of squares. A vehicle's square is a whole number; a higher one is further
 * forward (toward the front of the chase). The gap between two vehicles, in squares, is the range
 * band for anything between them.
 *
 * A chase is { id, round, vehicles: { <token id>: vehicle }, obstacle, ended }, and a vehicle is
 * { square, out, pos, pit, close, wild, nos, help }:
 *   out   - why it's no longer in the chase ("lost", "crash", "stopped"), or null
 *   pos   - this Round's Positioning: { intent: "up"|"keep"|"slow", total } or null
 *   pit   - PIT Maneuvered this Round: it positions one speed category lower
 *   close - Pulled in Close this Round
 *   wild  - its driver Lost Control this Round: no Maneuvers, and it doesn't position
 *   nos   - it fired its NOS this Round (a Combat Plow rams harder)
 *   help  - a passenger's Complementary +1 waiting: { position, maneuver }
 */

/** Range bands by gap in squares (index 0: 1 square apart), in m/yds. */
export const BANDS = [[0, 6], [7, 12], [13, 25], [26, 50], [51, 100], [101, 200], [201, 400], [401, 800]];

/** More squares apart than this and they've lost each other. */
export const MAX_GAP = BANDS.length;

/** Combat speeds a vehicle positions at, fastest first, and the DV to move up a square. */
export const SPEEDS = [60, 40, 20, 15, 10, 8];
export const POSITION_DV = { 60: 13, 40: 15, 20: 17, 15: 21, 10: 24, 8: 29 };

/**
 * Chase Maneuvers: the DV, whether it needs a target 1 square away (or in the same square), and
 * what it needs on the vehicle.
 */
export const MANEUVERS = {
  close: { dv: 13 },
  nos: { dv: 13, needs: "nos" },
  pit: { dv: 15, adjacent: true },
  ahead: { dv: 17, adjacent: true },
  ram: { dv: 17, adjacent: true }
};

/** What an obstacle asks of every driver: an ordinary Maneuver, or a hard one. */
export const OBSTACLE_DVS = [13, 17];

/** Ramming: what both sides take, and what a Combat Plow adds when the NOS fired this Round. */
export const RAM_DAMAGE = "6d6";
export const PLOW_NOS = "2d6";

/** Miss an obstacle's DV by this much and it isn't a square lost: the driver Loses Control. */
export const OBSTACLE_SPIN = 5;

/** A Move Action covers MOVE x this, in m/yds: how far a leap reaches. */
export const LEAP_PER_MOVE = 2;

/** NOS tanks refill themselves a day (in seconds) after the first was fired. */
export const NOS_REFILL = 86400;

/** REF + control Skill under this and keeping it on the road is all the driver can do: no Action. */
export const HANDS_FULL = 9;

/** The Skill that drives it, by what it is; a bicycle is ridden with Athletics. */
export const CONTROL_SKILLS = { land: "Drive Land Vehicle", air: "Pilot Air Vehicle", sea: "Pilot Sea Vehicle", bike: "Athletics" };

/** The quickhack conditions that bite in a chase (scripts/conditions/data.js). */
export const HACKS = ["vhEmergencyBrake", "vhJammedIgnition", "vhSteeringLock", "vhThrottleSurge", "vhEngineKill", "vhEngineFire", "vhHydraulicLeak", "vhKillHeadlights", "vhSystemOverride"];

/**
 * What a vehicle is, said outright or read off its seats' Skills (names, or text): "bike" (Athletics
 * and no Drive Skill), "air", "sea", else "land".
 */
export function kindOf(seats = [], said = null) {
  if (["air", "sea", "bike"].includes(said)) return said;
  const text = said === "land" ? "" : [...(seats ?? [])].map((p) => String(p?.skills ?? "")).join(" ").toLowerCase();
  if (/pilot air|air vehicle/.test(text)) return "air";
  if (/pilot sea|sea vehicle/.test(text)) return "sea";
  if (/athletics/.test(text) && !/drive land/.test(text)) return "bike";
  return "land";
}

/** Squares between two vehicles. */
export const gap = (a, b) => Math.abs((Number(a?.square ?? a) || 0) - (Number(b?.square ?? b) || 0));

/** Close enough for a PIT, to Pull Ahead or to ram: 1 square apart, or sharing one. */
export const adjacent = (a, b) => gap(a, b) <= 1;

/**
 * The range band for a gap: { squares, min, max }, or null past 8 squares. Sharing a square is
 * the nearest band.
 */
export function band(squares) {
  const n = Math.max(1, Math.round(Number(squares) || 0));
  const b = BANDS[n - 1];
  return b ? { squares: n, min: b[0], max: b[1] } : null;
}

/** The speed category a MOVE positions at (its index in SPEEDS): the fastest it reaches. Under 8 it's the last. */
export function category(move) {
  const m = Number(move) || 0;
  const i = SPEEDS.findIndex((s) => m >= s);
  return i < 0 ? SPEEDS.length - 1 : i;
}

/**
 * How a vehicle positions this Round: { speed, dv, crash }. Below half its SDP it positions one
 * category lower, and a PIT takes it down one more; pushed below the last, it spins out and
 * crashes (speed and dv are null).
 */
export function positioning({ move = 0, damaged = false, pit = false } = {}) {
  const i = category(move) + (damaged ? 1 : 0) + (pit ? 1 : 0);
  if (i >= SPEEDS.length) return { speed: null, dv: null, crash: true };
  return { speed: SPEEDS[i], dv: POSITION_DV[SPEEDS[i]], crash: false };
}

/** Below half its SDP? */
export const isDamaged = (hp, max) => Number(max) > 0 && Number(hp) < Number(max) / 2;

/**
 * What the quickhacks on a vehicle leave its driver:
 * { up, keep, slow (what Positioning may choose), drift (squares it moves by itself at the end of
 *   the Round), forced (nothing to choose: it only drifts), noManeuver, mod (to driving Checks) }.
 * - Emergency Brake: a hard stop; it drops back 1 and doesn't position.
 * - Engine Kill: it coasts, back 1 a Round.
 * - Jammed Ignition: it can't move forward.
 * - Throttle Surge: it must try to move forward, and can't keep pace or slow.
 * - Steering Lock: any Maneuver fails.
 * - Engine Fire: -2 to driving. Hydraulic Leak: -2 for what flies or floats.
 * - Kill Headlights: -2 to driving where the light is low (`lowLight`).
 */
export function limits(conditions = [], { kind = "land", lowLight = false } = {}) {
  const has = (id) => [...conditions].includes(id);
  const stopped = has("vhEmergencyBrake") || has("vhEngineKill");
  const stalled = stopped || has("vhJammedIgnition");
  const surge = has("vhThrottleSurge") && !stalled;
  return {
    up: !stalled,
    keep: !stopped && !surge,
    slow: !stopped && !surge,
    drift: stopped ? -1 : 0,
    forced: stopped,
    noManeuver: has("vhSteeringLock"),
    mod: (has("vhEngineFire") ? -2 : 0) + (has("vhHydraulicLeak") && (kind === "air" || kind === "sea") ? -2 : 0) + (has("vhKillHeadlights") && lowLight ? -2 : 0)
  };
}

/** May a Positioning choice be made under those limits? */
export const allowed = (intent, lim) => ["up", "keep", "slow"].includes(intent) && !lim.forced && !!lim[intent];

/** Vehicles still in the chase, as [id, vehicle]. */
export const active = (chase) => Object.entries(chase?.vehicles ?? {}).filter(([, v]) => v && !v.out);

/**
 * Who the Round is still waiting on: ids of vehicles in the chase with someone at the wheel that
 * have a choice to make and haven't.
 * @param {object} info - { <id>: { driver: boolean, limits } }
 */
export function waiting(chase, info = {}) {
  return active(chase).filter(([id, v]) => !v.pos && !v.wild && info[id]?.driver && !(info[id]?.limits ?? limits()).forced).map(([id]) => id);
}

/**
 * Can a Maneuver be tried? null when it can, else why not: "unknown", "wild" (the driver has Lost
 * Control this Round), "stalled" (NOS with no engine), "needs", "empty" (every NOS tank is spent),
 * "target", "far".
 * @param {object} ctx - { limits, me, target (vehicles), nos (the upgrade is fitted: true, false,
 *   or null when it can't be told), tanks (NOS tanks left, or null when they aren't counted) }
 */
export function maneuverBlock(key, { limits: lim = limits(), me = null, target = null, nos = null, tanks = null } = {}) {
  const m = MANEUVERS[key];
  if (!m) return "unknown";
  if (me?.wild) return "wild";
  if (m.needs === "nos" && nos === false) return "needs";
  if (key === "nos" && tanks !== null && tanks <= 0) return "empty";
  if (key === "nos" && !lim.up) return "stalled";
  if (m.adjacent) {
    if (!target || target === me || target.out) return "target";
    if (!adjacent(me, target)) return "far";
  }
  return null;
}

/**
 * A Maneuver that beat its DV, applied: the chase after it.
 * - close: at the near edge of its range band until the end of the Round.
 * - nos: forward 1 square at once.
 * - pit: the target positions one speed category lower this Round.
 * - ahead: 1 square ahead of the target.
 * - ram: nothing moves (both take damage; the caller rolls it).
 */
export function applyManeuver(chase, key, id, targetId = null) {
  const next = structuredClone(chase);
  const me = next.vehicles?.[id];
  const target = targetId ? next.vehicles?.[targetId] : null;
  if (!me) return next;
  if (key === "close") me.close = true;
  if (key === "nos") {
    me.square += 1;
    me.nos = true;
  }
  if (key === "pit" && target) target.pit = true;
  if (key === "ahead" && target) me.square = target.square + 1;
  return next;
}

/**
 * What a Maneuver that didn't beat its DV costs: "back" (1 square) or "control" (the driver Loses
 * Control). An obstacle is the GM's call by how badly it was missed: by OBSTACLE_SPIN or more, or
 * with no roll at all (a Steering Lock), it's control. Any other Maneuver is control.
 */
export function failure(key, { total = null, dv = 0 } = {}) {
  if (key !== "obstacle") return "control";
  if (total === null || total === undefined) return "control";
  return Number(dv) - Number(total) >= OBSTACLE_SPIN ? "control" : "back";
}

/**
 * A driver Loses Control: the vehicle is the GM's to move for the rest of the Round. Its
 * Positioning is void (a roll already made too) and it takes no more Maneuvers.
 */
export function loseControl(chase, id) {
  const next = structuredClone(chase);
  const v = next.vehicles?.[id];
  if (v) {
    v.wild = true;
    v.pos = null;
    v.close = false;
  }
  return next;
}

/**
 * A leap from one vehicle to another (a Move Action): measured from the far end of the range band
 * between them, or the near end when the leaper's driver has Pulled in Close, and it has to be
 * within what the leaper's MOVE covers. { distance, reach, ok }; distance is null out of range.
 */
export function leap({ squares = 0, close = false, move = 0 } = {}) {
  const b = band(squares);
  const reach = Math.max(0, Number(move) || 0) * LEAP_PER_MOVE;
  if (!b) return { distance: null, reach, ok: false };
  const distance = close ? b.min : b.max;
  return { distance, reach, ok: distance <= reach };
}

/**
 * NOS tanks on a vehicle: one for every NOS it lists, as many as the item's amount says.
 * @param {object[]} items - [{ name, amount }]
 */
export function nosTanks(items = []) {
  return [...items].filter((i) => /\bnos\b|nitro/i.test(String(i?.name ?? ""))).reduce((n, i) => n + Math.max(1, Math.trunc(Number(i.amount) || 1)), 0);
}

/**
 * Tanks still full: each fires once a day, and they refill themselves a day after the first went.
 * @param {number} tanks
 * @param {object} spent - { used, at (world time the first was fired) }
 * @param {number} now - world time, in seconds
 */
export function nosLeft(tanks, spent = null, now = 0) {
  const used = Math.max(0, Number(spent?.used) || 0);
  const stale = spent?.at !== null && spent?.at !== undefined && Number(now) - Number(spent.at) >= NOS_REFILL;
  return Math.max(0, (Number(tanks) || 0) - (stale ? 0 : used));
}

/** Does a vehicle carry a Crash Control System (its upgrades' names, or one text of them)? Nobody aboard it suffers Whiplash. */
export const crashControl = (names = []) => /\bcrash control system\b/i.test([names].flat().join("; "));

/** What a ram does to the other side: 6d6, and a Combat Plow's 2d6 more when the NOS fired this Round. */
export const ramDamage = ({ plow = false, nos = false } = {}) => (plow && nos ? `${RAM_DAMAGE}+${PLOW_NOS}` : RAM_DAMAGE);

/** Move a vehicle by hand (the GM, or a Maneuver that failed: back 1 square). */
export function shift(chase, id, by) {
  const next = structuredClone(chase);
  if (next.vehicles?.[id]) next.vehicles[id].square += Math.trunc(Number(by) || 0);
  return next;
}

/**
 * Vehicles that have lost everyone: more than 8 squares from every other vehicle still in the
 * chase. Ids, the furthest out first.
 */
export function lost(chase) {
  const list = active(chase);
  if (list.length < 2) return [];
  return list.filter(([id, v]) => list.every(([o, w]) => o === id || gap(v, w) > MAX_GAP)).map(([id]) => id);
}

/**
 * The end of a Round: every vehicle positions at once.
 * @param {object} chase
 * @param {object} info - { <id>: { move, damaged, limits, driver: boolean } } as the vehicles stand now
 * @returns {{ chase: object, moves: object[], ended: boolean }} moves: one per vehicle that was in
 *   the chase: { id, from, to, intent, total, dv, speed, why }, why being "up", "failed", "keep",
 *   "slow", "drift", "wild" (out of control: it doesn't position), "noDriver" (no one at the wheel
 *   and nothing chosen before they left it: it stays put), "crash" or "lost".
 */
export function resolveRound(chase, info = {}) {
  const next = structuredClone(chase);
  const moves = [];
  for (const [id, v] of active(next)) {
    const i = info[id] ?? {};
    const lim = i.limits ?? limits();
    const p = positioning({ move: i.move, damaged: i.damaged, pit: v.pit });
    const from = v.square;
    const move = { id, from, to: from, intent: v.pos?.intent ?? null, total: null, dv: p.dv, speed: p.speed, why: "keep" };
    if (p.crash) {
      v.out = "crash";
      move.why = "crash";
    } else if (lim.drift) {
      v.square += lim.drift;
      move.why = "drift";
    } else if (v.wild) {
      move.why = "wild";
    } else if (i.driver === false && !v.pos) {
      move.why = "noDriver";
    } else if (v.pos?.intent === "up" && lim.up) {
      move.total = Number(v.pos.total) || 0;
      const ok = move.total > p.dv;
      if (ok) v.square += 1;
      move.why = ok ? "up" : "failed";
    } else if (v.pos?.intent === "slow" && lim.slow) {
      v.square -= 1;
      move.why = "slow";
    }
    move.to = v.square;
    moves.push(move);
  }
  // Past 8 squares from everyone: gone. One at a time, since losing one can strand another.
  for (let gone = lost(next); gone.length; gone = lost(next)) {
    for (const id of gone) {
      next.vehicles[id].out = "lost";
      const m = moves.find((x) => x.id === id);
      if (m) m.why = "lost";
    }
  }
  for (const v of Object.values(next.vehicles ?? {})) {
    v.pos = null;
    v.pit = false;
    v.close = false;
    v.wild = false;
    v.nos = false;
  }
  next.obstacle = null;
  next.round = (Number(next.round) || 0) + 1;
  next.ended = isOver(next);
  return { chase: next, moves, ended: next.ended };
}

/** It's over when fewer than two vehicles are still in it. */
export const isOver = (chase) => active(chase).length < 2;

/** A new chase with those vehicles: [{ id, square }]. */
export function create(id, vehicles = []) {
  return {
    id,
    round: 1,
    ended: false,
    obstacle: null,
    vehicles: Object.fromEntries(vehicles.map((v) => [v.id, blank(v.square)]))
  };
}

/** A vehicle joining a chase. */
export const blank = (square = 0) => ({ square: Math.trunc(Number(square) || 0), out: null, pos: null, pit: false, close: false, wild: false, nos: false, help: { position: 0, maneuver: 0 } });

/* ---------------------------------------- */
/*  The chase on the scene                  */
/* ---------------------------------------- */

/** Map squares a chase square takes up along the road, and the room kept clear at the back of the map. */
export const BAND = 5;
export const MARGIN = 2;

/**
 * How wide a band can be drawn so the whole chase fits the map: BAND, or less when the vehicles
 * are strung out further than the map is long (never under 1).
 * @param {object} o - { span: chase squares from the last vehicle to the first, width: the map's width in squares, room: squares the biggest token takes }
 */
export function bandWidth({ span = 0, width = 0, room = 2, band = BAND, margin = MARGIN } = {}) {
  if (!(span > 0) || !(width > 0)) return band;
  return Math.max(1, Math.min(band, Math.floor((width - margin * 2 - room) / span)));
}

/**
 * Where each vehicle still in the chase stands along the road: its column on the map, in squares
 * from the left edge. The last vehicle stands at the margin, and the road runs toward the right,
 * so the pack stays on the map however far the chase goes.
 * @returns {{ band: number, back: number, cols: Record<string, number> }}
 */
export function columns(chase, { width = 0, room = 2, band = BAND, margin = MARGIN } = {}) {
  const live = active(chase);
  if (!live.length) return { band, back: 0, cols: {} };
  const at = live.map(([, v]) => v.square);
  const back = Math.min(...at);
  const w = bandWidth({ span: Math.max(...at) - back, width, room, band, margin });
  return { band: w, back, cols: Object.fromEntries(live.map(([id, v]) => [id, margin + (v.square - back) * w])) };
}

/** The chase square a column on the map stands for, by the layout the chase has now. */
export function squareAt(col, chase, opts = {}) {
  const { band, back } = columns(chase, opts);
  return back + Math.round(((Number(col) || 0) - (opts.margin ?? MARGIN)) / band);
}

/**
 * The squares a chase starts with, read off where the GM put the tokens: the one furthest back
 * is square 0, and every BAND map squares ahead of it is a chase square.
 * @param {Record<string, number>} cols - { <token id>: its column on the map }
 */
export function squaresFrom(cols = {}, band = BAND) {
  const ids = Object.keys(cols);
  if (!ids.length) return {};
  const back = Math.min(...ids.map((id) => Number(cols[id]) || 0));
  return Object.fromEntries(ids.map((id) => [id, Math.round(((Number(cols[id]) || 0) - back) / band)]));
}

/**
 * The range between two vehicles in a chase, in m/yds, for anything fired between them: the far
 * end of the range band their gap is (0–6 for the same or the next square), or its near end when
 * either has Pulled in Close. null when they aren't both in it, or are past 8 squares.
 */
export function rangeBetween(chase, a, b) {
  const va = chase?.vehicles?.[a];
  const vb = chase?.vehicles?.[b];
  if (!va || !vb || a === b || va.out || vb.out || chase.ended) return null;
  const range = band(gap(va, vb));
  return range ? (va.close || vb.close ? range.min : range.max) : null;
}

/**
 * What a seat lets its occupant do in a chase: "drive" (they're at the wheel), "gun" (a seat that
 * fires mounted weapons) or "ride".
 */
export function seatRole(seat, { driving = false } = {}) {
  if (driving) return "drive";
  return seat?.fires ? "gun" : "ride";
}

/** What a vehicle's upgrades add to its driver's Checks (tires, thrusters, a Stunt Frame, a trailer in tow): scripts/neonfx/gear-data.js. */
export { rideMods, wheelKit } from "../neonfx/gear-data.js";

/**
 * What a change to a combat's chase amounts to, for the hooks: "started" (there was none, or the last one was
 * over), "over" (it ran out by itself), "ended" (the GM took it off while it was running), or null (a move).
 */
export function chaseEvent(before, chase) {
  const was = !!before && !before.ended;
  if (chase && !chase.ended && (!was || before.id !== chase.id)) return "started";
  if (was && chase?.ended) return "over";
  if (was && !chase) return "ended";
  return null;
}
