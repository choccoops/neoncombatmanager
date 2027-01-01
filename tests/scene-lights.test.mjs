/** Neon Lights on placed lights: the timeline, its clock and its safety; the player on stand-in lights; the editor's draft and window. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerSettings, asGM, notes, missingKeys } from "./helpers/foundry.mjs";
import { LightSource, PlacedLight, Collection, lightCanvas, deprecated } from "./helpers/lights.mjs";

const M = "cpr-neon-combat-manager";
const Settings = await registerSettings();
const K = await import("../scripts/lights/keyframes.js");
const T = await import("../scripts/lights/timeline.js");
const P = await import("../scripts/lights/scene-presets.js");
const { Lights } = await import("../scripts/lights/lights.js");
const { SceneLights, MAX_PLACED } = await import("../scripts/lights/scene-lights.js");
const { LightEditor } = await import("../scripts/lights/light-editor.js");
const { Sources } = await import("../scripts/environment/sources.js");
const { Compat } = await import("../scripts/compat.js");
const { debounce } = await import("../scripts/util.js");

const BASE = { color: "#ffcc88", alpha: 0.5, luminosity: 0.5, dim: 12, bright: 6, angle: 360 };
const on = (def, base = BASE) => T.overBase(T.cleanTimeline(def), base);
const at = (def, ms, base) => K.sampleAt(on(def, base), ms);

/* ---------------------------------------- */
/*  Pure                                    */
/* ---------------------------------------- */

test("a timeline is made whole and sane, whatever's in the flags", () => {
  const loop = {};
  loop.self = loop;
  for (const bad of [null, undefined, 5, "x", [], {}, { keyframes: "no" }, { keyframes: [] }, { keyframes: [null, 3, []] }, { get keyframes() { throw new Error("no"); } }]) assert.equal(T.cleanTimeline(bad), null);
  const t = T.cleanTimeline({ v: 99, label: { toString: null }, duration: "NaN", mode: "constructor", phase: -5, startedAt: Infinity, keyframes: [
    { at: 900, dim: 1e99, bright: -4, angle: 0, alpha: "0.25", luminosity: -3, rotation: "abc", color: "red", hidden: "yes", ease: "toString", extra: loop },
    { at: "100", color: "#F0A", alpha: "", dim: null, bright: true, angle: [90], hidden: true, ease: { a: 1 } }, { at: {} }] });
  assert.deepEqual(t, { v: 1, label: "", duration: 900, mode: "loop", phase: 0, startedAt: 0, keyframes: [
    { at: 0, ease: "linear" }, { at: 100, ease: "linear", color: "#ff00aa", hidden: true }, { at: 900, ease: "linear", alpha: 0.25, luminosity: 0, dim: 2000, bright: 0, angle: 1 }] });
  assert.deepEqual(T.cleanTimeline(t), t, "clean already: the same");
  assert.equal(T.cleanTimeline({ keyframes: Array.from({ length: 5000 }, (_, i) => ({ at: i })) }).keyframes.length, T.MAX_FRAMES);
  assert.doesNotThrow(() => K.sampleAt(T.overBase(t, { dim: "x", color: 7, alpha: {} }), NaN));
});

test("what a keyframe leaves out is the light's own, and what none sets is never touched", () => {
  const def = { duration: 1000, keyframes: [{ at: 0, alpha: 1 }, { at: 500, dim: 20 }] };
  assert.deepEqual(T.tracksOf(T.cleanTimeline(def)), ["alpha", "dim"]);
  const s = at(def, 0);
  assert.deepEqual([s.alpha, s.dim, s.bright, s.color, s.rotation, s.hidden], [1, 12, 6, "#ffcc88", 0, undefined]);
  assert.deepEqual([at(def, 500).alpha, at(def, 500).dim], [0.5, 20]);
  assert.deepEqual([at(def, 250).alpha, at(def, 250).dim], [0.75, 16], "on the way between them");
  assert.equal(at(def, 750).dim, 16, "and back round to the start");
});

test("loop, there and back, and once then hold", () => {
  const ks = [{ at: 0, alpha: 0 }, { at: 1000, alpha: 1 }];
  const a = (mode, ms) => Math.round(at({ duration: 1000, mode, keyframes: ks }, ms).alpha * 1000) / 1000;
  assert.deepEqual([0, 250, 999.999, 1250].map((t) => a("loop", t)), [0, 0.25, 1, 0.25]);
  assert.deepEqual([0, 250, 1000, 1250, 1750, 2250].map((t) => a("pingpong", t)), [0, 0.25, 1, 0.75, 0.25, 0.25]);
  assert.deepEqual([-500, 0, 250, 1000, 99999].map((t) => a("once", t)), [0, 0, 0.25, 1, 1]);
  // A loop whose first keyframe isn't at the start has no seam.
  const late = { duration: 1000, keyframes: [{ at: 200, alpha: 0 }, { at: 600, alpha: 1 }] };
  assert.ok(Math.abs(at(late, 999.9).alpha - at(late, 0).alpha) < 0.001);
  assert.equal(Math.round(at(late, 0).alpha * 100), 33);
});

test("each way to the next keyframe: steady, eased, held; on and off always switch", () => {
  const mid = (ease, ms = 250) => at({ duration: 2000, keyframes: [{ at: 0, alpha: 0, ease }, { at: 1000, alpha: 1 }] }, ms).alpha;
  assert.equal(mid("linear"), 0.25);
  assert.equal(mid("quadInOut"), 0.125);
  assert.equal(mid("hold", 999), 0);
  assert.equal(mid("hold", 1000), 1);
  const blink = { duration: 1000, keyframes: [{ at: 0 }, { at: 400, hidden: true }] };
  assert.deepEqual([399, 400, 999].map((ms) => !!at(blink, ms).hidden), [false, true, true]);
});

