import { MODULE_ID, TEMPLATE_PATH, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { L } from "../util.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** The GM's own hit sounds: a list of audio files, added with Foundry's file browser, tried, and taken off again. */
export class HitSounds extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-hit-sounds`,
    tag: "form",
    classes: ["neon-combat", "ncm-window", "ncm-settings"],
    window: { icon: "fa-solid fa-volume-high", resizable: true },
    position: { width: 560, height: "auto" },
    form: { handler: HitSounds.#save, closeOnSubmit: true },
    actions: { add: HitSounds.#add, remove: HitSounds.#remove, listen: HitSounds.#listen }
  };

  static PARTS = { form: { template: `${TEMPLATE_PATH}/hit-sounds.hbs`, scrollable: [".ncm-settings-list"] } };

  /** The list as it stands in the window; saved with Save. */
  sounds = [...(Settings.get("arsenalHitSounds") ?? [])];

  get title() {
    return L(`${LANG}.HitSounds.Title`);
  }

  async _prepareContext() {
    return { sounds: this.sounds.map((src, index) => ({ src, index, name: decodeURIComponent(src.split("/").at(-1) ?? src) })) };
  }

  /** One more file, once. */
  put(src) {
    const s = String(src ?? "").trim();
    if (!s || this.sounds.includes(s)) return false;
    this.sounds.push(s);
    this.render();
    return true;
  }

  static #add() {
    const last = this.sounds.at(-1) ?? "";
    new Compat.FilePicker({ type: "audio", current: last, callback: (path) => this.put(path) }).render(true);
  }

  static #remove(event, target) {
    this.sounds.splice(Number(target.dataset.index), 1);
    this.render();
  }

  static #listen(event, target) {
    const src = this.sounds[Number(target.dataset.index)];
    if (src) foundry.audio.AudioHelper.play({ src, volume: 0.35, autoplay: true, loop: false }, false);
  }

  static async #save() {
    await Settings.set("arsenalHitSounds", this.sounds);
  }
}
