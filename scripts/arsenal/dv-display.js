import { MODULE_ID } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { debounce } from "../util.js";
import { Dv } from "./dv.js";

/** Fired as a token becomes, or stops being, one this player is looking at: (token, report|null, { hovered, targeted }). */
export const DV_HOOK = `${MODULE_ID}.dvLook`;

/**
 * The DV display: with one of your tokens selected, point at someone (or target them) and what
 * each of your ranged weapons needs to hit them shows beside their token.
 *
 * It's one reader of the DV service (Dv.report). Another display takes its place with claim(id):
 * these labels then stay away, and DV_HOOK goes on telling who's being looked at, with the report.
 */
export const DvDisplay = {
  /** token id -> { token, label } */
  shown: new Map(),
  /** token id -> the newest look at it: an older one still reading its tables is dropped. */
  turns: new Map(),
  looking: new Set(),
  hovered: null,
  claims: new Set(),
  /** Whether this player may be told of a token at all (scripts/hover/hover.js: hidden, secret, cloaked). */
  gate: null,

  init() {
    Hooks.on("hoverToken", (token, on) => {
      if (on) this.hovered = token;
      else if (this.hovered === token) this.hovered = null;
      this.look(token);
    });
    Hooks.on("targetToken", (user, token) => {
      if (user === game.user || user?.id === game.user?.id) this.look(token);
    });
    const again = debounce(() => this.refresh(), 60);
    // Who's selected, where they stand, what they hold, and whether there's a fight on: all change the answer.
    for (const h of ["controlToken", "updateToken", "updateItem", "createItem", "deleteItem", "combatStart", "updateCombat", "deleteCombat", `${MODULE_ID}.dvChanged`]) Hooks.on(h, () => again());
    Hooks.on("refreshToken", (token) => this.place(token));
    Hooks.on("destroyToken", (token) => {
      if (this.hovered === token) this.hovered = null;
      this.drop(token.id);
    });
    Hooks.on("canvasTearDown", () => this.clear());
    for (const h of ["createRollTable", "updateRollTable", "deleteRollTable", "updateSetting"]) Hooks.on(h, () => Dv.clear());
  },

  /** Another display shows the DVs: ours stand back until release(id). */
  claim(id) {
    this.claims.add(String(id));
    this.refresh();
    return () => this.release(id);
  },

  release(id) {
    this.claims.delete(String(id));
    this.refresh();
  },

  /** Do our own labels show here? (Not under another display, Diwako's, or with the setting off.) */
  get draws() {
    return !this.claims.size && !Dv.diwako && !!Settings.get("arsenalDvDisplay");
  },

  allows(token) {
    return !this.gate || !!this.gate(token);
  },

  state(token) {
    return { hovered: this.hovered === token, targeted: [...(game.user?.targets ?? [])].includes(token) };
  },

  /** Is this player looking at a token, and what do they see? Called whenever that may have changed. */
  async look(token) {
    const id = token?.id;
    if (!id) return null;
    const turn = (this.turns.get(id) ?? 0) + 1;
    this.turns.set(id, turn);
    const state = this.state(token);
    if (!state.hovered && !state.targeted) {
      this.drop(id);
      if (this.looking.delete(id)) Hooks.callAll(DV_HOOK, token, null, state);
      return null;
    }
    this.looking.add(id);
    let report = null;
    try {
      report = await Dv.report(token);
    } catch (err) {
      console.warn(`${MODULE_ID} | DV display`, err);
    }
    // Looked at again, or away, while the tables were read.
    if (this.turns.get(id) !== turn || token.destroyed) return null;
    Hooks.callAll(DV_HOOK, token, report, state);
    // A climber drawn apart on a ladder has its DVs beside where it's drawn (scripts/senses/climb.js).
    const text = this.draws && !token._ncmFan && this.allows(token) ? Dv.textOf(report) : null;
    this.drop(id, { keepTurn: true });
    if (text) this.draw(token, text);
    return report;
  },

  /** The text beside a token, over the tokens and the lighting. */
  draw(token, { text, right }) {
    const layer = canvas?.controls;
    if (!layer) return null;
    const style = CONFIG.canvasTextStyle.clone();
    style.align = right ? "left" : "right";
    const label = new Compat.PreciseText(text, style);
    label.eventMode = "none";
    label.anchor.set(right ? 0 : 1, 0);
    label.ncmRight = right;
    layer.addChild(label);
    this.shown.set(token.id, { token, label });
    this.place(token);
    return label;
  },

  place(token) {
    const s = this.shown.get(token?.id);
    if (!s || s.label.destroyed) return;
    s.label.position.set(s.label.ncmRight ? token.x + token.w + 15 : token.x - 15, token.y);
  },

  drop(id, { keepTurn = false } = {}) {
    const s = this.shown.get(id);
    this.shown.delete(id);
    if (!keepTurn) this.turns.set(id, (this.turns.get(id) ?? 0) + 1);
    if (s && !s.label.destroyed) s.label.destroy();
  },

  /** Everyone being looked at, again. */
  refresh() {
    const tokens = new Set([...(this.hovered ? [this.hovered] : []), ...(game.user?.targets ?? [])]);
    const gone = [...this.looking].filter((id) => ![...tokens].some((t) => t.id === id));
    for (const id of gone) {
      const t = this.shown.get(id)?.token ?? canvas?.tokens?.get?.(id);
      if (t) this.look(t);
      else {
        this.drop(id);
        this.looking.delete(id);
      }
    }
    return Promise.all([...tokens].filter((t) => t && !t.destroyed).map((t) => this.look(t)));
  },

  clear() {
    for (const id of [...this.shown.keys()]) this.drop(id);
    this.looking.clear();
    this.turns.clear();
    this.hovered = null;
  }
};
