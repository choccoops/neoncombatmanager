import { MODULE_ID } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { Lights } from "../lights/lights.js";
import { muzzleFor, blastFor, isSilenced } from "../lights/profiles.js";
import { classify } from "./kinds.js";
import { Diwako } from "./diwako.js";

/** Rounds shown for a fire mode: Automated Animations draws as many (aa.js). */
export const ROUNDS = { autofire: 5, suppressive: 8 };
/** The time between two rounds, by gun (ms), where the look on screen doesn't say. */
const GAP = { smg: 90, heavySmg: 90, assaultRifle: 110 };

/** An attack card's tag, as the shot its light is chosen by. */
export const shotOf = (a) => ({
  kind: a.weapon, ranged: !!a.ranged, flavor: a.flavor ?? null, ammoType: a.ammoType ?? "", ammoVariety: a.ammoVariety ?? "", mode: a.mode ?? "single",
  rounds: ROUNDS[a.mode] ?? (a.burst?.rounds || 1), gap: GAP[a.weapon] ?? 110, silenced: !!a.silenced
});

/**
 * Muzzle flashes and blasts, lit with Neon Lights. One flash a shot, whoever hears of it first:
 * Automated Animations at its first frame, else the attack's card once its dice have landed. (Where
 * Diwako's module and DF Active Lights run together, theirs flash and these don't.)
 */
export const Flash = {
  /** GM: ambient lights that versions before 1.89 flashed with and left behind go when the world loads. */
  async ready() {
    if (!Compat.isActiveGM) return 0;
    let n = 0;
    for (const scene of game.scenes ?? []) {
      const ids = [...(scene.lights ?? [])].filter((l) => l.flags?.[MODULE_ID]?.flash).map((l) => l.id);
      if (ids.length) await scene.deleteEmbeddedDocuments("AmbientLight", ids);
      n += ids.length;
    }
    return n;
  },

  get on() {
    return !!Settings.get("arsenalPlayerFlashes") && !Diwako.owns("flashes");
  },

  /**
   * A shot goes off: light its muzzle, for everyone.
   * @param {object} token - the shooter's token (or its document)
   * @param {object|null} target - who or what it's fired at (a token or a point)
   * @param {object} shot - see muzzleFor; and key (the card's id: one flash for it), delay, onlyHere
   * @returns {string[]} the lights played
   */
  fire(token, target = null, { key = null, delay = 0, onlyHere = false, ...shot } = {}) {
    if (!this.on || !token) return [];
    return muzzleFor(shot).map(({ profile, turn }) => Lights.play(profile, { at: token, toward: target, turn, muzzle: true, delay, onlyHere, key: key ? `${key}:${profile.id}` : null })).filter(Boolean);
  },

  /** The flash for an attack card (the shooter's client). */
  fromTag(a, key, { delay = 0 } = {}) {
    if (!a?.ranged || !canvas?.tokens) return [];
    return this.fire(canvas.tokens.get(a.tokenId), canvas.tokens.get(a.targets?.[0]) ?? null, { ...shotOf(a), key, delay });
  },

  /** An area attack's launcher going off, here (every client hears of the blast by itself). */
  launch(token, center, b, { key = null, delay = 0 } = {}) {
    return this.fire(token, center, { kind: b.kind, ranged: true, ammoType: "", ammoVariety: b.ammoVariety, key, delay, onlyHere: true });
  },

  /** A blast, here: the fireball, and what it leaves burning. */
  blast(center, b, { key = null, delay = 0, elevation = 0, scene = null } = {}) {
    if (!Settings.get("blastLights")) return null;
    const p = blastFor({ kind: b.kind, ammoType: b.ammoType, size: b.area?.size }, { linger: !!Settings.get("blastGlow") });
    return p ? Lights.play(p, { at: { ...center, elevation }, scene, key, delay, onlyHere: true }) : null;
  },

  /**
   * For other modules: a muzzle flash for a weapon (`item`, with the ammo and upgrades it has) or
   * for a kind of gun ({ weapon: "assaultRifle", mode: "autofire" }). A token by itself is taken too,
   * with the rest after it: read as options, its own `target` is a drawing of Foundry's (and v13 warns).
   */
  api(options = {}, more = null) {
    const alone = !!(options?.document ?? options?.documentName);
    const { token = null, target = null, item = null, ammo = null, upgrades = [], weapon = null, mode = "single", rounds = null, gap = null, ...rest } = alone ? { ...(typeof more === "object" ? more : {}), token: options } : options ?? {};
    const info = item ? classify(item, ammo, upgrades) : { kind: weapon ?? "pistol", ranged: true };
    return this.fire(token, target, {
      kind: info.kind, ranged: info.ranged, flavor: info.flavor ?? null, ammoType: info.ammoType ?? "", ammoVariety: info.ammoVariety ?? "",
      silenced: item ? isSilenced(item.name, upgrades.map((u) => u.name)) : false, ...rest, mode, rounds: rounds ?? ROUNDS[mode] ?? 1, gap: gap ?? GAP[info.kind] ?? 110
    });
  }
};
