import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { L, esc } from "../util.js";
import { FLASH_GAP, SOFT_GAP, sampleAt } from "./keyframes.js";
import { Lights } from "./lights.js";
import { cleanTimeline, overBase, ownLook, elapsedAt, safePlaced, placedLevel, FlashWatch, shapeChanged, sightChanged, tracksOf } from "./timeline.js";
import { PRESET_IDS, presetFor, cleanPresets } from "./scene-presets.js";

/** The flag on an Ambient Light that holds its animation. */
export const ANIMATION = "animation";
/** Where DF Active Lights kept its own. */
export const LEGACY = "df-active-lights";
/** Animated lights that play at once on a scene, in the order the scene has them; the rest stay as they're saved. */
export const MAX_PLACED = 24;
/** How often a light is redrawn (ms), and how many may have their shape against the walls worked out in one go. */
const FRAME = 33;
const SHAPES_A_TICK = 6;
const PLANS_A_TICK = 3;
/** How often the lights may have what tokens see worked out again (ms). */
const SIGHT = 100;
/** Foundry's own animation is held while ours plays: the two would pull at the same light, past the flash cap. */
const STILL = { type: null, speed: 5, intensity: 5, reverse: false };
const PAINT = ["color", "alpha", "luminosity"];

const plain = (v) => (v === null || v === undefined ? null : typeof v === "object" ? v.valueOf() : v);
const isLight = (d) => d?.documentName === "AmbientLight";

/**
 * Neon Lights on placed lights: a timeline of keyframes a GM keeps on an Ambient Light (in its flags), played
 * by each client on that light's own source. The document is never written while it plays. Every client reads
 * the same timeline against the server's clock, so they agree with nothing sent between them.
 */
