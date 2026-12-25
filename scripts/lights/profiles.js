/**
 * Neon Lights' own profiles, pure: what each weapon's muzzle throws, by its kind, its ammo, its
 * flavor and how it was fired, and what a blast leaves behind.
 */
import { FLASH_GAP } from "./keyframes.js";

/** A muzzle flash's colour, and a Tech gun's magnetic one. */
export const FLASH = "#943400";
export const TECH_FLASH = "#2a9dff";
/** Ammo that burns its own colour. */
export const AMMO_COLOR = { incendiary: "#ff5a00", emp: "#59b8ff", biotoxin: "#6fbf2a", poison: "#6fbf2a", acid: "#a6d12a", flashbang: "#fff4d6", smart: "#d838ff" };

/** The colour of a shot: its ammo's, else a Tech gun's, else powder. */
export const shotColor = ({ ammoType = "", flavor = null } = {}) => AMMO_COLOR[ammoType] ?? (flavor === "tech" ? TECH_FLASH : FLASH);

/** Each kind of gun's flash: how far it reaches (m/yds), how wide it opens, how long it lasts (ms). */
const GUNS = {
  pistol: { label: "Pistol", bright: 3, dim: 8, angle: 220, alpha: 0.45, ms: 110 },
  heavyPistol: { label: "Heavy Pistol", bright: 4, dim: 10, angle: 220, alpha: 0.5, ms: 125 },
  vHeavyPistol: { label: "Very Heavy Pistol", bright: 5, dim: 12, angle: 230, alpha: 0.55, ms: 145 },
  smg: { label: "SMG", bright: 3, dim: 9, angle: 210, alpha: 0.45, ms: 100 },
  heavySmg: { label: "Heavy SMG", bright: 4, dim: 11, angle: 210, alpha: 0.5, ms: 110 },
  assaultRifle: { label: "Assault Rifle", bright: 5, dim: 13, angle: 200, alpha: 0.5, ms: 120 },
  sniperRifle: { label: "Sniper Rifle", bright: 7, dim: 17, angle: 180, alpha: 0.6, ms: 170 },
  shotgun: { label: "Shotgun", bright: 6, dim: 14, angle: 280, alpha: 0.6, ms: 230, bloom: true },
  shotgunShell: { label: "Shotgun Shell", bright: 7, dim: 14, angle: 300, alpha: 0.6, ms: 260, bloom: true },
  grenadeLauncher: { label: "Grenade Launcher", bright: 2, dim: 6, angle: 200, alpha: 0.35, ms: 130 },
  rocketLauncher: { label: "Rocket Launcher", bright: 5, dim: 12, angle: 120, alpha: 0.55, ms: 420, backblast: true },
  missileLauncher: { label: "Missile Launcher", bright: 6, dim: 14, angle: 120, alpha: 0.6, ms: 480, backblast: true }
};
const FLAME = "#ff6a14";

/** No powder, no flash: bows, thrown weapons, paintballs (and anything melee). */
const DARK_KINDS = ["bow", "thrown", "thrownGrenade"];
const DARK_AMMO = ["arrow", "paintball"];

export const SILENCED = /\b(silenc(?:er|ed)|suppressor|suppressed|sound suppress\w*)\b/i;
/** Is a shot silenced, by the names of the gun and what's fitted to it? */
export const isSilenced = (...names) => names.flat(2).some((n) => SILENCED.test(String(n ?? "")));

const OUT = { dim: 0.1, bright: 0, alpha: 0 };

/**
 * When a burst's flashes go off (ms), however fast the gun: the rounds' own rhythm while that's
 * within the cap on flashes, else as many as the cap allows, spread from the first round to the last.
 */
export function pulseTimes(rounds, gap) {
  const n = Math.max(1, Math.min(60, Math.round(Number(rounds) || 1)));
  const every = Math.max(1, Number(gap) || 250);
  const length = (n - 1) * every;
  const count = Math.min(n, Math.floor(length / FLASH_GAP) + 1);
  return Array.from({ length: count }, (_, i) => (count === 1 ? 0 : Math.round((length * i) / (count - 1))));
}

