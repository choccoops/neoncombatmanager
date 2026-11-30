import { MODULE_ID } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { CPR } from "../cpr.js";
import { withoutRange, clearShape, hazeBox, withinReach } from "./sight-data.js";
import { debounce } from "../util.js";

/**
 * Sight range at the table (see sight-data.js for the idea).
 *
 * - Nothing is written on tokens. Foundry's "light perception" (how a token picks out others
 *   where there's light) is asked one more question here: is the other token within the range
 *   this one makes people out at? That range is the naked eye's (the setting), or a scope's
 *   while one is up (scripts/arsenal/scope.js). The map itself stays in view as far as the
 *   token's sight runs.
 * - Each client draws the haze for the token it is looking through: the one token selected, or
 *   a player's own character's.
 * - Until 1.72.0 the range was set on each token's light perception, which made Foundry stop
 *   drawing the map there. Tokens still carrying that (flag `sightBase`) are put back as they were.
 */
export const BASE_FLAG = "sightBase";

/**
 * What a token's light perception was before the old way held it to a range, when it's still
 * held: { enabled, range } (range null: no limit), or null when there's nothing stale on it.
 */
export function staleLimit(doc) {
  const held = doc?.flags?.[MODULE_ID]?.[BASE_FLAG];
  if (!held || doc.flags?.[MODULE_ID]?.scope) return null;
  const now = (doc.detectionModes ?? []).find((m) => m.id === "lightPerception");
  if (!now || now.range === null || now.range === undefined) return null;
  return { enabled: held.was ? held.was.enabled !== false : true, range: held.was?.range ?? null };
}
const HAZE = "ncmSightHaze";

