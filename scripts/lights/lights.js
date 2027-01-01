import { MODULE_ID, LANG } from "../constants.js";
import { Compat, LIGHT_SOURCE } from "../compat.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { FX } from "../fx.js";
import { cleanProfile, sampleAt, safeProfile, flashesOf, FlashGate, FLASH_GAP, SOFT_GAP, MAX_MS, periodOf } from "./keyframes.js";
import { builtIns } from "./profiles.js";
import { L, esc } from "../util.js";

/** Lights at once on one client; past it, the oldest glow makes room, or the new one isn't drawn. */
export const MAX_LIGHTS = 8;
/** How often a light is redrawn (ms): each change computes its shape against the walls again. */
const FRAME = 33;
/** What a light lasts when nothing says: a loop has no end of its own. */
const LOOP_LIFE = 10000;
/** The longest light a player's client may ask of the others (ms). */
const PLAYER_LIFE = 15000;
const KEY_MS = 60000;

/**
 * Neon Lights' flashes and blasts: short lights that are only ever drawn, never saved (the animations a GM
 * gives a placed light are saved on it, and played by scene-lights.js). Each client adds a light
 * source of its own to the canvas (nothing goes in the scene, so nothing can be left behind in
 * it), and Foundry treats it as any other: walls stop it, darkness and token vision decide who
 * sees what it lights. Whoever plays one tells the others over the module's socket, and each
 * client holds it to that player's own setting and to the caps (keyframes.js).
 */