export const SceneLights = {
  /** light id -> { id, doc, timeline, still, ... }: every light on the viewed scene with something to play. */
  live: new Map(),
  /** light id -> { timeline, still }: what an open editor is trying out, on this client alone. */
  previews: new Map(),
  /** What was copied last: a timeline. */
  clipboard: null,
  /** How many lights with an animation had no room, last time round. */
  over: 0,
  /** Does changing only the uniforms work for color, alpha, luminosity? null: not tried yet. */
  cheap: { color: null, alpha: null, luminosity: null },
  /** Injected in tests. */
  server: () => Compat.serverTime,
  _told: new Set(),
  _ticking: null,
  _mode: null,
  _sight: -Infinity,

  init() {
    Hooks.on("canvasReady", () => {
      this._down = false;
      this.sync();
    });
    Hooks.on("canvasTearDown", () => {
      this._down = true;
      this.live.clear();
      this.rest();
    });
    for (const h of ["createAmbientLight", "updateAmbientLight", "deleteAmbientLight"]) Hooks.on(h, (doc) => doc.parent === canvas?.scene && this.sync());
    Hooks.on(`${MODULE_ID}.lightsChanged`, () => (this._mode = null));
    // One that plays once plays again when it's switched on. Written along with the change, by whoever makes it.
    Hooks.on("preUpdateAmbientLight", (doc, changed) => {
      if (changed?.hidden !== false || !doc.hidden || this.of(doc)?.mode !== "once") return;
      if (foundry.utils.hasProperty(changed, `flags.${MODULE_ID}`)) return;
      foundry.utils.setProperty(changed, `flags.${MODULE_ID}.${ANIMATION}.startedAt`, Math.round(this.server()));
    });
    Hooks.on("getHeaderControlsAmbientLightConfig", (app, controls) => {
      if (!game.user?.isGM || !isLight(app.document)) return;
      controls.unshift({ label: `${LANG}.PlacedLights.Animate`, icon: "fa-solid fa-film", action: "ncmAnimateLight", onClick: () => this.edit(app.document) });
    });
    Hooks.on("renderAmbientLightConfig", (app, html) => this.configButton(app, html));
    Hooks.on("getSceneControlButtons", (controls) => Compat.addSceneTools(controls, [
      { name: "ncm-animate-light", title: `${LANG}.PlacedLights.Tool`, icon: "fa-solid fa-film", visible: !!game.user?.isGM, onClick: () => this.edit() },
      { name: "ncm-copy-light", title: `${LANG}.PlacedLights.CopyTool`, icon: "fa-solid fa-copy", visible: !!game.user?.isGM, onClick: () => this.copy() },
      { name: "ncm-paste-light", title: `${LANG}.PlacedLights.PasteTool`, icon: "fa-solid fa-paste", visible: !!game.user?.isGM, onClick: () => this.paste() }
    ], "lighting"));
  },

  /* ---------------------------------------- */
  /*  What's on a light                       */
  /* ---------------------------------------- */

  /** A light's animation as it's saved (made sane), or null. */
  of(light) {
    return cleanTimeline((light?.document ?? light)?.flags?.[MODULE_ID]?.[ANIMATION]);
  },

  /** The flags another module's animation left on a light, or null; their keys go to the console, once. */
  legacyOf(light) {
    const old = (light?.document ?? light)?.flags?.[LEGACY];
    if (!old || typeof old !== "object" || !Object.keys(old).length) return null;
    if (!this._logged) {
      this._logged = true;
      const keys = (o, depth = 0) => (o && typeof o === "object" ? Object.fromEntries(Object.entries(o).slice(0, 40).map(([k, v]) => [k, depth < 4 && v && typeof v === "object" ? keys(v, depth + 1) : typeof v])) : typeof o);
      console.info(`${MODULE_ID} | Neon Lights: an animation from ${LEGACY} is on a light and isn't read. What it's made of:`, JSON.stringify(keys(old)));
    }
    return old;
  },

  /** Lights as documents, from whatever was given (placeables, documents, ids, uuids, or a list); default: the selected ones. */
  docs(lights = null) {
    const given = lights === null || lights === undefined ? canvas?.lighting?.controlled ?? [] : typeof lights === "string" || lights.document || isLight(lights) ? [lights] : [...lights];
    const found = given.map((l) => {
      if (typeof l !== "string") return l?.document ?? l;
      return canvas?.scene?.lights?.get?.(l) ?? fromUuidSync(l);
    });
    return [...new Set(found.filter(isLight))];
  },

  /**
   * GM: put an animation on lights.
   * @param {*} lights - see docs()
   * @param {object|string} animation - a timeline, or a preset's id
   * @param {{ stagger?: number }} options - ms each light runs behind the one before it
   * @returns {Promise<number>} how many have it
   */
  async set(lights, animation, { stagger = 0 } = {}) {
    if (!this.allowed()) return 0;
    const docs = this.docs(lights);
    const started = Math.round(this.server());
    const made = docs.map((d, i) => {
      const t = typeof animation === "string" ? this.preset(animation, d) : cleanTimeline(animation);
      return t && cleanTimeline({ ...t, phase: t.phase + i * (Number(stagger) || 0), startedAt: t.mode === "once" ? started : 0 });
    });
    if (made.some((t) => !t)) throw new Error(`${MODULE_ID} | a light animation needs keyframes, or a preset's id`);
    return this.write(docs, (d, i) => ({ [`flags.${MODULE_ID}.${ANIMATION}`]: made[i] }));
  },

  /** GM: take the animation off lights; each is its plain saved self again. */
  async clear(lights) {
    if (!this.allowed()) return 0;
    return this.write(this.docs(lights).filter((d) => d.flags?.[MODULE_ID]?.[ANIMATION] !== undefined), () => ({ [`flags.${MODULE_ID}.-=${ANIMATION}`]: null }));
  },

  async write(docs, change) {
    const scenes = new Map();
    docs.forEach((d, i) => scenes.set(d.parent, [...(scenes.get(d.parent) ?? []), { _id: d.id, ...change(d, i) }]));
    for (const [scene, updates] of scenes) await scene.updateEmbeddedDocuments("AmbientLight", updates);
    return docs.length;
  },

  allowed() {
    if (game.user?.isGM) return true;
    ui.notifications.warn(L(`${LANG}.PlacedLights.GmOnly`));
    return false;
  },

  /** A light's own settings, in the document's units. */
  baseOf(doc) {
    const c = doc?.config ?? {};
    const color = c.color === null || c.color === undefined || typeof c.color === "string" ? c.color || null : Number(c.color);
    return { color, alpha: c.alpha, luminosity: c.luminosity, dim: c.dim, bright: c.bright, angle: c.angle };
  },

  /* ---------------------------------------- */
  /*  Presets                                 */
  /* ---------------------------------------- */

  /** The world's own, as the GM saved them. */
  mine() {
    return cleanPresets(Settings.get("lightPresets"));
  },

  /** Every preset: [{ id, label, mine }]. */
  presets() {
    return [...PRESET_IDS.map((id) => ({ id, label: L(`${LANG}.PlacedLights.Preset.${id}`), mine: false })), ...this.mine().map(({ id, label }) => ({ id, label, mine: true }))];
  },

  /** A preset as a timeline for a light, or null. */
  preset(id, light = null) {
    const own = this.mine().find((p) => p.id === id);
    return own ? { ...own.timeline, label: own.label } : PRESET_IDS.includes(id) ? presetFor(id, this.baseOf(light?.document ?? light), L(`${LANG}.PlacedLights.Preset.${id}`)) : null;
  },

  /** GM: keep a timeline as a preset of this world's (one of the same name is replaced). Returns its id. */
  async savePreset(label, timeline) {
    const clean = cleanTimeline(timeline);
    const name = String(label ?? "").trim().slice(0, 80);
    if (!this.allowed() || !clean || !name) return null;
    const list = this.mine();
    const same = list.find((p) => p.label.toLowerCase() === name.toLowerCase());
    const id = same?.id ?? `my-${foundry.utils.randomID()}`;
    await Settings.set("lightPresets", [...list.filter((p) => p.id !== id), { id, label: name, timeline: { ...clean, label: name } }]);
    return id;
  },

  async deletePreset(id) {
    if (this.allowed()) await Settings.set("lightPresets", this.mine().filter((p) => p.id !== id));
  },

  /* ---------------------------------------- */
  /*  Playing                                 */
  /* ---------------------------------------- */

  /** This player's mode: "full", "reduced" or "off" (theirs for flashing lights; Foundry's own switch for animated lights counts). Looked up once a second. */
  mode(now = Lights.now()) {
    if (this._mode && now - this._mode.at < 1000) return this._mode.value;
    let value = Lights.mode;
    try {
      if (game.settings.get("core", "lightAnimation") === false) value = "off";
    } catch {
      /* no such setting */
    }
    this._mode = { at: now, value };
    return value;
  },

  /** The lights with something to play, as the scene has them now. One whose animation changed starts over from its saved self. */
  sync() {
    if (this._down || !canvas?.ready || !canvas.scene) return;
    const before = this.live;
    this.live = new Map();
    for (const doc of canvas.scene.lights ?? []) {
      const trying = this.previews.get(doc.id);
      const timeline = trying ? trying.timeline : this.of(doc);
      const old = before.get(doc.id);
      before.delete(doc.id);
      if (!timeline) {
        if (old) this.restore(old);
        continue;
      }
      const key = JSON.stringify(timeline);
      if (old && old.key === key && old.doc === doc) {
        old.still = trying?.still ?? null;
        old.broken = false;
        this.live.set(doc.id, old);
        continue;
      }
      if (old) this.restore(old);
      this.live.set(doc.id, { id: doc.id, doc, timeline, key, still: trying?.still ?? null, source: null, drawn: null, held: null, last: -Infinity, sight: null, base: null, profile: null, mode: null, watch: null, shape: null, broken: false });
    }
    // Deleted: Foundry has taken the source away with it.
    if (this.live.size) this.run();
    else this.rest();
  },

  /** Show a light with this timeline on this client alone (an editor's), held at `still` ms into it, if given; null ends it. */
  preview(id, timeline, still = null) {
    const clean = timeline ? cleanTimeline(timeline) : null;
    if (timeline === null) this.previews.delete(id);
    else this.previews.set(id, { timeline: clean, still });
    this.sync();
  },

  run() {
    const ticker = canvas?.app?.ticker;
    if (this._ticking || !ticker) return;
    const fn = () => this.tick();
    ticker.add(fn);
    this._ticking = { ticker, fn };
  },

  rest() {
    this._ticking?.ticker.remove(this._ticking.fn);
    this._ticking = null;
  },

  /** Is a light switched on, and is the scene as dark as it asks? */
  lit(doc) {
    if (doc.hidden) return false;
    const { min = 0, max = 1 } = doc.config?.darkness ?? {};
    const dark = Compat.canvasDarkness;
    return dark >= min && dark <= max;
  },

  /** Every light on to where it should be now. */
  tick() {
    if (!canvas?.ready || globalThis.document?.hidden) return;
    const now = Lights.now();
    const mode = this.mode(now);
    let room = MAX_PLACED;
    let over = 0;
    for (const e of this.live.values()) {
      e.on = mode !== "off" && !e.broken && this.lit(e.doc);
      // What the GM is editing always plays.
      if (!e.on || this.previews.has(e.id)) continue;
      if (room > 0) room--;
      else [e.on, over] = [false, over + 1];
    }
    if (over !== this.over) this.crowded(over);
    const turn = { now, mode, shapes: SHAPES_A_TICK, plans: PLANS_A_TICK, lighting: false };
    // Whoever has waited longest first, so none is left out when there's more to do than one turn allows.
    for (const e of [...this.live.values()].sort((a, b) => a.last - b.last)) {
      try {
        this.step(e, turn);
      } catch (err) {
        console.warn(`${MODULE_ID} | Neon Lights: a placed light can't be animated`, err);
        e.broken = true;
        this.restore(e);
      }
    }
    const seen = now - this._sight >= SIGHT && [...this.live.values()].filter((e) => e.drawn && sightChanged(e.sight, e.drawn));
    if (seen?.length) {
      this._sight = now;
      for (const e of seen) e.sight = e.drawn;
    }
    if (turn.lighting || seen?.length) Lights.refresh(!!seen?.length);
  },

  step(e, turn) {
    const shown = Compat.shownLight(e.doc);
    if (!shown) {
      e.source = e.drawn = null;
      return;
    }
    const { source, doc } = shown;
    // A new source, or Foundry has set it up again (moved, edited, a wall changed): it's its saved self.
    if (e.source !== source || (e.drawn && !this.holds(source, e.held))) {
      if (e.source !== source) e.watch = null;
      e.source = source;
      e.drawn = null;
    }
    if (!e.on) {
      if (e.drawn) this.restore(e);
      return;
    }
    if (e.drawn && turn.now - e.last < FRAME) return;
    if (!this.ready(e, doc, turn)) return;
    const s = sampleAt(e.profile, e.still === null ? elapsedAt(e.profile, this.server()) : e.still * (Number.isFinite(e.profile.slowed) ? e.profile.slowed : 1));
    const want = this.dataAt(e, doc, s);
    const shape = shapeChanged(e.drawn, want);
    const paint = !want.disabled && e.drawn ? PAINT.filter((k) => k in want && want[k] !== e.drawn[k]) : [];
    const again = shape || paint.some((k) => this.cheap[k] === false);
    if (again && turn.shapes <= 0) return;
    e.last = turn.now;
    e.watch ??= new FlashWatch(e.profile, placedLevel(ownLook(e.base)));
    if (!e.watch.pass(s, turn.now, () => Lights.gate.reserve([turn.now], { gap: turn.mode === "reduced" ? SOFT_GAP : FLASH_GAP, wait: 0 }) !== null)) return;
    if (!again && !paint.length) return;
    if (!e.drawn) e.shape = source.shape ?? null;
    if (again || !this.paint(source, want, paint)) {
      turn.shapes--;
      source.initialize(e.drawn ? want : { ...want, animation: { ...STILL } });
      turn.lighting = true;
      e.drawn = want;
    } else e.drawn = { ...e.drawn, ...Object.fromEntries(paint.map((k) => [k, want[k]])) };
    e.held = this.take(source, want);
  },

  /** The profile for the light as it is and this player's mode, worked out when either changes. */
  ready(e, doc, turn) {
    const { mode } = turn;
    const base = this.baseOf(doc);
    if (e.profile && e.mode === mode && Object.keys(base).every((k) => base[k] === e.base[k])) return true;
    // Looking for its flashes takes some milliseconds: a few lights at a time, as a scene opens.
    if (turn.plans-- <= 0) return false;
    Object.assign(e, { base, mode, watch: null, profile: safePlaced(overBase(e.timeline, base), mode) });
    return true;
  },

  /** What the source is to hold at a moment: only what the timeline sets, in the canvas's pixels. */
  dataAt(e, doc, s) {
    const d = canvas.dimensions ?? {};
    const px = d.distancePixels || (d.size ?? 100) / (d.distance || 2);
    const reach = (r) => Math.min(d.maxR || Infinity, r * px);
    const out = { disabled: !!s.hidden || Math.max(s.dim, s.bright) <= 0 || s.angle <= 0 };
    for (const t of e.profile.tracks) {
      if (t === "dim" || t === "bright") out[t] = reach(s[t]);
      else if (t === "rotation") out.rotation = ((((Number(doc.rotation) || 0) + s.rotation) % 360) + 360) % 360;
      else if (t !== "hidden") out[t] = s[t];
    }
    return out;
  },

  /** Colour and the like without the light's shape: tried one at a time until each is known to reach the shaders. */
  paint(source, want, keys) {
    // A light with no colour of its own has no colour layer to change yet.
    if (keys.includes("color") && plain(source.data.color) === null) return false;
    const pick = (list) => Object.fromEntries(list.map((k) => [k, want[k]]));
    const known = keys.filter((k) => this.cheap[k]);
    if (known.length && !Compat.paintLight(source, pick(known), { sure: true })) return false;
    for (const k of keys.filter((x) => !this.cheap[x])) {
      this.cheap[k] = Compat.paintLight(source, pick([k]));
      if (this.cheap[k]) continue;
      console.info(`${MODULE_ID} | Neon Lights: a light's ${k} can't be changed by itself on this Foundry; the whole light is set up again each time, which costs more.`);
      return false;
    }
    return true;
  },

  /** What a source holds after being given data (it keeps some of it in its own form), and whether it still does. */
  take(source, want) {
    return { ...Object.fromEntries(Object.keys(want).map((k) => [k, plain(source.data?.[k])])), still: source.data?.animation?.type ?? null };
  },
  holds(source, held) {
    return Object.entries(held).every(([k, v]) => (k === "still" ? (source.data?.animation?.type ?? null) === v : plain(source.data?.[k]) === v));
  },

  /** Back to the light as it's saved. */
  restore(e) {
    const was = e.drawn;
    const source = e.source;
    Object.assign(e, { drawn: null, held: null, sight: null, watch: null, profile: null, last: -Infinity });
    if (!was) return;
    const shown = Compat.shownLight(e.doc);
    if (shown?.source !== source) return;
    try {
      Compat.resetLight(shown);
      Lights.refresh();
    } catch (err) {
      console.warn(`${MODULE_ID} | Neon Lights`, err);
    }
  },

  /** More animated lights are on than play at once: the GM hears it, once a scene. */
  crowded(over) {
    this.over = over;
    const id = canvas.scene?.id;
    if (!over || !game.user?.isGM || this._told.has(id)) return;
    this._told.add(id);
    ui.notifications.warn(L(`${LANG}.PlacedLights.TooMany`, { max: MAX_PLACED, over }));
  },

  /* ---------------------------------------- */
  /*  The rules' view                         */
  /* ---------------------------------------- */

  /** Is this source one that's being animated here? */
  animates(source) {
    for (const e of this.live.values()) if (e.drawn && e.source === source) return true;
    return false;
  },

  /** The lights being animated, as they're saved: what the visibility penalties go by, so a flicker doesn't switch them on and off. */
  steady() {
    const d = canvas?.dimensions ?? {};
    const px = d.distancePixels || (d.size ?? 100) / (d.distance || 2);
    return [...this.live.values()].filter((e) => e.drawn && e.base).map((e) => ({
      x: e.source.data?.x ?? e.doc.x, y: e.source.data?.y ?? e.doc.y, dim: (Number(e.base.dim) || 0) * px, bright: (Number(e.base.bright) || 0) * px,
      contains: (x, y) => (typeof e.shape?.contains === "function" ? e.shape.contains(x, y) : true)
    }));
  },

  /* ---------------------------------------- */
  /*  The GM's ways in                        */
  /* ---------------------------------------- */

  /** A button in the light's own window, on its Animation tab. */
  configButton(app, html) {
    const root = Compat.element(html);
    if (!root || !game.user?.isGM || !isLight(app.document) || root.querySelector(".ncm-animate-light")) return;
    const tab = ["animation", "advanced", "basic"].map((t) => root.querySelector(`.tab[data-tab="${t}"]`)).find(Boolean) ?? root.querySelector(".window-content") ?? root;
    const group = document.createElement("div");
    group.className = "form-group ncm-animate-light";
    group.innerHTML = `<label>${L(`${LANG}.PlacedLights.Title`)}</label><div class="form-fields"><button type="button"><i class="fa-solid fa-film" inert></i> ${L(`${LANG}.PlacedLights.${this.of(app.document) ? "EditAnimation" : "AddAnimation"}`)}</button></div><p class="hint">${L(`${LANG}.PlacedLights.ConfigHint`)}</p>`;
    group.querySelector("button").addEventListener("click", () => this.edit(app.document));
    tab.append(group);
    app.setPosition?.({ height: "auto" });
  },

  /** What to call a light: its animation, and where it stands in the scene's list. */
  nameOf(doc) {
    const n = [...(doc.parent?.lights ?? [])].findIndex((l) => l.id === doc.id) + 1;
    return doc.name || L(`${LANG}.PlacedLights.LightName`, { n });
  },

  /** GM: the editor for a light: the one given, the one selected, or one picked from a list. */
  async edit(light = null) {
    if (!this.allowed()) return null;
    let [doc] = this.docs(light);
    if (!doc && light === null) [doc] = await this.pick({ one: true, title: L(`${LANG}.PlacedLights.Tool`) }) ?? [];
    if (!doc) return null;
    const { LightEditor } = await import("./light-editor.js");
    return LightEditor.open(doc);
  },

  /** GM: keep a light's animation for pasting. */
  async copy(light = null) {
    if (!this.allowed()) return null;
    let [doc] = this.docs(light).filter((d) => this.of(d));
    if (!doc && light === null) [doc] = await this.pick({ one: true, title: L(`${LANG}.PlacedLights.CopyTool`), only: (d) => !!this.of(d) }) ?? [];
    const t = doc && this.of(doc);
    if (!t) return null;
    this.clipboard = t;
    ui.notifications.info(L(`${LANG}.PlacedLights.Copied`, { name: esc(t.label || this.nameOf(doc)) }));
    return t;
  },

  /** GM: put what was copied on lights: those given, or picked from a list (the selected ones ticked). */
  async paste(lights = null, { stagger = 0 } = {}) {
    if (!this.allowed()) return 0;
    if (!this.clipboard) {
      ui.notifications.warn(L(`${LANG}.PlacedLights.NothingCopied`));
      return 0;
    }
    return this.give(this.clipboard, lights, { stagger });
  },

  /** GM: put a timeline on lights, asking which when none are given. */
  async give(timeline, lights = null, { stagger = 0, not = null } = {}) {
    let docs = lights === null ? null : this.docs(lights);
    if (!docs) {
      const picked = await this.pick({ title: L(`${LANG}.PlacedLights.PasteTool`), only: (d) => d.id !== not });
      if (!picked?.length) return 0;
      docs = picked;
      stagger = picked.stagger ?? 0;
    }
    const n = await this.set(docs, timeline, { stagger });
    if (n) ui.notifications.info(L(`${LANG}.PlacedLights.Given`, { count: n }));
    return n;
  },

  /** Ask which of the scene's lights. Returns documents (with `stagger`, in ms), or null. */
  async pick({ title, one = false, only = () => true }) {
    const docs = [...(canvas?.scene?.lights ?? [])].filter(only);
    if (!docs.length) {
      ui.notifications.warn(L(`${LANG}.PlacedLights.NoLights`));
      return null;
    }
    const chosen = new Set(this.docs().map((d) => d.id));
    const rows = docs.map((d, i) => {
      const t = this.of(d);
      const c = this.baseOf(d);
      const on = one ? (chosen.size ? [...chosen][0] === d.id : i === 0) : chosen.has(d.id);
      const facts = L(`${LANG}.PlacedLights.LightFacts`, { bright: Number(c.bright) || 0, dim: Number(c.dim) || 0, x: Math.round(d.x), y: Math.round(d.y) });
      return `<label class="ncm-check"><input type="${one ? "radio" : "checkbox"}" name="light" value="${esc(d.id)}"${on ? " checked" : ""}> <span><b>${esc(this.nameOf(d))}</b> ${esc(facts)}${t ? ` <em>${esc(t.label || L(`${LANG}.PlacedLights.Animated`))}</em>` : ""}</span></label>`;
    }).join("");
    const picked = await Compat.DialogV2.prompt({
      window: { title },
      classes: ["neon-combat", "ncm-dialog"],
      content: `<fieldset class="ncm-light-pick"><legend>${L(`${LANG}.PlacedLights.${one ? "WhichLight" : "WhichLights"}`)}</legend>${rows}</fieldset>${one ? "" : `<div class="ncm-grid"><label>${L(`${LANG}.PlacedLights.Stagger`)}<input type="number" name="stagger" value="0" min="0" step="0.1"></label></div><p class="ncm-hint">${L(`${LANG}.PlacedLights.StaggerHint`)}</p>`}`,
      ok: { label: L(`${LANG}.PlacedLights.${one ? "Choose" : "PutOn"}`), icon: "fa-solid fa-check", callback: (event, button) => ({
        ids: [...button.form.querySelectorAll("[name=light]:checked")].map((i) => i.value), stagger: Number(button.form.elements.stagger?.value) || 0
      }) },
      // Hovering or tabbing to a light shows where it is.
      render: (event, dialog) => (dialog?.element ?? event?.target?.element)?.querySelectorAll?.("[name=light]").forEach((i) => i.addEventListener("focus", () => {
        const d = docs.find((x) => x.id === i.value);
        if (d) canvas.animatePan?.({ x: d.x, y: d.y, duration: 250 });
      })),
      rejectClose: false
    });
    if (!picked?.ids?.length) return null;
    return Object.assign(docs.filter((d) => picked.ids.includes(d.id)), { stagger: Math.max(0, picked.stagger * 1000) });
  },

  /** What to tell a GM about a timeline on a light: how it's slowed for safety, what it touches. */
  review(timeline, doc) {
    const clean = cleanTimeline(timeline);
    if (!clean) return null;
    const full = safePlaced(overBase(clean, this.baseOf(doc)), "full");
    return { slowed: full.slowed, tracks: tracksOf(clean) };
  }
};
