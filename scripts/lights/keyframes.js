/**
 * Neon Lights, pure: keyframes, easing, and what keeps a light safe to look at. No Foundry here,
 * so the tests run it as it is.
 *
 * A profile: { id, label, kind: "flash" | "glow", loop, duration (ms), keyframes, config }.
 * A keyframe: { at (ms), dim, bright (m/yds), angle, rotation (degrees, added to where the light
 * points), alpha, luminosity, color, ease }; `ease` is how the light gets from it to the next one.
 * Anything a keyframe leaves out keeps the value of the keyframe before it.
 * `pingpong` plays a loop there and back. Placed lights' timelines (timeline.js) come through here too, with
 * `hidden` on a keyframe (dark until the next one) and `mix: "hue"` (colours go round by hue).
 */

/** Ways from one keyframe to the next: 0..1 in, 0..1 out. */
export const EASE = {
  linear: (t) => t,
  hold: () => 0,
  jump: (t) => (t > 0 ? 1 : 0),
  quadIn: (t) => t * t,
  quadOut: (t) => t * (2 - t),
  quadInOut: (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)),
  circIn: (t) => 1 - Math.sqrt(1 - t * t),
  circOut: (t) => Math.sqrt(1 - (1 - t) * (1 - t)),
  circInOut: (t) => (t < 0.5 ? (1 - Math.sqrt(1 - 4 * t * t)) / 2 : (1 + Math.sqrt(1 - (2 - 2 * t) ** 2)) / 2)
};

/** What each number may be, whoever asks: [low, high, default]. Radii in m/yds. */
export const RANGE = {
  dim: [0, 200, 0],
  bright: [0, 200, 0],
  angle: [1, 360, 360],
  rotation: [-36000, 36000, 0],
  alpha: [0, 1, 0.5],
  luminosity: [-1, 1, 0.5]
};
const NUMBERS = Object.keys(RANGE);
/** The rest of a light's look a profile may set. Not `animation`: Foundry's own light animations would pulse past the flash cap. */
const CONFIG = { attenuation: [0, 1], contrast: [-1, 1], saturation: [-1, 1], shadows: [0, 1], coloration: [0, 12] };

export const MAX_MS = 10 * 60 * 1000;
const MAX_KEYFRAMES = 120;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const number = (v, [lo, hi, or]) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : or);

/** A colour as "#rrggbb", from that, "#rgb" or a number; null for anything else. */
export function hex(c) {
  if (typeof c === "number" && Number.isFinite(c)) return `#${clamp(Math.round(c), 0, 0xffffff).toString(16).padStart(6, "0")}`;
  const s = String(c ?? "").trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${[...s.slice(1)].map((x) => x + x).join("")}`;
  return null;
}
export const channels = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

export function mixColor(a, b, t) {
  const [x, y] = [channels(a), channels(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

/* Oklab (Björn Ottosson's constants): colours by lightness, chroma and hue as the eye has them. */
const unlinear = (v) => Math.round(255 * clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1));
function toLch(c) {
  const [r, g, b] = channels(c).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}
function rgbOf([L, C, h]) {
  const [a, b] = [C * Math.cos(h), C * Math.sin(h)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

/**
 * From one colour to another by hue (OKLCH), the short way round: red to green goes through yellow, pink
 * to cyan through violet, and never through the gray that lies between them in RGB. A colour with no hue
 * of its own (white, gray) takes the other's. What a screen can't show is paled until it can.
 */
export function blendColor(a, b, t) {
  if (t <= 0 || a === b) return a;
  if (t >= 1) return b;
  const [x, y] = [toLch(a), toLch(b)];
  if (x[1] < 0.02) x[2] = y[2];
  else if (y[1] < 0.02) y[2] = x[2];
  let turn = y[2] - x[2];
  if (turn > Math.PI) turn -= 2 * Math.PI;
  if (turn < -Math.PI) turn += 2 * Math.PI;
  const at = [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + turn * t];
  let rgb = rgbOf(at);
  for (let i = 0; i < 12 && rgb.some((v) => v < -0.001 || v > 1.001); i++) rgb = rgbOf([at[0], (at[1] *= 0.9), at[2]]);
  return `#${rgb.map((v) => unlinear(Math.max(0, v)).toString(16).padStart(2, "0")).join("")}`;
}

