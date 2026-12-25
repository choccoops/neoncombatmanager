/** Neon Lights: keyframes and easing, the flash cap, the weapons' profiles, and the engine on a stand-in canvas. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerSettings, asGM, testUsers } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const Settings = await registerSettings();
const K = await import("../scripts/lights/keyframes.js");
const P = await import("../scripts/lights/profiles.js");
const { Lights, MAX_LIGHTS } = await import("../scripts/lights/lights.js");
const { Flash, shotOf } = await import("../scripts/arsenal/flash.js");
const { Compat } = await import("../scripts/compat.js");

/* ---------------------------------------- */
/*  Pure                                    */
/* ---------------------------------------- */

test("easings start at 0, end at 1 and never turn back", () => {
  for (const [name, fn] of Object.entries(K.EASE)) {
    if (name === "hold") {
      assert.equal(fn(1), 0);
      continue;
    }
    assert.ok(Math.abs(fn(0)) < 1e-9 && Math.abs(fn(1) - 1) < 1e-9, name);
    let last = 0;
    for (let t = 0; t <= 1.0001; t += 0.01) {
      const v = fn(Math.min(1, t));
      assert.ok(v >= last - 1e-9, `${name} at ${t}`);
      last = v;
    }
  }
});

test("a profile is made whole and sane, whatever was sent", () => {
  assert.equal(K.cleanProfile(null), null);
  assert.equal(K.cleanProfile({ keyframes: [] }), null);
  const p = K.cleanProfile({ keyframes: [{ at: 500, dim: 0 }, { at: 0, dim: 1e9, bright: "4", alpha: 7, angle: -3, color: "#F00", ease: "toString" }, null], config: { attenuation: 0.8, animation: { type: "strobe" }, contrast: 9 } }, "x");
  assert.deepEqual(p.keyframes.map((k) => k.at), [0, 500], "in order");
  assert.deepEqual([p.keyframes[0].dim, p.keyframes[0].bright, p.keyframes[0].alpha, p.keyframes[0].angle, p.keyframes[0].color, p.keyframes[0].ease], [200, 4, 1, 1, "#ff0000", "linear"]);
  assert.deepEqual([p.keyframes[1].bright, p.keyframes[1].color], [4, "#ff0000"], "what's left out carries on");
  assert.deepEqual(p.config, { attenuation: 0.8, contrast: 1 }, "no Foundry animation: it would pulse past the cap");
  assert.equal(p.duration, 500);
});

test("a light between its keyframes: numbers, colour, angle, easing, and round a loop", () => {
  const p = K.cleanProfile({ keyframes: [{ at: 0, dim: 10, angle: 100, rotation: 0, color: "#000000" }, { at: 100, dim: 0, angle: 200, rotation: 90, color: "#ffffff" }] });
  const s = K.sampleAt(p, 50);
  assert.deepEqual([s.dim, s.angle, s.rotation, s.color], [5, 150, 45, "#808080"]);
  assert.equal(K.sampleAt(p, 900).dim, 0, "past its end: as it ended");
  const eased = K.cleanProfile({ keyframes: [{ at: 0, dim: 0, ease: "quadIn" }, { at: 100, dim: 10 }] });
  assert.equal(K.sampleAt(eased, 50).dim, 2.5);
  const loop = K.cleanProfile({ loop: true, duration: 200, keyframes: [{ at: 0, dim: 0 }, { at: 100, dim: 10 }] });
  assert.equal(K.sampleAt(loop, 150).dim, 5, "back towards the first");
  assert.equal(K.sampleAt(loop, 250).dim, 5);
});

const strobe = (every, extra = {}) => K.cleanProfile({ loop: true, duration: every, keyframes: [{ at: 0, dim: 10, bright: 5, ease: "hold" }, { at: every / 2, dim: 0, bright: 0, ease: "hold" }], ...extra });

