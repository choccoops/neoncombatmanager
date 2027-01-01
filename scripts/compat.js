import { MODULE_ID } from "./constants.js";

/** What the ids of Neon Lights' own light sources start with. */
export const LIGHT_SOURCE = `${MODULE_ID}.light.`;

/**
 * Compatibility layer: the one place this module reaches Foundry VTT v13's own API.
 *
 * Every Foundry API that has moved or changed shape between generations is reached through here,
 * so the next move means changing one file, and the rest of the module never touches a deprecated
 * global. (The v12 fallbacks went with 1.87.0, which needs Foundry v13.)
 * `npm run check` fails the build if another file uses one of the moved globals directly.
 */
export const Compat = {
  get ApplicationV2() {
    return foundry.applications.api.ApplicationV2;
  },

  get HandlebarsApplicationMixin() {
    return foundry.applications.api.HandlebarsApplicationMixin;
  },

  get DialogV2() {
    return foundry.applications.api.DialogV2;
  },

  get FilePicker() {
    return foundry.applications.apps.FilePicker.implementation;
  },

  get TextEditor() {
    return foundry.applications.ux.TextEditor.implementation;
  },

  renderTemplate(path, data) {
    return foundry.applications.handlebars.renderTemplate(path, data);
  },

  loadTemplates(paths) {
    return foundry.applications.handlebars.loadTemplates(paths);
  },

  /** Canvas text that stays sharp. */
  get PreciseText() {
    return foundry.canvas.containers.PreciseText;
  },

  /** Hooks hand AppV2 apps an HTMLElement and the few AppV1 apps left (other modules' too) a jQuery object: always get the element. */
  element(html) {
    if (!html) return null;
    if (html instanceof HTMLElement) return html;
    return html[0] ?? null;
  },

  /** The chat message render hook (it passes an HTMLElement). */
  chatRenderHook: "renderChatMessageHTML",

  /* ---------------------------------------- */
  /*  Users                                   */
  /* ---------------------------------------- */

  /** The active GM who runs automation (one client does each write). */
  get activeGM() {
    return game.users?.activeGM ?? game.users?.find((u) => u.isGM && u.active) ?? null;
  },

  get isActiveGM() {
    return !!game.user?.isGM && this.activeGM?.id === game.user.id;
  },

  /* ---------------------------------------- */
  /*  Scenes and lighting                     */
  /* ---------------------------------------- */

  /** Scene darkness, 0 (day) to 1 (night). */
  darkness(scene) {
    return Number(scene?.environment?.darknessLevel) || 0;
  },

  /**
   * Global illumination: { enabled, max } where max is the darkness at or below which the
   * whole scene counts as lit.
   */
  globalLight(scene) {
    const gl = scene?.environment?.globalLight;
    return { enabled: !!gl?.enabled, max: Number.isFinite(gl?.darkness?.max) ? gl.darkness.max : 1 };
  },

  /**
   * Active light sources on the canvas (ambient lights and token lights), excluding Neon Lights' own (a muzzle flash
   * lights nobody's way) and the scene's global light, which Foundry keeps among them even where it's too dark for it
   * (globalLight answers for that one). Darkness sources have a collection of their own.
   */
  lightSources() {
    const sources = canvas?.effects?.lightSources;
    if (!sources) return [];
    const everywhere = canvas.environment?.globalLightSource;
    return [...sources.values()].filter((s) => s && s !== everywhere && s.active !== false && !s.isPreview && !String(s.sourceId ?? "").startsWith(LIGHT_SOURCE) && !s.object?.document?.flags?.[MODULE_ID]?.flash);
  },

  /** The canvas's darkness this moment (a scene's darkness fades in and out), 0 to 1. */
  get canvasDarkness() {
    const now = canvas?.environment?.darknessLevel;
    return Number.isFinite(now) ? now : this.darkness(canvas?.scene);
  },

  /** The clock every client shares (ms). */
  get serverTime() {
    const t = Number(game.time?.serverTime);
    return Number.isFinite(t) && t > 0 ? t : Date.now();
  },

  /**
   * The light source a placed light is showing with right now, with the document it goes by: the light's own,
   * or its stand-in's while it's dragged or its settings are open. Foundry takes the light's own off then, but puts it
   * back under the stand-in when the light is updated meanwhile: that one is `under`.
   * Null for one that isn't drawn, and for a darkness source.
   * @returns {{ source: object, doc: object, object: object, under: object|null }|null}
   */
  shownLight(doc) {
    const all = canvas?.effects?.lightSources;
    if (!all || !doc?.id) return null;
    const own = doc.object;
    const mine = own?.lightSource && all.get(own.lightSource.sourceId) === own.lightSource;
    const stand = all.get(`AmbientLight.${doc.id}.preview`);
    if (stand?.object?.document) return { source: stand, doc: stand.object.document, object: stand.object, under: mine ? own : null };
    return mine ? { source: own.lightSource, doc, object: own, under: null } : null;
  },

  /** Put a light source back to what its document says. */
  resetLight(object) {
    object.initializeLightSource();
  },

  /**
   * Take a placed light's source off the canvas. (Foundry's own initializeLightSource({ deleted: true }) leaves one that's
   * disabled at the moment where it is.)
   */
  dropLight(object) {
    const source = object.lightSource;
    if (!source) return;
    const edges = this.castsEdges(source);
    source.destroy();
    object.lightSource = undefined;
    this.refreshLights({ sight: true, edges });
  },

  /** The same as resetLight, with a new source: one whose animation changed while it was disabled keeps the wrong shaders. */
  rebuildLight(object) {
    this.dropLight(object);
    object.initializeLightSource();
  },

  /**
   * Change a light source's colour, intensity or luminosity without working out its shape again: its data, and then
   * its own refresh, which hands the data to the shaders. A light without a colour can't be given one this way.
   * @param {object} source
   * @param {{ color?: string, alpha?: number, luminosity?: number }} want
   * @returns {boolean} whether one of its layers came or went, so that the lighting has to be put together again
   */
  paintLight(source, { color, ...rest }) {
    Object.assign(source.data, rest);
    if (color) {
      source.data.color = parseInt(color.slice(1), 16);
      source.colorRGB = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
    }
    const layers = Object.values(source.layers);
    const before = layers.map((l) => l.active);
    source.refresh();
    return layers.some((l, i) => l.active !== before[i]);
  },

  /** Does a light hold darkness back with its outline (it has a priority, and there's darkness on the map)? */
  castsEdges(source) {
    return source?.priority > 0 && canvas.effects.darknessSources?.size > 0;
  },

  /** Have the lighting drawn again; `sight`: and what tokens see; `edges`: and the darkness a light holds back. */
  refreshLights({ sight = false, edges = false } = {}) {
    canvas?.perception?.update?.({ refreshLighting: true, ...(sight || edges ? { refreshVision: true } : {}), ...(edges ? { refreshEdges: true, initializeLighting: true, initializeVision: true } : {}) });
  },

  /**
   * Run something every frame before Foundry works out lighting and sight, so that what it changes is drawn whole in
   * that frame: later, and a light's new outline shows for a frame at its old size. Returns what stops it, or null.
   */
  everyFrame(fn) {
    const ticker = canvas?.app?.ticker;
    if (!ticker) return null;
    // A throw here would be a throw every frame, and would take the rest of that frame's work with it.
    const run = () => {
      try {
        fn();
      } catch (err) {
        ticker.remove(run);
        console.error(`${MODULE_ID} | stopped: it failed while drawing a frame`, err);
      }
    };
    ticker.add(run, undefined, PIXI.UPDATE_PRIORITY.OBJECTS);
    return () => ticker.remove(run);
  },

  /** Is a point inside a darkness source (a darkness light)? */
  insideDarkness(point, elevation = 0) {
    try {
      if (typeof canvas?.effects?.testInsideDarkness === "function") return !!canvas.effects.testInsideDarkness({ x: point.x, y: point.y, elevation });
    } catch {
      /* not supported */
    }
    return false;
  },

  /** Regions of a scene. */
  regions(scene) {
    return scene?.regions ? [...scene.regions] : [];
  },

  /** Is a point (with elevation) inside a region? */
  inRegion(region, point, elevation = 0) {
    try {
      if (typeof region.testPoint === "function") return !!region.testPoint({ ...point, elevation }, elevation);
      if (typeof region.object?.testPoint === "function") return !!region.object.testPoint({ ...point, elevation }, elevation);
    } catch {
      /* fall through */
    }
    return false;
  },

  /** Distance in grid units (m/yds) between two canvas points. */
  measure(a, b) {
    return this.measurePath([a, b]);
  },

  /** Distance in grid units (m/yds) along a path of canvas points, corners and all. */
  measurePath(points) {
    const list = (points ?? []).filter(Boolean).map((p) => ({ x: p.x, y: p.y }));
    if (list.length < 2) return 0;
    try {
      const grid = canvas?.grid;
      if (typeof grid?.measurePath === "function") return Number(grid.measurePath(list).distance) || 0;
    } catch {
      /* no grid yet: fall through */
    }
    const size = canvas?.dimensions?.size || 100;
    const per = canvas?.dimensions?.distance || 2;
    return list.slice(1).reduce((sum, p, i) => sum + (Math.hypot(p.x - list[i].x, p.y - list[i].y) / size) * per, 0);
  },

  /** The middle of the grid square under a canvas point. */
  snapCenter(point) {
    const grid = canvas?.grid;
    if (typeof grid?.getSnappedPoint === "function") return grid.getSnappedPoint(point, { mode: CONST.GRID_SNAPPING_MODES.CENTER });
    const size = canvas?.dimensions?.size || 100;
    return { x: (Math.floor(point.x / size) + 0.5) * size, y: (Math.floor(point.y / size) + 0.5) * size };
  },

  /** Where the mouse is on the canvas. */
  get mousePosition() {
    const p = canvas?.mousePosition ?? canvas?.app?.renderer?.events?.pointer?.getLocalPosition?.(canvas.stage);
    return p ? { x: p.x, y: p.y } : null;
  },

  /** A canvas point on the page, in pixels; null before there's a canvas. */
  toClient(point) {
    const c = globalThis.canvas;
    if (typeof c?.clientCoordinatesFromCanvas === "function") return c.clientCoordinatesFromCanvas(point);
    const t = c?.stage?.worldTransform;
    if (!t) return null;
    const view = c.app?.view?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    return { x: t.a * point.x + t.tx + view.left, y: t.d * point.y + t.ty + view.top };
  },

  /** A token's box where it's drawn (a climber drawn apart is drawn smaller), in the canvas's own coordinates. */
  tokenBox(token) {
    const size = Number(globalThis.canvas?.grid?.size) || 100;
    const drawn = Number(token.scale?.x) || 1;
    return {
      x: Number(token.x ?? token.document?.x) || 0,
      y: Number(token.y ?? token.document?.y) || 0,
      w: (Number(token.w) || (Number(token.document?.width) || 1) * size) * drawn,
      h: (Number(token.h) || (Number(token.document?.height) || 1) * size) * drawn
    };
  },

  /** The same box on the page, in pixels. */
  tokenRect(token) {
    const box = this.tokenBox(token);
    const p = this.toClient({ x: box.x, y: box.y });
    const zoom = Number(globalThis.canvas?.stage?.scale?.x) || 1;
    return p ? { x: p.x, y: p.y, w: box.w * zoom, h: box.h * zoom } : null;
  },

  /** Is something being dragged or drawn on the map, or the token HUD open? */
  get canvasBusy() {
    const c = globalThis.canvas;
    return !!(c?.tokens?.preview?.children?.length || c?.templates?.preview?.children?.length || c?.hud?.token?.rendered);
  },

  /**
   * Would a token moving in a straight line from `a` to `b` hit a wall? Returns the point it
   * stops at (just short of the wall), or null when the way is clear.
   */
  moveBlocked(a, b) {
    try {
      const backend = CONFIG.Canvas?.polygonBackends?.move;
      const hit = backend?.testCollision?.(a, b, { type: "move", mode: "closest" });
      if (!hit) return null;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const back = Math.min(len, (canvas?.dimensions?.size || 100) / 2);
      return { x: hit.x - ((b.x - a.x) / len) * back, y: hit.y - ((b.y - a.y) / len) * back };
    } catch {
      return null;
    }
  },

  /** Target these tokens (by id) for this user, replacing the targets they had. */
  setTargets(ids) {
    return canvas?.tokens?.setTargets?.(ids, { mode: "replace" });
  },

  /* ---------------------------------------- */
  /*  Token movement                          */
  /* ---------------------------------------- */

  /**
   * Ask before a token moves (on the mover's own client; answer false to refuse). v13 plans a whole
   * move, corners included, before any of it is made: the callback gets where it ends.
   * @param {(doc, changes: {x, y}, options: object, userId: string, movement: object) => boolean|void} fn
   *   changes: the end position; options: the update's own (this module's marks on it included),
   *   with isUndo (Ctrl+Z) added
   */
  onPreMove(fn) {
    return Hooks.on("preMoveToken", (doc, movement, operation) => {
      // The rest of a move already asked about (it was cut in legs by a Region on the way).
      if (movement?.chain?.length) return true;
      const to = movement?.pending?.waypoints?.at?.(-1) ?? movement?.destination;
      const from = movement?.origin ?? doc;
      if (!to || (to.x === from.x && to.y === from.y)) return true;
      return fn(doc, { x: to.x, y: to.y }, { ...(operation ?? {}), isUndo: movement.method === "undo" || !!operation?.isUndo }, game.user?.id, movement);
    });
  },

  /**
   * Hear of a token that has moved, on every client: the update's hook, which carries this module's
   * marks in its options, with how the token went (v13 keeps that on the document).
   * @param {(doc, changed: object, options: object, userId: string, movement: object|null) => void} fn
   */
  onMoved(fn) {
    return Hooks.on("updateToken", (doc, changed, options, userId) => {
      if (!("x" in (changed ?? {}) || "y" in (changed ?? {}))) return;
      const m = doc?.movement ?? null;
      const end = m?.passed?.waypoints?.at?.(-1) ?? m?.destination;
      const movement = end && end.x === doc.x && end.y === doc.y ? m : null;
      fn(doc, changed, { ...(options ?? {}), isUndo: movement?.method === "undo" || !!options?.isUndo }, userId, movement);
    });
  },

  /**
   * The middles of a token along a move: where it stood, each corner it turned, and where it is
   * (`whole`: and where it is still to go). Null when the move doesn't say.
   */
  pathOf(doc, movement, { whole = false } = {}) {
    if (!movement?.origin) return null;
    const size = doc?.parent?.grid?.size ?? canvas?.dimensions?.size ?? 100;
    const half = { x: ((Number(doc?.width) || 1) * size) / 2, y: ((Number(doc?.height) || 1) * size) / 2 };
    const on = [movement.origin, ...(movement.passed?.waypoints ?? []), ...(whole ? movement.pending?.waypoints ?? [] : [])];
    return on.length > 1 ? on.map((p) => ({ x: p.x + half.x, y: p.y + half.y })) : null;
  },

  /**
   * What goes on an update's options for these tokens to get where it puts them: v13 holds even a plain
   * update of x and y to the walls on the way, and drops it (a new elevation with it) where there's one.
   * For a move this module has already settled: carried, thrown, let go of a wall.
   * @param {...string} ids - token ids
   */
  unblocked(...ids) {
    return { movement: Object.fromEntries(ids.map((id) => [id, { constrainOptions: { ignoreWalls: true, ignoreCost: true } }])) };
  },

  /**
   * Put a token somewhere without it walking there (a stair, a doorway): no path, no walls, nothing
   * spent. `options` go on the update.
   * @param {{ x: number, y: number, elevation?: number }} to
   */
  displace(doc, to, options = {}) {
    if (typeof doc?.move === "function" && ("x" in to || "y" in to)) return doc.move({ ...to, action: "displace" }, { showRuler: false, ...options });
    return doc.update(to, options);
  },

  /* ---------------------------------------- */
  /*  Interface                               */
  /* ---------------------------------------- */

  /** Where top-of-screen overlays live (#ui-top). */
  get uiTop() {
    return document.getElementById("ui-top") ?? document.body;
  },

  /** Where bottom-of-screen overlays live (#ui-bottom, holding the hotbar). */
  get uiBottom() {
    return document.getElementById("ui-bottom") ?? document.body;
  },

  /**
   * Add buttons to a set of scene controls. getSceneControlButtons hands over the controls by name
   * ("tokens", "walls", "tiles"), each with its tools by name.
   * @param {object} controls
   * @param {object[]} tools - { name, title, icon, onClick, visible?, order? }
   * @param {string} [layer]
   */
  addSceneTools(controls, tools, layer = "tokens") {
    const set = controls?.[layer];
    if (!set?.tools) return;
    tools.forEach((t, i) => {
      // onChange only: with an onClick as well, v13 calls both.
      set.tools[t.name] = { name: t.name, title: t.title, icon: t.icon, button: true, visible: t.visible ?? true, order: t.order ?? 100 + i, onChange: () => t.onClick() };
    });
  },

  /** Open a document's sheet. */
  openSheet(doc) {
    doc?.sheet?.render(true);
  }
};