/**
 * One light for a whole attack: a pop, or a burst that holds a low glow between its flashes and
 * goes dark after the last round.
 */
export function burstFrames(look, { rounds = 1, gap = 250 } = {}) {
  const peak = { dim: look.dim, bright: look.bright, angle: look.angle, alpha: look.alpha, luminosity: 0.5, color: look.color };
  const low = { ...peak, dim: look.dim * 0.55, bright: 0, alpha: look.alpha * 0.5 };
  const length = (Math.max(1, Math.min(60, Math.round(Number(rounds) || 1))) - 1) * Math.max(1, Number(gap) || 250);
  const starts = pulseTimes(rounds, gap);
  const frames = [];
  for (const [i, at] of starts.entries()) {
    // A shotgun's opens out from the muzzle; the rest are at their brightest at once.
    if (look.bloom && i === 0) frames.push({ ...peak, dim: look.dim * 0.4, bright: look.bright * 0.5, angle: look.angle * 0.6, at, ease: "circOut" }, { ...peak, at: at + look.ms * 0.3, ease: "quadIn" });
    else frames.push({ ...peak, at, ease: "quadOut" });
    const next = starts[i + 1];
    const until = next ?? length;
    if (until > at + look.ms) frames.push({ ...low, at: at + look.ms, ease: "linear" }, { ...low, at: until - 1, ease: "linear" });
  }
  const end = Math.max(length, starts.at(-1)) + look.ms;
  frames.push({ ...peak, ...OUT, at: end, ease: "linear" });
  return { duration: end, keyframes: frames };
}

/**
 * The lights a shot throws at its muzzle: [{ profile, turn }] (turn: degrees from the way it
 * points: a launcher's backblast goes the other way), or [] for one that throws none.
 * @param {object} shot - { kind, ranged, flavor, ammoType, ammoVariety, mode, rounds, gap, silenced }
 */
export function muzzleFor(shot = {}) {
  const { kind, ranged = true, ammoVariety = "", rounds = 1, gap = 250, mode = "single" } = shot;
  if (!ranged || DARK_KINDS.includes(kind) || DARK_AMMO.includes(ammoVariety)) return [];
  if (kind === "flamethrower") {
    return [{ turn: 0, profile: { id: "flamethrower", label: "Flamethrower", kind: "flash", duration: 1100, keyframes: [
      { at: 0, dim: 3, bright: 1, angle: 90, alpha: 0.4, luminosity: 0.4, color: FLAME, ease: "quadOut" }, { at: 180, dim: 10, bright: 5, alpha: 0.55, ease: "linear" },
      { at: 750, dim: 9.5, bright: 4.6, color: "#ff8a2a", ease: "quadIn" }, { at: 1100, ...OUT }] } }];
  }
  const gun = GUNS[kind];
  if (!gun) return [];
  const color = shotColor(shot);
  if (shot.silenced && !gun.backblast) {
    const hush = { bright: 0, dim: 1.5, angle: 120, alpha: 0.12, ms: 80, color };
    return [{ turn: 0, profile: { id: "silenced", label: "Silenced", kind: "flash", ...burstFrames(hush) } }];
  }
  const look = { ...gun, color };
  // Suppressive Fire sprays: wider than aimed fire.
  if (mode === "suppressive") look.angle = Math.min(320, look.angle + 60);
  const out = [{ turn: 0, profile: { id: kind, label: gun.label, kind: "flash", config: { attenuation: 0.8 }, ...burstFrames(look, { rounds, gap }) } }];
  if (gun.backblast) {
    out.push({ turn: 180, profile: { id: "backblast", label: "Backblast", kind: "flash", config: { attenuation: 0.6 }, duration: 700, keyframes: [
      { at: 0, dim: 5, bright: 3, angle: 60, alpha: 0.55, luminosity: 0.5, color: "#ffb066", ease: "circOut" }, { at: 160, dim: 12, bright: 5, angle: 80, ease: "quadIn" }, { at: 700, ...OUT, color: "#a03a08" }] } });
  }
  return out;
}