test("flashes are counted off the light itself", () => {
  assert.equal(K.flashesOf(K.cleanProfile({ keyframes: [{ at: 0, dim: 10 }, { at: 100, dim: 0 }] })).length, 1);
  assert.ok(Math.abs(K.flashGap(strobe(100)) - 100) < 1);
  // A glow that wavers by less than a tenth doesn't flash.
  assert.equal(K.flashGap(K.cleanProfile(P.builtIns().get("ember"))), Infinity);
  // Red to blue at the same brightness still flashes.
  const police = K.cleanProfile({ loop: true, duration: 200, keyframes: [{ at: 0, dim: 10, color: "#ff0000", ease: "hold" }, { at: 100, color: "#0000ff", ease: "hold" }] });
  assert.ok(K.flashGap(police) < 250);
});

test("no profile gets past three flashes a second, or the brightness cap, in any mode", () => {
  for (const p of [strobe(40), strobe(100), strobe(333), ...[...P.builtIns().values()].map((x) => K.cleanProfile(x))]) {
    for (const [mode, gap] of [["full", K.FLASH_GAP], ["reduced", K.SOFT_GAP]]) {
      const safe = K.safeProfile(p, mode);
      assert.ok(K.flashGap(safe) >= gap - 1, `${p.id} ${mode}: ${K.flashGap(safe)}`);
      const cap = K.CAPS[mode];
      for (const k of safe.keyframes) assert.ok(k.dim <= cap.dim && k.bright <= cap.bright && k.alpha <= cap.alpha && k.luminosity <= cap.luminosity, `${p.id} ${mode}`);
    }
    assert.equal(K.safeProfile(p, "off"), null);
  }
  // Softened, a flash is a swell: it takes its time to come up.
  const soft = K.safeProfile(K.cleanProfile(P.muzzleFor({ kind: "sniperRifle" })[0].profile), "reduced");
  assert.ok(K.sampleAt(soft, 0).dim < 1);
  assert.ok(soft.keyframes[1].at >= 200);
});

test("the gate holds every light together to the cap", () => {
  const g = new K.FlashGate();
  assert.equal(g.reserve([1000]), 0);
  assert.equal(g.reserve([1010]), 0, "two guns at once are one flash");
  const later = g.reserve([1100]);
  assert.equal(1100 + later, 1334, "moved to the next moment there's room");
  assert.equal(g.reserve([1200], { wait: 100 }), null, "or not at all");
  // However many ask, and however closely, what's let through is at most three flashes in any second.
  for (const step of [3, 7, 17, 29, 37, 53, 111, 200]) {
    const busy = new K.FlashGate();
    const at = [];
    for (let t = 0; t < 6000; t += step) {
      const d = busy.reserve([t, t + 360]);
      if (d !== null) at.push(t + d, t + d + 360);
    }
    const flashes = [];
    for (const t of at.sort((a, b) => a - b)) if (!flashes.length || t - flashes.at(-1) > 30.001) flashes.push(t);
    for (const t of flashes) assert.ok(flashes.filter((x) => x >= t && x < t + 1000).length <= 3, `every ${step} ms`);
  }
});

test("a burst flashes with its rounds, within the cap, in one light that ends with the last of them", () => {
  assert.deepEqual(P.pulseTimes(1, 90), [0]);
  assert.deepEqual(P.pulseTimes(3, 400), [0, 400, 800], "slow enough: one for each round");
  assert.deepEqual(P.pulseTimes(5, 90), [0, 360]);
  assert.deepEqual(P.pulseTimes(8, 110), [0, 385, 770]);
  const smg = K.cleanProfile(P.muzzleFor({ kind: "smg", rounds: 5, gap: 90 })[0].profile);
  assert.ok(K.sampleAt(smg, 200).dim > 1, "lit between the flashes");
  assert.equal(smg.duration, 360 + 100);
  assert.equal(K.flashesOf(smg).length, 2);
});

