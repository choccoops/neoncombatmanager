/**
 * What a fitted attachment or enhancement adds to its weapon's own rules (2070 Item Compendium,
 * Attachments & Mods, Iconics, Cyberware enhancements), by the attachment's name. Reading an
 * attachment's text the way a weapon's card is read gets too much wrong, so each one is written
 * down here, in the keys scripts/arsenal/specials.js already runs. Pure: data, and the functions
 * that fold it into a weapon's rules.
 *
 * An entry: { id, match (source of a RegExp, against the attachment's name: any case, a quality or
 * variant after it), rules: [{ when?, set }] }.
 *
 * `when` (every gate must hold; one the moment can't answer counts as not holding):
 *   twoHands   the weapon's Two hands switch is on
 *   hands      the hands the weapon asks for (1 or 2)
 *   excellent  the weapon is Excellent Quality (or its card makes it so in two hands)
 *   flavor     "power" | "smart" | "tech"
 *   ammoType / ammoVariety   what's loaded (a string, or a list of them)
 *   charged    a Tech charge on the shot
 *   head / leg an Aimed Shot at that location (false: not one)
 *   ricochet   the attack was a ricochet
 *   ranged / explosive   the weapon's kind
 *   weaponType the system's weapon type (a string or a list); `notWeaponType` the reverse
 *   speedware  the wielder has speedware installed
 *   variant    the choice made on the attachment (its name, or a `variant` flag)
 *   with / without   another attachment on the weapon, or none such (source of a RegExp against its name)
 *   hostHas    a key the weapon's own card already has
 *
 * `set` (how each folds into the weapon's rules):
 *   attackMod, aimedMod, autofireMod, critBonus, firstShot, aimedDodge   added
 *   aimedDice        the best among the attachments, added to the card's own
 *   ablate           { extra }: added (and to the charged number, when the card has one)
 *   twoHanded        { attack, aimed, autofire }: Excellent Quality's +1 once, the rest added
 *   mixed            ammo types the magazine takes, added to the card's own
 *   autofireDie      one more die on the Autofire damage roll, the lowest dropped
 *   chargeCost       "half", unless the card charges for nothing
 *   reload           { move } a Move Action reload; { actionsAdd, half } on top of one
 *   throughCover, noAimed, ap, noPowerBonus   switched on
 *   bodyReqAdd       added to the card's BODY requirement
 *   check / effect   the card's, when it has none (else they come up as a reminder)
 *   remind           [{ on, key }]: a line from the language file on the roll that triggers it.
 *                    on: "attack", "autofire", "suppressive" (attack cards); "damage",
 *                    "aimedDamage" (damage cards); "crit", "headCrit" (a Critical Injury)
 */
