import { LANG } from "../constants.js";
import { L } from "../util.js";
import { specialsOf } from "./specials.js";
import { Rebuilds } from "./rebuilds.js";
import { classify } from "./kinds.js";
import { loadedAmmo } from "./aa.js";
import { attachmentRules, mergeSpecials } from "./attachments-data.js";

/**
 * A weapon's rules as it stands: its card's own (scripts/arsenal/specials.js), with what each
 * attachment and enhancement fitted to it adds (scripts/arsenal/attachments-data.js), for the
 * moment asked about. Attachments inside a holder count like any other.
 */
const SPEEDWARE = /\b(kerenzikov|sandevistan|speedware)\b/i;

export const Attachments = {
  /**
   * What the gates go by, from the weapon and its wielder. `moment` adds what only a roll knows:
   * { ammo, charged, head, leg, ricochet } (left out, a gate on it doesn't hold).
   */
  context(item, actor = item?.actor, moment = {}, upgrades = Rebuilds.upgradesOf(item, actor), base = specialsOf(item)) {
    const { ammo = loadedAmmo(item, actor), ...rest } = moment;
    const info = classify(item, ammo, upgrades);
    const s = item?.system ?? {};
    return {
      base,
      twoHands: !!Rebuilds.state(actor, item).twoHands,
      hands: Number(s.handsReq) || 1,
      // Excellent Quality, or a card that makes it so in two hands.
      excellent: String(s.quality ?? "").toLowerCase() === "excellent" || (base?.twoHanded?.attack ?? 0) > 0,
      flavor: info.flavor ?? null,
      ammoType: info.ammoType || null,
      ammoVariety: info.ammoVariety || null,
      ranged: !!info.ranged,
      explosive: !!info.explosive,
      weaponType: String(s.weaponType ?? ""),
      speedware: [...(actor?.items ?? [])].some((i) => i.type === "cyberware" && i.system?.isInstalled !== false && SPEEDWARE.test(i.name ?? "")),
      ...rest
    };
  },

  /** A reminder's line, in the module's words, opened by the attachment's name. */
  text(key, name) {
    return L(`${LANG}.Arsenal.Attachment.${key}`, { name: name ?? "" });
  },

  /**
   * The weapon's rules with its attachments': what specialsOf gives, and more (or null).
   * @param {object} [moment] - { ammo, charged, head, leg, ricochet }: what the roll knows
   */
  specials(item, actor = item?.actor, moment = {}) {
    const base = specialsOf(item);
    const upgrades = Rebuilds.upgradesOf(item, actor);
    if (!upgrades.length) return base;
    const { rules, twoHandSwitch } = attachmentRules(upgrades, this.context(item, actor, moment, upgrades, base));
    return mergeSpecials(base, rules, (key, name) => this.text(key, name), { twoHandSwitch });
  }
};