/** A profile made whole and sane from whatever was given (another module's, or a socket's), or null. */
export function cleanProfile(def, id = def?.id) {
  const given = Array.isArray(def?.keyframes) ? def.keyframes.slice(0, MAX_KEYFRAMES).filter((k) => k && typeof k === "object") : [];
  if (!given.length) return null;
  const sorted = given.map((k) => ({ ...k, at: number(k.at, [0, MAX_MS, 0]) })).sort((a, b) => a.at - b.at);
  let last = Object.fromEntries(NUMBERS.map((k) => [k, RANGE[k][2]]));
  let color = "#ffffff";
  const keyframes = sorted.map((k) => {
    last = Object.fromEntries(NUMBERS.map((n) => [n, number(k[n], [RANGE[n][0], RANGE[n][1], last[n]])]));
    color = hex(k.color) ?? color;
    return { at: k.at, ...last, color, ease: Object.hasOwn(EASE, k.ease) ? k.ease : "linear" };
  });
  const duration = Math.max(number(def.duration, [1, MAX_MS, 0]), keyframes.at(-1).at, 1);
  const config = {};
  for (const [k, [lo, hi]] of Object.entries(CONFIG)) if (def.config && Number.isFinite(Number(def.config[k])) && def.config[k] !== null) config[k] = clamp(Number(def.config[k]), lo, hi);
  return { id: String(id ?? "custom"), label: String(def.label ?? id ?? "custom"), kind: def.kind === "glow" ? "glow" : "flash", loop: !!(def.loop || def.pingpong), ...(def.pingpong ? { pingpong: true } : {}), duration, keyframes, config };
}

/** How long a profile takes to come round to where it began: there and back for a ping-pong. */
export const periodOf = (p) => (p.pingpong ? p.duration * 2 : p.duration);

/** The light at a moment of a clean profile: { dim, bright, angle, rotation, alpha, luminosity, color, hidden }. */
export function sampleAt(profile, ms) {
  const { keyframes: ks, loop, duration, pingpong } = profile;
  let t;
  if (loop) {
    const period = periodOf(profile);
    t = ((ms % period) + period) % period;
    if (pingpong && t > duration) t = period - t;
  } else t = clamp(ms, 0, duration);
  const round = loop && !pingpong;
  let i = 0;
  while (i + 1 < ks.length && ks[i + 1].at <= t) i++;
  let a = ks[i];
  let from = a.at;
  // A loop goes on from its last keyframe to its first, past the end and round to the start.
  let b = ks[i + 1] ?? null;
  let to = b ? b.at : from;
  if (round && t < a.at) {
    b = a;
    to = a.at;
    a = ks.at(-1);
    from = a.at - duration;
  } else if (round && !b && duration > a.at) {
    b = ks[0];
    to = duration + b.at;
  }
  const span = to - from;
  const p = !b || span <= 0 || t < from ? 0 : EASE[a.ease](clamp((t - from) / span, 0, 1));
  const out = {};
  for (const n of NUMBERS) out[n] = b ? a[n] + (b[n] - a[n]) * p : a[n];
  out.color = b && a.color !== b.color ? (profile.mix === "hue" ? blendColor : mixColor)(a.color, b.color, p) : a.color;
  if (a.hidden) out.hidden = true;
  return out;
}

/* ---------------------------------------- */
/*  Photosensitivity                        */
/* ---------------------------------------- */

/**
 * No more than three flashes in any second (WCAG 2.3.1), for one light and for all of them
 * together: every flash starts at least this long after the one before.
 */
export const FLASH_GAP = 334;
/** Softened, no more than about one a second. */
export const SOFT_GAP = 1000;
/** The brightest any light gets, in the player's mode (radii in m/yds). */
export const CAPS = {
  full: { bright: 12, dim: 24, alpha: 0.6, luminosity: 0.5 },
  reduced: { bright: 3, dim: 10, alpha: 0.22, luminosity: 0.2 }
};

const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);

/** How much light there is, for telling a flash: [overall, red] (a swing to red counts by itself). */
export function level(s) {
  if (s.hidden) return [0, 0];
  const [r, g, b] = channels(s.color).map(linear);
  const size = (s.dim + 2 * s.bright) * (0.25 + s.alpha) * (1 + s.luminosity / 2);
  return [size * (0.25 + 0.75 * (0.2126 * r + 0.7152 * g + 0.0722 * b)), size * r];
}

/**
 * When a profile flashes (ms from its start): each time its light rises by a tenth or more of its
 * brightest, after falling as much (or from nothing). Read off the light itself, so easing and
 * whatever a registered profile does are counted as seen.
 */
