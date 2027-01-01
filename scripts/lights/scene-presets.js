/**
 * Ready-made animations for placed lights, pure. They change a light's colour and brightness and leave its
 * reach alone, so they suit any lamp; `size` is a share of the light's own radii, worked out when one is
 * put on a light. None flashes faster than the cap.
 */
import { builtIns } from "./profiles.js";
import { cleanTimeline } from "./timeline.js";

const list = (...rows) => rows.map(([at, props, ease = "linear"]) => ({ at, ...props, ease }));
const DARK = { hidden: true };

/** One of Neon Lights' own looping glows (profiles.js), for a lamp of any size. */
function fromGlow(id) {
  const p = builtIns().get(id);
  let last = {};
  const frames = p.keyframes.map((k) => (last = { ...last, ...k }));
  const most = Math.max(...frames.map((k) => k.dim));
  return { duration: p.duration, keyframes: frames.map(({ at, color, alpha, luminosity, dim, ease }) => ({ at, color, alpha, luminosity, size: dim / most, ease })) };
}

const PRESETS = {
  neonSign: { duration: 12000, keyframes: list([0, { color: "#ff2a6d", alpha: 0.7 }, "quadInOut"], [4000, { color: "#05d9e8", alpha: 0.7 }, "quadInOut"], [8000, { color: "#9d4dff", alpha: 0.7 }, "quadInOut"]) },
  fluorescent: { duration: 7000, keyframes: list(
    [0, { color: "#dff3ff", alpha: 0.35, luminosity: 0.5 }, "hold"], [1900, DARK, "hold"], [1980, { color: "#dff3ff", alpha: 0.35, luminosity: 0.5 }, "hold"],
    [2330, DARK, "hold"], [2400, { color: "#dff3ff", alpha: 0.35, luminosity: 0.5 }, "hold"], [4200, { color: "#c8dcff", alpha: 0.15, luminosity: 0.15 }, "hold"],
    [4700, { color: "#dff3ff", alpha: 0.35, luminosity: 0.5 }, "hold"], [5600, DARK, "hold"], [6100, { color: "#dff3ff", alpha: 0.35, luminosity: 0.5 }, "hold"]) },
  pulse: { duration: 4000, keyframes: list([0, { alpha: 0.25, luminosity: 0.25 }, "quadInOut"], [2000, { alpha: 0.65, luminosity: 0.55 }, "quadInOut"]) },
  police: { duration: 1000, keyframes: list([0, { color: "#ff1a1a", alpha: 0.8 }, "hold"], [500, { color: "#1a4dff", alpha: 0.8 }, "hold"]) },
  lighthouse: { duration: 8000, keyframes: list([0, { angle: 40, rotation: 0 }], [8000, { angle: 40, rotation: 360 }]) },
  fire: { duration: 3400, keyframes: list(
    [0, { color: "#ff7a1e", alpha: 0.5, luminosity: 0.45 }, "quadInOut"], [420, { color: "#ff9a3c", alpha: 0.62, luminosity: 0.55 }, "quadInOut"],
    [900, { color: "#ff6a14", alpha: 0.48, luminosity: 0.4 }, "quadInOut"], [1400, { color: "#ffa64d", alpha: 0.6, luminosity: 0.52 }, "quadInOut"],
    [2050, { color: "#ff7a1e", alpha: 0.44, luminosity: 0.38 }, "quadInOut"], [2700, { color: "#ff8f2e", alpha: 0.66, luminosity: 0.56 }, "quadInOut"]) },
  alarm: { duration: 800, keyframes: list([0, { color: "#ff2020", alpha: 0.85, luminosity: 0.6 }, "hold"], [200, { color: "#ff2020", alpha: 0.15, luminosity: 0.1 }, "hold"]) },
  candle: { duration: 5200, keyframes: list(
    [0, { color: "#ffb35c", alpha: 0.42, luminosity: 0.4 }, "quadInOut"], [900, { color: "#ffb866", alpha: 0.45, luminosity: 0.44 }, "quadInOut"],
    [1700, { color: "#ffac4d", alpha: 0.4, luminosity: 0.38 }, "quadInOut"], [2900, { color: "#ffb866", alpha: 0.46, luminosity: 0.43 }, "quadInOut"],
    [3500, { color: "#ffa640", alpha: 0.37, luminosity: 0.35 }, "quadInOut"], [4300, { color: "#ffb35c", alpha: 0.44, luminosity: 0.42 }, "quadInOut"]) },
  tv: { duration: 6400, keyframes: list(
    [0, { color: "#8fb8ff", alpha: 0.45, luminosity: 0.4 }, "hold"], [900, { color: "#c9d8ff", alpha: 0.6, luminosity: 0.5 }, "hold"],
    [1700, { color: "#5f86d9", alpha: 0.35, luminosity: 0.3 }, "hold"], [2500, { color: "#9fd0e8", alpha: 0.5, luminosity: 0.45 }, "quadInOut"],
    [3600, { color: "#7a7ae0", alpha: 0.4, luminosity: 0.32 }, "hold"], [4200, { color: "#d8e4ff", alpha: 0.6, luminosity: 0.52 }, "hold"],
    [5300, { color: "#6f9ae6", alpha: 0.42, luminosity: 0.36 }, "hold"]) },
  beacon: fromGlow("alarm"),
  embers: fromGlow("ember")
};
export const PRESET_IDS = Object.keys(PRESETS);

/** Radii for a share of the light's own; nothing when it has none. */
const sized = ({ size, ...k }, base) => {
  if (size === undefined) return k;
  for (const r of ["dim", "bright"]) if (Number(base?.[r]) > 0) k[r] = Math.round(Number(base[r]) * size * 10) / 10;
  return k;
};

/** A built-in preset as a timeline for a light with these settings ({ dim, bright }), or null. */
export function presetFor(id, base = {}, label = id) {
  const p = Object.hasOwn(PRESETS, id) ? PRESETS[id] : null;
  return p ? cleanTimeline({ label, mode: "loop", ...p, keyframes: p.keyframes.map((k) => sized(k, base)) }) : null;
}

/** The world's own presets as they were kept, each made sane: [{ id, label, timeline }]. */
export function cleanPresets(saved) {
  const out = [];
  for (const p of Array.isArray(saved) ? saved.slice(0, 200) : []) {
    const timeline = cleanTimeline(p?.timeline);
    const id = typeof p?.id === "string" ? p.id : "";
    if (timeline && id && !out.some((o) => o.id === id)) out.push({ id, label: (typeof p.label === "string" ? p.label.trim().slice(0, 80) : "") || id, timeline: { ...timeline, startedAt: 0, phase: 0 } });
  }
  return out;
}