export const Lights = {
  /** id -> { id, source, profile, start, life, base, drawn } */
  live: new Map(),
  registry: null,
  gate: new FlashGate(),
  /** Shots and blasts already lit here: key -> when. */
  seen: new Map(),
  /** Injected in tests. */
  now: () => performance.now(),
  timers: { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) },
  _ticking: null,

  init() {
    Socket.on("event:light", (data, from) => this.local(data, from));
    Socket.on("event:lightStop", (data, from) => {
      const l = this.live.get(data?.id);
      if (data?.all ? game.users?.get(from)?.isGM : l && (l.from === from || game.users?.get(from)?.isGM)) return data.all ? this.clear() : this.end(data.id);
      return false;
    });
    Hooks.on("canvasTearDown", () => this.clear({ perception: false }));
    // A player who turns them down or off means now.
    Hooks.on(`${MODULE_ID}.lightsChanged`, () => this.clear());
    // Foundry is building its lights again: ours go back in.
    Hooks.on("initializeLightSources", () => {
      for (const l of this.live.values()) if (l.drawn) l.source.add();
    });
  },

  /** This player's mode: "full", "reduced" or "off". A system asking for less motion makes full reduced. */
  get mode() {
    const m = Settings.get("lightsMode");
    if (m === "off" || m === "reduced") return m;
    return FX.reduced() ? "reduced" : "full";
  },

  /* ---------------------------------------- */
  /*  Profiles                                */
  /* ---------------------------------------- */

  all() {
    this.registry ??= new Map([...builtIns()].map(([id, p]) => [id, cleanProfile(p, id)]));
    return this.registry;
  },

  /** Add (or replace) a profile. Only the client that plays it needs it. Returns it as it was kept. */
  registerProfile(id, def) {
    const p = cleanProfile(def, id);
    if (!id || !p) throw new Error(`${MODULE_ID} | a light profile needs an id and keyframes`);
    this.all().set(String(id), p);
    return structuredClone(p);
  },

  profiles() {
    return [...this.all().values()].map((p) => structuredClone(p));
  },

  /* ---------------------------------------- */
  /*  Playing                                 */
  /* ---------------------------------------- */

  /** A token (or its document) as a place: { x, y, elevation, rotation, scene, hidden }. */
  placeOf(thing) {
    const doc = thing?.document ?? thing;
    if (!doc) return null;
    if (!("width" in doc)) return Number.isFinite(doc.x) && Number.isFinite(doc.y) ? { x: doc.x, y: doc.y, elevation: Number(doc.elevation) || 0, rotation: 0, scene: null, hidden: false, half: 0 } : null;
    const size = doc.parent?.grid?.size ?? canvas?.dimensions?.size ?? 100;
    const w = (Number(doc.width) || 1) * size;
    const h = (Number(doc.height) || 1) * size;
    return { x: doc.x + w / 2, y: doc.y + h / 2, elevation: Number(doc.elevation) || 0, rotation: Number(doc.rotation) || 0, scene: doc.parent?.id ?? null, hidden: !!doc.hidden, half: Math.min(w, h) / 2 };
  },

  /**
   * Play a light for everyone looking at the scene.
   * @param {string|object} profile - a registered profile's id, or a profile
   * @param {object} o - at: a token or { x, y, elevation }; toward: a token or point it faces (or
   *   rotation, in degrees as Foundry turns a light); turn: degrees more; muzzle: start at the
   *   edge of the token, not its middle; life: ms (a loop lasts 10 s without it); delay: ms; key: plays
   *   once for this key; onlyHere: this client alone
   * @returns {string|null} its id, for stop(); null when there's nothing to play
   */
  play(profile, { at = null, toward = null, rotation = null, turn = 0, muzzle = false, life = null, delay = 0, key = null, onlyHere = false, scene = null } = {}) {
    const p = typeof profile === "string" ? this.all().get(profile) : cleanProfile(profile);
    const from = this.placeOf(at);
    const on = scene ?? from?.scene ?? canvas?.scene?.id ?? null;
    if (!p || !from || !on) return null;
    const to = this.placeOf(toward);
    const aimed = to && (to.x !== from.x || to.y !== from.y);
    const way = aimed ? Math.atan2(to.y - from.y, to.x - from.x) : null;
    const facing = way !== null ? (way * 180) / Math.PI - 90 : Number(rotation ?? from.rotation) || 0;
    // Inside the shooter's own square still, so a wall beside them is still beside the light.
    const out = muzzle && way !== null ? from.half * 0.8 : 0;
    const data = {
      id: foundry.utils.randomID(), scene: on, key,
      x: Math.round(from.x + Math.cos(way ?? 0) * out), y: Math.round(from.y + Math.sin(way ?? 0) * out), elevation: from.elevation,
      rotation: (((facing + turn) % 360) + 360) % 360, delay: Math.max(0, Number(delay) || 0), life, profile: p
    };
    // A token the GM keeps hidden isn't given away by its muzzle.
    if (!onlyHere && !from.hidden) Socket.broadcast("light", data);
    this.local(data, game.user.id);
    return data.id;
  },

  /** End a light early, for everyone. */
  stop(id) {
    Socket.broadcast("lightStop", { id });
    return this.end(id);
  },

  /** End every light: for everyone when the GM asks, else here. */
  stopAll() {
    if (game.user?.isGM) Socket.broadcast("lightStop", { all: true });
    this.clear();
  },

  /** Has this been lit here already (a shot more than one client heard of, or was told of twice)? */
  repeated(key) {
    if (!key) return false;
    const now = this.now();
    for (const [k, at] of this.seen) if (now - at > KEY_MS) this.seen.delete(k);
    if (this.seen.has(key)) return true;
    this.seen.set(key, now);
    return false;
  },

  /**
   * Draw a light here. What it's told may come from another client, so everything is made safe
   * again first. Returns the light, or null: not this scene, switched off, seen already, or too
   * many flashes at once.
   */
  local(data, from = game.user?.id) {
    const mode = this.mode;
    if (mode === "off" || !data || !canvas?.ready || data.scene !== canvas.scene?.id || !canvas.effects?.lightSources) return null;
    if (![data.x, data.y].every((v) => Number.isFinite(Number(v)))) return null;
    const p = safeProfile(cleanProfile(data.profile), mode);
    if (!p || this.repeated(data.key)) return null;
    const gm = from === game.user?.id || !!game.users?.get(from)?.isGM;
    const asked = Number(data.life) > 0 ? Number(data.life) : p.loop ? LOOP_LIFE : p.duration;
    const life = Math.min(p.loop ? asked : Math.min(asked, p.duration), gm ? MAX_MS : PLAYER_LIFE);
    let start = this.now() + Math.min(MAX_MS, Math.max(0, Number(data.delay) || 0));
    const wait = this.gate.reserve(this.flashTimes(p, life).map((t) => start + t), { gap: mode === "reduced" ? SOFT_GAP : FLASH_GAP });
    if (wait === null || !this.room(p)) return null;
    start += wait;
    const id = String(data.id ?? foundry.utils.randomID());
    this.end(id);
    const light = { id, from, source: null, profile: p, start, life, drawn: null, last: -Infinity, base: { x: Number(data.x), y: Number(data.y), elevation: Number(data.elevation) || 0, rotation: Number(data.rotation) || 0 } };
    this.live.set(id, light);
    // Whatever happens to the drawing (a tab in the background stops it), the light is gone by then.
    light.timer = this.timers.set(() => this.end(id), start - this.now() + life + 250);
    this.tick(true);
    this.run();
    return this.live.get(id) ?? null;
  },

  /** When a light flashes over its whole life, loops and all. */
  flashTimes(p, life) {
    const once = flashesOf(p);
    if (!p.loop) return once.filter((t) => t <= life);
    const period = periodOf(p);
    const again = once.filter((t) => t >= period).map((t) => t - period);
    const out = once.filter((t) => t < period && t <= life);
    for (let n = 1; n * period < life && again.length; n++) for (const t of again) if (n * period + t <= life) out.push(n * period + t);
    return out;
  },

  /** Room for one more: the oldest glow makes way for a flash. */
  room(p) {
    if (this.live.size < MAX_LIGHTS) return true;
    const glow = p.kind === "flash" ? [...this.live.values()].find((l) => l.profile.kind === "glow") : null;
    if (!glow) return false;
    this.end(glow.id);
    return true;
  },

  /* ---------------------------------------- */
  /*  Drawing                                 */
  /* ---------------------------------------- */

  /** The light source's data at a moment, in the canvas's pixels. */
  dataAt(light, s) {
    const px = canvas.dimensions?.distancePixels || (canvas.dimensions?.size ?? 100) / (canvas.dimensions?.distance || 2);
    const dim = Math.max(1, Math.max(s.dim, s.bright) * px);
    return {
      ...light.profile.config, x: light.base.x, y: light.base.y, elevation: light.base.elevation,
      rotation: (((light.base.rotation + s.rotation) % 360) + 360) % 360, angle: s.angle, dim, bright: Math.min(dim, s.bright * px),
      alpha: s.alpha, luminosity: s.luminosity, color: s.color, walls: true, vision: false, disabled: false, preview: false
    };
  },

  run() {
    if (this._ticking || !this.live.size) return;
    const ticker = canvas?.app?.ticker;
    if (!ticker) return;
    const fn = () => this.tick();
    ticker.add(fn);
    this._ticking = { ticker, fn };
  },

  rest() {
    if (!this._ticking) return;
    this._ticking.ticker.remove(this._ticking.fn);
    this._ticking = null;
  },

  /** Every light on to where it should be now; `force`: this once, however soon after the last. */
  tick(force = false) {
    const now = this.now();
    let light = false;
    let sight = false;
    for (const l of [...this.live.values()]) {
      const t = now - l.start;
      if (t < 0) continue;
      if (t >= l.life) {
        if (this.end(l.id, { perception: false })) [light, sight] = [true, true];
        continue;
      }
      if (!force && now - l.last < FRAME) continue;
      l.last = now;
      const data = this.dataAt(l, sampleAt(l.profile, t));
      if (l.drawn && Object.keys(data).every((k) => data[k] === l.drawn[k])) continue;
      try {
        // As Foundry's own: a source with an id and no placeable, set up, then added to the canvas.
        l.source ??= new CONFIG.Canvas.lightSourceClass({ sourceId: `${LIGHT_SOURCE}${l.id}` });
        l.source.initialize(data);
        if (!l.drawn) l.source.add();
        light = true;
        // What tokens see changes with the ground it covers, not with its colour.
        sight ||= !l.drawn || ["dim", "bright", "angle", "rotation"].some((k) => Math.abs(data[k] - l.drawn[k]) > 0.04 * Math.abs(l.drawn[k] || 1));
        l.drawn = data;
      } catch (err) {
        console.warn(`${MODULE_ID} | Neon Lights`, err);
        this.end(l.id, { perception: false });
        [light, sight] = [true, true];
      }
    }
    if (light) this.refresh(sight);
    if (!this.live.size) this.rest();
  },

  refresh(sight = true) {
    canvas?.perception?.update?.(sight ? { refreshLighting: true, refreshVision: true } : { refreshLighting: true });
  },

  /** Take a light off the canvas here. */
  end(id, { perception = true } = {}) {
    const l = this.live.get(id);
    if (!l) return false;
    this.live.delete(id);
    this.timers.clear(l.timer);
    const drawn = !!l.drawn;
    try {
      l.source?.destroy();
    } catch (err) {
      console.warn(`${MODULE_ID} | Neon Lights`, err);
    }
    if (drawn && perception) this.refresh();
    if (!this.live.size) this.rest();
    return drawn;
  },

  clear({ perception = true } = {}) {
    let any = false;
    for (const id of [...this.live.keys()]) any = this.end(id, { perception: false }) || any;
    this.rest();
    this.gate.clear();
    if (any && perception) this.refresh();
  },

  /* ---------------------------------------- */
  /*  Trying them out                         */
  /* ---------------------------------------- */

  /** GM: pick a profile and see it, from the selected token toward the target (or its facing). */
  async test() {
    if (!game.user?.isGM) return null;
    const token = canvas?.tokens?.controlled?.[0] ?? null;
    if (!token) {
      ui.notifications.warn(L(`${LANG}.Lights.SelectToken`));
      return null;
    }
    const options = [...this.all().values()].map((p) => `<option value="${esc(p.id)}"${p.id === this._tested ? " selected" : ""}>${esc(p.label)}</option>`).join("");
    const id = await Compat.DialogV2.prompt({
      window: { title: L(`${LANG}.Lights.Test`) },
      classes: ["neon-combat", "ncm-dialog"],
      content: `<div class="ncm-grid"><p class="ncm-hint">${L(`${LANG}.Lights.TestHint`)}</p><label>${L(`${LANG}.Lights.Profile`)}<select name="profile">${options}</select></label></div>`,
      ok: { label: L(`${LANG}.Lights.Play`), icon: "fa-solid fa-lightbulb", callback: (event, button) => button.form.elements.profile.value },
      rejectClose: false
    });
    if (!id) return null;
    this._tested = id;
    if (this.mode !== "full") ui.notifications.info(L(`${LANG}.Lights.Softened`, { mode: L(`${LANG}.Settings.LightsMode.${this.mode}`) }));
    return this.play(id, { at: token, toward: [...(game.user.targets ?? [])][0] ?? null, muzzle: this.all().get(id)?.keyframes[0]?.angle < 360 });
  }
};
