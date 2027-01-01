import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { L, debounce } from "../util.js";
import * as Rules from "./rules.js";

const LAYER = "ncmChase";
const INK = { line: 0x05d9e8, turn: 0xf3e600, warn: 0xff2a6d, dim: 0x9aa4b2 };

/**
 * The chase, on the map. There is no window: the vehicles' own tokens are the chase.
 *
 * - The road runs up the map, the way vehicle tokens are drawn (nose up): forward is toward the top.
 * - The GM's client keeps every vehicle a band of map squares ahead of the one a chase square
 *   behind it (Rules.columns), and slides the tokens when the chase moves. Left and right is free:
 *   a lane is the GM's and the drivers' to pick.
 * - The GM drags a vehicle forward or back along the road to set its square.
 * - Every client draws what the map can't say by itself: the range bands, measured from the
 *   vehicle whose Turn it is; under each vehicle, where it stands this Round; and over the vehicle
 *   of whoever's Turn it is, their name and their seat.
 */
export const ChaseScene = {
  /** Set by scripts/chase/chase.js (it imports this file, not the other way round). */
  chase: null,

  init(chase) {
    this.chase = chase;
    const redraw = debounce(() => this.draw(), 60);
    for (const h of ["canvasReady", "updateCombat", "deleteCombat", "updateCombatant", "createCombatant", "deleteCombatant", "controlToken", "refreshToken", "deleteToken", "createToken"]) Hooks.on(h, () => { redraw(); });
    Hooks.on("updateToken", (doc, changed, options) => {
      this.onTokenMoved(doc, changed, options).catch((err) => console.error(`${MODULE_ID} | chase`, err));
      redraw();
    });
    this.redraw = redraw;
  },

  redraw() {},

  /** The map's length in squares (bottom to top), and the squares the longest vehicle takes. */
  _fit(tokens = []) {
    const d = globalThis.canvas?.dimensions ?? {};
    const size = Number(d.size) || Number(globalThis.canvas?.grid?.size) || 100;
    const height = Number(d.sceneHeight ?? d.height) || 0;
    const top = Number(d.sceneY) || 0;
    const room = Math.max(1, ...tokens.map((t) => Math.ceil(Number(t?.document?.height ?? 1) || 1)));
    // `width` is what Rules.columns calls the length of the road it has to fit the chase on.
    return { size, width: Math.floor(height / size), room, left: Number(d.sceneX) || 0, top, bottom: top + height, across: Number(d.sceneWidth ?? d.width) || 0 };
  },

  _tokens(chase) {
    return Rules.active(chase).map(([id]) => this.chase.token(id)).filter((t) => t?.document);
  },

  /** How long a token is, in squares. */
  _long(doc) {
    return Math.max(1, Number(doc?.height) || 1);
  },

  /** How far up the road a token's tail is from the bottom of the map, in squares. */
  _col(doc, fit) {
    return (fit.bottom - (Number(doc?.y) || 0)) / fit.size - this._long(doc);
  },

  /** Where a token's top edge goes to stand that far up the road. */
  _y(doc, col, fit) {
    return Math.round(fit.bottom - (col + this._long(doc)) * fit.size);
  },

  /** The squares a chase starts with, from where the tokens stand along the road. */
  squaresFor(tokens) {
    const fit = this._fit(tokens);
    const placed = tokens.filter((t) => Number.isFinite(Number(t?.document?.y)));
    return Rules.squaresFrom(Object.fromEntries(placed.map((t) => [t.id, this._col(t.document, fit)])));
  },

  /** GM: stand every vehicle where the chase says it is, along the road. */
  async layout(combat = game.combat) {
    const chase = this.chase?.of(combat);
    const scene = globalThis.canvas?.scene;
    if (!chase || !scene?.updateEmbeddedDocuments || !Compat.isActiveGM) return 0;
    const tokens = this._tokens(chase);
    const fit = this._fit(tokens);
    if (!fit.width) return 0;
    const { cols } = Rules.columns(chase, fit);
    const updates = tokens
      .map((t) => ({ _id: t.id, y: this._y(t.document, cols[t.id], fit) }))
      .filter((u) => Math.abs(u.y - (Number(this.chase.token(u._id)?.document?.y) || 0)) > 1);
    if (updates.length) await scene.updateEmbeddedDocuments("Token", updates, { ...Compat.unblocked(...updates.map((u) => u._id)), ncmChase: true });
    return updates.length;
  },

  /** The GM dragged a vehicle along the road: that's its square now. */
  async onTokenMoved(doc, changed, options = {}) {
    if (options?.ncmChase || !("y" in (changed ?? {})) || !Compat.isActiveGM) return null;
    const combat = game.combat;
    const chase = this.chase?.of(combat);
    const v = chase?.vehicles?.[doc.id];
    if (!v || v.out || chase.ended) return null;
    const fit = this._fit(this._tokens(chase));
    if (!fit.width) return null;
    const square = Rules.squareAt(this._col(doc, fit), chase, fit);
    if (square !== v.square) await this.chase.shift(doc.id, square - v.square, combat);
    else await this.layout(combat);
    return square;
  },

  /* ---------------------------------------- */
  /*  Drawing                                 */
  /* ---------------------------------------- */

  _text(text, { size = 16, fill = 0xffffff } = {}) {
    const t = new PIXI.Text(String(text), { fontFamily: "Signika, sans-serif", fontSize: size, fontWeight: "700", fill, stroke: 0x07070b, strokeThickness: 4, align: "center" });
    t.anchor.set(0.5, 0);
    return t;
  },

  /** What stands under a vehicle: where its Round has got to. */
  status(info, chase) {
    const v = info.v;
    const out = [];
    if (v.wild) out.push(L(`${LANG}.Chase.Chip.wild`));
    else if (v.pos) out.push(`✓ ${L(`${LANG}.Chase.Hud.${v.pos.intent}`)}`);
    else if (info.limits.forced) out.push(L(`${LANG}.Chase.Hud.Forced`));
    else if (chase.pending && info.driver) out.push(L(`${LANG}.Chase.Chip.waiting`));
    if (!info.driver) out.push(L(`${LANG}.Chase.NoDriver`));
    if (v.pit) out.push(L(`${LANG}.Chase.Chip.pit`));
    if (v.close) out.push(L(`${LANG}.Chase.Chip.close`));
    if (info.tanks) out.push(L(`${LANG}.Chase.Chip.nos`, { left: info.tanksLeft, tanks: info.tanks }));
    if (chase.obstacle && !(chase.obstacle.done ?? []).includes(info.id) && info.driver) out.push(L(`${LANG}.Chase.Chip.obstacle`, { dv: chase.obstacle.dv }));
    return out;
  },

  /** Draw the chase on this client's canvas (or clear it when there's none). */
  draw() {
    const canvas = globalThis.canvas;
    const parent = canvas?.interface ?? canvas?.controls;
    if (!canvas?.ready || !parent || typeof PIXI === "undefined") return;
    try {
      parent[LAYER]?.destroy({ children: true });
      parent[LAYER] = null;
      const chase = this.chase?.on ? this.chase.of() : null;
      if (!chase || chase.ended) return;
      const tokens = this._tokens(chase);
      if (!tokens.length) return;
      const layer = parent.addChild(new PIXI.Container());
      layer.eventMode = "none";
      parent[LAYER] = layer;
      const fit = this._fit(tokens);
      const turn = this.chase.turn();
      const focus = chase.vehicles[turn?.info?.id] ? turn.info.id : tokens.find((t) => t.controlled)?.id ?? null;
      const { band, cols, back } = Rules.columns(chase, fit);

      // The range bands across the road, as the vehicle in focus measures them.
      if (focus && cols[focus] !== undefined) {
        const g = layer.addChild(new PIXI.Graphics());
        const mine = chase.vehicles[focus].square;
        const first = back - 1;
        const last = Math.max(...Rules.active(chase).map(([, v]) => v.square)) + 1;
        for (let sq = first; sq <= last; sq++) {
          // The tail line of a vehicle in this square; the band's edge is half a band behind its middle.
          const tail = fit.bottom - (Rules.MARGIN + (sq - back) * band) * fit.size;
          const edge = tail + (band * fit.size) / 2 - fit.size / 2;
          g.lineStyle(2, INK.line, 0.22).moveTo(fit.left, edge).lineTo(fit.left + fit.across, edge);
          const gap = Math.abs(sq - mine);
          const b = Rules.band(gap);
          const label = sq === mine ? L(`${LANG}.Chase.Scene.Here`) : b ? L(`${LANG}.Chase.Scene.Band`, { min: b.min, max: b.max }) : L(`${LANG}.Chase.Scene.Gone`);
          const t = layer.addChild(this._text(label, { size: Math.max(14, fit.size * 0.3), fill: sq === mine ? INK.turn : b ? INK.line : INK.warn }));
          t.anchor.set(0, 0.5);
          t.position.set(fit.left + 8, tail - fit.size / 2);
        }
      }

      for (const tok of tokens) {
        const info = this.chase.info(tok.id, chase);
        const cx = tok.document.x + (tok.w ?? fit.size) / 2;
        const lines = this.status(info, chase);
        if (lines.length) {
          const t = layer.addChild(this._text(lines.join("  ·  "), { size: Math.max(13, fit.size * 0.24), fill: info.v.wild ? INK.warn : INK.dim }));
          t.position.set(cx, tok.document.y + (tok.h ?? fit.size) + 4);
        }
        // Whose Turn it is, and where they sit.
        if (turn?.info?.id === tok.id) {
          const g = layer.addChild(new PIXI.Graphics());
          g.lineStyle(4, INK.turn, 0.95).drawRoundedRect(tok.document.x - 6, tok.document.y - 6, (tok.w ?? fit.size) + 12, (tok.h ?? fit.size) + 12, 10);
          const t = layer.addChild(this._text(`▶ ${turn.label}`, { size: Math.max(16, fit.size * 0.34), fill: INK.turn }));
          t.anchor.set(0.5, 1);
          t.position.set(cx, tok.document.y - 10);
        }
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | drawing the chase`, err);
    }
  }
};
