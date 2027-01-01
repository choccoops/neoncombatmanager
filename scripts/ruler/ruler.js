import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { CPR } from "../cpr.js";
import { Conditions } from "../conditions/engine.js";
import { reach, bandOf, moveCheck, movementLeft, ranThisTurn, reachTaken, RUN_FLAG, COLORS } from "./ruler-core.js";
import { Cards } from "../combat/cards.js";
import { L } from "../util.js";
import { Attachments } from "../arsenal/attachments.js";

/** The combatant flag holding a token's path this Turn: { points: [{x, y}] (centres), metres, noMove }. */
export const PATH_FLAG = "path";

/**
 * The movement ruler: Foundry's own (v13 measures token drags itself, with waypoints and the path
 * walked), coloured by the band each square falls in: within the Move Action (cyan), with a Run
 * (yellow), out of reach (red), from the character's MOVE now (conditions included), counting what
 * they already walked this Turn. And the limit that goes with it: on their Turn, a token goes as
 * far as its character can.
 */
export const NeonRuler = {
  init() {
    // Before the first scene is drawn: a token keeps the ruler it was drawn with.
    Hooks.once("setup", () => {
      try {
        this.install();
      } catch (err) {
        console.warn(`${MODULE_ID} | ruler`, err);
      }
    });
    // In a fight, on their Turn, a token goes as far as its character can this Turn.
    Compat.onPreMove((doc, changes, options, userId, movement) => this.limit(doc, changes, options, movement)); // may cancel: too far
  },

  get on() {
    return Settings.get("movementRuler") !== "off";
  },

  /* ---------------------------------------- */
  /*  Who can go how far                      */
  /* ---------------------------------------- */

  /** The combatant for a token in the started combat, or null. */
  combatantOf(token) {
    const doc = token?.document ?? token;
    const combat = game.combats?.find?.((c) => c.started && (!c.scene || c.scene.id === doc?.parent?.id)) ?? null;
    return combat?.combatants?.find?.((c) => c.tokenId === doc?.id) ?? null;
  },

  /** How far this token's character gets this Turn: { move, run, why }. */
  reachFor(token) {
    const actor = token?.actor ?? token?.document?.actor;
    if (!actor) return { move: Infinity, run: Infinity, why: null };
    const cb = this.combatantOf(token);
    return reach(CPR.stat(actor, "move"), {
      prone: Conditions.has("prone", actor),
      grappled: Conditions.has("grappled", actor),
      // Behind a deployed Bipod there's no Move Action either, nor in a net.
      noMove: !!cb?.flags?.[MODULE_ID]?.[PATH_FLAG]?.noMove || Attachments.pinned(actor) || Conditions.has("netted", actor),
      // Skate Feet: 6 m more on a Run (the system's bonuses.run where an effect gives it, else by the chrome's name).
      runBonus: Math.max(Number(actor.bonuses?.run) || 0, CPR.hasGear(actor, ["Skate Foot"]) ? 6 : 0)
    });
  },

  /**
   * A token is about to move (whoever moves it): held to what its character can cover this Turn.
   * A player's move past it doesn't happen (or goes with a warning, by setting); a GM's always does.
   * A drag with corners is measured along them.
   */
  limit(doc, changes, options = {}, movement = null) {
    if (!("x" in (changes ?? {}) || "y" in (changes ?? {})) || options?.[MODULE_ID]?.free) return true;
    const mode = Settings.get("movementLimit");
    if (mode === "off" || !Settings.get("trackMovement")) return true;
    const cb = this.combatantOf(doc);
    const combat = cb?.parent ?? cb?.combat ?? null;
    if (!cb || !combat?.started || combat.combatant?.id !== cb.id) return true;
    const size = doc.parent?.grid?.size ?? canvas?.dimensions?.size ?? 100;
    const half = { x: ((Number(doc.width) || 1) * size) / 2, y: ((Number(doc.height) || 1) * size) / 2 };
    const from = { x: doc.x + half.x, y: doc.y + half.y };
    const to = { x: (changes.x ?? doc.x) + half.x, y: (changes.y ?? doc.y) + half.y };
    // Undoing a move (Ctrl+Z) is never held.
    if (options?.isUndo) return true;
    const full = this.reachFor(doc);
    // Past the Move Action takes a Run (the Action HUD's button), where there's an Action HUD to take it on.
    const ran = !this.runTaken || this.ran(cb, combat);
    const r = reachTaken(full, ran);
    const walked = this.historyFor(doc).metres;
    const step = Compat.measurePath(Compat.pathOf(doc, movement, { whole: true }) ?? [from, to]);
    const check = moveCheck({ walked, step, r, mode, gm: !!game.user?.isGM, ownTurn: true });
    if (!check.warn) return true;
    const unit = canvas?.scene?.grid?.units || canvas?.grid?.units || "m";
    const round = (n) => Math.round(n * 10) / 10;
    // Would a Run cover it? Then that's what to say.
    const needsRun = !ran && !moveCheck({ walked, step, r: full, mode, ownTurn: true }).warn;
    const why = check.why && !needsRun ? ` ${L(`${LANG}.Ruler.why.${check.why}`)}` : "";
    const key = needsRun ? (check.ok ? "PastMove" : "NeedRun") : check.ok ? "PastReach" : "Held";
    ui.notifications?.warn(L(`${LANG}.Ruler.${key}`, { name: doc.name, left: round(check.left), unit }) + why);
    return check.ok;
  },

  /** What a combatant has left to move this Turn (the carousel): { left, total, walked, run, why }, or null when movement isn't tracked. */
  leftFor(cb, combat = cb?.parent ?? game.combat) {
    const token = cb?.token;
    if (!token?.actor || !Settings.get("trackMovement")) return null;
    return movementLeft({ walked: Number(cb.flags?.[MODULE_ID]?.[PATH_FLAG]?.metres) || 0, r: this.reachFor(token), ran: this.ran(cb, combat), runTaken: this.runTaken });
  },

  /** Is a Run something that's taken (a button to press) here? Only with the Action HUD to press it on. */
  get runTaken() {
    return !!Settings.get("actionHud") && !!Settings.get("movementRun");
  },

  /** Has this combatant taken a Run this Turn? */
  ran(cb, combat = cb?.parent ?? game.combat) {
    return ranThisTurn(cb?.flags?.[MODULE_ID]?.[RUN_FLAG], combat?.round);
  },

  /**
   * Take a Run this Turn (the Action HUD): the Action goes on a second Move Action, and the
   * token can go on into the Run's distance. Pressed again before going that far, it's taken back.
   * @returns {Promise<boolean|null>} whether a Run is now taken; null when it can't be
   */
  async toggleRun(actor, token = null) {
    const combat = game.combats?.find?.((c) => c.started && [...(c.combatants ?? [])].some((x) => (token && x.tokenId === (token.id ?? token.document?.id)) || x.actor === actor || x.actorId === actor?.id)) ?? null;
    const cb = combat ? [...combat.combatants].find((x) => (token && x.tokenId === (token.id ?? token.document?.id)) || x.actor === actor || x.actorId === actor?.id) : null;
    if (!cb || combat.combatant?.id !== cb.id) {
      ui.notifications?.warn(L(`${LANG}.Hud.NotYourTurn`));
      return null;
    }
    if (!cb.isOwner) return null;
    if (this.ran(cb, combat)) {
      const r = this.reachFor(cb.token ?? token ?? { actor });
      if ((Number(cb.flags?.[MODULE_ID]?.[PATH_FLAG]?.metres) || 0) > r.move + 1e-6) {
        ui.notifications?.info(L(`${LANG}.Ruler.RunUsed`, { name: cb.name }));
        return true;
      }
      await cb.unsetFlag(MODULE_ID, RUN_FLAG);
      return false;
    }
    await cb.setFlag(MODULE_ID, RUN_FLAG, { round: combat.round });
    const r = this.reachFor(cb.token ?? token ?? { actor });
    const unit = canvas?.scene?.grid?.units || "m";
    await Cards.post({ actor, kicker: L(`${LANG}.Ruler.RunKicker`), title: L(`${LANG}.Ruler.RunTitle`, { name: cb.name }), body: `<p>${L(`${LANG}.Ruler.RunBody`, { total: r.run, unit })}</p>`, tone: "cyan" });
    return true;
  },

  /** The path walked this Turn (on its own Turn, in combat): { points, metres }. */
  historyFor(token) {
    const cb = this.combatantOf(token);
    const combat = cb?.parent ?? cb?.combat ?? game.combat;
    if (!cb || !Settings.get("trackMovement") || combat?.combatant?.id !== cb.id) return { points: [], metres: 0 };
    const p = cb.flags?.[MODULE_ID]?.[PATH_FLAG];
    return { points: Array.isArray(p?.points) ? p.points : [], metres: Number(p?.metres) || 0 };
  },

  /* ---------------------------------------- */
  /*  Foundry's token ruler, in our colours   */
  /* ---------------------------------------- */

  /** How far along the drawn path a waypoint is, in m/yds (Foundry counts from the path's start, the walked part included). */
  along: (waypoint) => {
    const d = Number(waypoint?.measurement?.distance);
    return Number.isFinite(d) ? d : null;
  },

  /** Where the part still to walk starts on the drawn path: the last waypoint already passed. */
  plannedFrom(waypoint) {
    for (let w = waypoint, n = 0; w && n < 500; w = w.previous, n++) if (w.stage === "passed") return this.along(w) ?? 0;
    return 0;
  },

  /**
   * What a token will have walked this Turn at a waypoint (or, with `offset`, at a grid square on
   * the way to it), in m/yds, or null. The walked part is this module's own count, which a push or
   * a stair doesn't add to; Foundry's is only used from where the token stands.
   */
  walkedAt(token, waypoint, offset = null) {
    let at = this.along(waypoint);
    if (at === null) return null;
    const prev = waypoint.previous;
    if (offset && prev?.center && typeof canvas?.grid?.getCenterPoint === "function") {
      const here = (this.along(prev) ?? 0) + Compat.measurePath([prev.center, canvas.grid.getCenterPoint(offset)]);
      at = Math.min(at, here);
    }
    return Math.max(0, at - this.plannedFrom(waypoint)) + this.historyFor(token).metres;
  },

  /** The band of a waypoint (or of a square on the way to it), or null for the part already walked. */
  bandAt(token, waypoint, offset = null) {
    if (!waypoint || waypoint.stage === "passed" || !(token?.actor ?? token?.document?.actor)) return null;
    const d = this.walkedAt(token, waypoint, offset);
    return d === null ? null : bandOf(d, this.reachFor(token));
  },

  /** Put the bands on Foundry's token ruler (whatever class it is by now). Once. */
  install() {
    const Base = CONFIG.Token?.rulerClass;
    if (!this.on || !Base || Base[`${MODULE_ID}Ruler`]) return false;
    const self = this;
    const tint = (style, band) => (band === null || !style ? style : { ...style, color: COLORS[band] });
    class NeonTokenRuler extends Base {
      static [`${MODULE_ID}Ruler`] = true;

      _getGridHighlightStyle(waypoint, offset) {
        return tint(super._getGridHighlightStyle(waypoint, offset), self.bandAt(this.token, waypoint, offset));
      }

      _getSegmentStyle(waypoint) {
        return tint(super._getSegmentStyle(waypoint), self.bandAt(this.token, waypoint));
      }

      _getWaypointLabelContext(waypoint, state) {
        const context = super._getWaypointLabelContext(waypoint, state);
        const band = context ? self.bandAt(this.token, waypoint) : null;
        if (band !== null) context.cssClass = `${context.cssClass ?? ""} ncm-band-${band}`.trim();
        return context;
      }
    }
    CONFIG.Token.rulerClass = NeonTokenRuler;
    return true;
  }
};