test("the light of a shot: by gun, ammo, flavor and silencer; none for what has no powder", () => {
  const one = (shot) => P.muzzleFor(shot)[0].profile.keyframes[0];
  for (const shot of [{ kind: "bow", ammoVariety: "arrow" }, { kind: "thrown" }, { kind: "thrownGrenade" }, { kind: "pistol", ammoVariety: "paintball" }, { kind: "blade", ranged: false }, { kind: "blunt" }]) assert.deepEqual(P.muzzleFor(shot), [], JSON.stringify(shot));
  assert.ok(one({ kind: "sniperRifle" }).dim > one({ kind: "pistol" }).dim);
  assert.equal(one({ kind: "pistol" }).color, P.FLASH);
  assert.equal(one({ kind: "pistol", flavor: "tech" }).color, P.TECH_FLASH);
  assert.equal(one({ kind: "pistol", flavor: "tech", ammoType: "incendiary" }).color, P.AMMO_COLOR.incendiary, "the ammo's look beats the flavor's");
  const hush = P.muzzleFor({ kind: "sniperRifle", silenced: true })[0].profile;
  assert.ok(hush.keyframes[0].dim < 2 && hush.keyframes[0].bright === 0);
  const rocket = P.muzzleFor({ kind: "rocketLauncher", ammoVariety: "rocket" });
  assert.deepEqual(rocket.map((l) => l.turn), [0, 180], "and a backblast behind");
  const bloom = K.cleanProfile(P.muzzleFor({ kind: "shotgun" })[0].profile);
  assert.ok(K.sampleAt(bloom, 60).dim > K.sampleAt(bloom, 0).dim, "a shotgun's opens out");
  assert.ok(P.muzzleFor({ kind: "assaultRifle", mode: "suppressive" })[0].profile.keyframes[0].angle > one({ kind: "assaultRifle" }).angle);
  assert.ok(P.isSilenced("Rifle", ["Improved Silencer"]) && P.isSilenced("Suppressed SMG") && !P.isSilenced("Suppressive Machine Gun"));
});

test("a blast: a fireball, embers after it (longer from incendiary), EMP blue; smoke and gas give no light", () => {
  for (const ammoType of ["smoke", "teargas", "sleep", "poison", "biotoxin"]) assert.equal(P.blastFor({ ammoType }), null);
  const plain = P.blastFor({ ammoType: "basic", size: 10 });
  assert.ok(P.blastFor({ ammoType: "incendiary", size: 10 }).duration > plain.duration);
  assert.ok(P.blastFor({ ammoType: "basic", size: 10 }, { linger: false }).duration < 1000);
  assert.ok(P.blastFor({ size: 14 }).keyframes[1].dim > plain.keyframes[1].dim);
  assert.equal(P.blastFor({ ammoType: "emp" }).keyframes[0].color, P.AMMO_COLOR.emp);
  assert.equal(K.flashesOf(K.cleanProfile(plain)).length, 1);
});

/* ---------------------------------------- */
/*  The engine                              */
/* ---------------------------------------- */

const emitted = [];
game.socket.emit = (name, msg) => emitted.push(msg);
let now = 0;
let sources;
let updates;
let ticks;
class Source {
  constructor({ sourceId }) {
    this.sourceId = sourceId;
    this.data = {};
  }
  initialize(d) {
    Object.assign(this.data, d);
    return this;
  }
  add() {
    sources.set(this.sourceId, this);
  }
  destroy() {
    sources.delete(this.sourceId);
    this.destroyed = true;
  }
}
const step = (ms) => {
  now += ms;
  for (const f of [...ticks]) f();
};
const token = (id, x, y, extra = {}) => ({ document: { id, x, y, width: 1, height: 1, elevation: 0, rotation: 0, hidden: false, parent: canvas.scene, ...extra } });

Lights.init();
Lights.now = () => now;
Lights.timers = { set: () => 0, clear() {} };