export const Sight = {
  get on() {
    return !!Settings.get("sightRange");
  },

  get base() {
    return Math.max(1, Number(Settings.get("sightBase")) || 50);
  },

  init() {
    const sweep = debounce(() => this.sweep().catch((err) => console.error(`${MODULE_ID} | sight range`, err)), 300);
    const haze = debounce(() => this.drawHaze(), 40);
    Hooks.on("canvasReady", () => {
      sweep();
      haze();
    });
    Hooks.on("updateToken", (doc, changes) => {
      // A scope came down on a token the old way had changed: now it can be put back.
      if (changes?.flags?.[MODULE_ID] && "-=scope" in changes.flags[MODULE_ID] && game.user?.isGM) this.release(doc).catch(() => null);
      if (changes?.flags?.[MODULE_ID]) this.refreshVision();
      haze();
    });
    Hooks.on(`${MODULE_ID}.sightChanged`, () => {
      sweep();
      this.refreshVision();
      haze();
    });
    this.patchDetection();
    for (const h of ["controlToken", "refreshToken", `${MODULE_ID}.fxChanged`]) Hooks.on(h, () => haze());
    Hooks.on("canvasTearDown", () => this.clearHaze());
    this.patchLightRange();
    this._sweep = sweep;
    this._hazeSoon = haze;
  },

  /**
   * The world is up. The first scene is drawn before the game knows who its active GM is, so the
   * sweep that scene's canvasReady asked for found no GM and did nothing: do it now.
   */
  ready() {
    this.patchDetection();
    this.patchLightRange();
    this._sweep?.();
    this._hazeSoon?.();
  },

  /**
   * A token still carrying the old range on its light perception (flag `sightBase`) would have
   * Foundry stop drawing the map there until a GM's client has put it back. Until then, every
   * client reads that token's light perception as it was before: the limit is ours to ignore.
   */
  patchLightRange() {
    try {
      const cls = globalThis.CONFIG?.Token?.objectClass ?? globalThis.Token;
      let proto = cls?.prototype ?? null;
      let desc = null;
      while (proto && !(desc = Object.getOwnPropertyDescriptor(proto, "lightPerceptionRange"))) proto = Object.getPrototypeOf(proto);
      if (!desc?.get || desc.get._ncmSight) return !!desc?.get?._ncmSight;
      const original = desc.get;
      const get = function () {
        const stale = staleLimit(this.document);
        if (stale === null) return original.call(this);
        return stale.enabled === false ? 0 : this.getLightRadius(stale.range ?? Infinity);
      };
      get._ncmSight = true;
      Object.defineProperty(proto, "lightPerceptionRange", { ...desc, get });
      return true;
    } catch (err) {
      console.debug(`${MODULE_ID} | sight range`, err);
      return false;
    }
  },

  /**
   * Ask Foundry's light perception our question too: is that token within the range this one
   * makes people out at? Only tokens are held to it, so the map, lights and notes show as ever.
   */
  patchDetection() {
    const mode = globalThis.CONFIG?.Canvas?.detectionModes?.lightPerception;
    const name = mode && typeof mode._testRange === "function" ? "_testRange" : mode && typeof mode._testPoint === "function" ? "_testPoint" : null;
    if (!name || mode._ncmSight) return !!mode?._ncmSight;
    const original = mode[name];
    const self = this;
    mode[name] = function (visionSource, m, target, test) {
      if (!original.call(this, visionSource, m, target, test)) return false;
      return self.reaches(visionSource, target, test);
    };
    mode._ncmSight = true;
    return true;
  },

  /** Is a target within the range the viewer makes people out at? Anything that isn't a token always is. */
  reaches(visionSource, target, test) {
    try {
      const viewer = visionSource?.object;
      const doc = viewer?.document;
      if (!doc || target === viewer || target?.document?.documentName !== "Token") return true;
      const limit = this.rangeOf(doc);
      if (!Number.isFinite(limit)) return true;
      const d = canvas?.dimensions ?? {};
      const radius = typeof viewer.getLightRadius === "function" ? viewer.getLightRadius(limit) : (limit / (d.distance || 1)) * (d.size || 100);
      return withinReach({ x: visionSource.x, y: visionSource.y }, test?.point, radius);
    } catch (err) {
      console.debug(`${MODULE_ID} | sight range`, err);
      return true;
    }
  },

  /** Have Foundry work out who is seen again (the range, the setting or a scope changed). */
  refreshVision() {
    try {
      canvas?.perception?.update?.({ refreshVision: true, refreshVisionSources: true });
    } catch {
      /* no canvas yet */
    }
  },

  /** Does this token get a sight range: a character's (a person, an animal), not a crate or a car. */
  fits(doc) {
    return !!doc?.actor && CPR.isMeat(doc.actor);
  },

  /** Put a token's light perception back as it was before this feature touched it. */
  async release(doc) {
    const held = doc?.flags?.[MODULE_ID]?.[BASE_FLAG];
    if (!held || doc.flags?.[MODULE_ID]?.scope) return false;
    const saved = doc._source?.detectionModes ?? doc.detectionModes ?? [];
    await doc.update({ detectionModes: withoutRange(saved, held.was ?? null), [`flags.${MODULE_ID}.-=${BASE_FLAG}`]: null });
    return true;
  },

  /**
   * The scene this GM is on: every token the old way changed is put back as it was. Any GM's
   * client does it (not only the one Foundry calls active: with two GM sessions open, the other
   * may be an old tab). Returns how many.
   */
  async sweep(scene = canvas?.scene) {
    if (!game.user?.isGM || !scene) return 0;
    let n = 0;
    for (const doc of scene.tokens ?? []) if (await this.release(doc)) n++;
    return n;
  },

  /* ---------------------------------------- */
  /*  The haze (each client)                  */
  /* ---------------------------------------- */

  /** The token this client looks through: the one selected; for a player with none selected, their character's. */
  viewer() {
    if (!canvas?.ready) return null;
    const controlled = canvas.tokens?.controlled ?? [];
    let token = controlled.length === 1 ? controlled[0] : null;
    if (!token && !controlled.length && !game.user?.isGM) token = game.user?.character?.getActiveTokens?.()[0] ?? null;
    return token && (token.isOwner || game.user?.isGM) ? token : null;
  },

  /**
   * How far a token makes other people out, in m/yds: a scope's reach while one is up, else the
   * naked eye's for a character's token. Infinity for a token this feature leaves alone (a crate,
   * a car, anyone with the feature off).
   */
  rangeOf(doc) {
    const scope = doc?.flags?.[MODULE_ID]?.scope;
    if (scope && Number(scope.range) > 0) return Number(scope.range);
    return this.on && this.fits(doc) ? this.base : Infinity;
  },

  /** The clear part of the map for a token, in pixels: its range all round, or down its cone. */
  shapeFor(token) {
    const doc = token?.document ?? token;
    const range = this.rangeOf(doc);
    if (!Number.isFinite(range)) return null;
    const d = canvas?.dimensions ?? {};
    const px = (m) => (m / (d.distance || 1)) * (d.size || 100);
    return clearShape({
      center: token.center,
      range: px(range),
      angle: Number(doc.sight?.angle) || 360,
      rotation: Number(doc.rotation) || 0,
      // Around their feet, a scope up or not: what Foundry shows a token of itself and its square.
      near: Math.max(token.w ?? 100, token.h ?? 100) * 0.9
    });
  },

  /**
   * Why the haze is or isn't showing for the token this client looks through: for troubleshooting
   * (api.sight.status()).
   */
  status() {
    const token = canvas?.ready ? this.viewer() : null;
    const doc = token?.document ?? null;
    const light = (doc?.detectionModes ?? []).find((m) => m.id === "lightPerception") ?? null;
    const range = doc ? this.rangeOf(doc) : null;
    return {
      on: this.on,
      haze: !!Settings.get("sightHaze"),
      nakedEye: this.base,
      activeGM: Compat.isActiveGM,
      viewer: token?.name ?? null,
      selected: canvas?.tokens?.controlled?.length ?? 0,
      character: doc ? this.fits(doc) : null,
      lightPerception: light ? { enabled: light.enabled !== false, range: light.range ?? null } : null,
      oldRangeOnToken: !!doc?.flags?.[MODULE_ID]?.[BASE_FLAG],
      lightRangePatched: (() => {
        let p = (globalThis.CONFIG?.Token?.objectClass ?? globalThis.Token)?.prototype ?? null;
        while (p) {
          const d0 = Object.getOwnPropertyDescriptor(p, "lightPerceptionRange");
          if (d0) return !!d0.get?._ncmSight;
          p = Object.getPrototypeOf(p);
        }
        return false;
      })(),
      version: game.modules?.get?.(MODULE_ID)?.version ?? null,
      foundry: game.version ?? null,
      isGM: !!game.user?.isGM,
      tokenSight: doc ? { range: doc.sight?.range ?? null, angle: doc.sight?.angle ?? null, enabled: doc.sight?.enabled ?? null } : null,
      lightReachPx: Number.isFinite(Number(token?.lightPerceptionRange)) ? Math.round(token.lightPerceptionRange) : token ? "unlimited" : null,
      globalLight: canvas?.scene?.environment?.globalLight?.enabled ?? canvas?.scene?.globalLight ?? null,
      detectionPatched: !!globalThis.CONFIG?.Canvas?.detectionModes?.lightPerception?._ncmSight,
      scope: !!doc?.flags?.[MODULE_ID]?.scope,
      range: range === null ? null : Number.isFinite(range) ? range : "unlimited",
      drawn: !!this._haze
    };
  },

  clearHaze() {
    try {
      this._haze?.destroy?.({ children: true });
    } catch {
      /* gone with the canvas */
    }
    this._haze = null;
  },

  /** Haze over everything past what the viewer makes out (this client only). */
  drawHaze() {
    this.clearHaze();
    if (!this.on || !Settings.get("sightHaze") || !canvas?.ready || typeof PIXI === "undefined") return null;
    const token = this.viewer();
    // A token still carrying the old range: a GM looking through it puts it back now.
    if (token?.document && game.user?.isGM && staleLimit(token.document) !== null) {
      this.release(token.document).then((did) => did && this.refreshVision()).catch((err) => console.warn(`${MODULE_ID} | sight range`, err));
    }
    const shape = token ? this.shapeFor(token) : null;
    if (!shape) return null;
    const d = canvas.dimensions;
    const g = new PIXI.Graphics();
    // The clear part is cut out of the haze as a hole, and a hole only cuts where it lies wholly
    // inside what it's cut from: near the map's edge the clear circle runs off it, the hole was
    // dropped, and the haze lay over everything. So the haze is drawn big enough to hold it.
    const box0 = hazeBox(shape, d);
    g.beginFill(0x0a0f1a, 0.55).drawRect(box0.x, box0.y, box0.width, box0.height);
    g.beginHole();
    if (shape.kind === "circle") g.drawCircle(shape.x, shape.y, shape.r);
    else g.moveTo(shape.x, shape.y).arc(shape.x, shape.y, shape.r, shape.from, shape.to).closePath();
    g.endHole();
    if (shape.kind === "cone" && shape.near > 0) g.beginHole().drawCircle(shape.x, shape.y, shape.near).endHole();
    g.endFill();
    const box = new PIXI.Container();
    box.name = HAZE;
    box.eventMode = "none";
    box.addChild(g);
    try {
      if (PIXI.BlurFilter) box.filters = [new PIXI.BlurFilter(Math.max(6, Math.round((d.size || 100) * 0.25)))];
    } catch {
      /* drawn sharp */
    }
    (canvas.interface ?? canvas.stage).addChildAt?.(box, 0) ?? (canvas.interface ?? canvas.stage).addChild(box);
    this._haze = box;
    return shape;
  }
};