export const ATTACHMENTS = [
  { id: "autoCompensator", match: "auto-?compensator", rules: [{ set: { autofireMod: 1 } }] },
  { id: "bleedout", match: "bleedout", rules: [{ set: { critBonus: 5 } }] },
  { id: "bufferStock", match: "buffer stock", rules: [{ when: { twoHands: true }, set: { autofireDie: 1 } }] },
  { id: "firecracker", match: "firecracker", rules: [
    { set: { throughCover: true, ablate: { extra: 1 } } },
    { when: { hostHas: "throughCover" }, set: { remind: [{ on: "damage", key: "firecrackerCover" }] } }
  ] },
  { id: "foregrip", match: "foregrip", rules: [
    { when: { hands: 1, excellent: false }, set: { twoHanded: { attack: 1, aimed: 0, autofire: 0 } } },
    { when: { excellent: true }, set: { twoHanded: { attack: 0, aimed: 1, autofire: 1 } } },
    { when: { hands: 2, excellent: false, with: "laser sight" }, set: { twoHanded: { attack: 0, aimed: 1, autofire: 1 } } }
  ] },
  { id: "hackatomy", match: "hackatomy", rules: [{ when: { leg: false }, set: { remind: [{ on: "crit", key: "hackatomy" }] } }] },
  { id: "haemocide", match: "ha?emocide", rules: [{ set: { attackMod: -2, noAimed: true } }] },
  { id: "headhopper", match: "headhopper", rules: [{ when: { flavor: "smart", ammoType: "smart" }, set: { aimedDice: 1 } }] },
  { id: "headtoll", match: "headtoll", rules: [{ set: { aimedDice: 1 } }] },
  { id: "ko", match: "k\\.? ?o\\.?(?![a-z])", rules: [
    { set: { bodyReqAdd: 1 } },
    { when: { head: true }, set: { check: { dv: 13, skill: "Athletics", key: "ko" }, effect: { id: "prone", dv: 13, skill: "Athletics", own: true } } }
  ] },
  { id: "kneel", match: "kneel!?", rules: [{ when: { leg: true }, set: { remind: [{ on: "crit", key: "kneel" }] } }] },
  { id: "magCoupler", match: "mag coupler", rules: [{ set: { reload: { move: "twoHanded" } } }] },
  { id: "matchTrigger", match: "match trigger", rules: [{ set: { aimedDodge: -1 } }] },
  { id: "multiAmmoSelector", match: "multi-?ammo selector", rules: [{ set: { mixed: 3 } }] },
  // Its +1 to ricochets is a Rebuild trait (ricochetBonus), which Neon At Home registers.
  { id: "multiPurposeMuzzle", match: "multi-?purpose muzzle(?: device)?", rules: [{ set: { autofireMod: 1 } }] },
  { id: "shuffler", match: "shuffler", rules: [{ set: { reload: { actionsAdd: 1, half: true } } }] },
  { id: "sliceEmUp", match: "slice ['’]?em up", rules: [{ set: { remind: [{ on: "crit", key: "sliceEmUp" }] } }] },
  // An Acid Paintball takes 1 SP whether or not the shot got through: not ablation, so it's said, not done.
  { id: "solvent", match: "solvent", rules: [{ when: { excellent: true }, set: { remind: [{ on: "damage", key: "solvent" }] } }] },
  { id: "supercharger", match: "supercharger", rules: [{ set: { chargeCost: "half" } }] },
  { id: "vivisector", match: "vivisector", rules: [{ when: { ammoVariety: "shotgunShell" }, set: { remind: [{ on: "crit", key: "vivisector" }] } }] },
  { id: "zenith", match: "zenith", rules: [{ set: { firstShot: 1 } }] },
  { id: "critochet", match: "critochet", rules: [{ when: { ricochet: true }, set: { remind: [{ on: "crit", key: "critochet" }] } }] },
  { id: "pyro", match: "pyro", rules: [
    { set: { noPowerBonus: true, effect: { id: "onFireMild", crit: true }, remind: [{ on: "crit", key: "pyro" }] } }
  ] },
  // "A Critical Injury that ablates armor takes 1 more": the SP ablated is set before the dice are known, so it's said.
  { id: "swissCheese", match: "swiss cheese", rules: [{ set: { noPowerBonus: true, remind: [{ on: "crit", key: "swissCheese" }] } }] },
  // Reminders: rules the table runs, brought up on the roll they belong to.
  { id: "severance", match: "severance", rules: [{ set: { remind: [{ on: "aimedDamage", key: "severance" }] } }] },
  { id: "oppressor", match: "oppressor", rules: [{ set: { remind: [{ on: "suppressive", key: "oppressor" }] } }] },
  { id: "cyclone", match: "cyclone", rules: [{ set: { remind: [{ on: "damage", key: "cyclone" }] } }] },
  { id: "improvedSilencer", match: "improved silencer", rules: [{ set: { remind: [{ on: "attack", key: "improvedSilencer" }] } }] },
  { id: "covertBuild", match: "covert build", rules: [
    { when: { ranged: true, explosive: false, notWeaponType: "bow", without: "improved silencer" }, set: { remind: [{ on: "attack", key: "improvedSilencer" }] } }
  ] },
  { id: "elegantSpeed", match: "elegant speed", rules: [{ when: { speedware: true }, set: { remind: [{ on: "attack", key: "elegantSpeed" }] } }] },
  // Cyberware enhancements, in a weapon that's chrome.
  { id: "serratedEdge", match: "serrated edge", rules: [{ set: { ablate: { extra: 1 } } }] },
  { id: "springLoaded", match: "spring[- ]loaded", rules: [{ set: { ablate: { extra: 1 } } }] },
  { id: "quickDrawServo", match: "quick-?draw servo", rules: [{ set: { firstShot: 1 } }] },
  { id: "modifiedPlating", match: "modified plating", rules: [
    { when: { variant: "thermal" }, set: { ablate: { extra: 1 } } },
    { when: { variant: null }, set: { remind: [{ on: "damage", key: "modifiedPlating" }] } }
  ] }
];