test("colours go round by hue, not through gray; white and gray take the other's hue", () => {
  const chroma = (c) => Math.max(...K.channels(c)) - Math.min(...K.channels(c));
  for (const [a, b] of [["#ff0000", "#00ff00"], ["#ff2a6d", "#05d9e8"], ["#ffff00", "#0000ff"], ["#ff0000", "#00ffff"]]) {
    assert.equal(K.blendColor(a, b, 0), a);
    assert.equal(K.blendColor(a, b, 1), b);
    for (let t = 0.1; t < 1; t += 0.1) assert.ok(chroma(K.blendColor(a, b, t)) > 90, `${a} to ${b} at ${t}: ${K.blendColor(a, b, t)}`);
  }
  for (const c of ["#ff2a6d", "#05d9e8", "#808080", "#123456"]) for (const [i, v] of K.channels(K.blendColor(c, "#ffffff", 1e-9)).entries()) assert.ok(Math.abs(v - K.channels(c)[i]) <= 1, "there and back in Oklab");
  const [r, g, b] = K.channels(K.blendColor("#ffffff", "#ff0000", 0.5));
  assert.ok(r > g && Math.abs(g - b) < 40, "white to red is pink");
  assert.match(K.blendColor("#00ff00", "#0000ff", 0.5), /^#[0-9a-f]{6}$/);
});

test("a turn goes the long way round when it's written so", () => {
  const sweep = { duration: 4000, keyframes: [{ at: 0, angle: 40, rotation: 0 }, { at: 4000, angle: 40, rotation: 360 }] };
  assert.deepEqual([0, 1000, 2000, 3000].map((t) => at(sweep, t).rotation), [0, 90, 180, 270]);
  assert.equal(at({ duration: 1000, mode: "once", keyframes: [{ at: 0, rotation: 350 }, { at: 1000, rotation: 10 }] }, 500).rotation, 180);
  assert.equal(at({ duration: 1000, mode: "once", keyframes: [{ at: 0 }, { at: 1000, rotation: -720 }] }, 500).rotation, -360);
});

test("every client is at the same moment, by the shared clock; a phase runs later", () => {
  const p = on({ duration: 3000, phase: 500, keyframes: [{ at: 0 }] });
  const now = 1767139200123;
  assert.equal(T.elapsedAt(p, now), (now - 500) % 3000);
  assert.equal(T.elapsedAt(p, now + 3000 * 1e5), T.elapsedAt(p, now), "whenever they joined");
  assert.equal(T.elapsedAt(on({ duration: 3000, mode: "pingpong", keyframes: [{ at: 0 }] }), now), now % 6000);
  const once = on({ duration: 3000, mode: "once", startedAt: now, phase: 500, keyframes: [{ at: 0 }] });
  assert.deepEqual([now, now + 1000].map((t) => T.elapsedAt(once, t)), [-500, 500]);
  assert.equal(T.elapsedAt(p, NaN), 2500);
});

test("no placed light flashes faster than the cap, in any mode; slow ones are left alone", () => {
  const strobe = (ms, extra = {}) => ({ duration: ms, keyframes: [{ at: 0, alpha: 1, luminosity: 1, ease: "hold", ...extra }, { at: ms / 2, alpha: 0, luminosity: 0, ease: "hold" }] });
  const fast = [strobe(100), strobe(300), strobe(100, { color: "#ff0000" }), { duration: 120, keyframes: [{ at: 0, ease: "hold" }, { at: 60, hidden: true, ease: "hold" }] },
    { duration: 100, mode: "pingpong", keyframes: [{ at: 0, alpha: 0 }, { at: 100, alpha: 1 }] }, { duration: 200, keyframes: [{ at: 0, color: "#ff0000", ease: "hold" }, { at: 100, color: "#0000ff", ease: "hold" }] },
    // Beams that turn or swing too fast over the same spot.
    { duration: 200, keyframes: [{ at: 0, angle: 30, rotation: 0 }, { at: 200, angle: 30, rotation: 360 }] },
    { duration: 1000, keyframes: [{ at: 0, angle: 30, rotation: 0 }, { at: 1000, angle: 30, rotation: 7200 }] },
    { duration: 300, keyframes: [{ at: 0, angle: 30, rotation: 0 }, { at: 150, angle: 30, rotation: 90 }] }];
  for (const [i, def] of fast.entries()) for (const [mode, gap] of [["full", K.FLASH_GAP], ["reduced", K.SOFT_GAP]]) {
    const p = T.safePlaced(on(def), mode);
    assert.ok(p.slowed > 1, `${i} ${mode} slowed`);
    assert.ok(T.gapOf(p) >= gap - 1, `${i} ${mode}: ${T.gapOf(p)}`);
  }
  assert.equal(T.safePlaced(on(strobe(1000)), "full").slowed, 1);
  assert.equal(T.safePlaced(on(strobe(1000)), "off"), null);
  // Softened: a shallower swing, no steps.
  const soft = T.safePlaced(on(strobe(2000)), "reduced");
  assert.ok(soft.keyframes[0].alpha - soft.keyframes[1].alpha < 0.55);
  assert.equal(soft.keyframes[0].ease, "quadInOut");
  // A full circle can turn as it likes: nothing's seen of it.
  assert.equal(T.sweepGap(on({ duration: 50, keyframes: [{ at: 0, rotation: 0 }, { at: 50, rotation: 360 }] })), Infinity);
});

test("the presets: all sound, none slowed in full, on lamps of any size", () => {
  for (const id of P.PRESET_IDS) for (const base of [BASE, { ...BASE, color: null, dim: 3, bright: 0 }, { ...BASE, dim: 60, bright: 30, alpha: 0.1 }]) {
    const t = P.presetFor(id, base);
    assert.deepEqual(T.cleanTimeline(t), t, id);
    assert.equal(T.safePlaced(T.overBase(t, base), "full").slowed, 1, `${id}: ${T.gapOf(T.overBase(t, base))}`);
    assert.ok(T.safePlaced(T.overBase(t, base), "reduced"), id);
  }
  assert.equal(P.presetFor("constructor"), null);
  assert.equal(Math.max(...P.presetFor("beacon", BASE).keyframes.map((k) => k.dim)), 12, "its reach goes by the light's own");
  assert.ok(!T.tracksOf(P.presetFor("candle", BASE)).some((t) => T.SHAPE.includes(t)), "a flame costs no shapes");
  assert.deepEqual(P.cleanPresets([null, { id: "a" }, { id: "b", label: {}, timeline: { keyframes: [{ at: 0 }] } }, { id: "b", timeline: { keyframes: [{ at: 0 }] } }]).map((p) => [p.id, p.label]), [["b", "b"]]);
});

test("its shape is worked out again for its reach, beam and direction alone", () => {
  const a = { dim: 600, bright: 300, angle: 60, rotation: 359.9, alpha: 0.5, color: "#ff0000", disabled: false };
  assert.equal(T.shapeChanged(a, { ...a, alpha: 1, color: "#00ff00", luminosity: 1 }), false);
  assert.equal(T.shapeChanged(a, { ...a, rotation: 0.05 }), false, "across north");
  assert.equal(T.shapeChanged(a, { ...a, dim: 601 }), false, "too little to see");
  for (const c of [{ dim: 610 }, { bright: 290 }, { angle: 62 }, { rotation: 2 }, { disabled: true }]) assert.equal(T.shapeChanged(a, { ...a, ...c }), true, JSON.stringify(c));
  assert.equal(T.shapeChanged({ ...a, disabled: true }, { ...a, disabled: true, dim: 10 }), false, "not while it's dark");
  assert.equal(T.shapeChanged(null, a), true);
  assert.equal(T.sightChanged(a, { ...a, rotation: 1 }), false);
  assert.equal(T.sightChanged(a, { ...a, rotation: 5 }), true);
});

test("the watch: a quick rise asks, a slow one doesn't, and a refused one waits", () => {
  const p = on({ duration: 1000, keyframes: [{ at: 0, alpha: 1 }, { at: 500, alpha: 0 }] });
  const look = (alpha) => ({ ...T.ownLook(BASE), alpha });
  let asked = 0;
  let yes = true;
  const ask = () => (asked++, yes);
  const w = new T.FlashWatch(p, T.placedLevel(look(0)));
  for (let i = 0; i <= 100; i++) assert.ok(w.pass(look(i / 100), i * 40, ask));
  assert.equal(asked, 0, "four seconds to rise: a swell");
  w.pass(look(0), 4033, ask);
  yes = false;
  assert.equal(w.pass(look(1), 4066, ask), false);
  assert.equal(w.pass(look(1), 4100, ask), false, "asks again");
  yes = true;
  assert.equal(w.pass(look(1), 4133, ask), true);
  assert.equal(asked, 3);
  w.pass(look(0.97), 4166, ask);
  w.pass(look(1), 4200, ask);
  assert.equal(asked, 3, "once for one flash");
  w.pass(look(0.2), 4233, ask);
  assert.ok(w.pass(look(0.21), 4266, ask));
  assert.equal(asked, 3, "nor for falling");
});

test("calls that never stop still get through, when a longest wait is given", async () => {
  let n = 0;
  const fn = debounce(() => n++, 30, { max: 60 });
  const plain = debounce(() => (n += 100), 30);
  for (let i = 0; i < 20; i++) {
    fn();
    plain();
    await new Promise((r) => setTimeout(r, 10));
  }
  fn.cancel();
  plain.cancel();
  assert.ok(n >= 2 && n < 100, String(n));
});

/* ---------------------------------------- */
/*  The player, on stand-in lights          */
/* ---------------------------------------- */

let now = 1000;
let server = 1767139200000;
let ticks;
let updates;
let sources;
let written;

let stage;

const applied = (o, path, v) => {
  const keys = path.split(".");
  const last = keys.pop();
  const into = keys.reduce((x, k) => (x[k] ??= {}), o);
  if (last.startsWith("-=")) delete into[last.slice(2)];
  else into[last] = v;
};

function light(id, { config = {}, ...data } = {}) {
  const doc = {
    id, documentName: "AmbientLight", parent: canvas.scene, x: 500, y: 500, rotation: 0, hidden: false, flags: {},
    config: { ...BASE, darkness: { min: 0, max: 1 }, negative: false, animation: { type: "torch" }, ...config }, ...data
  };
  doc.object = new PlacedLight(doc);
  canvas.scene.lights.set(id, doc);
  doc.object.initializeLightSource();
  return doc;
}
const src = (doc) => doc.object.lightSource;
const step = (ms) => {
  now += ms;
  server += ms;
  stage.frame();
};
const PULSE = { duration: 1000, keyframes: [{ at: 0, alpha: 0.2 }, { at: 500, alpha: 0.8 }] };

SceneLights.init();
Lights.now = () => now;
SceneLights.server = () => server;

beforeEach(async () => {
  asGM(true);
  await Settings.set("lightsMode", "full");
  await Settings.set("lightPresets", []);
  LightEditor.forget();
  SceneLights.live.clear();
  SceneLights.previews.clear();
  SceneLights.rest();
  Object.assign(SceneLights, { _mode: null, _down: false, over: 0, clipboard: null, _sight: -Infinity });
  SceneLights._told.clear();
  Lights.gate.clear();
  CONFIG.Canvas = { lightSourceClass: LightSource };
  deprecated.length = 0;
  now += 100000;
  // On a whole second, so that a timeline of a second starts here.
  server = Math.ceil(server / 60000) * 60000;
  written = [];
  const lights = new Collection();
  const scene = { id: "s1", grid: { size: 100 }, lights, async updateEmbeddedDocuments(type, list) {
    written.push(...list);
    for (const { _id, ...change } of list) {
      const doc = lights.get(_id);
      for (const [k, v] of Object.entries(change)) applied(doc, k, v);
      // Foundry sets the light up again on any update, its flags' too.
      doc.object.initializeLightSource();
      Hooks.callAll("updateAmbientLight", doc, change, {}, "gm1");
    }
  } };
  stage = lightCanvas({ scene });
  ({ ticks, updates } = stage);
  sources = canvas.effects.lightSources;
});

/** A light's window or a drag: its stand-in out, the light's own source off. */
function standIn(doc, change = {}) {
  const stand = doc.object.clone(change);
  stand.initializeLightSource();
  doc.object.initializeLightSource({ deleted: true });
  return stand;
}
/** And back: as Foundry does when the window closes or the drag ends. */
function standDown(doc, stand) {
  stand.destroySource();
  doc.object.initializeLightSource();
}

test("it plays on the light's own source, in step with the clock, and writes nothing", async () => {
  const doc = light("a");
  const other = light("b");
  assert.equal(await SceneLights.set(doc, PULSE), 1);
  written.length = 0;
  const saved = JSON.stringify({ ...doc, object: null, parent: null });
  step(40);
  step(210);
  assert.ok(Math.abs(src(doc).data.alpha - 0.5) < 1e-9, "250 ms in");
  assert.equal(src(doc).data.animation.type, null, "Foundry's own animation is held");
  step(250);
  assert.ok(Math.abs(src(doc).data.alpha - 0.8) < 1e-9);
  assert.equal(src(doc).layers.coloration.shader.uniforms.colorationAlpha, 1.6, "and the shaders have it");
  assert.equal(JSON.stringify({ ...doc, object: null, parent: null }), saved);
  assert.deepEqual(written, []);
  assert.deepEqual([src(other).shapes, src(other).data.alpha], [1, 0.5], "a plain light is left alone");
  await SceneLights.clear(doc);
  assert.deepEqual([src(doc).data.alpha, src(doc).data.animation.type, doc.flags[M].animation], [0.5, "torch", undefined], "its saved self again");
  assert.equal(ticks.length, 0, "nothing runs with nothing to play");
});

test("colour and brightness cost no shape and no refresh; reach and direction do, and not every frame", async () => {
  const lamp = light("a");
  const beam = light("b");
  await SceneLights.set(lamp, { duration: 2000, keyframes: [{ at: 0, alpha: 0.2, luminosity: 0.2, color: "#ff0000" }, { at: 1000, alpha: 0.8, luminosity: 0.6, color: "#0000ff" }] });
  step(40);
  const before = src(lamp).shapes;
  updates.length = 0;
  for (let i = 0; i < 100; i++) step(16);
  assert.equal(src(lamp).shapes, before);
  assert.deepEqual(updates, []);
  await SceneLights.set(beam, "lighthouse");
  step(40);
  const turned = src(beam).shapes;
  updates.length = 0;
  for (let i = 0; i < 100; i++) step(16);
  const shapes = src(beam).shapes - turned;
  assert.ok(shapes > 20 && shapes <= 1600 / 33 + 1, `${shapes} in 1.6 s`);
  const sight = updates.filter((u) => u.refreshVision).length;
  assert.ok(sight > 5 && sight <= 17, `${sight} for sight`);
});

test("a light switched off, outside its darkness, or off in its timeline isn't drawn; the tab away, nothing moves", async () => {
  const doc = light("a", { config: { darkness: { min: 0.4, max: 1 } } });
  await SceneLights.set(doc, { duration: 2000, keyframes: [{ at: 0, alpha: 0.9 }, { at: 1000, hidden: true }] });
  step(40);
  assert.equal(src(doc).data.disabled, false);
  step(1000);
  assert.equal(src(doc).data.disabled, true, "off from that keyframe");
  step(1000);
  assert.equal(src(doc).data.disabled, false);
  doc.hidden = true;
  doc.object.initializeLightSource();
  step(40);
  const n = src(doc).shapes;
  for (let i = 0; i < 60; i++) step(40);
  assert.deepEqual([src(doc).data.disabled, src(doc).shapes], [true, n]);
  doc.hidden = false;
  canvas.environment.darknessLevel = 0.1;
  doc.object.initializeLightSource();
  for (let i = 0; i < 60; i++) step(40);
  assert.equal(src(doc).data.disabled, true);
  canvas.environment.darknessLevel = 0.9;
  doc.object.initializeLightSource();
  step(40);
  assert.equal(src(doc).data.disabled, false);
  const doc2 = globalThis.document;
  globalThis.document = { hidden: true };
  const { alpha } = src(doc).data;
  step(300);
  assert.equal(src(doc).data.alpha, alpha);
  globalThis.document = doc2;
});

test("Foundry sets a light up again (edited, a wall): it goes on from the new settings; dragged, on its stand-in", async () => {
  const doc = light("a");
  await SceneLights.set(doc, { duration: 2000, keyframes: [{ at: 0, alpha: 0.9 }, { at: 1000, alpha: 0.3, dim: 10 }] });
  step(40);
  doc.config.dim = 30;
  doc.object.initializeLightSource();
  assert.equal(src(doc).data.animation.type, "torch");
  // Brighter than it was a moment ago, so it may have to wait for the flash cap.
  for (let i = 0; i < 25; i++) step(16);
  assert.equal(src(doc).data.animation.type, null);
  assert.ok(Math.abs(src(doc).data.dim - 50 * (30 - 20 * 0.44)) < 20, `from its new reach: ${src(doc).data.dim}`);
  // Foundry takes the light's own source off while its stand-in is out.
  const stand = standIn(doc, { x: 900 });
  step(40);
  assert.equal(stand.lightSource.data.animation.type, null);
  assert.deepEqual([stand.lightSource.data.x, sources.size], [900, 1]);
  stand.destroySource();
  step(40);
  assert.equal(SceneLights.live.get("a").drawn, null, "none out: nothing to draw on");
  doc.object.initializeLightSource();
  step(40);
  assert.equal(src(doc).data.animation.type, null, "and on, from where it was put down");
});

test("deleted, or the scene left: nothing goes on", async () => {
  const doc = light("a");
  await SceneLights.set(doc, PULSE);
  step(40);
  canvas.scene.lights.delete("a");
  sources.clear();
  Hooks.callAll("deleteAmbientLight", doc);
  assert.deepEqual([SceneLights.live.size, ticks.length], [0, 0]);
  const two = light("b");
  await SceneLights.set(two, PULSE);
  Hooks.callAll("canvasTearDown", canvas);
  Hooks.callAll("updateAmbientLight", two, {});
  assert.deepEqual([SceneLights.live.size, ticks.length], [0, 0]);
  Hooks.callAll("canvasReady", canvas);
  assert.equal(SceneLights.live.size, 1);
});

test("a player's setting: off shows the saved light, softened a gentler one; Foundry's own switch counts", async () => {
  const doc = light("a");
  await SceneLights.set(doc, { duration: 4000, keyframes: [{ at: 0, alpha: 0 }, { at: 2000, alpha: 1 }] });
  const reach = () => {
    const seen = [];
    for (let i = 0; i < 110; i++) {
      step(40);
      seen.push(src(doc).data.alpha);
    }
    return Math.max(...seen) - Math.min(...seen);
  };
  assert.ok(reach() > 0.95);
  await Settings.set("lightsMode", "reduced");
  step(40);
  assert.ok(reach() < 0.55);
  await Settings.set("lightsMode", "off");
  step(40);
  assert.deepEqual([src(doc).data.alpha, src(doc).data.animation.type, reach()], [0.5, "torch", 0]);
  await Settings.set("lightsMode", "full");
  game.settings.register("core", "lightAnimation", { default: false });
  step(40);
  assert.equal(reach(), 0);
  await game.settings.set("core", "lightAnimation", true);
});

test("all the lights on a screen keep to three flashes a second, muzzle flashes with them", async () => {
  const docs = Array.from({ length: 10 }, (_, i) => light(`l${i}`));
  for (const [i, d] of docs.entries()) await SceneLights.set(d, { duration: 700 + i * 37, phase: i * 90, keyframes: [{ at: 0, alpha: 1, luminosity: 1, ease: "hold" }, { at: 300, alpha: 0, luminosity: 0, ease: "hold" }] });
  const rises = [];
  // From the first frame on: a flash in it counts.
  const last = new Map(docs.map((d) => [d, src(d).data.alpha]));
  for (let i = 0; i < 1500; i++) {
    step(16);
    for (const d of docs) {
      const v = src(d).data.alpha;
      if (v - last.get(d) > 0.1 && !(now - rises.at(-1) <= 30)) rises.push(now);
      last.set(d, v);
    }
  }
  assert.ok(rises.length > 20, "they do flash");
  for (const t of rises) assert.ok(rises.filter((x) => x >= t && x < t + 1000).length <= 3);
  assert.ok(Lights.gate.slots.length > 0, "the same gate the shots ask");
});

test("more than play at once: the first ones do, the GM is told once, and shots keep their own room", async () => {
  for (let i = 0; i < MAX_PLACED + 3; i++) light(`l${i}`, { flags: { [M]: { animation: PULSE } } });
  canvas.scene.lights.get("l0").hidden = true;
  Hooks.callAll("canvasReady", canvas);
  notes.length = 0;
  for (let i = 0; i < 20; i++) step(40);
  const playing = [...SceneLights.live.values()].filter((e) => e.drawn).map((e) => e.id);
  assert.equal(playing.length, MAX_PLACED);
  assert.ok(playing.includes(`l${MAX_PLACED}`) && !playing.includes(`l${MAX_PLACED + 1}`), "one that's off takes no room");
  assert.equal(notes.filter(([k]) => k === "warn").length, 1);
  assert.equal(SceneLights.over, 2);
  assert.equal(Lights.live.size, 0);
  assert.ok(Lights.room({ kind: "flash" }));
});

test("one turn works out only so many shapes, and every light gets its share", async () => {
  const docs = Array.from({ length: 20 }, (_, i) => light(`l${i}`));
  await SceneLights.set(docs, "lighthouse");
  for (let i = 0; i < 10; i++) step(16);
  const start = docs.map((d) => src(d).shapes);
  const sum = () => docs.reduce((n, d) => n + src(d).shapes, 0);
  let was = sum();
  for (let i = 0; i < 100; i++) {
    step(16);
    assert.ok(sum() - was <= 6);
    was = sum();
  }
  const got = docs.map((d, i) => src(d).shapes - start[i]);
  assert.ok(Math.min(...got) > 20 && Math.max(...got) - Math.min(...got) <= 10, got.join());
});

test("its window open, its stand-in plays; saved from the editor meanwhile, the plain light doesn't shine under it", async () => {
  const doc = light("a");
  await SceneLights.set(doc, PULSE);
  step(40);
  const stand = standIn(doc);
  await SceneLights.set(doc, { duration: 2000, keyframes: [{ at: 0, alpha: 0.2, color: "#00ff00" }, { at: 1000, alpha: 0.4 }] });
  assert.equal(sources.size, 2, "Foundry puts the light's own back");
  for (let i = 0; i < 30; i++) step(40);
  assert.deepEqual([...sources.keys()], ["AmbientLight.a.preview"]);
  assert.ok(stand.lightSource.data.alpha < 0.45);
  // Taken off with the window still open: one plain light, not two.
  await SceneLights.clear(doc);
  assert.equal(sources.size, 1);
  assert.deepEqual([stand.lightSource.data.alpha, stand.lightSource.data.animation.type], [0.5, "torch"]);
  standDown(doc, stand);
  step(40);
  assert.deepEqual([...sources.keys()], ["AmbientLight.a"]);
});

test("dragged while it's off in its timeline: the stand-in plays, and the light's own stays dark", async () => {
  const doc = light("a");
  await SceneLights.set(doc, { duration: 2000, keyframes: [{ at: 0, hidden: true }, { at: 1000, alpha: 0.9 }] });
  step(40);
  assert.equal(src(doc).data.disabled, true);
  const stand = standIn(doc, { x: 900 });
  for (let i = 0; i < 30; i++) step(40);
  assert.deepEqual([stand.lightSource.active, sources.size], [true, 1], "Foundry leaves a disabled one on; it's taken off");
  standDown(doc, stand);
  for (let i = 0; i < 60; i++) step(40);
  assert.equal(SceneLights.live.get("a").source, src(doc));
});

test("Foundry's own animation is held with its shaders, and both come back, whenever the light is off", async () => {
  const kinds = (doc) => Object.values(src(doc).layers).map((l) => l.shader?.kind);
  // It starts off: the change of animation may only be made once it's lit.
  const doc = light("a");
  step(40);
  assert.deepEqual(kinds(doc), ["torch", "torch", "torch"]);
  await SceneLights.set(doc, { duration: 2000, keyframes: [{ at: 0, hidden: true }, { at: 1000, alpha: 0.9 }] });
  step(40);
  assert.equal(src(doc).data.disabled, true);
  for (let i = 0; i < 30; i++) step(40);
  assert.deepEqual(kinds(doc), ["plain", "plain", "plain"]);
  stage.animated.clear();
  step(40);
  assert.equal(stage.animated.size, 0, "Foundry doesn't animate it too");
  // Switched off by the GM, the animation taken off, then switched on.
  const turn = (hidden) => {
    doc.hidden = hidden;
    doc.object.initializeLightSource();
  };
  turn(true);
  step(40);
  await SceneLights.clear(doc);
  turn(false);
  step(40);
  assert.deepEqual([src(doc).data.animation.type, ...kinds(doc)], ["torch", "torch", "torch", "torch"]);
  // The same with no frame between.
  await SceneLights.set(doc, PULSE);
  for (let i = 0; i < 10; i++) step(40);
  assert.equal(kinds(doc)[0], "plain");
  turn(true);
  await SceneLights.clear(doc);
  turn(false);
  step(40);
  assert.equal(kinds(doc)[0], "torch");
});

test("every frame is whole: an outline at its own size, and each layer on the map that has something to show", async () => {
  const size = light("size");
  const glow = light("glow");
  const gray = light("gray", { config: { color: null, animation: { type: null } } });
  await SceneLights.set(size, { duration: 2000, keyframes: [{ at: 0, dim: 12, bright: 6 }, { at: 1000, dim: 4, bright: 2 }] });
  await SceneLights.set(glow, { duration: 2000, keyframes: [{ at: 0, luminosity: 0.5, ease: "hold" }, { at: 500, luminosity: 0.7 }, { at: 1000, luminosity: 0.5, ease: "hold" }] });
  await SceneLights.set(gray, { duration: 2000, keyframes: [{ at: 0, color: "#ff0000" }, { at: 1000, color: "#0000ff" }] });
  step(16);
  stage.torn.length = 0;
  const seen = new Set();
  for (let i = 0; i < 250; i++) {
    step(16);
    seen.add(stage.onMap.get(src(glow)).includes("background"));
  }
  assert.deepEqual(stage.torn, []);
  assert.deepEqual([...seen].sort(), [false, true], "the background layer came and went");
  assert.ok(stage.onMap.get(src(gray)).includes("coloration"), "a light with no colour of its own gets one");
});

test("a light with a priority takes the darkness it holds back along as it changes, and only then", async () => {
  const doc = light("a", { config: { priority: 2 } });
  await SceneLights.set(doc, "lighthouse");
  step(40);
  const asked = () => {
    updates.length = 0;
    for (let i = 0; i < 30; i++) step(40);
    return updates.filter((u) => u.refreshEdges && u.initializeLighting && u.initializeVision).length;
  };
  assert.equal(asked(), 0, "no darkness on the map");
  canvas.effects.darknessSources.set("d", {});
  const n = asked();
  assert.ok(n > 5 && n <= 13, String(n));
  assert.equal(src(doc).data.animation.type, null, "its animation goes on through it");
});

test("the scene's global light isn't a lamp, and nothing Foundry warns about is asked", () => {
  const everywhere = new LightSource({ sourceId: "globalLight" });
  everywhere.initialize({ dim: 12000 });
  everywhere.add();
  canvas.environment.globalLightSource = everywhere;
  canvas.scene.environment = { darknessLevel: 1, globalLight: { enabled: true, darkness: { max: 0.3 } } };
  const asked = [];
  canvas.effects.testInsideDarkness = (...a) => (asked.push(a), false);
  assert.equal(Sources.lightAt({ x: 3000, y: 3000, width: 1, height: 1, elevation: 4, parent: canvas.scene }), "dark", "too dark for it");
  assert.deepEqual(asked, [[{ x: 3050, y: 3050, elevation: 4 }]]);
  light("a");
  assert.equal(Compat.lightSources().length, 1);
  assert.deepEqual(deprecated, []);
});

test("the visibility penalties go by the light as it's saved, lit or not at this moment", async () => {
  const doc = light("a");
  await SceneLights.set(doc, { duration: 2000, keyframes: [{ at: 0, hidden: true }, { at: 1000, dim: 1, bright: 1 }] });
  const token = { x: 650, y: 450, width: 1, height: 1, elevation: 0, parent: canvas.scene };
  canvas.scene.environment = { darknessLevel: 1 };
  const without = new Set();
  for (let i = 0; i < 60; i++) {
    step(40);
    without.add(Sources.lightAt(token));
  }
  assert.deepEqual([...without], ["bright"]);
  assert.equal(Compat.lightSources().length <= 1, true);
});

test("broken flags, or a light that can't be drawn, never stop the rest", async () => {
  light("bad", { flags: { [M]: { animation: { keyframes: [{ at: NaN, dim: {} }], mode: 7 } } } });
  light("worse", { flags: { [M]: { animation: "boom" } } });
  const broken = light("broken", { flags: { [M]: { animation: { keyframes: [{ at: 0, dim: 3 }] } } } });
  const good = light("good", { flags: { [M]: { animation: PULSE } } });
  const init = src(broken).initialize;
  src(broken).initialize = function (d) {
    if (d.dim === 150) throw new Error("no shader");
    init.call(this, d);
  };
  Hooks.callAll("canvasReady", canvas);
  const warn = console.warn;
  let said = 0;
  console.warn = () => said++;
  step(40);
  step(460);
  step(40);
  console.warn = warn;
  assert.equal(said, 1, "said once, not every frame");
  assert.ok(src(good).data.alpha > 0.7);
});

/* ---------------------------------------- */
/*  The GM's side                           */
/* ---------------------------------------- */

test("players can't write: not through the API, and they're offered no buttons", async () => {
  const doc = light("a", { flags: { [M]: { animation: PULSE } } });
  asGM(false);
  SceneLights.clipboard = PULSE;
  assert.deepEqual([await SceneLights.set(doc, PULSE), await SceneLights.clear(doc), await SceneLights.paste(doc), await SceneLights.edit(doc), await SceneLights.copy(doc), await SceneLights.savePreset("x", PULSE)], [0, 0, 0, null, null, null]);
  assert.deepEqual(written, []);
  const controls = [];
  Hooks.callAll("getHeaderControlsAmbientLightConfig", { document: doc }, controls);
  assert.deepEqual(controls, []);
  const tools = { lighting: { tools: {} } };
  Hooks.callAll("getSceneControlButtons", tools);
  assert.ok(Object.values(tools.lighting.tools).every((t) => t.visible === false));
  asGM(true);
  Hooks.callAll("getHeaderControlsAmbientLightConfig", { document: doc }, controls);
  assert.equal(controls.length, 1);
});

test("copy and paste, to one light or several, in step or one after another", async () => {
  const [a, b, c] = ["a", "b", "c"].map((id) => light(id));
  await SceneLights.set(a, { ...PULSE, label: "Pulse" });
  // v13's lights can't be selected: the one under the pointer.
  canvas.lighting.hover = a.object;
  assert.ok(await SceneLights.copy());
  assert.equal(await SceneLights.paste([b, c], { stagger: 250 }), 2);
  assert.deepEqual([b, c].map((d) => SceneLights.of(d).phase), [0, 250]);
  assert.deepEqual(SceneLights.of(c).keyframes, SceneLights.of(a).keyframes);
  // Without lights given: asked, with that one ticked.
  const { prompt } = Compat.DialogV2;
  let asked = "";
  Compat.DialogV2.prompt = async (o) => {
    asked = o.content;
    return { ids: ["b"], stagger: 0 };
  };
  SceneLights.clipboard = { ...SceneLights.clipboard, label: "New" };
  assert.equal(await SceneLights.paste(), 1);
  Compat.DialogV2.prompt = prompt;
  assert.match(asked, /value="a" checked/);
  assert.equal(SceneLights.of(b).label, "New");
  assert.rejects(SceneLights.set(a, "nope"));
});

test("one that plays once starts when it's put on, and again when the light is switched on", async () => {
  const doc = light("a");
  await SceneLights.set(doc, { duration: 1000, mode: "once", keyframes: [{ at: 0, alpha: 0.1 }, { at: 1000, alpha: 0.9 }] });
  assert.equal(SceneLights.of(doc).startedAt, server);
  for (let i = 0; i < 40; i++) step(40);
  assert.equal(src(doc).data.alpha, 0.9);
  const change = { hidden: false };
  Hooks.call("preUpdateAmbientLight", { ...doc, hidden: true }, change);
  assert.equal(change.flags[M].animation.startedAt, server);
  const other = { hidden: false };
  Hooks.call("preUpdateAmbientLight", { ...doc, hidden: true, flags: { [M]: { animation: PULSE } } }, other);
  assert.deepEqual(other, { hidden: false }, "a loop needs none");
});

test("my presets are kept in the world, one to a name", async () => {
  const id = await SceneLights.savePreset(" Bar sign ", { ...PULSE, phase: 900 });
  assert.equal(await SceneLights.savePreset("bar SIGN", { ...PULSE, duration: 3000 }), id);
  assert.equal(SceneLights.mine().length, 1);
  assert.deepEqual([SceneLights.preset(id).duration, SceneLights.preset(id).phase], [3000, 0]);
  assert.ok(SceneLights.presets().some((p) => p.id === id && p.mine));
  await SceneLights.deletePreset(id);
  assert.equal(SceneLights.mine().length, 0);
});

test("another module's old animation is pointed out, its keys logged once, and left as it was", async () => {
  const old = { something: { keys: [{ at: 1 }] } };
  const doc = light("a", { flags: { "df-active-lights": old } });
  const before = JSON.stringify(old);
  const info = console.info;
  const said = [];
  console.info = (...a) => said.push(a.join(" "));
  const app = LightEditor.open(doc);
  app.notes();
  console.info = info;
  assert.equal(said.length, 1);
  assert.match(said[0], /something/);
  assert.ok(app.notes().some((n) => /older animation/.test(n)));
  await SceneLights.set(doc, PULSE);
  await SceneLights.clear(doc);
  assert.equal(JSON.stringify(doc.flags["df-active-lights"]), before);
});

test("the editor shows its draft on the map here alone, until it's saved", async () => {
  const doc = light("a");
  const app = LightEditor.open(doc);
  assert.equal(LightEditor.open(doc), app, "one for each light");
  const [k1, k2] = app.draft.keyframes.map((k) => k.key);
  const form = { label: "Mine", duration: "2", mode: "loop", phase: "0", [`at-${k1}`]: "1.5", [`ease-${k1}`]: "hold", [`alpha-${k1}`]: "0.9", [`alpha-${k2}`]: "", [`at-${k2}`]: "0", [`ease-${k2}`]: "hold", [`colored-${k2}`]: true, [`color-${k2}`]: "#00ff00", [`color-${k1}`]: "#123456", [`hidden-${k1}`]: false };
  app.read((n) => form[n]);
  assert.deepEqual(app.timeline().keyframes, [{ at: 0, ease: "hold", color: "#00ff00" }, { at: 1500, ease: "hold", alpha: 0.9 }], "in order; blanks left out");
  assert.equal(app.dirty, true);
  app.show();
  step(40);
  assert.equal(src(doc).data.color, 0x00ff00);
  assert.deepEqual(written, []);
  // Held at a keyframe.
  app.still = k1;
  app.show();
  step(40);
  assert.equal(src(doc).data.alpha, 0.9);
  app.still = null;
  app.add(0);
  assert.deepEqual(app.draft.keyframes.map((k) => k.at), [0, 750, 1500]);
  assert.equal(new Set(app.draft.keyframes.map((k) => k.key)).size, 3);
  await app.close();
  assert.deepEqual([src(doc).data.alpha, SceneLights.live.size, written.length], [0.5, 0, 0], "closed: as it was");
});

test("the editor's window: every field has a name of its own and a label, and no text is missing", async () => {
  const doc = light("a", { config: { negative: true }, hidden: true });
  await SceneLights.set(doc, { ...PULSE, mode: "once", duration: 100, keyframes: [{ at: 0, alpha: 1, ease: "hold" }, { at: 50, alpha: 0, luminosity: 0, ease: "circInOut" }] });
  const app = LightEditor.open(doc);
  const html = await Compat.renderTemplate(`modules/${M}/templates/light-editor.hbs`, await app._prepareContext());
  const names = [...html.matchAll(/<(?:input|select|button)[^>]* name="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(names).size, names.length);
  for (const [tag] of html.matchAll(/<(?:input|select)[^>]*>/g)) assert.ok(/aria-label="[^"]+"/.test(tag) || /name="(preset|label|duration|mode|phase)"/.test(tag), tag);
  assert.ok(!/NEONCOMBAT\./.test(html.replace(/data-tooltip="[^"]*"/g, "")), "all in words");
  for (const e of Object.keys(K.EASE)) assert.notEqual(game.i18n.localize(`NEONCOMBAT.PlacedLights.Ease.${e}`), `NEONCOMBAT.PlacedLights.Ease.${e}`);
  for (const p of SceneLights.presets()) assert.ok(!p.label.startsWith("NEONCOMBAT"), p.id);
  assert.deepEqual([...missingKeys].filter((k) => k.includes("PlacedLights")), []);
  await app.close({ force: true });
});
