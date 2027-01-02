import { MODULE_ID, LANG, SYSTEM_ID } from "../constants.js";
import { Occupants } from "../chase/occupants.js";
import { retargetCard } from "../chase/occupants-data.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { Rights } from "../rights.js";
import { CPR } from "../cpr.js";
import { Cards } from "../combat/cards.js";
import { Conditions } from "../conditions/engine.js";
import { Registry, sightKeys } from "../conditions/registry.js";
import { Core } from "../neonfx/core.js";
import { Bridge } from "../roller/bridge.js";
import { shellAutofire, classify, profileKeys, smartBaked } from "./kinds.js";
import { soundPlan } from "./profile.js";
import { Rebuilds, RebuildRegistry, REBUILD_HOOK, FLAVOR_TRAITS, GUN_LINK, GUN_LINK_NEEDS, traitsOf, attackMods, damageArgs } from "./rebuilds.js";
import { AA, loadedAmmo } from "./aa.js";
import { Cover } from "../cover/cover.js";
import { Hold } from "../combat/hold.js";
import { Levels } from "../senses/levels.js";
import { Blast, damageFromHtml } from "./blast.js";
import { Dv } from "./dv.js";
import { Sound } from "./sound.js";
import { Defense, FURY_MISS } from "./defense.js";
import { Shots } from "./shots.js";
import { Sync } from "./sync.js";
import { Xray } from "./xray.js";
import { Equipped, improvedSmart } from "./equipped.js";
import { Flash } from "./flash.js";
import { isSilenced } from "../lights/profiles.js";
import { Diwako } from "./diwako.js";
import { DvDisplay } from "./dv-display.js";
import { Quality } from "./quality.js";
import { HitMarks } from "./hit-marks.js";
import { SquareTool } from "./place.js";
import { diceSettled } from "./dice-wait.js";
import { setFormula, readFormula, plainFormula, markerOf, critMarker } from "../roller/formula.js";
import { specialsOf, specialMods, moreDice, ruleCrit, critRuleOn, wielderCheck, CAPACITY, remember, lastRound } from "./specials.js";
import { Stakes } from "../stakes/stakes.js";
import { L, esc } from "../util.js";
import { Iconics } from "./iconics.js";
import { fittedTo } from "../neonfx/enhancements.js";
import { Attachments, isArm, fightKey, FIGHT } from "./attachments.js";
import { Uses } from "../neonfx/uses.js";
import { bandMod, reliefOf, liveSwitches, lowDieBonus, heavyFormula, volleyPlan, furyDamage } from "./attachments-data.js";
import { Twin, LINK_SWITCH } from "./twin.js";
import { weaponBody, hasChrome, rerollOnes, speedBoost } from "../neonfx/gear-data.js";
import { Defence, FIRE } from "../neonfx/defence.js";

/** How long a roll waits for its card. */
const PENDING_MS = 30000;
/** An Improved Smart retry: 14 + 1d10 for a miss by 5 or less (2070 Core Rules Ch07). */
export const SMART_RETRY = { base: 14, within: 5 };

/** The kind of a CPR roll, with or without the roller bridge loaded. */
export function rollKind(roll) {
  if (Bridge.rolls) {
    const k = Bridge.kindOf(roll);
    return k === "attack" || k === "damage" ? k : null;
  }
  const name = String(roll?.constructor?.name ?? "");
  if (/DamageRoll/.test(name)) return "damage";
  if (/(Attack|Autofire|SuppressiveFire)Roll/.test(name)) return "attack";
  return null;
}

/**
 * Does a shot hit each target, pure: [{ name, dv, hit, by, dodge, mult }]. A Check must beat the
 * DV (a tie misses). Autofire's damage is 2d6 times what it beat the DV by, up to the weapon's
 * number (Ch07, Firing Modes). Someone who can dodge bullets (REF 8+, or chrome) may roll Evasion instead.
 * @param {number} total
 * @param {object[]} targets - { name, dv, ref, dodge? }
 */
export function hitLines(total, targets, { autofire = false, cap = 0 } = {}) {
  return (targets ?? []).filter((t) => Number.isFinite(Number(t.dv)) && t.dv !== null).map((t) => {
    const by = Number(total) - Number(t.dv);
    const hit = by > 0;
    return { name: t.name, dv: Number(t.dv), hit, by: hit ? by : 1 - by, dodge: t.dodge ?? Number(t.ref) >= 8, mult: autofire && hit ? Math.min(by, Number(cap) || by) : 0 };
  });
}

/** Can an Improved Smart round try again (a miss by 5 or less)? */
export const smartRetry = (total, dv, within = SMART_RETRY.within) => Number.isFinite(Number(dv)) && Number(total) <= Number(dv) && Number(dv) - Number(total) <= (Number(within) || SMART_RETRY.within);

/** The penalties on a roll (its negative modifiers, summed): an Improved Smart retry keeps them. */
export function penaltyOf(roll) {
  const mods = Array.isArray(roll?.mods) ? roll.mods : [];
  return mods.reduce((sum, m) => {
    const v = Number(typeof m === "object" && m !== null ? m.value : m);
    return Number.isFinite(v) && v < 0 ? sum + v : sum;
  }, 0);
}

/**
 * Visual obscurement, which Improved Smart rounds ignore (2070 Ch07): every penalty from Low Light,
 * Darkness, Obscured, smoke and pop-ups, and the sight penalties weather puts on.
 */
export function obscures(c, key, sight = new Set(sightKeys())) {
  if (!c) return false;
  if (c.category === "visibility" || c.id === "smoke" || c.id === "qhPopupGeddon") return true;
  return c.category === "weather" && sight.has(key);
}

/**
 * The obscurement penalties among a roll's modifiers (CPR names each one `<key>-<effect id>`).
 * @param {Function} conditionOf - effect id -> condition, or null
 */
export function obscurementMods(mods, conditionOf, sight = new Set(sightKeys())) {
  return (mods ?? []).filter((m) => {
    if (!(Number(m?.value) < 0) || typeof m.id !== "string" || !m.id.includes("-")) return false;
    return obscures(conditionOf(m.id.slice(m.id.lastIndexOf("-") + 1)), m.key ?? m.id.slice(0, m.id.lastIndexOf("-")), sight);
  });
}

/** A weapon's damage with its @references filled in (as Cyberpunk RED does before it rolls it). */
const resolved = (formula, item) => (/@/.test(String(formula)) && typeof item?.getRollData === "function" ? Roll.replaceFormulaData(String(formula), item.getRollData(), { missing: "0", warn: false }) : String(formula));

/** The damage marker for a weapon's own Critical Injury rule (its ammo's, where the ammo has one): Autofire's 2d6 had dropped it. */
function weaponMarker(roll, item, ammo) {
  const over = ammo?.system?.overrides?.crit;
  const config = over?.override === true ? over : item?.system?.damageCrit;
  const sides = Number(/d(\d+)/i.exec(String(item?.getWeaponDamage?.() ?? ""))?.[1]) || 6;
  return typeof roll?.constructor?.dmgModifier === "function" ? roll.constructor.dmgModifier(config ?? {}, sides) : markerOf(roll?.formula) || "dmg";
}

/** Everything a damage roll came to before a rule of ours: all its dice, what's written after them, and its modifiers. */
const damageRolled = (roll) => (Number(roll?.total) || 0) + (typeof roll?.totalMods === "function" ? Number(roll.totalMods()) || 0 : 0);

/**
 * An Autofire roll whose whole formula is multiplied. Cyberpunk RED multiplies its first dice alone, which
 * would leave out a Heavy Barrel's d10 and a Linked Attack's bonus.
 */
function allTimes(roll) {
  roll._computeBase = function () {
    this.autofireMultiplier = Math.min(Number(this.autofireMultiplier) || 0, Number(this.autofireMultiplierMax) || 0);
    return (Number(this.total) || 0) * this.autofireMultiplier + (Number(this.totalMods()) || 0);
  };
}

/** Did a damage roll come up a Critical Injury (two or more 6s)? */
export function rolledCrit(roll) {
  try {
    if (typeof roll?.wasCritSuccess === "function") return !!roll.wasCritSuccess();
    if (typeof roll?.wasCritical === "function") return !!roll.wasCritical();
  } catch {
    /* not rolled */
  }
  const faces = roll?.faces ?? roll?.terms?.[0]?.results?.map((r) => r.result) ?? [];
  return faces.filter((f) => Number(f) === 6).length >= 2;
}

/** An Improved Smart retry's formula: 14 + 1d10 (a Gambiteer's: 10), the first shot's penalties, and any LUCK spent. */
export function retryFormula(penalty = 0, luck = 0, base = SMART_RETRY.base) {
  let f = `${Number(base) || SMART_RETRY.base} + 1d10`;
  if (penalty) f += ` - ${Math.abs(penalty)}`;
  if (luck > 0) f += ` + ${luck}`;
  return f;
}

/**
 * Neon Arsenal: Cyberpunk RED's weapons in the 2070s, at the table. Automated Animations' looks
 * (with muzzle flashes), sounds, area attacks that place their own template, and the
 * weapon traits a 2070 gun or a Rebuild gives (Power ricochets, Tech charges, Smart's +1,
 * Melee Rebuilds). It all starts where Cyberpunk RED confirms a roll (CPRItem#confirmRoll),
 * which the sheet, the roll card's Damage button, CPR's macros and the Action HUD all go through.
 */