beforeEach(async () => {
  asGM(true);
  Lights.clear({ perception: false });
  Lights.seen.clear();
  now += 100000;
  sources = new Map();
  updates = [];
  ticks = new Set();
  emitted.length = 0;
  CONFIG.Canvas = { lightSourceClass: Source };
  globalThis.canvas = {
    ready: true, scene: { id: "s1", grid: { size: 100 } }, dimensions: { size: 100, distance: 2, distancePixels: 50 },
    effects: { lightSources: sources }, perception: { update: (f) => updates.push(f) }, app: { ticker: { add: (f) => ticks.add(f), remove: (f) => ticks.delete(f) } },
    tokens: { get: () => null }
  };
  await Settings.set("lightsMode", "full");
});

test("a flash is a light source of this client's own: aimed, walled, told to the others, and gone when it's over", () => {
  const lights = Flash.fire(token("t1", 100, 100, { elevation: 4 }), token("t2", 500, 100), { kind: "pistol" });
  assert.equal(lights.length, 1);
  assert.equal(sources.size, 1);
  const d = [...sources.values()][0].data;
  assert.deepEqual([d.x, d.y, d.elevation, d.rotation, d.walls, d.vision, d.preview], [190, 150, 4, 270, true, false, false], "at the muzzle, facing the target as Foundry turns a light");
  assert.equal(d.dim, 8 * 50, "m/yds as the canvas's pixels");
  assert.ok([...sources.keys()][0].startsWith(`${M}.light.`));
  assert.deepEqual(updates[0], { refreshLighting: true, refreshVision: true });
  const sent = emitted.filter((m) => m.action === "light");
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].data.scene, sent[0].data.x, sent[0].type], ["s1", 190, "event"]);
  assert.ok(!emitted.some((m) => m.type === "request"), "no GM needed");
  assert.deepEqual(Compat.lightSources(), [], "and it isn't light for the visibility penalties");
  step(50);
  assert.ok([...sources.values()][0].data.dim < 400);
  step(100);
  assert.equal(sources.size, 0);
  assert.equal(Lights.live.size, 0);
  assert.equal(ticks.size, 0, "nothing runs while nothing's lit");
});

test("one flash a shot, however many times it's heard of, for the GM and players alike", () => {
  Flash.fire(token("t1", 100, 100), null, { kind: "rocketLauncher", key: "msg1" });
  assert.equal(sources.size, 2, "a launcher's muzzle and its backblast");
  Flash.fire(token("t1", 100, 100), null, { kind: "rocketLauncher", key: "msg1" });
  assert.equal(sources.size, 2);
  // A player's client is told.
  const [data] = emitted.filter((m) => m.action === "light").map((m) => m.data);
  Lights.clear();
  Lights.seen.clear();
  now += 5000;
  asGM(false);
  assert.ok(Lights.local(data, testUsers.gm.id));
  assert.equal(Lights.local(data, testUsers.gm.id), null, "twice told, once lit");
});

test("nothing is drawn on another scene, with a broken message, or with lights off; softened is dimmer", async () => {
  Flash.fire(token("t1", 100, 100), null, { kind: "sniperRifle" });
  const data = emitted.find((m) => m.action === "light").data;
  const bright = [...sources.values()][0].data.dim;
  Lights.clear();
  now += 5000;
  assert.equal(Lights.local({ ...data, scene: "s2" }), null);
  assert.equal(Lights.local({ ...data, x: "NaN" }), null);
  assert.equal(Lights.local({ ...data, profile: { keyframes: "x" } }), null);
  assert.equal(Lights.local(null), null);
  await Settings.set("lightsMode", "off");
  assert.equal(Lights.local(data), null);
  await Settings.set("lightsMode", "reduced");
  const l = Lights.local(data);
  now = l.start;
  let top = 0;
  for (let i = 0; i < 25; i++) {
    step(40);
    top = Math.max(top, ...[...sources.values()].map((s) => s.data.dim));
  }
  assert.ok(top > 0 && top < bright);
  assert.equal(sources.size, 0);
});

