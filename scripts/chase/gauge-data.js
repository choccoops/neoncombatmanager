/**
 * The NewDash gauge, pure (tests import it): what a dash state looks like on screen, and who gets
 * to see it. scripts/chase/gauge.js draws it; scripts/chase/rides.js (Rides.dash) reads the state.
 *
 * The NewDash projects the vehicle's diagnostics onto the dash and into the HUD of anyone linked
 * to it: so its driver (or a suit's pilot) sees the gauge, and so does anyone aboard with a
 * Neuroport. The GM reads any ride's.
 */

/** How a vehicle's SDP stands, best to worst. */
export const BANDS = ["ok", "worn", "damaged", "critical", "destroyed"];

/** A pip row is drawn up to this much SP; past it the number stands alone. */
export const PIP_CAP = 20;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** How full a bar is, 0 to 1 (0 with nothing to measure against). */
export function fraction(value, max) {
  const m = num(max);
  return m > 0 ? Math.max(0, Math.min(1, num(value) / m)) : 0;
}

/**
 * The band a vehicle's SDP is in: "destroyed" at 0, "critical" at a quarter or less, "damaged"
 * below half (where the chase rules call it damaged), "worn" below three quarters, else "ok".
 * A vehicle with no SDP to its name (max 0) reads "ok": there's nothing to warn about.
 */
export function sdpBand(value, max) {
  const m = num(max);
  if (m <= 0) return "ok";
  const v = num(value);
  if (v <= 0) return "destroyed";
  const f = v / m;
  if (f <= 0.25) return "critical";
  if (f < 0.5) return "damaged";
  if (f < 0.75) return "worn";
  return "ok";
}

/**
 * SP as it stands against what the armor has whole: { value, full, ablated, pips } (pips: one per
 * point of the full value, true while it holds; null when there are too many to draw, or none).
 */
export function spRead(value, full, cap = PIP_CAP) {
  const v = Math.max(0, Math.round(num(value)));
  const f = Math.max(v, Math.round(num(full)));
  return { value: v, full: f, ablated: f - v, pips: f > 0 && f <= cap ? Array.from({ length: f }, (_, i) => i < v) : null };
}

/**
 * May someone see a vehicle's gauge?
 * @param {object} o - gm: the user is a GM; dash: the vehicle has a NewDash; aboard: their
 *   character is in it; driving: at its wheel (or piloting the suit); port: they have a Neuroport
 */
export function maySee({ gm = false, dash = false, aboard = false, driving = false, port = false } = {}) {
  if (!dash) return false;
  if (gm) return true;
  return !!aboard && (!!driving || !!port);
}

/** Of the rides someone is aboard ([{ driving }]), the one whose gauge they get: the one they drive, else the first. */
export function pickRide(rides = []) {
  return rides.find((r) => r?.driving) ?? rides[0] ?? null;
}

/** A counted thing on the dash (rounds, tanks, strips): { value, max, empty, low }. */
export function counter(value, max) {
  const m = Math.max(0, num(max));
  const v = Math.max(0, Math.min(m || Infinity, num(value)));
  return { value: v, max: m, empty: v <= 0, low: v > 0 && m > 0 && v / m <= 0.25 };
}

/**
 * What the gauge shows for a dash state (Rides.dash's), ready for the template: numbers, bar
 * fractions as percentages, bands. Words are the drawing side's (it localizes). null without a dash.
 * @param {object} dash - { sdp: { value, max }, sp, spMax, move, chase, weapons, built, nos, strips, intruders, linked, driver, suit }
 * @param {object} [o] - name: the vehicle's (or suit's) name; collapsed: drawn as the slim strip
 */
export function view(dash, { name = "", collapsed = false } = {}) {
  if (!dash) return null;
  const sdp = { value: Math.max(0, num(dash.sdp?.value)), max: Math.max(0, num(dash.sdp?.max)) };
  const band = sdpBand(sdp.value, sdp.max);
  const guns = [...(dash.weapons ?? []), ...(dash.built ?? [])].map((w) => ({ name: w.name, rounds: w.rounds ? counter(w.rounds.value, w.rounds.max) : null }));
  const intruders = [...(dash.intruders ?? [])];
  return {
    name,
    collapsed: !!collapsed,
    suit: !!dash.suit,
    sdp: { ...sdp, pct: Math.round(fraction(sdp.value, sdp.max) * 100), band, destroyed: band === "destroyed" },
    sp: spRead(dash.sp, dash.spMax ?? dash.sp),
    move: num(dash.move),
    // In a chase: how it positions (speed null: too slow to position).
    chase: dash.chase ? { speed: dash.chase.speed ?? null, dv: dash.chase.dv ?? null, out: (dash.chase.speed ?? null) === null } : null,
    guns,
    nos: dash.nos ? counter(dash.nos.left, dash.nos.tanks) : null,
    strips: dash.strips ? counter(dash.strips.left, dash.strips.total) : null,
    hasKit: guns.length > 0 || !!dash.nos || !!dash.strips,
    intruders,
    intrusion: intruders.length > 0,
    linked: !!dash.linked,
    driver: dash.driver ?? null,
    tone: intruders.length ? "alarm" : band
  };
}
