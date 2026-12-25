import { MODULE_ID, LANG } from "../constants.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { Core } from "../neonfx/core.js";
import { Diwako } from "./diwako.js";
import { L } from "../util.js";

/** The share of the player's FX volume a table's own hit sound plays at. */
const LEVEL = 0.8;

/** Who a card's shots hit and missed, pure: [{ id, hit }] by target (nothing for one with no DV). */
export function outcomes(a) {
  if (a?.mode === "suppressive") return [];
  const hits = a?.hits ?? [];
  return (a?.targets ?? []).map((id, i) => ({ id, dv: hits[i]?.dv, sealed: !!hits[i]?.floor })).filter((t) => t.dv !== null && t.dv !== undefined && !t.sealed)
    .map((t) => ({ id: t.id, hit: Number(a.total) > Number(t.dv) }));
}

/**
 * What the table adds to a hit or a miss: the GM's own list of hit sounds (one of them, at random,
 * as the round arrives), and MISS over whoever was missed. Neon Arsenal's impact sounds and
 * Automated Animations' hits are theirs, and go on as they are.
 */
export const HitMarks = {
  init() {
    Socket.on("event:arsenalMarks", (data) => this.local(data));
  },

  /** @returns {object|null} what was shown: { sound, missed } */
  onAttack(a, { delay = 0, whispered = false, rand = Math.random } = {}) {
    const all = outcomes(a);
    const sounds = Settings.get("arsenalHitSounds") ?? [];
    const sound = Settings.get("arsenalHitSoundsOn") && !Diwako.owns("hitSounds") && sounds.length && all.some((t) => t.hit) ? sounds[Math.floor(rand() * sounds.length)] : null;
    const missed = Settings.get("arsenalMissMark") && !Diwako.owns("missMark") ? all.filter((t) => !t.hit).map((t) => t.id) : [];
    if (!sound && !missed.length) return null;
    const data = { scene: canvas?.scene?.id ?? null, sound, missed, delay: Math.max(0, Number(delay) || 0) };
    // A whispered roll's result stays with whoever rolled it.
    if (!whispered) Socket.broadcast("arsenalMarks", data);
    this.local(data);
    return { sound, missed };
  },

  local({ scene, sound = null, missed = [], delay = 0 } = {}) {
    const show = () => {
      if (sound) this.sound(sound);
      if (scene === canvas?.scene?.id) for (const id of missed) this.miss(canvas.tokens?.get(id));
    };
    if (delay > 0) setTimeout(show, Math.min(5000, delay));
    else show();
  },

  /** A file of the table's, on this client only, at this player's FX volume. Only one the GM listed. */
  sound(src) {
    const volume = Core.volume(LEVEL);
    if (volume <= 0 || !(Settings.get("arsenalHitSounds") ?? []).includes(src)) return false;
    foundry.audio.AudioHelper.play({ src, volume, autoplay: true, loop: false }, false);
    return true;
  },

  /** MISS over a token: JB2A's where it's installed, else floating text. */
  miss(token) {
    if (!token?.visible) return false;
    const file = Core.on ? Core.jb2a(["jb2a.ui.miss"], ["red", "white"]) : null;
    if (file) {
      try {
        new Sequence({ moduleName: MODULE_ID, softFail: true }).effect().file(file).atLocation(token, { offset: { x: 0, y: -0.55 }, gridUnits: true }).scaleToObject(1.35).locally().play();
        return true;
      } catch (err) {
        console.warn(`${MODULE_ID} | miss mark`, err);
      }
    }
    canvas.interface?.createScrollingText?.(token.center, L(`${LANG}.Arsenal.MissMark`), { anchor: CONST.TEXT_ANCHOR_POINTS?.TOP, fontSize: 32, fill: 0xff2a6d, stroke: 0x07070b, strokeThickness: 4, duration: 1400 });
    return true;
  }
};