/** Ammo whose cloud gives no light. */
const DULL = ["smoke", "teargas", "poison", "biotoxin", "sleep"];

/**
 * The light of a blast: the fireball, then (`linger`) embers, longer where it sets things on
 * fire. Null for smoke and gas.
 * @param {object} b - { kind, ammoType, size (the area's side, m/yds) }
 */
export function blastFor({ kind = "", ammoType = "", size = 10 } = {}, { linger = true } = {}) {
  if (DULL.includes(ammoType) || kind === "flamethrower") return null;
  const r = Math.max(3, Math.min(24, Number(size) || 10));
  const id = ammoType === "emp" ? "empBlast" : ammoType === "flashbang" ? "flashbang" : ammoType === "incendiary" ? "incendiaryBlast" : "explosion";
  if (id === "empBlast" || id === "flashbang") {
    const color = AMMO_COLOR[ammoType];
    return { id, label: id === "empBlast" ? "EMP blast" : "Flashbang", kind: "flash", config: { attenuation: 0.5 }, duration: 650, keyframes: [
      { at: 0, dim: r * 0.5, bright: r * 0.3, alpha: 0.5, luminosity: 0.5, color, ease: "circOut" }, { at: 90, dim: r * 1.2, bright: r * 0.7, alpha: 0.6, ease: "quadIn" }, { at: 650, ...OUT }] };
  }
  const burns = ammoType === "incendiary";
  const frames = [
    { at: 0, dim: r * 0.4, bright: r * 0.25, alpha: 0.6, luminosity: 0.5, color: "#ffd9a0", ease: "circOut" },
    { at: 110, dim: r * 1.3, bright: r * 0.7, color: "#ff9a3c", ease: "quadOut" }
  ];
  let end = 750;
  if (linger) {
    end = burns ? 7000 : 2800;
    frames.push({ at: 700, dim: r * 0.6, bright: burns ? r * 0.25 : 0, alpha: burns ? 0.4 : 0.25, luminosity: 0.3, color: "#e04a08", ease: "linear" });
    if (burns) frames.push({ at: end - 1800, dim: r * 0.55, bright: r * 0.2, alpha: 0.36, ease: "quadIn" });
  }
  frames.push({ at: end, ...OUT, color: "#7a1c00" });
  return { id, label: burns ? "Incendiary blast" : "Explosion", kind: "flash", config: { attenuation: 0.6 }, duration: end, keyframes: frames };
}

/** Everything built in, by id, for the tester and `play(id)`. */
export function builtIns() {
  const out = new Map();
  const add = (p) => p && out.set(p.id, p);
  for (const kind of Object.keys(GUNS)) for (const { profile } of muzzleFor({ kind })) add(profile);
  add(muzzleFor({ kind: "flamethrower" })[0].profile);
  add(muzzleFor({ kind: "pistol", silenced: true })[0].profile);
  add({ ...muzzleFor({ kind: "assaultRifle", rounds: 10, gap: 110 })[0].profile, id: "autofire", label: "Autofire (10 rounds)" });
  add({ ...muzzleFor({ kind: "assaultRifle", mode: "suppressive", rounds: 8, gap: 110 })[0].profile, id: "suppressive", label: "Suppressive Fire" });
  for (const ammoType of ["basic", "incendiary", "emp", "flashbang"]) add(blastFor({ kind: "grenadeLauncher", ammoType }));
  add({ id: "alarm", label: "Alarm beacon", kind: "glow", loop: true, duration: 2000, keyframes: [
    { at: 0, dim: 3, bright: 0, alpha: 0.2, luminosity: 0.3, color: "#ff2a2a", ease: "quadInOut" }, { at: 1000, dim: 10, bright: 2, alpha: 0.5, ease: "quadInOut" }] });
  add({ id: "ember", label: "Embers", kind: "glow", loop: true, duration: 2600, keyframes: [
    { at: 0, dim: 5, bright: 1, alpha: 0.4, luminosity: 0.3, color: "#e04a08", ease: "quadInOut" }, { at: 1300, dim: 5.15, bright: 1.02, alpha: 0.41, color: "#e65410", ease: "quadInOut" }] });
  return out;
}
