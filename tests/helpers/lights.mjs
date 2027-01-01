/**
 * Stand-ins for Foundry 13.351's light sources, placed lights and frame, as far as Neon Lights uses them. Written from
 * how its source behaves, the awkward parts included:
 * - a source that's disabled takes its data but leaves its shaders and layers as they were;
 * - its layers come and go with its colour and luminosity, and are only put on the map by a lighting refresh;
 * - an outline is kept apart from the size it's drawn at, which only a lighting refresh sets;
 * - lighting is worked out at its own place in the frame, before ordinary ticker functions;
 * - a light's own source comes back when its document is updated, its stand-in out or not.
 */
globalThis.PIXI ??= {};
PIXI.UPDATE_PRIORITY = { HIGH: 25, NORMAL: 0, LOW: -25, OBJECTS: 23, PRIMARY: 3, PERCEPTION: 2 };

const DEFAULTS = {
  x: 0, y: 0, elevation: 0, disabled: false, animation: {}, seed: null, preview: false, color: null, alpha: 0.5, bright: 0, coloration: 1, contrast: 0,
  dim: 0, attenuation: 0.5, luminosity: 0.5, saturation: 0, shadows: 0, vision: false, radius: 0, rotation: 0, angle: 360, walls: true, priority: 0
};
/** What of ours asked for something Foundry warns about on every call. */
export const deprecated = [];

/** Foundry's Collection: a Map that goes round its values. */
export class Collection extends Map {
  [Symbol.iterator]() {
    return this.values();
  }
}

export class LightSource {
  #attached = false;
  data = structuredClone(DEFAULTS);
  suppression = {};
  colorRGB = null;
  /** How often its shape was worked out, and its uniforms set. */
  shapes = 0;
  paints = 0;
  /** The size its outline was made for, and the size it's drawn at. */
  outline = 0;
  scale = 0;
  layers = Object.fromEntries(["background", "coloration", "illumination"].map((l) => [l, { active: true, shader: undefined }]));

  constructor({ sourceId, object = null }) {
    Object.assign(this, { sourceId, object });
  }
  get attached() {
    return this.#attached;
  }
  get suppressed() {
    return Object.values(this.suppression).includes(true);
  }
  get active() {
    return this.#attached && !this.data.disabled && !this.suppressed;
  }
  get priority() {
    return this.data.priority;
  }
  get isPreview() {
    return !!this.data.preview;
  }
  get isAnimated() {
    return this.active && !!this.data.animation?.type;
  }
  get isDarkness() {
    deprecated.push("isDarkness");
    return false;
  }
  initialize(data = {}) {
    const was = this.data.animation?.type;
    for (const k of Object.keys(data)) if (k in DEFAULTS) this.data[k] = data[k] ?? structuredClone(DEFAULTS[k]);
    const { color } = this.data;
    this.data.color = color === null ? null : typeof color === "string" ? parseInt(color.slice(1), 16) : Number(color);
    this.colorRGB = this.data.color === null ? null : [16, 8, 0].map((s) => ((this.data.color >> s) & 255) / 255);
    for (const l of Object.values(this.layers)) if (l.shader) l.shader.uniforms.hasColor = this.data.color !== null;
    this.data.radius = Math.max(this.data.dim, this.data.bright);
    const radius = this.data.disabled || this.suppressed ? 0 : this.data.radius;
    const { x, y } = this.data;
    this.shape = { n: ++this.shapes, radius, contains: (a, b) => Math.hypot(a - x, b - y) <= radius };
    if (this.#attached && !this.data.disabled) this.#configure(was !== this.data.animation?.type);
    return this;
  }
  #configure(animation) {
    this.outline = this.shape.radius;
    if (animation || !this.layers.illumination.shader) {
      const kind = this.data.animation?.type ?? "plain";
      for (const l of Object.values(this.layers)) if (l.shader?.kind !== kind) l.shader = { kind, uniforms: {} };
      this.#uniforms();
    }
    this.#layers();
  }
  #uniforms() {
    this.paints++;
    const { alpha, luminosity, contrast } = this.data;
    for (const l of Object.values(this.layers)) Object.assign(l.shader.uniforms, { color: this.colorRGB, hasColor: this.data.color !== null, exposure: luminosity * 2 - 1, contrast });
    this.layers.coloration.shader.uniforms.colorationAlpha = alpha * 2;
    this.layers.background.shader.uniforms.backgroundAlpha = alpha;
  }
  #layers() {
    const { background, coloration, illumination } = this.layers;
    const u = background.shader.uniforms;
    background.active = this.active && (u.exposure !== 0 || u.contrast !== 0);
    coloration.active = this.active && coloration.shader.uniforms.hasColor;
    illumination.active = this.active;
  }
  refresh() {
    if (!this.active) return;
    this.#uniforms();
    this.#layers();
  }
  /** Put on the map: the layers it has now, at its size. */
  draw() {
    this.#uniforms();
    this.scale = this.shape.radius;
    return Object.keys(this.layers).filter((l) => this.layers[l].active);
  }
  add() {
    const was = this.#attached && !this.data.disabled;
    canvas.effects.lightSources.set(this.sourceId, this);
    this.#attached = true;
    if (!was && !this.data.disabled) this.#configure(false);
  }
  destroy() {
    if (canvas.effects.lightSources.delete(this.sourceId)) this.#attached = false;
    this.destroyed = true;
  }
}