/** An attachment's name as the table matches it: plain quotes, no quality in front, one space between words. */
export function attachmentName(name) {
  return String(name ?? "").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase().replace(/^(?:poor|standard|excellent)(?: quality)? /, "");
}

const compiled = new Map();
const matcher = (def) => {
  if (!compiled.has(def)) compiled.set(def, new RegExp(`^(?:${def.match})(?![a-z0-9])`, "i"));
  return compiled.get(def);
};

/** The table's entry for an attachment by its name, or null. */
export function attachmentDef(name, list = ATTACHMENTS) {
  const n = attachmentName(name);
  return n ? list.find((d) => matcher(d).test(n)) ?? null : null;
}

/** The choice made on an attachment that covers several (Modified Plating): from its flag, or the one word its name keeps. */
export function variantOf(upgrade, words = ["electric", "thermal", "toxic"]) {
  const flag = String(upgrade?.variant ?? "").toLowerCase();
  if (flag) return flag;
  const named = words.filter((w) => new RegExp(`\\b${w}\\b`, "i").test(String(upgrade?.name ?? "")));
  return named.length === 1 ? named[0] : null;
}

const asList = (v) => (Array.isArray(v) ? v : [v]);

/** Does a rule's `when` hold in this moment? A gate the moment has no answer for doesn't. */
export function gateHolds(when = {}, ctx = {}, upgrade = null) {
  for (const [k, want] of Object.entries(when ?? {})) {
    switch (k) {
      case "with":
      case "without": {
        const re = new RegExp(want, "i");
        const mine = attachmentName(upgrade?.name);
        const there = (ctx.names ?? []).some((n) => n !== mine && re.test(n));
        if (there !== (k === "with")) return false;
        break;
      }
      case "hostHas":
        if (!ctx.base?.[want]) return false;
        break;
      case "variant":
        if (variantOf(upgrade) !== want) return false;
        break;
      case "notWeaponType":
        if (ctx.weaponType === undefined || asList(want).includes(ctx.weaponType)) return false;
        break;
      case "hands":
        if (Number(ctx.hands) !== Number(want)) return false;
        break;
      default:
        if (want === true) {
          if (ctx[k] !== true) return false;
        } else if (want === false) {
          // "Not one": the moment must know (an attack roll has no location yet, a damage roll does).
          if (ctx[k] !== false) return false;
        } else if (ctx[k] === undefined || ctx[k] === null || !asList(want).includes(ctx[k])) return false;
    }
  }
  return true;
}

/**
 * The rules the attachments fitted to a weapon give in this moment: [{ id, name, set }], and
 * whether any of them waits on the Two hands switch.
 * @param {object[]} upgrades - { name, variant? }, holders' contents included
 * @param {object} ctx - the moment (see `when` above), with `base`: the weapon's own rules
 */
export function attachmentRules(upgrades = [], ctx = {}, list = ATTACHMENTS) {
  const names = upgrades.map((u) => attachmentName(u?.name));
  const moment = { ...ctx, names };
  const rules = [];
  let twoHandSwitch = false;
  for (const u of upgrades) {
    const def = attachmentDef(u?.name, list);
    if (!def) continue;
    for (const r of def.rules) {
      if (gateHolds(r.when, moment, u)) rules.push({ id: def.id, name: u.name, set: r.set });
      else if (r.when?.twoHands && gateHolds(r.when, { ...moment, twoHands: true }, u)) twoHandSwitch = true;
    }
  }
  return { rules, twoHandSwitch };
}

/**
 * A weapon's rules with its attachments' folded in: a new object (or null when there's nothing).
 * @param {object|null} base - parseSpecials of the weapon's card
 * @param {object[]} rules - attachmentRules(...).rules
 * @param {Function} text - (key, name) => a reminder's line
 */