test("a token the GM hides doesn't show the players its muzzle", () => {
  Flash.fire(token("t1", 100, 100, { hidden: true }), null, { kind: "pistol" });
  assert.equal(sources.size, 1, "the GM sees it");
  assert.equal(emitted.length, 0);
});

test("lights at once are capped, and the oldest glow makes way for a flash", () => {
  const glow = { kind: "glow", loop: true, duration: 1000, keyframes: [{ at: 0, dim: 5 }] };
  for (let i = 0; i < MAX_LIGHTS + 3; i++) Lights.play(glow, { at: { x: i, y: 0 }, life: 60000 });
  assert.equal(Lights.live.size, MAX_LIGHTS);
  now += 1000;
  Lights.play(P.muzzleFor({ kind: "pistol" })[0].profile, { at: { x: 1, y: 1 } });
  assert.equal(Lights.live.size, MAX_LIGHTS);
  assert.ok([...Lights.live.values()].some((l) => l.profile.kind === "flash"));
});

test("a map change, a stop and a player's own end leave nothing; a player can't stop another's light", () => {
  const id = Lights.play("alarm", { at: { x: 0, y: 0 } });
  assert.equal(sources.size, 1);
  Hooks.callAll("initializeLightSources", {});
  assert.equal(sources.size, 1);
  assert.equal(Lights.stop(id), true);
  assert.equal(sources.size, 0);
  now += 5000;
  Lights.play("alarm", { at: { x: 0, y: 0 } });
  Hooks.callAll("canvasTearDown", canvas);
  assert.deepEqual([sources.size, Lights.live.size, ticks.size], [0, 0, 0]);
  now += 5000;
  // A loop ends by itself, and a player's can't outstay the limit on theirs.
  Lights.play("alarm", { at: { x: 0, y: 0 } });
  const theirs = Lights.local({ ...emitted.at(-1).data, id: "p", key: null, delay: 400, life: 1e9 }, testUsers.player.id);
  assert.ok(theirs === null || theirs.life <= 15000);
  step(700000);
  assert.equal(sources.size, 0);
});

test("a light that can't be drawn is dropped, not left half made", () => {
  CONFIG.Canvas.lightSourceClass = class extends Source {
    initialize() {
      throw new Error("no shader");
    }
  };
  const warn = console.warn;
  console.warn = () => {};
  Lights.play("pistol", { at: { x: 0, y: 0 } });
  console.warn = warn;
  assert.deepEqual([sources.size, Lights.live.size], [0, 0]);
});

test("other modules' profiles: registered, played by name, sent whole so only the sender needs them", () => {
  assert.throws(() => Lights.registerProfile("bad", { keyframes: [] }));
  Lights.registerProfile("scan", { label: "Scanner", kind: "glow", keyframes: [{ at: 0, dim: 6, angle: 30, rotation: 0, color: "#0ff" }, { at: 2000, rotation: 360 }] });
  assert.ok(Lights.profiles().some((p) => p.id === "scan"));
  assert.ok(Lights.play("scan", { at: { x: 5, y: 5 }, rotation: 90 }));
  assert.equal(emitted.at(-1).data.profile.keyframes.length, 2);
  step(1000);
  assert.equal(Math.round([...sources.values()][0].data.rotation), 270);
  assert.equal(Lights.play("nope", { at: { x: 0, y: 0 } }), null);
});

test("an attack card's tag as a shot: its mode's rounds, or its burst's", () => {
  const a = { weapon: "smg", ranged: true, mode: "autofire", ammoType: "emp", silenced: true };
  assert.deepEqual(shotOf(a), { kind: "smg", ranged: true, flavor: null, ammoType: "emp", ammoVariety: "", mode: "autofire", rounds: 5, gap: 90, silenced: true });
  assert.equal(shotOf({ weapon: "assaultRifle", ranged: true, mode: "single", burst: { rounds: 3 } }).rounds, 3);
});