export function flashesOf(profile, levelOf = level) {
  const length = periodOf(profile);
  // A loop is read twice through: the second time round is how it goes on.
  const end = profile.loop ? length * 2 : length;
  const marks = new Set(profile.keyframes.flatMap((k) => (profile.pingpong ? [k.at, length - k.at] : [k.at])));
  const step = Math.max(5, length / 4000);
  const times = [];
  for (let t = 0; t <= end; t += step) times.push(t);
  for (const m of marks) times.push(m, Math.max(0, m - 0.01), ...(profile.loop ? [m + length, m + length - 0.01] : []));
  const at = [...new Set(times)].filter((t) => t <= end).sort((a, b) => a - b);
  const seen = at.map((t) => levelOf(sampleAt(profile, t)));
  const found = [];
  for (const c of [0, 1]) {
    const top = Math.max(...seen.map((v) => v[c]));
    if (top <= 0) continue;
    const swing = top * 0.1;
    let low = 0;
    let high = 0;
    let rising = false;
    seen.forEach((v, i) => {
      if (rising) {
        high = Math.max(high, v[c]);
        if (high - v[c] >= swing) {
          rising = false;
          low = v[c];
        }
      } else {
        low = Math.min(low, v[c]);
        if (v[c] - low >= swing) {
          rising = true;
          high = v[c];
          found.push(at[i]);
        }
      }
    });
  }
  found.sort((a, b) => a - b);
  // Brightness and red rising together are one flash.
  return found.filter((t, i) => i === 0 || t - found[i - 1] > 20);
}

/** The shortest time between two of a profile's flashes (Infinity with fewer than two). */
export function flashGap(profile, levelOf = level) {
  const f = flashesOf(profile, levelOf);
  return f.slice(1).reduce((min, t, i) => Math.min(min, t - f[i]), Infinity);
}

const stretch = (p, by) => ({ ...p, duration: Math.min(MAX_MS, p.duration * by), keyframes: p.keyframes.map((k) => ({ ...k, at: Math.min(MAX_MS, k.at * by) })) });
const dimmed = (p, cap) => ({ ...p, keyframes: p.keyframes.map((k) => ({ ...k, dim: Math.min(k.dim, cap.dim), bright: Math.min(k.bright, cap.bright), alpha: Math.min(k.alpha, cap.alpha), luminosity: Math.min(k.luminosity, cap.luminosity) })) });

/** A flash as one slow swell: up in a fifth of a second, away over the best part of one. */
function soften(p) {
  let peak = null;
  let most = -1;
  for (const k of p.keyframes) {
    const l = level(k)[0];
    if (l > most) [peak, most] = [k, l];
  }
  const none = { dim: 0.1, bright: 0, alpha: 0 };
  const length = Math.max(900, p.duration);
  return { ...p, loop: false, duration: length, keyframes: [{ ...peak, ...none, at: 0, ease: "quadInOut" }, { ...peak, at: 200, ease: "quadInOut" }, { ...peak, ...none, at: length, ease: "linear" }] };
}

/**
 * A profile as this player may see it: "off" is nothing at all, "reduced" dims it and turns a
 * flash into one soft swell, "full" only holds it to the caps. One that would still flash faster
 * than the cap is slowed down until it doesn't.
 */
export function safeProfile(profile, mode = "full") {
  if (!profile || mode === "off") return null;
  const soft = mode === "reduced";
  let p = dimmed(profile, soft ? CAPS.reduced : CAPS.full);
  if (soft && p.kind === "flash") p = soften(p);
  const gap = soft ? SOFT_GAP : FLASH_GAP;
  // Capping flattens peaks and stretching moves the samples, so look again until it holds.
  for (let i = 0; i < 6; i++) {
    const own = flashGap(p);
    if (own >= gap) return p;
    p = stretch(p, (gap / own) * 1.01);
  }
  // Can't be slowed enough: a steady light instead.
  return flashGap(p) >= gap ? p : { ...p, keyframes: [{ ...p.keyframes[0], at: 0 }] };
}

/**
 * The cap across every light on this client. A light asks for its flashes' times: they're kept
 * when each is far enough from everyone else's (or lands together with one: two guns at once are
 * one flash), else moved a little later, else refused.
 */
export class FlashGate {
  constructor() {
    this.slots = [];
  }

  /** @returns {number|null} how much later the light has to start (ms), or null: not now */
  reserve(times, { gap = FLASH_GAP, wait = 400, together = 30 } = {}) {
    if (!times.length) return 0;
    const now = Math.min(...times);
    this.slots = this.slots.filter((s) => s > now - 2000);
    const clear = (d) => times.every((t) => this.slots.every((s) => {
      // Together only just after the first of them: on both sides of it, they'd spread into two flashes.
      const off = t + d - s;
      return (off >= 0 && off <= together) || Math.abs(off) >= gap;
    }));
    // The delays worth trying: none, or just far enough after one of the flashes there already.
    const tries = new Set([0]);
    for (const s of this.slots) for (const t of times) {
      const d = s + gap - t;
      if (d > 0 && d <= wait) tries.add(d);
    }
    for (const d of [...tries].sort((a, b) => a - b)) {
      if (!clear(d)) continue;
      // One that lands together with another isn't a slot of its own: a chain of near misses would be a strobe.
      for (const t of times) if (!this.slots.some((s) => t + d >= s && t + d - s <= together)) this.slots.push(t + d);
      return d;
    }
    return null;
  }

  clear() {
    this.slots = [];
  }
}