export function mergeSpecials(base, rules = [], text = (key) => key, { twoHandSwitch = false } = {}) {
  if (!rules.length && !twoHandSwitch) return base ?? null;
  const out = { ...(base ?? {}) };
  if (base?.ablate) out.ablate = { ...base.ablate };
  if (base?.twoHanded) out.twoHanded = { ...base.twoHanded };
  if (base?.reload) out.reload = { ...base.reload };
  if (base?.bodyReq) out.bodyReq = { ...base.bodyReq };
  out.remind = [...(base?.remind ?? [])];
  let aimedDice = 0;
  const later = [];
  for (const { name, set } of rules) {
    for (const [k, v] of Object.entries(set ?? {})) {
      switch (k) {
        case "attackMod":
        case "aimedMod":
        case "autofireMod":
        case "critBonus":
        case "firstShot":
        case "aimedDodge":
        case "mixed":
          out[k] = (Number(out[k]) || 0) + Number(v);
          break;
        case "aimedDice":
          aimedDice = Math.max(aimedDice, Number(v) || 0);
          break;
        case "ablate":
          out.ablate ??= { extra: 0, charged: null };
          out.ablate.extra += Number(v.extra) || 0;
          if (out.ablate.charged !== null && out.ablate.charged !== undefined) out.ablate.charged += Number(v.extra) || 0;
          break;
        case "twoHanded":
          out.twoHanded ??= { attack: 0, aimed: 0, autofire: 0 };
          out.twoHanded.attack = Math.max(out.twoHanded.attack, Number(v.attack) || 0);
          out.twoHanded.aimed += Number(v.aimed) || 0;
          out.twoHanded.autofire += Number(v.autofire) || 0;
          break;
        case "autofireDie": {
          const had = /^(\d+)d(\d+)dl1$/.exec(String(out.autofireDrop ?? ""));
          out.autofireDrop = had ? `${Number(had[1]) + Number(v)}d${had[2]}dl1` : `${2 + Number(v)}d6dl1`;
          break;
        }
        case "chargeCost":
          if (out.chargeCost !== "free") out.chargeCost = v;
          break;
        case "reload":
          // What sits on top of a Move Action reload waits until every attachment has had its say.
          if (v.move) out.reload = { actions: out.reload?.actions ?? 1, ...(out.reload ?? {}), move: out.reload?.move ?? v.move };
          if (v.actionsAdd || v.half) later.push(v);
          break;
        case "throughCover":
        case "noAimed":
        case "ap":
        case "noPowerBonus":
          if (v) out[k] = true;
          break;
        case "bodyReqAdd":
          if (out.bodyReq) {
            out.bodyReq.body += Number(v);
            if (out.bodyReq.proneBody) out.bodyReq.proneBody += Number(v);
          }
          break;
        case "check":
          if (!out.check && !out.effect?.dv) out.check = { dv: v.dv, skill: v.skill, text: text(v.key, name), fitted: true };
          else out.remind.push({ on: "damage", text: text(v.key, name), fitted: true });
          break;
        case "effect":
          if (!out.effect) out.effect = { ...v };
          break;
        case "remind":
          for (const r of v) out.remind.push({ on: r.on, text: text(r.key, name), fitted: true });
          break;
        default:
          break;
      }
    }
  }
  if (aimedDice) out.aimedDice = (Number(out.aimedDice) || 0) + aimedDice;
  // A Move Action reload for half the MOVE, and a plain reload an Action longer: only where there is one.
  for (const v of later) {
    if (!out.reload?.move) continue;
    out.reload.actions = (out.reload.actions ?? 1) + (Number(v.actionsAdd) || 0);
    if (v.half) out.reload.half = true;
  }
  if (twoHandSwitch) out.twoHandSwitch = true;
  if (!out.remind.length) delete out.remind;
  for (const k of ["attackMod", "aimedMod", "autofireMod", "critBonus", "firstShot", "aimedDodge"]) if (!out[k]) delete out[k];
  return Object.keys(out).length ? out : null;
}
