/**
 * Animations for placed lights, pure: the timeline a GM keeps on an Ambient Light, how it lies over the
 * light's own settings, where it is at a moment, and what keeps it safe to look at. Built on the same
 * keyframes as the flashes (keyframes.js); no Foundry here.
 *
 * A timeline, as it's saved in the light's flags:
 *   { v: 1, label, duration (ms), mode: "loop" | "pingpong" | "once", phase (ms later than the clock),
 *     startedAt (server time a "once" began), keyframes }
 * A keyframe: { at (ms), ease, and any of: color, alpha, luminosity, dim, bright (m/yds), angle,
 *   rotation (degrees from where the light points; 0 to 360 is a full turn), hidden }.
 * What a keyframe leaves out is the light's own setting there.
 */
import { EASE, RANGE, MAX_MS, FLASH_GAP, SOFT_GAP, number, hex, level, sampleAt, flashGap, periodOf } from "./keyframes.js";

export const MODES = ["loop", "pingpong", "once"];
/** The ways on to the next keyframe the editor offers; the rest of EASE is read too. */
export const EASES = ["linear", "quadInOut", "quadIn", "quadOut", "hold"];
/** What a keyframe may set. */
export const PROPS = ["color", "alpha", "luminosity", "dim", "bright", "angle", "rotation", "hidden"];
/** What changes the light's outline, and so its shape against the walls (bright is set up with it). */
export const SHAPE = ["dim", "bright", "angle", "rotation", "disabled"];
export const MAX_FRAMES = 60;
export const MIN_MS = 100;
/** A placed light can be as big as the map; its brightness is never negative (that was darkness, before Foundry had a switch for it). */
const LIMITS = { ...RANGE, dim: [0, 2000], bright: [0, 2000], luminosity: [0, 1] };
const NUMERIC = PROPS.filter((k) => k !== "color" && k !== "hidden");

const given = (v) => v !== null && v !== undefined && typeof v !== "boolean" && !Array.isArray(v) && String(v).trim() !== "" && Number.isFinite(Number(v));

/** One keyframe made sane: only what it sets, each within its limits. */
function cleanFrame(k) {
  const out = { at: Math.round(number(k.at, [0, MAX_MS, 0])), ease: typeof k.ease === "string" && Object.hasOwn(EASE, k.ease) ? k.ease : "linear" };
  const color = k.color === null || k.color === undefined ? null : hex(typeof k.color === "object" ? null : k.color);
  if (color) out.color = color;
  for (const n of NUMERIC) if (given(k[n])) out[n] = Math.round(number(k[n], [...LIMITS[n].slice(0, 2), 0]) * 1000) / 1000;
  if (typeof k.hidden === "boolean") out.hidden = k.hidden;
  return out;
}

/** A timeline made whole and sane from whatever was given, or null when there's nothing to play. Never throws. */
export function cleanTimeline(def) {
  try {
    const frames = (Array.isArray(def?.keyframes) ? def.keyframes : []).filter((k) => k && typeof k === "object" && !Array.isArray(k)).slice(0, MAX_FRAMES);
    if (!frames.length) return null;
    const keyframes = frames.map(cleanFrame).sort((a, b) => a.at - b.at);
    const duration = Math.round(Math.max(number(def.duration, [MIN_MS, MAX_MS, MIN_MS]), keyframes.at(-1).at, MIN_MS));
    const text = (v) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
    return {
      v: 1, label: text(def.label), duration, mode: MODES.includes(def.mode) ? def.mode : "loop",
      phase: Math.round(number(def.phase, [0, MAX_MS, 0])), startedAt: Math.round(number(def.startedAt, [0, 1e14, 0])), keyframes
    };
  } catch {
    return null;
  }
}

/** Which of a light's settings a timeline touches; the rest are never written. */
export const tracksOf = (timeline) => PROPS.filter((p) => timeline.keyframes.some((k) => p in k));

/** A light's own settings as a whole sample: what a blank in a keyframe stands for. */
export function ownLook(base = {}) {
  const num = (v, or) => (given(v) ? Number(v) : or);
  return {
    color: hex(base.color) ?? "#ffffff", alpha: num(base.alpha, 0.5), luminosity: num(base.luminosity, 0.5),
    dim: Math.abs(num(base.dim, 0)), bright: Math.abs(num(base.bright, 0)), angle: num(base.angle, 360), rotation: 0, hidden: false
  };
}

/**
 * A timeline laid over a light's own settings, as a whole profile for sampleAt: every blank filled in.
 * @param {object} timeline - a clean one
 * @param {object} base - { color, alpha, luminosity, dim, bright, angle } of the light
 */