/** A placed light on the canvas: its document, its source, and its stand-in when it's dragged or its window is open. */
export class PlacedLight {
  lightSource = undefined;
  constructor(document, original = null) {
    Object.assign(this, { document, _original: original });
  }
  get isPreview() {
    return !!this._original || !this.document.id;
  }
  get sourceId() {
    return `AmbientLight.${this.document.id}${this.isPreview ? ".preview" : ""}`;
  }
  clone(change = {}) {
    const doc = { ...this.document, ...change, config: { ...this.document.config, ...change.config } };
    return (doc.object = new PlacedLight(doc, this));
  }
  initializeLightSource({ deleted = false } = {}) {
    if (deleted) {
      // One that's disabled at the moment stays where it is.
      if (!this.lightSource?.active) return;
      this.destroySource();
      canvas.perception.update({ refreshLighting: true, refreshVision: true });
      return;
    }
    const { config: c, ...d } = this.document;
    const px = canvas.dimensions.distancePixels;
    const dark = canvas.environment.darknessLevel;
    this.lightSource ??= new CONFIG.Canvas.lightSourceClass({ sourceId: this.sourceId, object: this });
    this.lightSource.initialize({
      ...c, x: d.x, y: d.y, rotation: d.rotation, dim: c.dim * px, bright: c.bright * px, animation: { ...c.animation },
      disabled: d.hidden || !(Math.max(c.dim, c.bright) && c.angle) || dark < c.darkness.min || dark > c.darkness.max, preview: this.isPreview
    });
    this.lightSource.add();
    canvas.perception.update({ refreshLighting: true, refreshVision: true });
  }
  destroySource() {
    this.lightSource?.destroy();
    this.lightSource = undefined;
  }
}

/**
 * The canvas they're on. `frame()` is one drawn frame: the ticker's functions by priority, lighting at its own. What the
 * screen would show wrong is kept in `torn` (an outline drawn at another size, or a layer that isn't on the map, or shouldn't be).
 */
export function lightCanvas(extra = {}) {
  const ticks = [];
  const updates = [];
  let flags = {};
  const c = {
    ready: true, scene: { id: "s1", grid: { size: 100 } }, dimensions: { size: 100, distance: 2, distancePixels: 50, maxR: 10000 },
    environment: { darknessLevel: 0.5 }, effects: { lightSources: new Collection(), darknessSources: new Collection() }, lighting: { hover: null, controlled: [] },
    perception: { update: (f) => (updates.push(f), Object.assign(flags, f)) },
    app: { ticker: {
      add: (fn, context, priority = PIXI.UPDATE_PRIORITY.NORMAL) => ticks.push({ fn, context, priority }),
      remove: (fn) => ticks.splice(0, ticks.length, ...ticks.filter((t) => t.fn !== fn))
    } },
    ...extra
  };
  const onMap = new Map();
  const stage = { canvas: c, ticks, updates, onMap, torn: [], animated: new Map() };
  const light = () => {
    const now = flags;
    flags = {};
    const all = [...c.effects.lightSources];
    if (now.initializeLighting) for (const s of all) s.initialize();
    if (!now.refreshLighting && !now.initializeLighting) return;
    for (const s of all) s.refresh();
    onMap.clear();
    for (const s of all) if (s.active) onMap.set(s, s.draw());
  };
  const animate = () => {
    for (const s of c.effects.lightSources) if (s.isAnimated) stage.animated.set(s, (stage.animated.get(s) ?? 0) + 1);
  };
  stage.frame = () => {
    const P = PIXI.UPDATE_PRIORITY;
    const core = [{ fn: light, priority: P.PERCEPTION }, { fn: animate, priority: P.NORMAL }];
    for (const t of [...core, ...ticks].sort((a, b) => b.priority - a.priority)) t.fn();
    for (const s of c.effects.lightSources) {
      const layers = s.active ? Object.keys(s.layers).filter((l) => s.layers[l].active) : [];
      if (layers.join() !== (onMap.get(s) ?? []).join()) stage.torn.push([s.sourceId, "layers"]);
      if (s.active && s.outline !== s.scale) stage.torn.push([s.sourceId, "size"]);
    }
  };
  globalThis.canvas = c;
  return stage;
}
