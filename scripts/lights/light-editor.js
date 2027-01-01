import { MODULE_ID, TEMPLATE_PATH, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { L, debounce, esc } from "../util.js";
import { MAX_MS } from "./keyframes.js";
import { SceneLights } from "./scene-lights.js";
import { cleanTimeline, addFrame, ownLook, MODES, EASES, MAX_FRAMES, MIN_MS } from "./timeline.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** A keyframe's number fields, as the table has them: [name, lowest, highest, step]. */
const NUMBERS = [["alpha", 0, 1, 0.05], ["luminosity", 0, 1, 0.05], ["bright", 0, 2000, 0.5], ["dim", 0, 2000, 0.5], ["angle", 1, 360, 5], ["rotation", -36000, 36000, 5]];
const seconds = (ms) => Math.round(ms) / 1000;
const ms = (v, or) => (String(v ?? "").trim() !== "" && Number.isFinite(Number(v)) ? Math.round(Number(v) * 1000) : or);

/** What a new animation starts as: the light as it is, and room for a change. */
const blank = () => ({ label: "", duration: 4000, mode: "loop", phase: 0, startedAt: 0, keyframes: [{ at: 0, ease: "quadInOut" }, { at: 2000, ease: "quadInOut" }] });

/**
 * The GM's editor for one placed light's animation. What's in it shows on the map as it's typed, on this
 * client alone; nothing is written to the scene until Save.
 */
export class LightEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["neon-combat", "ncm-window", "ncm-light-editor"],
    window: { icon: "fa-solid fa-film", resizable: true },
    position: { width: 860, height: "auto" },
    form: { handler: LightEditor.#onSave, closeOnSubmit: false, submitOnChange: false },
    actions: {
      addFrame: LightEditor.#onAdd, copyFrame: LightEditor.#onDuplicate, removeFrame: LightEditor.#onRemoveFrame, showFrame: LightEditor.#onShow, goFrame: LightEditor.#onGo,
      usePreset: LightEditor.#onUsePreset, savePreset: LightEditor.#onSavePreset, deletePreset: LightEditor.#onDeletePreset,
      copyAnimation: LightEditor.#onCopy, pasteAnimation: LightEditor.#onPaste, giveAnimation: LightEditor.#onGive,
      replay: LightEditor.#onReplay, revert: LightEditor.#onRevert, removeAnimation: LightEditor.#onRemove
    }
  };

  static PARTS = { form: { template: `${TEMPLATE_PATH}/light-editor.hbs`, scrollable: [".ncm-light-frames"] } };

  /** light id -> its open editor */
  static openFor = new Map();

  static open(doc) {
    let app = this.openFor.get(doc.id);
    if (!app) {
      app = new LightEditor({ id: `${MODULE_ID}-light-${doc.id}`, light: doc });
      this.openFor.set(doc.id, app);
    }
    app.show();
    app.render({ force: true });
    return app;
  }

  /** The light went, or its scene did: its editor has nothing to show on. */
  static forget(doc = null) {
    for (const app of [...this.openFor.values()]) if (!doc || app.light.id === doc.id) app.close({ force: true });
  }

  constructor(options = {}) {
    super(options);
    this.light = options.light;
    this.used = "";
    this.still = null;
    this.keys = 0;
    this.load(SceneLights.of(this.light) ?? blank());
    this.saved = this.stamp();
    this.soon = debounce(() => this.show(), 120, { max: 250 });
  }

  get title() {
    return L(`${LANG}.PlacedLights.EditorTitle`, { name: SceneLights.nameOf(this.light) });
  }

  /* ---------------------------------------- */
  /*  The draft                               */
  /* ---------------------------------------- */

  /** Take a timeline in: each keyframe gets a key of its own, so the table can follow it as it moves. */
  load(timeline) {
    this.draft = { ...timeline, keyframes: timeline.keyframes.map((k) => ({ ...k, key: k.key ?? `k${++this.keys}` })) };
    this.still = null;
  }

  /** The draft as it would be saved. */
  timeline() {
    return cleanTimeline(this.draft);
  }

  stamp() {
    return JSON.stringify({ ...this.timeline(), startedAt: 0 });
  }

  get dirty() {
    return this.stamp() !== this.saved;
  }

  /** What the form holds, into the draft. `value(name)` gives a field's value (a checkbox's: whether it's ticked), or undefined. */
  read(value) {
    const d = this.draft;
    d.label = String(value("label") ?? d.label).trim();
    d.mode = MODES.includes(value("mode")) ? value("mode") : d.mode;
    d.phase = Math.max(0, ms(value("phase"), 0));
    d.keyframes = d.keyframes.map((k) => {
      if (value(`at-${k.key}`) === undefined) return k;
      const out = { key: k.key, at: Math.min(MAX_MS, Math.max(0, ms(value(`at-${k.key}`), k.at))), ease: value(`ease-${k.key}`) ?? k.ease };
      if (value(`colored-${k.key}`)) out.color = value(`color-${k.key}`);
      for (const [n] of NUMBERS) {
        const v = value(`${n}-${k.key}`);
        if (String(v ?? "").trim() !== "" && Number.isFinite(Number(v))) out[n] = Number(v);
      }
      if (value(`hidden-${k.key}`)) out.hidden = true;
      return out;
    }).sort((a, b) => a.at - b.at);
    d.duration = Math.max(MIN_MS, ms(value("duration"), d.duration), d.keyframes.at(-1)?.at ?? 0);
  }

  readForm() {
    const form = this.element;
    if (!form?.querySelector) return;
    this.read((name) => {
      const el = form.querySelector(`[name="${name}"]`);
      return !el ? undefined : el.type === "checkbox" ? el.checked : el.value;
    });
    this.used = form.querySelector("[name=preset]")?.value ?? this.used;
  }

  /** The draft on the map, here alone. */
  show() {
    const at = this.draft.keyframes.find((k) => k.key === this.still)?.at ?? null;
    SceneLights.preview(this.light.id, { ...this.timeline(), startedAt: this.replayed ??= Math.round(SceneLights.server()) }, at);
  }

  changed({ render = true } = {}) {
    this.show();
    if (render) this.render();
  }

  /* ---------------------------------------- */
  /*  The window                              */
  /* ---------------------------------------- */

  /** What the GM should know about this light and this animation. */
  notes() {
    const P = `${LANG}.PlacedLights`;
    const out = [];
    const doc = this.light;
    if (doc.config?.negative) out.push(L(`${P}.NoteDarkness`));
    if (doc.hidden) out.push(L(`${P}.NoteHidden`));
    const review = SceneLights.review(this.draft, doc);
    if (review?.slowed === Infinity) out.push(L(`${P}.NoteSteady`));
    else if (review?.slowed > 1.01) out.push(L(`${P}.NoteSlowed`, { times: Math.round(review.slowed * 10) / 10 }));
    if (SceneLights.mode() !== "full") out.push(L(`${P}.NoteMode.${SceneLights.mode()}`));
    if (SceneLights.over) out.push(L(`${P}.NoteCrowded`, { over: SceneLights.over }));
    if (SceneLights.legacyOf(doc)) out.push(L(`${P}.NoteLegacy`));
    return out;
  }

  async _prepareContext() {
    const P = `${LANG}.PlacedLights`;
    const d = this.draft;
    const own = ownLook(SceneLights.baseOf(this.light));
    const presets = SceneLights.presets();
    if (!presets.some((p) => p.id === this.used)) this.used = presets[0]?.id ?? "";
    return {
      label: d.label, duration: seconds(d.duration), phase: seconds(d.phase), full: d.keyframes.length >= MAX_FRAMES, max: seconds(MAX_MS),
      once: d.mode === "once", hasSaved: !!SceneLights.of(this.light), canPaste: !!SceneLights.clipboard, notes: this.notes(),
      modes: MODES.map((m) => ({ value: m, label: L(`${P}.Mode.${m}`), selected: m === d.mode })),
      presets: [false, true].map((mine) => ({ label: L(`${P}.${mine ? "MyPresets" : "BuiltIn"}`), list: presets.filter((p) => p.mine === mine).map((p) => ({ ...p, selected: p.id === this.used })) })).filter((g) => g.list.length),
      mine: presets.some((p) => p.mine),
      frames: d.keyframes.map((k, i) => ({
        key: k.key, n: i + 1, at: seconds(k.at), left: Math.round((1000 * k.at) / Math.max(1, d.duration)) / 10, colored: !!k.color, color: k.color ?? own.color, hidden: !!k.hidden, still: this.still === k.key, last: d.keyframes.length === 1,
        name: L(`${P}.FrameName`, { n: i + 1, at: seconds(k.at) }),
        numbers: NUMBERS.map(([name, min, max, step]) => ({ name: `${name}-${k.key}`, value: k[name] ?? "", own: own[name], min, max, step, label: L(`${P}.FieldOf`, { field: L(`${P}.Field.${name}`), n: i + 1 }) })),
        eases: EASES.concat(EASES.includes(k.ease) ? [] : [k.ease]).map((e) => ({ value: e, label: L(`${P}.Ease.${e}`), selected: e === k.ease }))
      })),
      columns: ["at", "hidden", "color", ...NUMBERS.map(([n]) => n), "ease"].map((f) => ({ label: L(`${P}.Field.${f}`), hint: L(`${P}.FieldHint.${f}`) }))
    };
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this.element.addEventListener("input", (event) => {
      // Picking a colour means using it.
      const own = /^color-(.+)$/.exec(event.target?.name ?? "");
      if (own) this.element.querySelector(`[name="colored-${own[1]}"]`).checked = true;
      this.readForm();
      this.soon();
    });
    this.element.addEventListener("change", (event) => {
      if (event.target?.name === "preset") return;
      // Once the focus has gone where it's going, so that it can be put back there.
      setTimeout(() => this.element?.isConnected && this.render(), 0);
    });
  }

  async render(...args) {
    const at = globalThis.document?.activeElement;
    if (at?.name && this.element?.contains?.(at)) this._focus ??= at.name;
    return super.render(...args);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const name = this._focus;
    this._focus = null;
    if (name) this.element.querySelector(`[name="${name}"]`)?.focus();
  }

  async close(options = {}) {
    this.readForm();
    if (!options.force && this.dirty && !(await Compat.DialogV2.confirm({ window: { title: this.title }, classes: ["neon-combat", "ncm-dialog"], content: `<p>${L(`${LANG}.PlacedLights.Unsaved`)}</p>`, rejectClose: false }))) return this;
    this.soon.cancel();
    LightEditor.openFor.delete(this.light.id);
    SceneLights.preview(this.light.id, null);
    return super.close(options);
  }

  /* ---------------------------------------- */
  /*  Buttons                                 */
  /* ---------------------------------------- */

  #index(target) {
    return this.draft.keyframes.findIndex((k) => k.key === target.dataset.key);
  }

  static #onAdd(event, target) {
    this.readForm();
    this.add(target.dataset.key ? this.#index(target) : undefined);
  }

  /** A keyframe more, after the one at `index` (the last, without it). */
  add(index) {
    if (this.draft.keyframes.length >= MAX_FRAMES) return;
    const { timeline, index: at } = addFrame(this.draft, index);
    const keyframes = timeline.keyframes.map((k, i) => (i === at ? { ...k, key: `k${++this.keys}` } : k));
    this.draft = { ...timeline, keyframes };
    this._focus = `at-${keyframes[at].key}`;
    this.changed();
  }

  static #onDuplicate(event, target) {
    this.readForm();
    this.add(this.#index(target));
  }

  static #onRemoveFrame(event, target) {
    this.readForm();
    const i = this.#index(target);
    if (i < 0 || this.draft.keyframes.length < 2) return;
    this.draft.keyframes.splice(i, 1);
    this._focus = `at-${this.draft.keyframes[Math.max(0, i - 1)].key}`;
    this.changed();
  }

  /** Hold the light at this keyframe, or let it go on. */
  static #onShow(event, target) {
    this.readForm();
    this.still = this.still === target.dataset.key ? null : target.dataset.key;
    this.changed();
  }

  static #onGo(event, target) {
    this.element.querySelector(`[name="at-${target.dataset.key}"]`)?.focus();
  }

  static #onUsePreset() {
    this.readForm();
    const t = SceneLights.preset(this.used, this.light);
    if (!t) return;
    this.load({ ...t, phase: this.draft.phase });
    this.changed();
  }

  static async #onSavePreset() {
    this.readForm();
    const label = await Compat.DialogV2.prompt({
      window: { title: L(`${LANG}.PlacedLights.SavePreset`) },
      classes: ["neon-combat", "ncm-dialog"],
      content: `<div class="ncm-grid"><label>${L(`${LANG}.PlacedLights.PresetName`)}<input type="text" name="label" value="${esc(this.draft.label)}" maxlength="80" required autofocus></label></div><p class="ncm-hint">${L(`${LANG}.PlacedLights.PresetNameHint`)}</p>`,
      ok: { label: L(`${LANG}.Common.Save`), icon: "fa-solid fa-floppy-disk", callback: (event, button) => button.form.elements.label.value },
      rejectClose: false
    });
    const id = label ? await SceneLights.savePreset(label, this.timeline()) : null;
    if (!id) return;
    this.used = id;
    this.render();
  }

  static async #onDeletePreset() {
    this.readForm();
    const p = SceneLights.mine().find((x) => x.id === this.used);
    if (!p) return ui.notifications.warn(L(`${LANG}.PlacedLights.NotMine`));
    if (!(await Compat.DialogV2.confirm({ window: { title: L(`${LANG}.PlacedLights.DeletePreset`) }, classes: ["neon-combat", "ncm-dialog"], content: `<p>${L(`${LANG}.PlacedLights.DeletePresetSure`, { name: esc(p.label) })}</p>`, rejectClose: false }))) return;
    await SceneLights.deletePreset(p.id);
    this.render();
  }

  static #onCopy() {
    this.readForm();
    SceneLights.clipboard = this.timeline();
    ui.notifications.info(L(`${LANG}.PlacedLights.Copied`, { name: esc(this.draft.label || SceneLights.nameOf(this.light)) }));
    this.render();
  }

  static #onPaste() {
    if (!SceneLights.clipboard) return;
    this.load(structuredClone(SceneLights.clipboard));
    this.changed();
  }

  static #onGive() {
    this.readForm();
    return SceneLights.give(this.timeline(), null, { not: this.light.id });
  }

  /** From the top: for one that plays once. */
  static #onReplay() {
    this.readForm();
    this.replayed = null;
    this.still = null;
    this.changed();
  }

  static #onRevert() {
    this.load(SceneLights.of(this.light) ?? blank());
    this.changed();
  }

  static async #onSave() {
    this.readForm();
    await SceneLights.set(this.light, this.timeline());
    this.saved = this.stamp();
    this.replayed = null;
    this.changed();
    ui.notifications.info(L(`${LANG}.PlacedLights.Saved`));
  }

  static async #onRemove() {
    if (!(await Compat.DialogV2.confirm({ window: { title: L(`${LANG}.PlacedLights.Remove`) }, classes: ["neon-combat", "ncm-dialog"], content: `<p>${L(`${LANG}.PlacedLights.RemoveSure`)}</p>`, rejectClose: false }))) return;
    await SceneLights.clear(this.light);
    await this.close({ force: true });
  }
}

Hooks.on("deleteAmbientLight", (doc) => LightEditor.forget(doc));
Hooks.on("canvasTearDown", () => LightEditor.forget());