export function overBase(timeline, base = {}) {
  const own = ownLook(base);
  return {
    id: "placed", label: timeline.label, kind: "glow", mix: "hue", loop: timeline.mode !== "once",
    ...(timeline.mode === "pingpong" ? { pingpong: true } : {}),
    duration: timeline.duration, phase: timeline.phase, startedAt: timeline.startedAt, tracks: tracksOf(timeline), config: {},
    keyframes: timeline.keyframes.map((k) => ({ ...own, ...k }))
  };
}

/** How far into its timeline a light is, from the clock every client shares (server time, ms). */
export function elapsedAt(profile, serverNow) {
  const now = Number.isFinite(serverNow) ? serverNow : 0;
  if (!profile.loop) return now - profile.startedAt - profile.phase;
  const period = periodOf(profile);
  return (((now - profile.phase) % period) + period) % period;
}

/* ---------------------------------------- */
/*  Photosensitivity                        */
/* ---------------------------------------- */

/** How much light there is for the whole screen (a narrower beam gives less): what `level` says, by its angle. */
export const placedLevel = (s) => level(s).map((v) => v * (0.25 + (0.75 * s.angle) / 360));

/**
 * The shortest time between two passes of a turning beam over the same spot (Infinity when nothing turns):
 * once a turn, or once for each way of a swing.
 */
export function sweepGap(profile) {
  const { keyframes: ks, duration, loop, pingpong } = profile;
  if (!ks.some((k) => k.angle < 355)) return Infinity;
  const legs = ks.slice(1).map((k, i) => ({ by: k.rotation - ks[i].rotation, ms: k.at - ks[i].at }));
  if (loop && !pingpong) legs.push({ by: ks[0].rotation - ks.at(-1).rotation, ms: duration - ks.at(-1).at + ks[0].at });
  let gap = Infinity;
  let run = null;
  const close = () => {
    if (run && Math.abs(run.by) >= 2) gap = Math.min(gap, run.ms / Math.max(1, Math.abs(run.by) / 360));
    run = null;
  };
  for (const { by, ms } of legs) {
    // No time at all: a jump from 360 back to 0 is the same place.
    if (ms <= 0) {
      if (by % 360 !== 0) close();
      continue;
    }
    if (Math.abs(by) >= 360) gap = Math.min(gap, ms / (Math.abs(by) / 360));
    if (run && by && Math.sign(by) !== Math.sign(run.by || by)) close();
    run ??= { by: 0, ms: 0 };
    run.by += by;
    run.ms += ms;
  }
  close();
  return gap;
}

/** Softened: each setting half as far from its average, and every step a slow change. */
function calm(p) {
  const mean = {};
  const n = 60;
  const keys = ["alpha", "luminosity", "dim", "bright"];
  for (let i = 0; i < n; i++) {
    const s = sampleAt(p, (periodOf(p) * i) / n);
    for (const k of keys) mean[k] = (mean[k] ?? 0) + s[k] / n;
  }
  return { ...p, keyframes: p.keyframes.map((k) => ({ ...k, ...Object.fromEntries(keys.map((x) => [x, (k[x] + mean[x]) / 2])), ease: ["hold", "jump"].includes(k.ease) ? "quadInOut" : k.ease })) };
}

/**
 * The shortest time between two flashes of a placed light: its own, in the whole and in red each by
 * themselves (in a slow swell one crosses the line a little after the other), and its beam's.
 */
export const gapOf = (profile) => Math.min(...[0, 1].map((c) => flashGap(profile, (s) => [placedLevel(s)[c], 0])), sweepGap(profile));

/**
 * A light's profile as this player may see it: "off" is the light as it's saved (null), "reduced"
 * softens it. In either, one that flashes faster than the cap is slowed down until it doesn't
 * (`slowed`: how many times), the same on every client with that setting, so those stay together.
 */
export function safePlaced(profile, mode = "full") {
  if (!profile || mode === "off") return null;
  const soft = mode === "reduced";
  const gap = soft ? SOFT_GAP : FLASH_GAP;
  let p = soft ? calm(profile) : profile;
  let slowed = 1;
  for (let i = 0; i < 7; i++) {
    const own = gapOf(p);
    if (own >= gap) return { ...p, slowed };
    const by = Math.max(gap / own, 1) * 1.01;
    if (!Number.isFinite(by)) break;
    slowed *= by;
    p = { ...p, duration: p.duration * by, keyframes: p.keyframes.map((k) => ({ ...k, at: k.at * by })) };
  }
  // Can't be slowed enough: a steady light instead.
  return { ...p, duration: profile.duration, slowed: Infinity, keyframes: [{ ...p.keyframes[0], at: 0, hidden: false }] };
}