export const Arsenal = {
  pending: null,

  init() {
    Sound.init();
    Defense.init();
    Xray.init();
    Equipped.init();
    AA.init();
    Blast.init();
    DvDisplay.init();
    HitMarks.init();
    SquareTool.init();
    Hooks.on("preCreateChatMessage", (message, data, options, userId) => {
      this.tag(message, userId);
      return this.diwakoHit(message, userId);
    });
    Hooks.on("createChatMessage", (message, options, userId) => this.onCard(message, userId).catch((err) => console.error(`${MODULE_ID} | arsenal`, err)));
    Hooks.on(Compat.chatRenderHook, (message, html) => this.decorate(message, html));
    Socket.on("arsenalPush", (data, userId) => this.pushAsGM(Rights.user(userId)?.isGM ? data : this._asked("arsenalPush", data, userId)));
    Socket.on("arsenalConditions", (data, userId) => this.conditionsAsGM(Rights.user(userId)?.isGM ? data : this._asked("arsenalConditions", data, userId)));
    Hooks.on("updateItem", (item, changes, options, userId) => this.capacityCheck(item, changes, userId));
    Iconics.init();
  },

  /** Modules add their rebuilds now (Neon At Home: the Melee Rebuilds, the Ricochet Compensator). */
  setup(api) {
    Hooks.callAll(REBUILD_HOOK, api);
  },

  async ready() {
    this.patch();
    // Diwako's module, if it's still on: its settings carried over, and the GM told it can go.
    await Diwako.ready();
    Dv.installDisplay();
    // The GM's offer to install the animations comes a few seconds in; nothing waits for the answer.
    AA.ready();
    Flash.ready().catch((err) => console.error(`${MODULE_ID} | muzzle flash`, err));
    Equipped.ready();
  },

  /** Wrap CPR's confirmRoll (once): it runs right before the dice, for every way a roll is made. */
  patch() {
    const proto = CONFIG.Item?.documentClass?.prototype;
    if (!proto || typeof proto.confirmRoll !== "function" || proto[`${MODULE_ID}Arsenal`]) return false;
    proto[`${MODULE_ID}Arsenal`] = true;
    const confirm = proto.confirmRoll;
    const self = this;
    // And createRoll: what a Smart gun and its Improved Smart rounds change is on the roll before its dialog opens.
    if (typeof proto.createRoll === "function") {
      const create = proto.createRoll;
      proto.createRoll = function (...args) {
        const roll = create.apply(this, args);
        try {
          if (roll && typeof roll.then !== "function") self.preDialog(this, roll);
        } catch (err) {
          console.error(`${MODULE_ID} | arsenal (before the roll dialog)`, err);
        }
        return roll;
      };
    }
    proto.confirmRoll = async function (cprRoll, ...rest) {
      const out = (await confirm.call(this, cprRoll, ...rest)) ?? cprRoll;
      try {
        await self.preRoll(this, out);
      } catch (err) {
        console.error(`${MODULE_ID} | arsenal (before the dice)`, err);
      }
      return out;
    };
    return true;
  },

  tokenFor(actor) {
    // A mook's own copy of an actor: its token, not another that shares the actor's id.
    if (actor.isToken && actor.token?.object) return actor.token.object;
    const controlled = (canvas?.tokens?.controlled ?? []).find((t) => t.actor?.id === actor.id);
    return controlled ?? actor.getActiveTokens?.()?.[0] ?? null;
  },

  /** What preDialog did to each roll, for the card: roll -> { unobscured, split }. */
  pre: new WeakMap(),

  /**
   * Before the roll dialog opens, so the player sees it there: a Smart gun's +1 as a line of its
   * own ("Smart weapon"; taken out of the weapon's own modifier where Neon Hub put it), and, with
   * Improved Smart Ammunition loaded, the visual obscurement penalties off the roll (the dialog
   * lists them unticked).
   */
  preDialog(item, roll) {
    const actor = item?.actor;
    if (!actor || rollKind(roll) !== "attack" || !isArm(item) || !Settings.get("arsenalRebuilds")) return null;
    if (!Array.isArray(roll.mods)) return null;
    const upgrades = Rebuilds.upgradesOf(item, actor);
    const info = classify(item, loadedAmmo(item, actor), upgrades);
    // The weapon's own rules (its card): a flat modifier by name, and what the magazine held before the shot.
    const name = String(roll.constructor?.name ?? "");
    const mode = /Aimed/.test(name) ? "aimed" : /Autofire/.test(name) ? "autofire" : /Suppressive/.test(name) ? "suppressive" : "single";
    // With what its attachments add (the roll's location and ricochet aren't known yet: nothing here goes by them).
    const sp = Attachments.specials(item, actor, { mode, charged: Rebuilds.isCharged(actor, item) });
    const st = Rebuilds.state(actor, item);
    const has = (id) => roll.mods.some((x) => x?.id === id);
    // "Its first Single Shot of a fight": once per combat (outside one, every shot is a first).
    const firstShot = !!sp?.firstShot && !/Aimed|Autofire|Suppressive/.test(name) && (!game.combat?.id || st.firstShot !== game.combat.id);
    const own = specialMods(sp, { aimed: /Aimed/.test(name), autofire: /Autofire/.test(name), twoHands: !!st.twoHands, firstShot, wounded: this.wounded(actor), critLast: lastRound(st.mem, this.now()).crit, name: item.name, moduleId: MODULE_ID });
    for (const m of own) if (!has(m.id)) roll.mods.push(m);
    const done = { unobscured: 0, split: false, special: own.length > 0, firstShot, magazine: Number(item.system?.magazine?.value) };
    // A Linked Attack (Twin-Linked guns fired as one): the lowest Skill among them, or no attack at all.
    if (info.ranged && sp?.switches?.some((x) => x.id === LINK_SWITCH) && liveSwitches(st, Attachments.now(actor)).includes(LINK_SWITCH)) {
      const link = Twin.plan(actor, item, roll, mode);
      if (!link.ok) {
        // Refused: the roll stops at its dialog, which says no (a roll made with no dialog goes on as this gun's own).
        done.refused = L(`${LANG}.Arsenal.Twin.Refuse.${link.why}`, { weapon: item.name, name: link.name ?? "", rounds: link.rounds ?? 0, has: link.has ?? 0 });
        ui.notifications?.warn(done.refused);
        roll.handleRollDialog = async () => false;
      } else {
        done.twin = link;
        if (link.skill.drop && !has(`${MODULE_ID}-twin`)) {
          roll.mods.push({ id: `${MODULE_ID}-twin`, value: link.skill.drop, source: L(`${LANG}.Arsenal.Mod.twin`, { skill: link.skill.name, level: link.skill.level }), key: "bonuses.universalAttack", category: "combat" });
        }
      }
    }
    // By the distance to whoever is targeted: a sight's band, the shooter's own TeleOptics, a Sawn Off's reach.
    const token = this.tokenFor(actor);
    const target = [...(game.user.targets ?? [])][0] ?? null;
    const distance = token && target ? Dv.distance(token, target) : null;
    const bands = [...(sp?.bands ?? []), ...(info.ranged ? Attachments.actorBands(actor) : [])];
    if (bands.length && !has(`${MODULE_ID}-band`)) {
      const band = bandMod(bands, {
        distance, mode, gripped: (Number(item.system?.handsReq) || 1) >= 2 || !!st.twoHands, ammoVariety: info.ammoVariety,
        held: liveSwitches(st, Attachments.now(actor)).includes("held"), extraModes: sp?.bandModes ?? []
      });
      if (band.value) {
        roll.mods.push({ id: `${MODULE_ID}-band`, value: band.value, source: band.parts.map((x) => x.name).join(", "), key: "bonuses.universalAttack", category: "combat" });
        done.band = band.value;
      }
    }
    // A link on the gun whose +1 was given up (Low Latency): what the link's own modifier put on the roll comes off.
    if (sp?.noLinkBonus && info.flavor !== "smart" && !has(`${MODULE_ID}-nolink`)) {
      const link = upgrades.find((u) => GUN_LINK.test(u.name ?? "") && Number(u.attack) > 0);
      if (link) roll.mods.push({ id: `${MODULE_ID}-nolink`, value: -Number(link.attack), source: L(`${LANG}.Arsenal.Mod.linkGivenUp`), key: "bonuses.ranged", category: "combat" });
    }
    this.pre.set(roll, done);
    if (info.ranged && info.flavor === "smart") {
      const traits = traitsOf(info.flavor, upgrades);
      const linked = Rebuilds.linked(actor);
      if (traits.attackMod && !has(`${MODULE_ID}-smart`)) {
        // Neon Hub's Smart guns hold the +1 in their own attack modifier: it comes out, to be shown by name.
        if (smartBaked(item, upgrades)) {
          const baked = roll.mods.find((m) => m && !m.id && m.key === "bonuses.universalAttack" && Number(m.value) >= traits.attackMod);
          if (baked) {
            baked.value = Number(baked.value) - traits.attackMod;
            if (!baked.value) roll.mods.splice(roll.mods.indexOf(baked), 1);
            done.split = true;
          }
        }
        // Given up for something else (Low Latency, Panorama): it comes out and doesn't go back.
        if ((done.split || !smartBaked(item, upgrades)) && (!traits.needsLink || linked) && !sp?.noLinkBonus) {
          roll.mods.push({ id: `${MODULE_ID}-smart`, value: traits.attackMod, source: L(`${LANG}.Arsenal.Mod.smart`), key: "bonuses.ranged", category: "combat" });
        }
      }
      if (improvedSmart(info)) done.unobscured = this.unobscure(actor, roll);
      // Masking Ink on whoever is targeted: Improved Smart rounds find them 2 harder.
      if (improvedSmart(info) && target?.actor && hasChrome([...(target.actor.items ?? [])], /^masking ink\b/i) && !has(`${MODULE_ID}-masking`)) {
        roll.mods.push({ id: `${MODULE_ID}-masking`, value: -2, source: L(`${LANG}.Arsenal.Mod.maskingInk`), key: "bonuses.ranged", category: "combat" });
      }
      done.smart = true;
    }
    // Penalties a grip gives back (an Angled Foregrip, a Rubber Grip): last, once the roll's penalties are all there.
    if (sp?.relief?.length && !has(`${MODULE_ID}-relief`)) {
      const value = reliefOf(roll.mods, sp.relief, { aimed: mode === "aimed", distance, kindOf: (m) => this.penaltyKind(actor, m) });
      if (value) {
        roll.mods.push({ id: `${MODULE_ID}-relief`, value, source: sp.relief.map((r) => r.name).join(", "), key: "bonuses.universalAttack", category: "combat" });
        done.relief = value;
      }
    }
    this.pre.set(roll, done);
    return done.smart || own.length || done.band || done.relief || done.twin || done.refused ? done : null;
  },

  /** What a penalty on an attack roll comes from: "armor", "wound", "injury" (a Critical Injury) or "other". */
  penaltyKind(actor, m) {
    const src = String(m?.source ?? "");
    if (src && src === game.i18n.localize("CPR.rolls.modifiers.sources.woundStatePenalty")) return "wound";
    const [before, after] = game.i18n.format("CPR.rolls.modifiers.sources.armorPenalty", { stat: "\u0000" }).split("\u0000");
    if (src && after !== undefined && (before || after) && src.startsWith(before) && src.endsWith(after)) return "armor";
    if (typeof m?.id === "string" && m.id.includes("-")) {
      const id = m.id.slice(m.id.lastIndexOf("-") + 1);
      const effect = actor?.effects?.get?.(id);
      if (effect ? Registry.ofEffect(effect)?.category === "critical" : [...(actor?.items ?? [])].some((i) => i.type === "criticalInjury" && i.effects?.get?.(id))) return "injury";
    }
    return "other";
  },

  /** Take the visual obscurement penalties off a roll (Improved Smart rounds): the sum that came off. */
  unobscure(actor, roll) {
    const off = obscurementMods(roll.mods, (id) => Registry.ofEffect(actor.effects?.get?.(id)));
    for (const m of off) {
      const i = roll.mods.indexOf(m);
      if (i >= 0) roll.mods.splice(i, 1);
    }
    return off.reduce((sum, m) => sum + Number(m.value), 0);
  },

  /** The combat and Round a weapon's memory counts in. */
  now() {
    return { combat: game.combat?.started ? game.combat.id : null, round: Number(game.combat?.round) || 0 };
  },

  wounded(actor) {
    return ["seriouslyWounded", "mortallyWounded"].includes(CPR.woundState(actor));
  },

  /** Before the dice: traits on the roll, an area placed, the DV it faces. */
  async preRoll(item, roll) {
    const actor = item?.actor;
    const kind = rollKind(roll);
    if (!actor || !kind || !isArm(item)) return;
    // A magazine of several kinds of ammo fires the kind the shooter chambered.
    const mixed = Attachments.specials(item, actor)?.mixed ? Iconics.chambered(actor, item) : null;
    const ammo = mixed ?? loadedAmmo(item, actor);
    const upgrades = Rebuilds.upgradesOf(item, actor);
    const info = classify(item, ammo, upgrades);
    const traits = traitsOf(info.flavor, upgrades);
    const chromeOf = [...(actor.items ?? [])];
    // A Ballistic Coprocessor in the shooter: +1 to ricochets (it doesn't add to a Ricochet Compensator's).
    if (hasChrome(chromeOf, /^ballistic coprocessor\b/i)) traits.ricochetBonus = Math.max(traits.ricochetBonus, 1);
    const mode = actor.flags?.[SYSTEM_ID]?.[`firetype-${item.id}`] || "single";
    const state = Rebuilds.state(actor, item);
    // The weapon's own rules (its card) with its attachments', as this roll finds them: the round
    // fired, a charge, and on a damage roll where an Aimed Shot went and whether the shot was a ricochet.
    const sp = Attachments.specials(item, actor, kind === "damage"
      ? { ammo, mode, damage: true, charged: !!state.fired, head: mode === "aimed" && roll.location === "head", leg: mode === "aimed" && roll.location === "leg", ricochet: !!state.rico }
      : { ammo, mode, charged: Rebuilds.isCharged(actor, item) });
    // An attachment that trades the Power Rebuild's Bonus Damage for something else (Pyro, Swiss Cheese).
    if (sp?.noPowerBonus && info.flavor === "power") traits.critBonus = Math.max(0, traits.critBonus - FLAVOR_TRAITS.power.critBonus);
    const token = this.tokenFor(actor);
    // A ranged attack at someone behind a Human Shield goes at the shield.
    const shielded = Hold.retarget([...(game.user.targets ?? [])], { ranged: !!info.ranged && kind !== "damage" });
    const targets = kind === "damage" ? [...(game.user.targets ?? [])] : shielded.targets;
    // A vehicle's token that stands for someone aboard it (picked from its portraits; they have no token): they're the defender.
    const aboard = Occupants.forTargets(targets, actor);
    const picked = aboard ? Occupants.target() : null;
    const inside = (t) => (picked && t.id === picked.vehicleTokenId ? picked.actor : null);
    const tag = {
      kind, actorId: actor.id, itemId: item.id, tokenId: token?.id ?? null, mode, weapon: info.kind, flavor: info.flavor,
      ammoType: info.ammoType, ammoVariety: info.ammoVariety, explosive: info.explosive, area: !!info.area, ranged: info.ranged,
      tags: traits.tags, sources: traits.sources, targets: targets.map((t) => t.id), ricochet: false, charged: false, dv: null,
      melee: !info.ranged, skill: String(item.system?.weaponSkill ?? ""), ...(aboard ? { occupants: aboard } : {}),
      critBonus: traits.critBonus, smartLink: info.flavor !== "smart" && upgrades.some((u) => GUN_LINK.test(u.name ?? ""))
    };
    if (info.ranged && isSilenced(item.name, upgrades.map((u) => u.name))) tag.silenced = true;
    if (kind === "attack") Quality.preRoll(actor, roll);
    const rebuilds = !!Settings.get("arsenalRebuilds");
    // The control group with shells: Autofire is a Shotgun Shell attack (the Autofire Skill, 4 shells, dodged at -3).
    const shell = mode === "autofire" ? shellAutofire(upgrades, info.ammoVariety) : null;
    if (shell) tag.shell = shell;
    if (kind === "damage" && shell) {
      // A shell attack's damage, not Autofire's 2d6 times the multiplier CPR set up for the card's mode.
      roll.isAutofire = false;
      if (typeof item.getWeaponDamage === "function") setFormula(roll, resolved(item.getWeaponDamage(), item), { marker: weaponMarker(roll, item, ammo) });
    }
    // Autofire's own 2d6, before any rule of ours reads the formula (0.93.2 still has the weapon's damage there).
    if (kind === "damage" && roll.isAutofire) readFormula(roll);
    if (kind === "attack") {
      const aimed = mode === "aimed" || (Bridge.rolls?.CPRAimedAttackRoll && roll instanceof Bridge.rolls.CPRAimedAttackRoll);
      // The weapon's own rules: a burst is named on the card; fired short, its damage is the card's.
      const pre0 = this.pre.get(roll) ?? {};
      if (sp?.burst && info.ranged && (sp.burst.every || !["autofire", "suppressive"].includes(mode))) {
        const had = Number.isFinite(pre0.magazine) ? pre0.magazine : Infinity;
        const short = had < sp.burst.rounds;
        tag.burst = { rounds: short ? Math.max(1, had) : sp.burst.rounds, short, damage: short ? sp.burst.shortDamage : null };
        if (short && sp.burst.shortDamage) await Rebuilds.setState(actor, item, { shortBurst: sp.burst.shortDamage });
        else if (state.shortBurst) await Rebuilds.setState(actor, item, { shortBurst: null });
      }
      // Burst Fire from what's fitted (Burst Mod Internals): Armor-Piercing when the burst had its rounds.
      const burstAp = !!sp?.burstAp && !!tag.burst && !tag.burst.short;
      if (burstAp !== !!state.burstAp) await Rebuilds.setState(actor, item, { burstAp });
      // What the weapon remembers of this fight: last Round's Autofire, shot or Critical Injury, and a streak of Autofire.
      const now = this.now();
      const last = lastRound(state.mem, now);
      const memo = (sp?.memo ?? []).filter((m) => (m.when === "auto" && last.auto && mode === "autofire") || (m.when === "fired" && last.fired) || (m.when === "crit" && last.crit));
      if (memo.length) tag.memo = memo.map((m) => m.text);
      // Reminders for this attack: every one, an Autofire one, a Suppressive Fire one.
      const onAttack = (sp?.remind ?? []).filter((r) => r.on === "attack" || (r.on === "autofire" && mode === "autofire") || (r.on === "suppressive" && mode === "suppressive"));
      if (onAttack.some((r) => !r.fitted)) tag.remind = onAttack.filter((r) => !r.fitted).map((r) => r.text);
      if (onAttack.some((r) => r.fitted)) tag.fitted = onAttack.filter((r) => r.fitted).map((r) => r.text);
      if (now.combat) {
        const mem = remember(state.mem, { ...now, kind: "attack", autofire: mode === "autofire" });
        if (sp?.autoLimit && mem.autoStreak >= sp.autoLimit) tag.autoStreak = { n: mem.autoStreak, over: mem.autoStreak > sp.autoLimit };
        await Rebuilds.setState(actor, item, { mem });
      }
      if (sp?.blindBox) tag.blindBox = true;
      if (mixed && mixed.id !== loadedAmmo(item, actor)?.id) {
        tag.round = mixed.name;
        await Iconics.spendPicked(actor, item);
      }
      if (sp?.autofire && mode === "autofire") tag.autofireRounds = sp.autofire;
      // What the weapon asks of its shooter, and of its ammo.
      if (sp?.bodyReq || sp?.recoil || sp?.recoilAuto) {
        const arms = [...(actor.items ?? [])].filter((i) => i.type === "cyberware" && i.system?.type === "cyberArm" && i.system?.isInstalled).length;
        const check = wielderCheck(sp, { body: weaponBody(chromeOf, CPR.stat(actor, "body")), cyberarms: arms, prone: Conditions.has("prone", actor) }, { autofire: mode === "autofire" });
        // Set on a Bipod, the weapon is mounted: its BODY isn't asked for.
        if (check.short && !sp?.mounted) tag.bodyShort = check.short;
        if (check.injury) {
          tag.recoil = check.injury;
          if (!Conditions.has(check.injury, actor)) await Conditions.add(check.injury, actor);
        }
      }
      if (sp?.ammoOnly && info.ranged && info.ammoType && info.ammoType !== sp.ammoOnly) tag.wrongAmmo = sp.ammoOnly;
      if (sp?.aimedDodge && mode === "aimed") tag.dodgePenalty = sp.aimedDodge;
      // A net launcher's hit: the net, offered from this card (it rolls no damage).
      if (sp?.net) tag.effect = { id: "netted", onAttack: true };
      // The weapon's own switches: those on are named on the card; a one-shot goes off with this
      // attack, and its part in the damage waits for the damage roll (a new attack forgets it).
      const swOn = liveSwitches(state, Attachments.now(actor));
      const mine = (sp?.switches ?? []).filter((x) => swOn.includes(x.id));
      if (mine.length) tag.switches = mine.map((x) => x.id);
      const spent = mine.filter((x) => x.once);
      // Once a fight (a Combat Software charge): this attack is the one.
      for (const x of spent) if (x.fight) await Uses.spend(actor, fightKey(x.id), FIGHT);
      if (spent.length || Object.values(state.swFired ?? {}).some(Boolean) || state.retryAp) {
        const off = Object.fromEntries(spent.map((x) => [x.id, false]));
        const swFired = { ...Object.fromEntries(Object.keys(state.swFired ?? {}).map((id) => [id, false])), ...Object.fromEntries(spent.map((x) => [x.id, true])) };
        await Rebuilds.setState(actor, item, { sw: { ...(state.sw ?? {}), ...off }, swFired, retryAp: false });
      }
      if (sp?.lowDie) tag.lowDie = true;
      // A Linked Attack: the other guns spend what they would alone, and their dice wait for the damage roll.
      const link = pre0.twin ?? null;
      if (link) {
        const spent = [];
        for (const x of link.spend) {
          const gun = actor.items.get(x.id);
          if (!gun) continue;
          const had = Number(gun.system?.magazine?.value) || 0;
          await gun.update({ "system.magazine.value": Math.max(0, had - x.rounds) });
          spent.push({ name: x.name, rounds: Math.min(had, x.rounds) });
        }
        tag.twin = { names: link.names, bonus: link.bonus, spent, ...(link.skill.drop ? { skill: link.skill.name, level: link.skill.level } : {}) };
        await Rebuilds.setState(actor, item, { twin: { bonus: link.bonus, names: link.names } });
      } else {
        if (state.twin) await Rebuilds.setState(actor, item, { twin: null });
        if (pre0.refused) tag.twinRefused = pre0.refused;
      }
      // A Blazing Fury: the card that answers it (the Evasion roll) is found again by the damage roll.
      if (sp?.fury && !info.ranged) tag.fury = true;
      else if (state.fury) await Rebuilds.setState(actor, item, { fury: null });
      if (sp?.retry) tag.retry = { base: sp.retry.base ?? null, within: sp.retry.within ?? null, ap: !!sp.retry.ap };
      if (pre0.band) tag.band = pre0.band;
      if (pre0.relief) tag.relief = pre0.relief;
      if (pre0.firstShot && game.combat?.id) await Rebuilds.setState(actor, item, { firstShot: game.combat.id });
      if (pre0.special) tag.specialMod = (roll.mods ?? []).find((m) => m?.id === `${MODULE_ID}-special`)?.value ?? 0;
      if (rebuilds) {
        const ricochet = !!state.ricochet && info.ranged && !info.explosive && !sp?.noRicochet;
        const pre = pre0;
        // The Smart +1 may be on the roll already, by name, since before its dialog (preDialog).
        const mods = attackMods(traits, { ranged: info.ranged, aimed, ricochet, linked: Rebuilds.linked(actor), baked: smartBaked(item, upgrades) && !pre.split, givenUp: !!sp?.noLinkBonus })
          .filter((m) => !(roll.mods ?? []).some((x) => x?.id === m.id));
        if (mods.length && typeof roll.addMod === "function") roll.addMod(mods);
        if ((roll.mods ?? []).some((m) => m?.id === `${MODULE_ID}-smart` && Number(m.value) > 0)) tag.smartBonus = traits.attackMod;
        else if (info.ranged && info.flavor === "smart" && sp?.noLinkBonus) tag.smartGivenUp = true;
        else if (info.ranged && info.flavor === "smart" && traits.needsLink && !Rebuilds.linked(actor)) tag.smartNoLink = true;
        tag.ricochet = ricochet;
        // The switch goes off; that this shot bounced is kept for its damage roll (Critochet).
        if (state.ricochet || !!state.rico !== ricochet) await Rebuilds.setState(actor, item, { ricochet: false, rico: ricochet });
        // A link built into the gun (an Integrated Smartlink) that the shooter isn't plugged into.
        if (tag.smartLink && !Rebuilds.linked(actor) && upgrades.every((u) => !GUN_LINK.test(u.name ?? "") || GUN_LINK_NEEDS.test(u.name ?? ""))) {
          tag.smartLink = false;
          tag.gunNoLink = true;
        }
        // Improved Smart rounds ignore visual obscurement: those penalties come off the roll.
        if (improvedSmart(info)) {
          // Those ticked back on in the dialog come off too: the rounds ignore them.
          const off = (pre.unobscured ?? 0) + this.unobscure(actor, roll);
          if (off) {
            tag.unobscured = off;
            tag.unobscuredBy = ammo?.name ?? "";
          }
        }
        if (traits.active.includes("charge") && Rebuilds.isCharged(actor, item) && !info.explosive) {
          tag.charged = true;
          await Rebuilds.setState(actor, item, { chargedUntil: 0, fired: true });
          this.chargeLook(token, item, false);
        }
      }
      // A charged Launch Capacity Override: the whole load as one explosion (the shot took one round; the rest go with it).
      const volley = volleyPlan(sp?.volley, { area: info.area, mode, before: pre0.magazine, left: item.system?.magazine?.value });
      if (volley) {
        tag.volley = volley;
        if (!volley.short) await item.update({ "system.magazine.value": 0 });
      }
      const full = volley && !volley.short ? volley : null;
      if (info.area && Blast.on && mode !== "suppressive" && mode !== "aimed" && token) {
        await Blast.place({ area: full ? { shape: "rect", size: full.size } : info.area, actor, item, token, info, ammo, dodge: full ? full.dodge : shell?.dodge ?? 0, volley: full });
      } else if (targets[0] && token && info.ranged) {
        // The DV each target stands at (a ROF 2 attack can split between two).
        tag.hits = [];
        for (const t of targets) {
          let dv = await Dv.forWeapon(item, Dv.distance(token, t), { autofire: mode === "autofire" });
          // A Linked Attack faces the highest DV among its guns.
          for (const x of link?.spend ?? []) {
            const other = await Dv.forWeapon(actor.items.get(x.id), Dv.distance(token, t), { autofire: mode === "autofire" });
            if (Number.isFinite(Number(other)) && other !== null && (dv === null || Number(other) > Number(dv))) {
              dv = other;
              tag.twin.dvOf = x.name;
            }
          }
          // Cover in the way (a charged Tech shot goes through Thin cover): the card says so, and the damage card can hit it.
          // Someone aboard: range to the vehicle, their own REF and dodge, and no cover from it but their seat's bulletproof glass.
          const who = inside(t);
          const through = { throughThin: tag.charged && !sp?.noThrough, throughThick: tag.charged && sp?.throughThick ? 1 : 0, rider: who ? picked.actorUuid : null };
          const cover = Cover.forShot(token, t, { ...through, bounced: !!tag.ricochet });
          // A ricochet comes round the cover between them (2070 Ch07): the card says what it went round.
          const round = tag.ricochet && !cover ? Cover.forShot(token, t, through)?.label : null;
          const behind = shielded.swapped.find((s) => s.shield === t.name)?.holder;
          // A solid floor between the two (another floor of the building, no opening they share): no shot.
          const floor = Levels.floorBetween(token, t);
          const def = who ?? t.actor;
          tag.hits.push({ name: t.name, dv, ref: CPR.stat(def, "ref"), dodge: !Hold.cantDodge(def) && !Attachments.pinned(def) && Defense.ability(def, { attacker: actor, ricochet: tag.ricochet }).can, ...(who ? { who: aboard[t.id].name } : {}), ...(cover ? { cover } : {}), ...(round ? { round } : {}), ...(behind ? { shieldFor: behind } : {}), ...(floor ? { floor: true } : {}) });
        }
        tag.dv = tag.hits[0]?.dv ?? null;
        // A charged Wallpuncher's Autofire rating is one higher.
        tag.cap = (Number(item.system?.fireModes?.autoFire) || 0) + (mode === "autofire" && tag.charged ? sp?.capAdd || 0 : 0);
      }
    }
    if (kind === "damage" && info.ranged && !info.area && token && targets.length) {
      const charged = !!Rebuilds.state(actor, item).fired;
      const cover = targets.map((t) => ({ name: t.name, ...Cover.forShot(token, t, { throughThin: charged && !sp?.noThrough, throughThick: charged && sp?.throughThick ? 1 : 0, rider: inside(t) ? picked.actorUuid : null, bounced: !!state.rico }) })).filter((c) => c.kind);
      if (cover.length) tag.cover = cover;
      if (cover.length && sp?.coverBreach) tag.coverBreach = sp.coverBreach;
    }
    if (kind === "damage") {
      // The weapon's own rules on its damage: more dice on an Aimed Shot, a short burst's damage, SP ablated, its Critical Injury rule.
      const extra = (roll.rollCardExtraArgs ??= {});
      if (state.shortBurst) {
        setFormula(roll, state.shortBurst);
        tag.shortBurst = state.shortBurst;
        await Rebuilds.setState(actor, item, { shortBurst: null });
      } else if (sp?.aimedDrop && mode === "aimed") {
        setFormula(roll, sp.aimedDrop);
        tag.dropLowest = sp.aimedDrop;
      } else if (sp?.autofireDrop && roll.isAutofire) {
        setFormula(roll, sp.autofireDrop);
        tag.dropLowest = sp.autofireDrop;
      } else if (mode === "aimed" && typeof roll.formula === "string") {
        // More dice on an Aimed Shot: the card's, changed by a wound or by last Round's Aimed Shot.
        const hurt = this.wounded(actor);
        let dice = sp?.aimedDice || 0;
        if (hurt && sp?.wounded?.aimedDice) dice = Math.max(dice, sp.wounded.aimedDice);
        if (hurt && sp?.wounded?.aimedDiceInstead) dice = sp.wounded.aimedDiceInstead;
        else if (sp?.aimedStreakDice && lastRound(state.mem, this.now()).aimedDamage) dice = sp.aimedStreakDice;
        if (dice) {
          setFormula(roll, moreDice(roll.formula, dice));
          tag.aimedDice = dice;
        }
      }
      // Mantis Blades, both out: one Very Heavy weapon's damage.
      if (sp?.bothOut && liveSwitches(state, Attachments.now(actor), { damage: true }).includes("bothOut") && typeof roll.formula === "string") {
        setFormula(roll, roll.formula.replace(/\d+d\d+/, sp.bothOut));
        tag.bothOut = sp.bothOut;
      }
      // More dice from what's fitted (a cocked lever, a jump's Airstrike, a charged Wallpuncher): not on Autofire's 2d6.
      if (sp?.dice && !roll.isAutofire && typeof roll.formula === "string" && !state.shortBurst) {
        setFormula(roll, moreDice(roll.formula, sp.dice));
        tag.moreDice = sp.dice;
      }
      // A Heavy Barrel's Autofire: one d6 is a d10, apart from the dice that can make a Critical Injury.
      if (sp?.autofireD10 && roll.isAutofire && typeof roll.formula === "string") {
        const was = plainFormula(roll.formula);
        const heavy = heavyFormula(was);
        if (heavy !== was) {
          setFormula(roll, heavy);
          allTimes(roll);
          tag.heavyBarrel = heavy;
        }
      }
      if (sp?.capAdd && roll.isAutofire && state.fired && Number(roll.autofireMultiplierMax) > 0) {
        roll.autofireMultiplierMax = Number(roll.autofireMultiplierMax) + sp.capAdd;
        tag.capAdd = sp.capAdd;
      }
      const now = this.now();
      const before = state.mem?.combat === now.combat ? state.mem : {};
      const last = lastRound(state.mem, now);
      if (sp?.critLastBonus && last.crit) {
        roll.bonusDamage = (Number(roll.bonusDamage) || 0) + sp.critLastBonus;
        tag.critBonusRule = (tag.critBonusRule || 0) + sp.critLastBonus;
      }
      const dmgMemo = (sp?.memo ?? []).filter((m) => (m.when === "auto" && last.auto && roll.isAutofire) || (m.when === "crit" && last.crit));
      if (dmgMemo.length) tag.memo = dmgMemo.map((m) => m.text);
      // One-off rules, as reminders: always on the damage card for a target or a kill; on a Critical Injury for the rest.
      // And every damage roll ("damage"), or an Aimed Shot's ("aimedDamage"): what a fitted attachment asks the table to remember.
      const always = (sp?.remind ?? []).filter((r) => ["target", "kill", "damage"].includes(r.on) || (r.on === "autofire" && roll.isAutofire) || (r.on === "aimedDamage" && mode === "aimed"));
      if (always.some((r) => !r.fitted)) tag.remind = always.filter((r) => !r.fitted).map((r) => r.text);
      if (always.some((r) => r.fitted)) tag.fitted = always.filter((r) => r.fitted).map((r) => r.text);
      const onCrit = (sp?.remind ?? []).filter((r) => r.on === "crit" || (r.on === "headCrit" && mode === "aimed" && roll.location === "head"));
      if (onCrit.some((r) => !r.fitted)) tag.critRemind = onCrit.filter((r) => !r.fitted).map((r) => r.text);
      if (onCrit.some((r) => r.fitted)) tag.critFitted = onCrit.filter((r) => r.fitted).map((r) => r.text);
      if (sp?.table) tag.table = sp.table;
      // The first damage roll of the fight, or of the Round.
      const first = sp?.crit?.when === "firstDamage" ? !!now.combat && !before.damageRolls : sp?.crit?.when === "firstRound" ? !!now.combat && before.damageRound !== now.round : false;
      if (now.combat) await Rebuilds.setState(actor, item, { mem: remember(state.mem, { ...now, kind: "damage", aimed: mode === "aimed" }) });
      if (sp?.ap && (Number(extra.ablationValue) || 0) < 2) {
        extra.ablationValue = 2;
        tag.ap = true;
      }
      if (sp?.burstAp && state.burstAp && (Number(extra.ablationValue) || 0) < 2) {
        extra.ablationValue = 2;
        tag.ap = true;
      }
      if (sp?.critBonus) {
        roll.bonusDamage = (Number(roll.bonusDamage) || 0) + sp.critBonus;
        tag.critBonusRule = sp.critBonus;
      }
      // A Linked Attack that hit: 1 more for every d6 the other guns would have rolled, before any multiplier.
      if (state.twin?.bonus) {
        const bonus = Number(state.twin.bonus) || 0;
        if (roll.isAutofire) {
          setFormula(roll, `${roll.formula} + ${bonus}`);
          allTimes(roll);
        } else if (!(roll.mods ?? []).some((m) => m?.id === `${MODULE_ID}-twin`)) {
          const mod = { id: `${MODULE_ID}-twin`, value: bonus, source: L(`${LANG}.Arsenal.Mod.twinDamage`) };
          if (typeof roll.addMod === "function") roll.addMod([mod]);
          else (roll.mods ??= []).push(mod);
        }
        tag.twin = { bonus, names: state.twin.names ?? [] };
      }
      // A Blazing Fury that hit: the usual damage halved, times how far it beat the Evasion.
      if (sp?.fury && !info.ranged) await this.furyRoll(actor, item, roll, tag, state);
      // A flat change to the total (a Weapon Tuning's trade-off): after an Autofire's multiplier, before armor.
      if (sp?.damageMod && !(roll.mods ?? []).some((m) => m?.id === `${MODULE_ID}-tuning`)) {
        const mod = { id: `${MODULE_ID}-tuning`, value: sp.damageMod, source: L(`${LANG}.Arsenal.Mod.fitted`) };
        if (typeof roll.addMod === "function") roll.addMod([mod]);
        else (roll.mods ??= []).push(mod);
        tag.damageMod = sp.damageMod;
      }
      if (sp?.netRounds) tag.netRound = true;
      // An Improved Smart retry that hit with a Gambiteer: those rounds are Armor-Piercing too.
      if (state.retryAp) {
        if ((Number(extra.ablationValue) || 0) < 2) extra.ablationValue = 2;
        tag.ap = true;
      }
      // What a switch on the weapon made of this shot: Rubber rounds (Pax), a thrown Javelin's half SP.
      if (sp?.ammoAs) {
        extra.ammoType = sp.ammoAs;
        tag.ammoAs = sp.ammoAs;
      }
      if (sp?.halfSP) {
        extra.ignoreArmorPercent = Math.max(Number(extra.ignoreArmorPercent) || 0, 50);
        tag.halfSP = true;
      }
      if (sp?.equalizer && !info.area) tag.equalizer = true;
      // The one-shots that rode this attack are spent.
      const rode = (sp?.switches ?? []).filter((x) => x.once && (state.swFired?.[x.id] || state.sw?.[x.id]));
      if (rode.length || state.retryAp) {
        const off = Object.fromEntries(rode.map((x) => [x.id, false]));
        await Rebuilds.setState(actor, item, { sw: { ...(state.sw ?? {}), ...off }, swFired: { ...(state.swFired ?? {}), ...off }, retryAp: false });
      }
      // Spring Joints in an Implanted Linear Frame: once a Round, a Brawling or Martial Arts hit takes 1 more SP.
      if (["unarmed", "martialArts"].includes(String(item.system?.weaponType ?? "")) && fittedTo(actor, /^spring joints\b/i, /implanted linear frame/i)) {
        const mark = now.combat ? `${now.combat}:${now.round}` : null;
        if (!mark || actor.flags?.[MODULE_ID]?.springJoints !== mark) {
          extra.ablationValue = (Number(extra.ablationValue) || 0) + 1;
          tag.springJoints = true;
          if (mark) await actor.update({ [`flags.${MODULE_ID}.springJoints`]: mark });
        }
      }
      const brawl = /^brawling$/i.test(tag.skill) || ["unarmed", "martialArts"].includes(String(item.system?.weaponType ?? ""));
      // Rocket Boosters fired this Turn: the Brawling attack they carry halves the target's SP and floors them.
      if (brawl && Conditions.has("rocketBoost", actor)) {
        extra.ignoreArmorPercent = Math.max(Number(extra.ignoreArmorPercent) || 0, 50);
        tag.halfSP = true;
        tag.rocket = true;
        if (!sp?.effect) tag.effect = { id: "prone", own: true };
      }
      // Dice that are rolled again while they show a 1: a Deep-Field Visual Interface on a far Aimed Shot, Mantis Blades at speed.
      const far = mode === "aimed" && info.ranged && token && targets[0] ? Dv.distance(token, targets[0]) >= 51 : false;
      const deep = far && ["deep-field visual interface", "visual cortex support", "targeting scope"].every((n) => hasChrome(chromeOf, new RegExp(n, "i")));
      const blades = /mantis blades?/i.test(item.name ?? "") && speedBoost(Conditions.active(actor));
      if ((deep || blades) && typeof roll.formula === "string" && !/rr1|dl\d/.test(roll.formula)) {
        setFormula(roll, rerollOnes(plainFormula(roll.formula)), { marker: markerOf(roll.formula) });
        tag.rerollOnes = true;
      }
      // In melee: Dense Marrow in the attacker, a Shock Tip on a Brawling hit, an Implanted Linear Frame's reach into cover.
      if (!info.ranged && hasChrome(chromeOf, /^dense marrow\b/i)) tag.marrow = true;
      if (brawl && hasChrome(chromeOf, /^shock tip cyberfinger\b/i)) tag.shockTip = true;
      if (brawl && (fittedTo(actor, /^bionic joints\b/i, /linear frame/i) || fittedTo(actor, /^siege actuators\b/i, /linear frame/i))) tag.frameCover = true;
      if (sp?.ignoreBelowSP) extra.ignoreBelowSP = Math.max(Number(extra.ignoreBelowSP) || 0, sp.ignoreBelowSP);
      // An Electromag Recycler: a charged hit makes next Turn's charge cheaper.
      if (state.fired && hasChrome(chromeOf, /^electromag recycler\b/i) && now.combat) await Rebuilds.setState(actor, item, { recycle: { combat: now.combat, round: now.round } });
      if (sp?.chaos && state.chaosAblation) extra.ablationValue = state.chaosAblation;
      if (mixed && mixed.id !== loadedAmmo(item, actor)?.id) {
        // The damage card goes by the round that was fired, not the one the magazine was filled with.
        tag.round = mixed.name;
        extra.ammoType = mixed.system?.type ?? extra.ammoType;
        if (Number.isFinite(Number(mixed.system?.ablationValue))) extra.ablationValue = Number(mixed.system.ablationValue);
      }
      if (sp?.effect) tag.effect = sp.effect;
      if (sp?.check?.fitted) (tag.fitted ??= []).push(sp.check.text);
      else if (sp?.check) tag.check = sp.check.text;
      if (sp?.throughCover) tag.throughCover = true;
      if (sp?.ablate) {
        const more = state.fired && sp.ablate.charged ? sp.ablate.charged : sp.ablate.extra;
        extra.ablationValue = (Number(extra.ablationValue) || 0) + more;
        tag.ablate = more;
      }
      // A Sharpened edge: the weapon's first damage roll each Round takes more SP (outside a fight, every one).
      if (sp?.firstAblate && !(now.combat && before.damageRound === now.round)) {
        extra.ablationValue = (Number(extra.ablationValue) || 0) + sp.firstAblate;
        tag.firstAblate = sp.firstAblate;
      }
      const head = mode === "aimed" && roll.location === "head";
      if (sp?.critBonusHead && head) {
        roll.bonusDamage = (Number(roll.bonusDamage) || 0) + sp.critBonusHead;
        tag.critBonusRule = (tag.critBonusRule || 0) + sp.critBonusHead;
      }
      if (sp?.crit) tag.critRule = { ...sp.crit, aimed: mode === "aimed", head, first, distance: token && targets[0] ? Dv.distance(token, targets[0]) : null };
      // 5s that count as 6s: the dice themselves can say it, so the card shows the Critical Injury and adds its Bonus Damage.
      if (tag.critRule?.face === 5 && !sp?.noCrit && critRuleOn(tag.critRule, tag.critRule) && markerOf(roll.formula) === "dmg" && roll.die === "d6") setFormula(roll, roll.formula, { marker: critMarker(5) });
    }
    if (kind === "damage" && rebuilds) {
      const charged = !!state.fired;
      const extra = (roll.rollCardExtraArgs ??= {});
      const args = damageArgs(traits, { bonusDamage: roll.bonusDamage, ignoreBelowSP: extra.ignoreBelowSP, ignoreArmorPercent: extra.ignoreArmorPercent, charged });
      roll.bonusDamage = args.bonusDamage;
      // A charged Spinetickler: a Critical Injury's Bonus Damage is traded for EMP (the injury and the damage still land).
      if (sp?.critSwap && charged) {
        roll.bonusDamage = 0;
        tag.critSwap = sp.critSwap.effect;
        tag.critBonus = 0;
        if (!tag.effect) tag.effect = { id: sp.critSwap.effect, crit: true };
      }
      extra.ignoreBelowSP = args.ignoreBelowSP;
      extra.ignoreArmorPercent = args.ignoreArmorPercent;
      tag.charged = charged;
      tag.push = info.area ? null : traits.push;
      if (charged) await Rebuilds.setState(actor, item, { fired: false });
    }
    // An arc that stuns (the Arc-Thrower): no Critical Injury, nothing ablated, and it can't take the last HP.
    if (kind === "damage" && (sp?.noCrit || sp?.noAblate || sp?.nonLethal)) {
      const extra = (roll.rollCardExtraArgs ??= {});
      if (sp.noCrit) {
        roll.bonusDamage = 0;
        if (markerOf(roll.formula)) setFormula(roll, roll.formula, { marker: "dmg0" });
        tag.critBonus = 0;
        tag.noCrit = true;
      }
      if (sp.noAblate) extra.ablationValue = 0;
      if (sp.nonLethal) {
        // The system's damage card spares the last HP for Rubber ammo: this goes by it.
        extra.ammoType = "rubber";
        tag.nonLethal = true;
        if (!tag.effect) tag.effect = { id: "unconscious", own: true };
      }
    }
    this.pending = { tag, roll, at: Date.now() };
  },

  /** The roll's card, about to be posted (the roller's client): it carries what Neon Arsenal saw. */
  tag(message, userId) {
    const p = this.pending;
    if (!p || userId !== game.user.id || Date.now() - p.at > PENDING_MS || !String(message.content ?? "").includes('class="rollcard"')) return;
    this.pending = null;
    const crit = p.tag.kind === "damage" ? rolledCrit(p.roll) : false;
    // Not two 6s, but a Critical Injury by the weapon's own rule (5s count as 6s...): on the card already, or said under it.
    const faces = (p.roll?.faces ?? []).map(Number);
    if (p.tag.critRule && crit) p.tag.critByRule = faces.filter((f) => f === 6).length < 2;
    else if (p.tag.critRule) {
      if (ruleCrit({ crit: p.tag.critRule }, faces, p.tag.critRule)) p.tag.ruleCrit = Number(p.roll?.bonusDamage) || 5;
    }
    // A Blazing Fury's sum, for the card: what was rolled, its half, the multiplier.
    if (p.tag.kind === "damage" && p.tag.fury?.mult) {
      const rolled = damageRolled(p.roll);
      p.tag.fury = { ...p.tag.fury, rolled, ...furyDamage(rolled, p.tag.fury.margin, p.tag.fury.level) };
    }
    // The d10 itself, for a weapon that cares (the R.N.Geezus!).
    if (p.tag.blindBox) {
      p.tag.critSuccess = Number(p.roll?.initialRoll) === 10;
      p.tag.critFail = Number(p.roll?.initialRoll) === 1;
    }
    // A Critical Injury is remembered for next Round (weapons that build on one).
    if (p.tag.kind === "damage" && (crit || p.tag.ruleCrit) && this.now().combat) {
      const actor = game.actors?.get(p.tag.actorId);
      const item = actor?.items?.get(p.tag.itemId);
      // The weapon itself, and a sister weapon that counts its Critical Injuries (Nehan and Satori).
      const twin = specialsOf(item)?.twin;
      const both = item ? [item, ...(twin ? [...actor.items].filter((i) => i.id !== item.id && String(i.name ?? "").includes(twin)) : [])] : [];
      (async () => {
        for (const i of both) if (specialsOf(i)) await Rebuilds.setState(actor, i, { mem: remember(Rebuilds.state(actor, i).mem, { ...this.now(), kind: "crit" }) });
      })().catch(() => {});
    }
    // A Precision Stock's low die: counted after the fumble, so a natural 1 still fumbles and then counts +2.
    let total = Number(p.roll.resultTotal) || 0;
    if (p.tag.lowDie === true) {
      p.tag.lowDie = lowDieBonus(p.roll?.initialRoll);
      total += p.tag.lowDie;
    }
    const update = { [`flags.${MODULE_ID}.arsenal`]: { ...p.tag, total, penalty: penaltyOf(p.roll), crit, at: Date.now() } };
    // A damage card for someone aboard a vehicle: the card's entry for the vehicle's token (and its Apply button) is theirs.
    if (p.tag.kind === "damage" && p.tag.occupants) {
      let content = String(message.content ?? "");
      for (const [id, o] of Object.entries(p.tag.occupants)) if (o.world) content = retargetCard(content, id, { actorId: o.id, name: String(o.name).startsWith(o.ride) ? o.name : `${o.name} (${o.ride})` });
      if (content !== message.content) update.content = content;
    }
    message.updateSource(update);
  },

  /**
   * Diwako's "Does it hit?" message reads "<table> (Autofire)", which the 2070 guns don't have;
   * with Neon Arsenal's own check on the card, it's kept out of the chat.
   */
  diwakoHit(message, userId) {
    if (userId !== game.user.id || !Settings.get("arsenalHitCheck") || !Settings.get("arsenalHideDiwakoHit") || !game.modules.get("diwako-cpred-additions")?.active) return true;
    return !/^<div class="cpr-block" style="padding:10px;background-color:/.test(String(message.content ?? ""));
  },

  /** The card is posted (the roller's client): sounds, the area, pushes. */
  async onCard(message, userId) {
    if (userId !== game.user.id) return;
    const a = message.flags?.[MODULE_ID]?.arsenal;
    if (!a) return;
    await diceSettled(message);
    // A Blazing Fury: its damage roll looks for the Evasion roll that answered this card.
    if (a.kind === "attack" && a.fury) {
      const brawler = game.actors.get(a.actorId);
      const fist = brawler?.items?.get(a.itemId);
      if (fist) await Rebuilds.setState(brawler, fist, { fury: { message: message.id, total: a.total } });
    }
    if (a.kind === "attack" && a.blindBox) Iconics.blindBox(a, message).catch((err) => console.error(`${MODULE_ID} | Blind Box`, err));
    if (a.kind === "attack") {
      import("../neonfx/os.js").then(({ OS }) => OS.afterAttack(a)).catch((err) => console.error(`${MODULE_ID} | chrome`, err));
      const keys = profileKeys({ kind: a.weapon, flavor: a.flavor, ammoType: a.ammoType });
      if (a.tags?.[0]) keys.unshift(`${keys.at(-1)} · ${a.tags[0]}`);
      // A blind roll: how it went is the GM's to know, so this screen neither shows nor sounds it.
      const blind = !!message.blind && !game.user.isGM;
      const hit = !blind && a.dv !== null && a.dv !== undefined ? a.total > a.dv : false;
      // Each sound at the moment its picture shows it: the shot as the round leaves, the impact
      // as it arrives. Who draws the shot decides the clock.
      const play = (times) => {
        for (const s of soundPlan(keys, { mode: a.mode, ricochet: a.ricochet, hit, ranged: a.ranged, explosive: a.explosive, patreon: AA.patreon, times })) {
          Sound.play(s.key, { delay: s.delay });
        }
      };
      const marks = (times) => !blind && HitMarks.onAttack(a, { delay: times?.arrive, whispered: !!message.whisper?.length });
      const drawn = Shots.attack(a);
      const placed = a.area && a.explosive ? Blast.find(a.actorId, a.itemId, { states: ["placed"] }) : null;
      if (drawn && drawn.look !== "smartlink") {
        // A ricochet or Smart rounds, drawn here and now.
        play(drawn);
        Flash.fromTag(a, message.id, { delay: drawn.launch });
        marks(drawn);
        if (drawn.look === "smart") {
          Sound.play("smartLock");
          Sound.play("smartSeek", { delay: drawn.launch });
        }
      } else if (placed) {
        // A blast: Neon Arsenal throws the round itself, below.
        play(Blast.times(placed));
      } else {
        if (drawn) Sound.play("smartLock");
        // Automated Animations draws it: wait for its first frame (at once if it isn't taking this one).
        const times = AA.flight(a, keys);
        const shot = () => {
          play(times);
          Flash.fromTag(a, message.id, { delay: times?.launch });
          marks(times);
        };
        if (AA.active) Sync.when(a.tokenId, shot);
        else shot();
      }
      if (a.charged && a.flavor === "tech") {
        const bolt = AA.flight(a, keys);
        const draw = () => Shots.charged(a, { arrive: bolt?.arrive });
        if (AA.active) Sync.when(a.tokenId, draw);
        else draw();
      }
      Quality.onCard(message, a).catch((err) => console.error(`${MODULE_ID} | poor weapon check`, err));
      if (!blind && this.canRetry(a) && Settings.get("arsenalSmartPrompt")) {
        setTimeout(() => this.promptRetry(message).catch((err) => console.error(`${MODULE_ID} | smart retry`, err)), 1400);
      }
      if (a.area) {
        const doc = Blast.find(a.actorId, a.itemId, { states: ["placed"] });
        if (doc) await Blast.onAttack({ ...a, messageId: message.id }, doc);
      } else await Defense.afterAttack(a, message);
    }
    if (a.kind === "damage") {
      const scene = canvas?.scene?.id;
      if (a.crit && a.critBonus && Shots.powerCrit(a)) Sound.play("impactArmor");
      // (someone inside a vehicle isn't pushed out of it, and the vehicle isn't pushed for them)
      const pushed = (a.targets ?? []).filter((id) => !a.occupants?.[id]);
      if (a.push && pushed.length) await Socket.ask("arsenalPush", { scene, message: message.id, tokens: pushed, from: a.tokenId, ...a.push });
      if (a.charged && a.ammoVariety === "shotgunSlug" && a.targets?.length) await Socket.ask("arsenalConditions", { scene, message: message.id, tokens: a.targets, ...(a.occupants ? { occupants: a.occupants } : {}), ids: ["prone"] });
    }
  },

  /* ---------------------------------------- */
  /*  On the cards                            */
  /* ---------------------------------------- */

  /** Notes and buttons under CPR's attack and damage cards. */
  decorate(message, html) {
    const a = message.flags?.[MODULE_ID]?.arsenal;
    const root = Compat.element(html);
    const card = root?.querySelector?.(".rollcard");
    if (!a || !card || root.querySelector(".ncm-arsenal")) return;
    const notes = [];
    const buttons = [];
    if (a.kind === "attack" && a.mode !== "suppressive" && a.hits?.length && Settings.get("arsenalHitCheck")) {
      for (const h of hitLines(a.total, a.hits, { autofire: a.mode === "autofire", cap: a.cap })) {
        let line = L(`${LANG}.Arsenal.HitCheck.${h.hit ? "hit" : "miss"}`, { name: esc(h.name), dv: h.dv, by: h.by });
        if (h.mult) line += ` ${L(`${LANG}.Arsenal.HitCheck.autofire`, { mult: h.mult })}`;
        if (h.dodge) line += ` ${L(`${LANG}.Arsenal.HitCheck.dodge`)}`;
        const cover = a.hits.find((x) => x.name === h.name)?.cover;
        if (cover) line += ` ${L(`${LANG}.Cover.${cover.self ? "Shooting" : "Behind"}`, { cover: esc(cover.label), hp: cover.hp })}`;
        const round = a.hits.find((x) => x.name === h.name)?.round;
        if (round) line += ` ${L(`${LANG}.Cover.Round`, { cover: esc(round) })}`;
        const shieldFor = a.hits.find((x) => x.name === h.name)?.shieldFor;
        if (shieldFor) line += ` ${L(`${LANG}.Hold.Takes`, { holder: esc(shieldFor) })}`;
        const who = a.hits.find((x) => x.name === h.name)?.who;
        if (who) line += ` ${L(`${LANG}.Occupants.Card.At`, { name: esc(who) })}`;
        if (a.hits.find((x) => x.name === h.name)?.floor) line = L(`${LANG}.Levels.NoShot`, { name: esc(h.name) });
        notes.push(`<span class="ncm-hit ${h.hit ? "is-hit" : "is-miss"}">${line}</span>`);
      }
    }
    // Aimed at someone aboard a vehicle: what the rules make of it, said rather than left out.
    for (const o of Object.values(a.occupants ?? {})) {
      if (a.kind === "attack") notes.push(L(`${LANG}.Occupants.Card.${a.ranged ? "Shot" : "Strike"}`, { name: esc(o.name), ride: esc(o.ride) }));
      if (a.kind === "damage") notes.push(L(`${LANG}.Occupants.Card.${o.world ? "Damage" : "DamageByHand"}`, { name: esc(o.name), ride: esc(o.ride) }));
    }
    if (a.kind === "attack" && a.ricochet) notes.push(L(`${LANG}.Arsenal.Note.ricochet`));
    if (a.kind === "attack" && a.charged) notes.push(L(`${LANG}.Arsenal.Note.chargedAttack`));
    if (a.kind === "attack" && a.burst) notes.push(L(`${LANG}.Arsenal.Note.${a.burst.short ? (a.burst.damage ? "burstShortDamage" : "burstShort") : "burst"}`, { rounds: a.burst.rounds, damage: a.burst.damage ?? "" }));
    if (a.kind === "attack" && a.volley) notes.push(L(`${LANG}.Arsenal.Note.${a.volley.short ? "volleyShort" : "volley"}`, { rounds: a.volley.rounds, size: a.volley.size, penalty: a.volley.dodge, had: a.volley.had ?? 0 }));
    if (a.kind === "attack" && a.autofireRounds) notes.push(L(`${LANG}.Arsenal.Note.autofireRounds`, { rounds: a.autofireRounds.rounds }));
    if (a.kind === "attack" && a.specialMod) notes.push(L(`${LANG}.Arsenal.Note.specialMod`, { value: a.specialMod > 0 ? `+${a.specialMod}` : a.specialMod }));
    if (a.kind === "attack" && a.switches?.length) notes.push(L(`${LANG}.Arsenal.Note.switches`, { list: esc(a.switches.map((id) => L(`${LANG}.Arsenal.Switch.${id}`)).join(", ")) }));
    if (a.kind === "attack" && a.lowDie > 0) notes.push(L(`${LANG}.Arsenal.Note.lowDie`, { bonus: a.lowDie, total: a.total }));
    if (a.kind === "attack" && a.smartGivenUp) notes.push(L(`${LANG}.Arsenal.Note.smartGivenUp`));
    if (a.kind === "attack" && a.twin) {
      notes.push(L(`${LANG}.Arsenal.Note.twin`, { list: esc((a.twin.names ?? []).join(", ")) }));
      if (a.twin.dvOf) notes.push(L(`${LANG}.Arsenal.Note.twinDv`, { name: esc(a.twin.dvOf), dv: a.dv }));
      if (a.twin.skill) notes.push(L(`${LANG}.Arsenal.Note.twinSkill`, { skill: esc(a.twin.skill), level: a.twin.level }));
      for (const x of a.twin.spent ?? []) notes.push(L(`${LANG}.Arsenal.Note.twinSpent`, { name: esc(x.name), rounds: x.rounds }));
    }
    if (a.kind === "attack" && a.twinRefused) notes.push(L(`${LANG}.Arsenal.Note.twinRefused`, { text: esc(a.twinRefused) }));
    if (a.kind === "damage" && a.twin) notes.push(L(`${LANG}.Arsenal.Note.twinDamage`, { bonus: a.twin.bonus, list: esc((a.twin.names ?? []).join(", ")) }));
    if (a.kind === "damage" && a.fury?.mult) notes.push(L(`${LANG}.Arsenal.Note.fury`, { rolled: a.fury.rolled, half: a.fury.half, mult: a.fury.mult, margin: a.fury.margin, cap: a.fury.cap, total: a.fury.total }));
    if (a.kind === "damage" && a.fury?.dodged) notes.push(L(`${LANG}.Arsenal.Note.furyDodged`));
    if (a.kind === "damage" && a.moreDice) notes.push(L(`${LANG}.Arsenal.Note.moreDice`, { dice: a.moreDice }));
    if (a.kind === "damage" && a.heavyBarrel) notes.push(L(`${LANG}.Arsenal.Note.heavyBarrel`));
    if (a.kind === "damage" && a.capAdd) notes.push(L(`${LANG}.Arsenal.Note.capAdd`, { value: a.capAdd }));
    if (a.kind === "damage" && a.ammoAs) notes.push(L(`${LANG}.Arsenal.Note.ammoAs`, { ammo: esc(L(`${LANG}.Arsenal.AmmoAs.${a.ammoAs}`)) }));
    if (a.kind === "damage" && a.halfSP) notes.push(L(`${LANG}.Arsenal.Note.halfSP`));
    if (a.kind === "damage" && a.bothOut) notes.push(L(`${LANG}.Arsenal.Note.bothOut`, { damage: a.bothOut }));
    if (a.kind === "damage" && a.rerollOnes) notes.push(L(`${LANG}.Arsenal.Note.rerollOnes`));
    if (a.kind === "damage" && a.rocket) notes.push(L(`${LANG}.Arsenal.Note.rocket`));
    if (a.kind === "damage" && a.noCrit) notes.push(L(`${LANG}.Arsenal.Note.noCrit`));
    if (a.kind === "damage" && a.nonLethal) notes.push(L(`${LANG}.Arsenal.Note.nonLethal`));
    if (a.kind === "damage" && a.frameCover) notes.push(L(`${LANG}.Arsenal.Note.frameCover`));
    if (a.kind === "damage" && a.springJoints) notes.push(L(`${LANG}.Arsenal.Note.springJoints`));
    if (a.kind === "damage" && a.critSwap && (a.crit || a.ruleCrit)) notes.push(L(`${LANG}.Arsenal.Note.critSwap`, { effect: esc(Registry.get(a.critSwap)?.name ?? a.critSwap) }));
    if (a.kind === "damage" && a.shortBurst) notes.push(L(`${LANG}.Arsenal.Note.shortBurstDamage`, { damage: a.shortBurst }));
    if (a.kind === "damage" && a.dropLowest) notes.push(L(`${LANG}.Arsenal.Note.dropLowest`, { formula: a.dropLowest.replace("dl1", "") }));
    if (a.kind === "damage" && a.aimedDice) notes.push(L(`${LANG}.Arsenal.Note.aimedDice`, { dice: a.aimedDice }));
    if (a.kind === "damage" && a.ap) notes.push(L(`${LANG}.Arsenal.Note.ap`));
    if (a.kind === "damage" && a.critBonusRule) notes.push(L(`${LANG}.Arsenal.Note.critBonus`, { bonus: a.critBonusRule }));
    if (a.kind === "damage" && a.ablate) notes.push(L(`${LANG}.Arsenal.Note.ablate`, { extra: a.ablate }));
    if (a.kind === "damage" && a.firstAblate) notes.push(L(`${LANG}.Arsenal.Note.firstAblate`, { extra: a.firstAblate }));
    if (a.kind === "damage" && a.damageMod) notes.push(L(`${LANG}.Arsenal.Note.damageMod`, { value: a.damageMod > 0 ? `+${a.damageMod}` : a.damageMod }));
    if (a.kind === "damage" && a.ruleCrit) notes.push(L(`${LANG}.Arsenal.Note.ruleCrit`, { face: a.critRule?.face ?? 5, bonus: a.ruleCrit }));
    if (a.kind === "damage" && a.critByRule) notes.push(L(`${LANG}.Arsenal.Note.critByRule`, { face: a.critRule?.face ?? 5 }));
    const named = (id) => esc(Registry.get(id)?.name ?? id);
    if (a.round) notes.push(L(`${LANG}.Arsenal.Note.round`, { ammo: esc(a.round) }));
    for (const text of a.remind ?? []) notes.push(L(`${LANG}.Arsenal.Note.remind`, { text: esc(text) }));
    if (a.kind === "damage" && (a.crit || a.ruleCrit)) for (const text of a.critRemind ?? []) notes.push(L(`${LANG}.Arsenal.Note.critRemind`, { text: esc(text) }));
    for (const text of a.fitted ?? []) notes.push(L(`${LANG}.Arsenal.Note.fitted`, { text: esc(text) }));
    if (a.kind === "damage" && (a.crit || a.ruleCrit)) for (const text of a.critFitted ?? []) notes.push(L(`${LANG}.Arsenal.Note.critFitted`, { text: esc(text) }));
    for (const text of a.memo ?? []) notes.push(L(`${LANG}.Arsenal.Note.memo`, { text: esc(text) }));
    if (a.kind === "attack" && a.autoStreak) notes.push(L(`${LANG}.Arsenal.Note.${a.autoStreak.over ? "autoStreakOver" : "autoStreak"}`, { count: a.autoStreak.n }));
    if (a.kind === "attack" && a.bodyShort) notes.push(L(`${LANG}.Arsenal.Note.bodyShort`, a.bodyShort));
    if (a.kind === "attack" && a.recoil) notes.push(L(`${LANG}.Arsenal.Note.recoil`, { injury: named(a.recoil) }));
    if (a.kind === "attack" && a.wrongAmmo) notes.push(L(`${LANG}.Arsenal.Note.wrongAmmo`, { ammo: L(`${LANG}.Arsenal.AmmoOnly.${a.wrongAmmo}`) }));
    if (a.kind === "damage" && a.check) notes.push(L(`${LANG}.Arsenal.Note.check`, { text: esc(a.check) }));
    // An effect that only a Critical Injury brings (Pyro) waits for one.
    const effectOn = a.effect && (a.effect.onAttack ? a.kind === "attack" : a.kind === "damage" && (!a.effect.crit || a.crit || a.ruleCrit));
    if (effectOn && !a.effect.own && !a.effect.crit) notes.push(a.effect.dv ? L(`${LANG}.Arsenal.Note.effectDv`, { dv: a.effect.dv, skill: esc(a.effect.skill), effect: named(a.effect.id) }) : L(`${LANG}.Arsenal.Note.effect`, { effect: named(a.effect.id) }));
    if (a.kind === "damage" && a.throughCover) notes.push(L(`${LANG}.Arsenal.Note.throughCover`));
    if (a.kind === "attack" && a.smartBonus) notes.push(L(`${LANG}.Arsenal.Note.smartBonus`, { value: a.smartBonus }));
    if (a.kind === "attack" && a.smartNoLink) notes.push(L(`${LANG}.Arsenal.Note.smartNoLink`));
    if (a.kind === "attack" && a.gunNoLink) notes.push(L(`${LANG}.Arsenal.Note.gunNoLink`));
    if (a.kind === "attack" && a.unobscured) notes.push(L(`${LANG}.Arsenal.Note.unobscured`, { value: a.unobscured, ammo: esc(a.unobscuredBy ?? "") }));
    if (a.kind === "damage" && a.crit && a.critBonus) notes.push(L(`${LANG}.Arsenal.Note.powerCrit`));
    if (a.kind === "damage" && a.charged) notes.push(L(`${LANG}.Arsenal.Note.chargedDamage`));
    if (a.kind === "damage" && a.sources?.length && Settings.get("arsenalRebuilds")) notes.push(L(`${LANG}.Arsenal.Note.traits`, { list: esc(a.sources.map((s) => this.sourceLabel(s)).join(", ")) }));
    if (a.kind === "damage" && a.push) notes.push(L(`${LANG}.Arsenal.Note.push`, { metres: a.push.metres }));
    const actor = game.actors.get(a.actorId);
    if (this.canRetry(a) && actor?.isOwner) {
      buttons.push(`<button type="button" data-arsenal="retry"><i class="fa-solid fa-satellite-dish"></i> ${L(`${LANG}.Arsenal.SmartRetry`, { dv: a.dv })}</button>`);
    }
    if (a.kind === "damage" && a.area && game.user.isGM) {
      const doc = Blast.find(a.actorId, a.itemId);
      if (doc) buttons.push(`<button type="button" data-arsenal="apply" data-template="${esc(doc.uuid)}"><i class="fa-solid fa-burst"></i> ${L(`${LANG}.Arsenal.ApplyArea`)}</button>`);
    }
    if (effectOn && a.targets?.length && (game.user.isGM || actor?.isOwner)) {
      buttons.push(`<button type="button" data-arsenal="effect"><i class="fa-solid fa-fire"></i> ${L(`${LANG}.Arsenal.EffectButton`, { effect: named(a.effect.id), count: a.targets.length })}</button>`);
    }
    if (a.kind === "damage" && a.marrow && a.targets?.length && (game.user.isGM || actor?.isOwner)) {
      buttons.push(`<button type="button" data-arsenal="marrow"><i class="fa-solid fa-bone"></i> ${L(`${LANG}.Arsenal.MarrowButton`)}</button>`);
    }
    if (a.kind === "damage" && a.shockTip && a.targets?.length && actor?.isOwner) {
      buttons.push(`<button type="button" data-arsenal="shock"><i class="fa-solid fa-bolt"></i> ${L(`${LANG}.Arsenal.ShockTipButton`)}</button>`);
    }
    if (a.kind === "damage" && a.table && (a.crit || a.ruleCrit) && (game.user.isGM || actor?.isOwner)) {
      buttons.push(`<button type="button" data-arsenal="table"><i class="fa-solid fa-dice-d6"></i> ${L(`${LANG}.Arsenal.TableButton`, { die: a.table.die })}</button>`);
    }
    if (a.kind === "damage" && a.netRound && (game.user.isGM || actor?.isOwner)) {
      buttons.push(`<button type="button" data-arsenal="net"><i class="fa-solid fa-network-wired"></i> ${L(`${LANG}.Arsenal.NetRound.Button`)}</button>`);
    }
    if (a.kind === "damage" && a.cover?.length && game.user.isGM) {
      a.cover.forEach((c, i) => buttons.push(`<button type="button" data-arsenal="cover" data-i="${i}"><i class="fa-solid fa-shield-halved"></i> ${L(`${LANG}.Cover.HitButton`, { cover: esc(c.label), name: esc(c.name) })}</button>`));
      // A Breaching Muzzle up close: the same hit, doubled (whether it's close enough is the GM's eye).
      if (a.coverBreach) a.cover.forEach((c, i) => buttons.push(`<button type="button" data-arsenal="cover" data-i="${i}" data-times="2"><i class="fa-solid fa-shield-halved"></i> ${L(`${LANG}.Cover.BreachButton`, { cover: esc(c.label), metres: a.coverBreach })}</button>`));
    }
    if (a.kind === "damage" && a.equalizer && !a.equalized && (game.user.isGM || actor?.isOwner)) {
      buttons.push(`<button type="button" data-arsenal="equalizer"><i class="fa-solid fa-dice-d6"></i> ${L(`${LANG}.Arsenal.Equalizer.Button`)}</button>`);
    }
    if (!notes.length && !buttons.length) return;
    const box = document.createElement("div");
    box.className = "ncm-arsenal neon-combat-chat";
    box.innerHTML = `${notes.map((n) => `<p class="ncm-ref">${n}</p>`).join("")}${buttons.length ? `<footer>${buttons.join("")}</footer>` : ""}`;
    card.after(box);
    box.querySelector("[data-arsenal=apply]")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      Blast.askAndApply(ev.currentTarget.dataset.template, damageFromHtml(message.content)).catch((err) => ui.notifications.error(err.message));
    });
    for (const btn of box.querySelectorAll("[data-arsenal=cover]")) {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.currentTarget.disabled = true;
        const c = a.cover[Number(ev.currentTarget.dataset.i)];
        const dmg = damageFromHtml(message.content);
        Cover.damage(c, (dmg?.total ?? 0) * (Number(ev.currentTarget.dataset.times) || 1), { explosive: !!a.explosive || !!a.throughCover, message: message.id }).catch((err) => ui.notifications.error(err.message));
      });
    }
    box.querySelector("[data-arsenal=effect]")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      const btn = ev.currentTarget;
      btn.disabled = true;
      this.applyEffect(a, damageFromHtml(message.content)?.total ?? null, message).catch((err) => {
        btn.disabled = false;
        ui.notifications.error(err.message);
      });
    });
    box.querySelector("[data-arsenal=marrow]")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      const btn = ev.currentTarget;
      btn.disabled = true;
      Socket.request("arsenalConditions", { scene: canvas?.scene?.id, message: message.id, tokens: a.targets, ...(a.occupants ? { occupants: a.occupants } : {}), ids: ["denseMarrowHit"] }).catch((err) => {
        btn.disabled = false;
        ui.notifications.error(err.message);
      });
    });
    box.querySelector("[data-arsenal=shock]")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.currentTarget.disabled = true;
      import("../neonfx/gear.js").then(({ Gear }) => Gear.shockTip(actor, a.targets, a.occupants ?? {}, message)).catch((err) => ui.notifications.error(err.message));
    });
    box.querySelector("[data-arsenal=equalizer]")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.currentTarget.disabled = true;
      this.equalize(message).catch((err) => ui.notifications.error(err.message));
    });
    box.querySelector("[data-arsenal=table]")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.currentTarget.disabled = true;
      this.rollTable(a, message).catch((err) => ui.notifications.error(err.message));
    });
    box.querySelector("[data-arsenal=net]")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.currentTarget.disabled = true;
      Iconics.netRound(a, message).catch((err) => ui.notifications.error(err.message));
    });
    box.querySelector("[data-arsenal=retry]")?.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.currentTarget.disabled = true;
      this.promptRetry(message).catch((err) => ui.notifications.error(err.message));
    });
  },

  /**
   * How a Blazing Fury did against the Evasion rolled for it: { outcome: "hit" | "dodged", by } from the card that
   * answered its attack card (scripts/arsenal/defense.js), or null when there's none this client can see.
   * @param {{ message: string }|null} fury - what the weapon kept of its attack
   */
  furyMargin(fury) {
    if (!fury?.message) return null;
    const all = game.messages?.contents ?? [...(game.messages ?? [])];
    const card = all.filter((m) => m?.flags?.[MODULE_ID]?.defended?.attack === fury.message).at(-1);
    const d = card?.flags?.[MODULE_ID]?.defended;
    return d && Number.isFinite(Number(d.by)) ? { outcome: d.outcome === "dodged" ? "dodged" : "hit", by: Number(d.by) } : null;
  },

  /** Ask how far a Blazing Fury beat the Evasion by (no Evasion roll to read it from). Null when called off. */
  async askMargin(actor, item) {
    const by = await Compat.DialogV2.wait({
      window: { title: L(`${LANG}.Arsenal.FuryAsk.Title`, { name: actor.name }) },
      classes: ["neon-combat", "ncm-dialog"],
      content: `<p>${L(`${LANG}.Arsenal.FuryAsk.Body`, { weapon: esc(item.name) })}</p><div class="form-group"><label>${L(`${LANG}.Arsenal.FuryAsk.Label`)}</label><input type="number" name="by" value="1" min="1" step="1" autofocus></div>`,
      buttons: [
        { action: "ok", label: L(`${LANG}.Arsenal.FuryAsk.Go`), icon: "fa-solid fa-hand-fist", default: true, callback: (event, button) => Math.max(0, Math.floor(Number(button.form?.elements?.by?.value) || 0)) },
        { action: "no", label: L(`${LANG}.Arsenal.FuryAsk.No`), callback: () => null }
      ],
      rejectClose: false
    });
    return Number.isFinite(Number(by)) && by !== null && by !== "no" && Number(by) > 0 ? Number(by) : null;
  },

  /**
   * A Blazing Fury's damage roll: the usual damage, halved (round up) and multiplied by how far the attack beat
   * the Evasion, up to half the Skill (round up). The margin comes from the Evasion roll's card; with none to
   * read, the roller is asked for it. The dice are Cyberpunk RED's own: only the sum on the card changes.
   */
  async furyRoll(actor, item, roll, tag, state) {
    const level = Number(CPR.skill(actor, tag.skill)?.system?.level) || 0;
    const known = this.furyMargin(state.fury);
    if (known?.outcome === "dodged") {
      tag.fury = { dodged: true };
      return null;
    }
    // A hit is a hit: a tie the table gives the attacker still counts once.
    const margin = known ? Math.max(1, known.by) : await this.askMargin(actor, item);
    if (!(margin > 0)) {
      // Nobody could say: the rule is said on the card, and the dice stand as rolled.
      (tag.fitted ??= []).push(Attachments.text("blazingFuryDamage", L(`${LANG}.Arsenal.Switch.fury`)));
      return null;
    }
    roll._computeBase = function () {
      return furyDamage(damageRolled(this), margin, level).total;
    };
    tag.fury = { margin, level, asked: !known, ...furyDamage(0, margin, level) };
    return tag.fury;
  },

  /** Roll a weapon's own table (its card: "Each Critical Injury also rolls 1d6") and post what came up, for whoever the damage card (`message`) was for. */
  async rollTable(a, message = null) {
    if (!a?.table?.die) return null;
    const roll = await new Roll(`1d${a.table.die}`).evaluate();
    const actor = game.actors.get(a.actorId);
    const weapon = actor?.items?.get(a.itemId);
    const text = a.table.entries[String(roll.total)] ?? "";
    await Cards.post({ actor, kicker: L(`${LANG}.Arsenal.Kicker`), title: L(`${LANG}.Arsenal.TableTitle`, { weapon: esc(weapon?.name ?? ""), total: roll.total }), tone: "pink", body: `<p>${esc(text)}</p>`, ...Quality.reach(message) });
    return { total: roll.total, text };
  },

  /**
   * An Equalizer's die: for a hit whose damage didn't beat the target's SP, 1d6 more, for
   * whoever saw the damage. It says the new total; applying it is the table's (the die never counts for a Critical Injury).
   */
  async equalize(message) {
    const a = message?.flags?.[MODULE_ID]?.arsenal;
    if (!a?.equalizer || a.equalized) return null;
    const actor = game.actors.get(a.actorId);
    await message.setFlag?.(MODULE_ID, "arsenal.equalized", true)?.catch?.(() => null);
    a.equalized = true;
    const damage = Number(damageFromHtml(message.content)?.total) || 0;
    const roll = await new Roll("1d6").evaluate();
    await Quality.sayRoll(message, roll, { actor, flavor: L(`${LANG}.Arsenal.Equalizer.Flavor`, { damage, die: roll.total, total: damage + roll.total }) });
    return { damage, die: roll.total, total: damage + roll.total };
  },

  /** Put a weapon's effect (On Fire, Prone...) on the targets its damage card was rolled against (through the GM). */
  applyEffect(a, damage = null, message = null) {
    if (!a?.effect?.id || !a.targets?.length) return Promise.resolve(0);
    return Socket.request("arsenalConditions", { scene: canvas?.scene?.id, ...(message ? { message: message.id } : {}), tokens: a.targets, ...(a.occupants ? { occupants: a.occupants } : {}), ids: [a.effect.id], ...(damage === null ? {} : { damage }) });
  },

  /** A weapon that takes no capacity attachments has one fitted: say so (whoever fitted it). */
  capacityCheck(item, changes, userId) {
    if (userId !== game.user.id || item?.type !== "weapon" || !item.actor) return;
    const touched = changes?.system?.installedItems ?? changes?.["system.installedItems"] ?? changes?.["system.installedItems.list"];
    if (!touched || !specialsOf(item)?.noCapacity) return;
    const bad = Rebuilds.upgradesOf(item, item.actor).find((u) => CAPACITY.test(u.name ?? ""));
    if (bad) ui.notifications?.warn(L(`${LANG}.Arsenal.NoCapacity`, { name: item.name, upgrade: bad.name }));
  },

  sourceLabel(s) {
    return ["power", "smart", "tech"].includes(s) ? L(`${LANG}.Arsenal.Flavor.${s}`) : s;
  },

  /** Does an attack card offer an Improved Smart retry (a Smart gun's Improved Smart round that missed by 5 or less)? */
  canRetry(a) {
    return a?.kind === "attack" && a.flavor === "smart" && a.ammoType === "smart" && !a.retried && smartRetry(a.total, a.dv, a.retry?.within);
  },

  /** Ask the shooter whether to take the Improved Smart retry, and how much LUCK to add. */
  async promptRetry(message) {
    const a = message.flags?.[MODULE_ID]?.arsenal;
    const actor = game.actors.get(a?.actorId);
    if (!this.canRetry(a) || !actor?.isOwner || (message.blind && !game.user.isGM) || message.flags[MODULE_ID].arsenal.retried) return null;
    const luck = Stakes.luck(actor).value;
    const penalty = Number(a.penalty) || 0;
    const content = `<p>${L(`${LANG}.Arsenal.RetryAsk.Body`, { by: Number(a.dv) - Number(a.total) + 1, dv: a.dv, formula: retryFormula(penalty, 0, a.retry?.base) })}</p>`
      + (luck > 0 ? `<div class="form-group"><label>${L(`${LANG}.Arsenal.RetryAsk.Luck`, { luck })}</label><input type="number" name="luck" value="0" min="0" max="${luck}" step="1"></div>` : "");
    const spend = await Compat.DialogV2.wait({
      window: { title: L(`${LANG}.Arsenal.RetryAsk.Title`) },
      classes: ["neon-combat", "ncm-dialog"],
      content,
      buttons: [
        { action: "retry", label: L(`${LANG}.Arsenal.RetryAsk.Go`), icon: "fa-solid fa-satellite-dish", default: true,
          callback: (event, button) => Math.max(0, Math.min(luck, Math.floor(Number(button.form?.elements?.luck?.value) || 0))) },
        { action: "no", label: L(`${LANG}.Arsenal.RetryAsk.No`), callback: () => null }
      ],
      rejectClose: false
    });
    if (spend === null || spend === undefined || spend === "no") return null;
    return this.smartRetry(message, { luck: Number(spend) || 0 });
  },

  /**
   * Improved Smart Ammunition: a miss by 5 or less tries again at 14 + 1d10 instead of STAT + Skill,
   * the first shot's penalties still applying, plus any LUCK spent (2070 Core Rules Ch07).
   */
  async smartRetry(message, { luck = 0 } = {}) {
    const a = message.flags[MODULE_ID].arsenal;
    if (a.retried) return null;
    const actor = game.actors.get(a.actorId);
    await message.setFlag(MODULE_ID, "arsenal.retried", true).catch(() => null);
    a.retried = true;
    const spent = luck > 0 && actor ? -(await Stakes.setLuck(actor, -luck)) : 0;
    const roll = await new Roll(retryFormula(Number(a.penalty) || 0, spent, a.retry?.base)).evaluate();
    const hit = roll.total > a.dv;
    // A Gambiteer's retried rounds are Armor-Piercing: the weapon's next damage roll ablates as one.
    const item = actor?.items?.get(a.itemId);
    const ap = hit && !!a.retry?.ap && !!item;
    if (ap) await Rebuilds.setState(actor, item, { retryAp: true });
    Shots.retry(a, hit);
    Sound.play("smartReacquire");
    return Quality.sayRoll(message, roll, {
      actor,
      flavor: `${L(`${LANG}.Arsenal.SmartRetryFlavor`)}${spent ? ` · ${L(`${LANG}.Arsenal.RetryLuck`, { luck: spent })}` : ""} · ${L(`${LANG}.Arsenal.${hit ? "Hit" : "Miss"}`, { total: roll.total, dv: a.dv })}${ap ? ` · ${L(`${LANG}.Arsenal.RetryAp`)}` : ""}`
    });
  },

  /** Card buttons (routed here by Cards): apply an area, roll a save against ammo. */
  async click(message, btn, event, actor) {
    const d = btn.dataset;
    switch (d.ncmAction) {
      case "arsenal-apply":
        if (!game.user.isGM) return null;
        return Blast.askAndApply(d.template);
      case "arsenal-evade":
      case "arsenal-tank":
        return Defense.click(message, btn, event, actor);
      case "arsenal-coin":
        if (!actor?.isOwner) return ui.notifications?.warn(L(`${LANG}.Error.NotOwner`));
        return Quality.toss(btn, actor, message);
      case "arsenal-scatter":
        if (!game.user.isGM) return null;
        btn.disabled = true;
        return Blast.scatter(d.template);
      case "arsenal-save": {
        if (!actor?.isOwner) return ui.notifications?.warn(L(`${LANG}.Error.NotOwner`));
        const skill = CPR.skill(actor, d.skill);
        const result = await CPR.skillCheck(actor, d.skill, { event, stat: skill?.system?.stat ?? (/cybertech/i.test(d.skill) ? "tech" : "will") });
        if (!result) return null;
        btn.disabled = true;
        // Beat the DV to resist.
        if (result.total > Number(d.dv)) return ui.notifications?.info(L(`${LANG}.Notify.Resisted`, { name: actor.name }));
        const adds = String(d.adds ?? "").split(",").filter(Boolean);
        if (adds.length) await Conditions.add(adds, actor);
        if (d.direct) {
          const r = await new Roll(d.direct).evaluate();
          await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor: L(`${LANG}.Arsenal.Direct`, { name: actor.name }) });
          await CPR.damageHP(actor, r.total, { reason: "arsenal" });
        }
        return null;
      }
      default:
        return null;
    }
  },

  /* ---------------------------------------- */
  /*  The switches                            */
  /* ---------------------------------------- */

  traitsFor(item) {
    const actor = item?.actor;
    const upgrades = Rebuilds.upgradesOf(item, actor);
    const info = classify(item, loadedAmmo(item, actor), upgrades);
    return traitsOf(info.flavor, upgrades);
  },

  /** A HUD or macro switch: "ricochet" or "charge". */
  async toggle(actor, item, which, { token = null, id = null } = {}) {
    if (!actor?.isOwner || !item) return null;
    const t = token ?? this.tokenFor(actor);
    // One of the weapon's own switches, from what's fitted to it (a Bipod, a Folding Structure...).
    if (which === "switch") {
      const def = Attachments.specials(item, actor)?.switches?.find((x) => x.id === id);
      const on = await Attachments.toggleSwitch(actor, item, id, { lastFired: lastRound(Rebuilds.state(actor, item).mem, this.now()).fired });
      if (on && def?.card) await Cards.post({ actor, kicker: L(`${LANG}.Arsenal.Kicker`), title: L(`${LANG}.Arsenal.SwitchCard.${id}.Title`, { name: esc(actor.name), weapon: esc(item.name) }), tone: "cyan", body: `<p>${L(`${LANG}.Arsenal.SwitchCard.${id}.Body`)}</p>` });
      // The link is the pair's: the other Twin-Linked guns in hand follow.
      if (id === LINK_SWITCH && on !== null) {
        for (const gun of Twin.partners(actor, item)) await Rebuilds.setState(actor, gun, { sw: { ...(Rebuilds.state(actor, gun).sw ?? {}), [LINK_SWITCH]: on } });
        Hooks.callAll(`${MODULE_ID}.refreshUI`);
      }
      return on;
    }
    if (which === "round") return Iconics.cycleRound(actor, item);
    if (which === "twoHands") {
      const on = !Rebuilds.state(actor, item).twoHands;
      await Rebuilds.setState(actor, item, { twoHands: on });
      Hooks.callAll(`${MODULE_ID}.refreshUI`);
      return on;
    }
    if (which === "ricochet") {
      const on = await Rebuilds.toggleRicochet(actor, item);
      ui.notifications.info(L(`${LANG}.Arsenal.${on ? "RicochetOn" : "RicochetOff"}`, { weapon: item.name }));
      return on;
    }
    if (which === "charge") {
      const on = await Rebuilds.toggleCharge(actor, item);
      this.chargeLook(t, item, on);
      if (on) {
        Sound.play("techCharge");
        // An Electromag Recycler, the Turn after a charged hit: this charge costs a step less.
        const rc = Rebuilds.state(actor, item).recycle;
        const nowAt = this.now();
        const recycled = !!rc && !!nowAt.combat && rc.combat === nowAt.combat && nowAt.round === rc.round + 1 && hasChrome([...(actor.items ?? [])], /^electromag recycler\b/i);
        const cost = { free: "Free", half: recycled ? "Free" : "Half" }[Attachments.specials(item, actor)?.chargeCost] ?? (recycled ? "Recycled" : "");
        await Cards.post({ actor, kicker: L(`${LANG}.Arsenal.Kicker`), title: L(`${LANG}.Arsenal.ChargeTitle`, { name: esc(actor.name), weapon: esc(item.name) }), tone: "cyan", body: `<p>${L(`${LANG}.Arsenal.ChargeBody${cost}`)}</p>` });
      }
      return on;
    }
    return null;
  },

  /** A charged Tech gun crackles on its token until fired. */
  chargeLook(token, item, on) {
    if (!token || !Core.sequencer || !Settings.get("fxEnabled")) return;
    const name = `ncm-arsenal-charge-${token.id}-${item.id}`;
    try {
      if (!on) return Sequencer.EffectManager.endEffects({ name, object: token });
      const file = Core.jb2a(["jb2a.static_electricity.01", "jb2a.static_electricity.02", "jb2a.static_electricity"], ["blue"]);
      if (!file) return null;
      return new Sequence({ moduleName: MODULE_ID, softFail: true }).effect().file(file).attachTo(token).scaleToObject(1.2).opacity(0.55).persist().name(name).fadeIn(400).fadeOut(400).play();
    } catch (err) {
      console.warn(`${MODULE_ID} | charge look`, err);
      return null;
    }
  },

  /** The switches for a character's weapons, as a dialog (the Weapon Rebuilds macro). */
  async menu(actor) {
    actor ??= canvas?.tokens?.controlled?.[0]?.actor ?? game.user.character;
    if (!actor?.isOwner) return ui.notifications.warn(L(`${LANG}.Arsenal.NoActor`));
    const weapons = [...actor.items].filter((i) => (i.type === "weapon" && i.system?.equipped === "equipped") || (i.type === "cyberware" && i.system?.isWeapon && i.system?.isInstalled));
    const rows = weapons.map((w) => ({ w, buttons: Rebuilds.buttons(actor, w, this.traitsFor(w)) })).filter((r) => r.buttons.length);
    // Whoever the Tech scope shows behind thin cover can be targeted from here.
    const seen = [...Xray.drawn.keys()].map((id) => canvas.tokens?.get(id)).filter(Boolean);
    if (seen.length) rows.push({ w: { name: L(`${LANG}.Arsenal.BehindCover`) }, buttons: seen.map((t) => ({ key: `tgt:${t.id}`, label: t.name, icon: "fa-solid fa-crosshairs", on: game.user.targets?.has?.(t) })) });
    if (!rows.length) return ui.notifications.info(L(`${LANG}.Arsenal.NoSwitches`, { name: actor.name }));
    const content = rows.map((r) => `<p><strong>${esc(r.w.name)}</strong> ${r.buttons.map((b) => `<button type="button" data-key="${b.key}"${b.on ? ' class="active"' : ""}><i class="${b.icon}"></i> ${esc(b.label)}</button>`).join(" ")}</p>`).join("");
    const pick = await Compat.DialogV2.wait({
      window: { title: L(`${LANG}.Arsenal.MenuTitle`, { name: actor.name }) },
      classes: ["neon-combat", "ncm-dialog"],
      content,
      buttons: [{ action: "close", label: L(`${LANG}.Common.Close`), default: true }],
      render: (event, app) => {
        app?.element?.querySelectorAll?.("[data-key]").forEach((b) => b.addEventListener("click", () => {
          const [k, id] = b.dataset.key.split(":");
          if (k === "tgt") Compat.setTargets([id]);
          else this.toggle(actor, actor.items.get(id), k === "rico" ? "ricochet" : "charge");
          app?.close?.();
        }));
      },
      rejectClose: false
    });
    return pick;
  },

  /* ---------------------------------------- */
  /*  The GM's side                           */
  /* ---------------------------------------- */

  /** Damage cards whose push has been carried out (this GM's client): one shove a card. */
  _shoved: new Set(),

  /**
   * What a player's attack does to whoever it hit, read from their own attack or damage card: its
   * targets, its effect, its push. Nothing the card doesn't say is done to anyone.
   */
  _asked(action, data, userId) {
    // A Blazing Fury that missed: the attacker's next Action, asked for by whoever evaded it.
    if (data.defender) {
      const f = game.messages?.get?.(data.message)?.flags?.[MODULE_ID]?.arsenal;
      const scene = game.scenes.get(data.scene);
      const occ = f?.occupants?.[data.defender]?.uuid;
      const who = occ ? fromUuidSync(occ) : scene?.tokens.get(data.defender);
      if (action !== "arsenalConditions" || !f?.fury || f.kind !== "attack" || !f.targets?.includes(data.defender) || !Rights.may(userId, who)) Rights.deny(userId, action, "Blazing Fury");
      return { scene: data.scene, tokens: [f.tokenId], ids: [FURY_MISS], nextTurn: true };
    }
    const a = Rights.attack(userId, data.message);
    if (!a?.targets?.length || a.kind !== "damage") Rights.deny(userId, action, "no damage card of theirs");
    const message = game.messages.get(data.message);
    const scene = message.speaker?.scene ?? data.scene;
    if (action === "arsenalPush") {
      if (!a.push || this._shoved.has(message.id)) Rights.deny(userId, action, "nothing (more) to push");
      this._shoved.add(message.id);
      return { scene, tokens: a.targets.filter((id) => !a.occupants?.[id]), from: a.tokenId, ...a.push };
    }
    const does = [a.effect?.id, a.marrow ? "denseMarrowHit" : null, a.charged && a.ammoVariety === "shotgunSlug" ? "prone" : null];
    const ids = [data.ids ?? []].flat();
    if (!ids.length || !ids.every((id) => id && does.includes(id))) Rights.deny(userId, action, ids.join(", "));
    return { scene, tokens: a.targets, ...(a.occupants ? { occupants: a.occupants } : {}), ids, damage: data.damage === undefined || data.damage === null ? null : damageFromHtml(message.content)?.total ?? null };
  },

  /** Push targets straight away from the attacker (Propulsion Impact), stopping at walls. */
  async pushAsGM({ scene, tokens = [], from, metres = 2, maxBody = null }) {
    const sc = game.scenes.get(scene);
    const src = sc?.tokens.get(from);
    if (!sc || !src) return 0;
    const grid = Blast.grid(sc);
    const center = { x: src.x + ((Number(src.width) || 1) * grid.size) / 2, y: src.y + ((Number(src.height) || 1) * grid.size) / 2 };
    let n = 0;
    for (const id of tokens) {
      const tok = sc.tokens.get(id);
      const actor = tok?.actor;
      // Mag Boots hold their wearer where they stand.
      if (!actor || (maxBody && CPR.stat(actor, "body") >= maxBody) || Defence.rooted(actor)) continue;
      const to = Blast.blowTo(tok, center, metres, grid);
      if (!to || (to.x === tok.x && to.y === tok.y)) continue;
      const half = { x: ((Number(tok.width) || 1) * grid.size) / 2, y: ((Number(tok.height) || 1) * grid.size) / 2 };
      const from = { x: tok.x + half.x, y: tok.y + half.y };
      await tok.update({ x: to.x, y: to.y }, { ...Compat.unblocked(tok.id), [MODULE_ID]: { free: true } }); // pushed, not walked
      if (sc.id === canvas?.scene?.id) Shots.pushed(from, { x: to.x + half.x, y: to.y + half.y }, { wall: !!to.wall });
      if (to.wall) await Conditions.add("intoTheWall", actor);
      n++;
    }
    return n;
  },

  async conditionsAsGM({ scene, tokens = [], ids = [], damage = null, nextTurn = false, occupants = {} }) {
    const sc = game.scenes.get(scene);
    for (const id of tokens) {
      // A vehicle's token that stood for someone aboard it: the condition is theirs.
      const actor = occupants?.[id]?.uuid ? await aboardActor(occupants[id].uuid) : sc?.tokens.get(id)?.actor;
      if (!actor) continue;
      // Something that lasts through their next Turn (a missed Blazing Fury): the Turn under way, if it's theirs, isn't the next.
      if (nextTurn) {
        const combat = game.combat?.started ? game.combat : null;
        const mine = !!combat && combat.combatant?.actor?.id === actor.id;
        await Conditions.add(ids, actor, { ...(combat ? {} : { duration: 6 }), flags: { [MODULE_ID]: { skipTurn: mine } } });
        continue;
      }
      // Dragon Skin: fire catches only when the damage beat the SP by 4 or more. A ThermaSkin at SP12 or more: never.
      const stop = ids.some((c) => FIRE.includes(c)) ? Defence.fireStop(actor, damage) : null;
      if (stop) {
        await Cards.note(actor, `<p>${L(`${LANG}.Guard.${stop === "thermaSkin" ? "ThermaSkin" : "DragonSkin"}`, { name: esc(actor.name) })}</p>`);
        const rest = ids.filter((c) => !FIRE.includes(c));
        if (rest.length) await Conditions.add(rest, actor);
        continue;
      }
      await Conditions.add(ids, actor);
    }
    return true;
  },

  /** For Roller: a damage roll for an area draws no Tarot card (Ch07). */
  isArea(r) {
    const actor = r?.actorId ? game.actors.get(r.actorId) : null;
    const item = actor?.items?.get(r?.itemId);
    if (!item) return false;
    return !!classify(item, loadedAmmo(item, actor)).area;
  },

  registerRebuild: (def) => RebuildRegistry.register(def)
};

/** Someone aboard a vehicle, by the uuid their seat lists (an actor's, or a token's). */
async function aboardActor(uuid) {
  const doc = await fromUuid(uuid);
  return doc?.actor ?? doc ?? null;
}