/** Brightness and red rising within this of each other (ms) are one flash. */
const TOGETHER = 250;
/** A rise this quick (ms) is a flash; slower is a swell, and any number of those can go on at once. */
const QUICK = 500;

/**
 * Watches what's really drawn of one light, so that all the lights on a screen keep to the cap together:
 * each quick rise (a tenth of the light's brightest, in the whole or in red) first asks the gate that
 * the muzzle flashes ask. Refused, the light stays as it is, and asks again until there's room.
 */
export class FlashWatch {
  constructor(profile, from = null) {
    const tops = profile.keyframes.map(placedLevel);
    this.parts = [0, 1].map((c) => ({ swing: Math.max(...tops.map((t) => t[c])) * 0.1, seen: [], up: false, high: 0, asked: -Infinity }));
    this.last = from;
  }

  /**
   * May this be drawn now? Keeps count of it when it may.
   * @param {object} s - the sample
   * @param {number} now - ms, this client's clock
   * @param {() => boolean} ask - asks the gate for a flash now
   */
  pass(s, now, ask) {
    const want = placedLevel(s);
    if (this.last) this.parts.forEach((p, c) => !p.seen.length && p.seen.push([now, this.last[c]]));
    const rising = this.parts.filter((p, c) => {
      p.seen = p.seen.filter(([t], i, all) => now - t <= QUICK || i === all.length - 1);
      return p.swing > 0 && !p.up && p.seen.length && want[c] - Math.min(...p.seen.map(([, v]) => v)) >= p.swing;
    });
    const rises = rising.length > 0;
    const asks = rising.some((p) => !this.parts.some((o) => o !== p && o.up && now - o.asked <= TOGETHER));
    const ok = !asks || ask();
    if (ok && asks) for (const p of rising) p.asked = now;
    const drawn = ok ? want : this.last;
    this.parts.forEach((p, c) => {
      const v = drawn[c];
      if (p.up) {
        p.high = Math.max(p.high, v);
        if (p.high - v >= p.swing) [p.up, p.seen] = [false, []];
      } else if (ok && rises && p.seen.length && v - Math.min(...p.seen.map(([, x]) => x)) >= p.swing) [p.up, p.high] = [true, v];
      p.seen.push([now, v]);
    });
    this.last = drawn;
    return ok;
  }
}

/* ---------------------------------------- */
/*  Drawing                                 */
/* ---------------------------------------- */

/** Has the light's outline changed enough to work out its shape again (radii in pixels)? */
export function shapeChanged(a, b) {
  if (!a || !b) return true;
  const off = (k, by) => k in b && Math.abs((a[k] ?? 0) - b[k]) > by;
  if ("disabled" in b && !!a.disabled !== !!b.disabled) return true;
  // While it's dark, its shape can wait.
  if (b.disabled) return false;
  const turn = "rotation" in b ? Math.abs(((((b.rotation - (a.rotation ?? 0)) % 360) + 540) % 360) - 180) : 0;
  return ["dim", "bright"].some((k) => off(k, Math.max(0.5, 0.004 * Math.abs(a[k] ?? 0)))) || off("angle", 0.25) || turn > 0.25;
}

/** Has it changed enough for what tokens see to be worked out again? Coarser: that costs the most. */
export function sightChanged(a, b) {
  if (!a || !b) return true;
  if (!!a.disabled !== !!b.disabled) return true;
  if (b.disabled) return false;
  const turn = Math.abs(((((b.rotation ?? 0) - (a.rotation ?? 0)) % 360) + 540) % 360 - 180);
  return ["dim", "bright"].some((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > Math.max(1, 0.03 * Math.abs(a[k] ?? 0))) || Math.abs((a.angle ?? 0) - (b.angle ?? 0)) > 2 || turn > 2;
}

/* ---------------------------------------- */
/*  Editing                                 */
/* ---------------------------------------- */

/** A keyframe put into a timeline's list halfway after `index` (or at the end), set to what the light shows there. */
export function addFrame(timeline, index = timeline.keyframes.length - 1) {
  const ks = timeline.keyframes;
  const k = ks[index] ?? { at: 0 };
  const next = ks[index + 1]?.at ?? timeline.duration;
  const at = next > k.at ? Math.round((k.at + next) / 2) : Math.min(MAX_MS, k.at + 1000);
  const made = { ...k, at };
  const keyframes = [...ks, made].sort((a, b) => a.at - b.at || (a === made ? 1 : b === made ? -1 : 0));
  return { timeline: { ...timeline, duration: Math.max(timeline.duration, at), keyframes }, index: keyframes.indexOf(made) };
}
