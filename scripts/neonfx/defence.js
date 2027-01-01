import { MODULE_ID, LANG, HOOKS, FLAGS } from "../constants.js";
import { Compat } from "../compat.js";
import { CPR } from "../cpr.js";
import { Cards } from "../combat/cards.js";
import { Conditions } from "../conditions/engine.js";
import { Registry } from "../conditions/registry.js";
import { Cover } from "../cover/cover.js";
import { Vehicles } from "../vehicle-source.js";
import { L, esc } from "../util.js";
import { Uses, roundMark } from "./uses.js";
import { critPlan, proxiPlan, shieldRelief, isExplosive, wornUpgrades, wearing, hasChrome, COUNTERSHELL_REFUND } from "./gear-data.js";
import { thermaRule, halved, sayHit, isFire } from "./chrome-armor.js";

/**
 * What chrome and armor upgrades do for whoever wears them when something is done to them (2070
 * Item Compendium): Critical Injuries that don't land, hits from close by that land softer, a
 * shield or a layer of armor that loses less, a blast that can't maim, fire that won't catch.
 *
 * Damage is Cyberpunk RED's to apply (its card's Apply button, CPRActor#_applyDamage), so the
 * rules that change a hit ride that call: it and _ablateArmor are wrapped once, the same way Neon
 * Arsenal wraps the roll. Which card the Apply button was pressed on says who the attacker was
 * (how far away, whether the shot was charged); a hit applied with no card behind it has no
 * attacker, and the rules that need one leave it alone. That goes for what the card knows of the
 * attack too: whether it was ranged, whether the round was acid or fire. Damage typed in by hand, or
 * applied from a card this module didn't tag, is neither ranged nor fire to these rules.
 */
export const SCAR = "scarCoalescer";
/** Daily and per-fight uses, as scripts/neonfx/uses.js keeps them. */
export const USE = {
  titanium: { key: "titaniumBones", rule: { per: "day" } },
  crumple: { key: "crumpleShell", rule: { per: "fight" } },
  scar: { key: SCAR, rule: { per: "day" } }
};
const QUIET = { [MODULE_ID]: { quiet: true } };
const SOURCE_MS = 10 * 60 * 1000;
const HP_BEFORE = `${MODULE_ID}HpBefore`;

/** A Wound State as a rank, pure: 0 unhurt, 1 Lightly, 2 Seriously, 3 Mortally Wounded. */
export function woundRank(hp, { max = 0, serious = null } = {}) {
  const m = Number(max) || 0;
  const v = Number(hp);
  if (!m || !Number.isFinite(v)) return 0;
  const half = Number(serious) || Math.ceil(m / 2);
  if (v < 1) return 3;
  if (v < half) return 2;
  return v < m ? 1 : 0;
}

/** Did a loss of HP drop someone to Seriously or Mortally Wounded (from a better state)? */
export const woundDrop = (before, after, bounds) => woundRank(after, bounds) >= 2 && woundRank(after, bounds) > woundRank(before, bounds);

/** Does fire catch on someone in Dragon Skin? Only when the damage beat their SP by 4 or more. */
export const dragonSkinHolds = (damage, sp) => Number(damage) < (Number(sp) || 0) + 4;

export const FIRE = ["onFireMild", "onFireStrong", "onFireDeadly"];

export const Defence = {
  /** The damage card an Apply button was last pressed on (this client), or what an area said of itself. */
  source: null,
  /** actor -> what the damage being applied to them is (so the armor's own rules know). */
  _ctx: new Map(),

  get on() {
    return true;
  },

  init() {
    Hooks.on(Compat.chatRenderHook, (message, html) => this.watch(message, html));
    Hooks.on("preUpdateActor", (actor, changes, options) => {
      const hp = foundry.utils.getProperty(changes ?? {}, "system.derivedStats.hp.value");
      if (hp !== undefined && options && options[HP_BEFORE] === undefined) options[HP_BEFORE] = Number(actor.system?.derivedStats?.hp?.value);
    });
    // A Scar Coalescer closes as its bearer drops a Wound State.
    Hooks.on("updateActor", (actor, changes, options) => {
      const before = options?.[HP_BEFORE];
      if (!Compat.isActiveGM || !Number.isFinite(before)) return;
      this.wounded(actor, before).catch((err) => console.error(`${MODULE_ID} | Scar Coalescer`, err));
    });
  },

  ready() {
    this.patch();
  },

  /** Wrap Cyberpunk RED's damage application and armor ablation (once). */
  patch() {
    const proto = CONFIG.Actor?.documentClass?.prototype;
    if (!proto || typeof proto._applyDamage !== "function" || proto[`${MODULE_ID}Defence`]) return false;
    proto[`${MODULE_ID}Defence`] = true;
    const self = this;
    const apply = proto._applyDamage;
    proto._applyDamage = function (...args) {
      // Damage is applied by whoever owns the target (the GM, for an NPC). The card's button is there for
      // everyone, so a player pressing it on someone else's character is told so, not handed a permission error.
      if (!this.isOwner) {
        ui.notifications.warn(L(`${LANG}.Guard.NotOwner`, { name: this.name }));
        return undefined;
      }
      return self.applyDamage(this, apply, args);
    };
    if (typeof proto._ablateArmor === "function") {
      const ablate = proto._ablateArmor;
      proto._ablateArmor = function (...args) {
        return self.ablateArmor(this, ablate, args);
      };
    }
    return true;
  },

  /* ---------------------------------------- */
  /*  Who did it                              */
  /* ---------------------------------------- */

  /** A damage card's Apply buttons say which card the damage about to be applied came from. */
  watch(message, html) {
    const root = Compat.element(html);
    if (!root?.addEventListener || !message?.flags?.[MODULE_ID]?.arsenal) return;
    root.addEventListener("click", (event) => {
      if (event.target?.closest?.('[data-action="applyDamage"]')) this.source = { messageId: message.id, at: Date.now() };
    }, true);
  },

  /** An area says who threw it before it applies its damage (and takes it back after). */
  setSource(source) {
    this.source = source ? { ...source, at: Date.now() } : null;
  },

  /**
   * What's known of the attack behind the damage being applied to someone, or null:
   * { distance, charged, explosive, ranged (null when the source doesn't say), acid, fire }.
   */
  sourceFor(actor) {
    const s = this.source;
    if (!s || Date.now() - s.at > SOURCE_MS) return null;
    const a = s.messageId ? game.messages?.get?.(s.messageId)?.flags?.[MODULE_ID]?.arsenal : s;
    if (!a) return null;
    const from = a.tokenId ? globalThis.canvas?.tokens?.get?.(a.tokenId) ?? null : null;
    const to = actor?.token?.object ?? actor?.getActiveTokens?.()?.[0] ?? null;
    let distance = null;
    if (from && to && from.center && to.center) {
      try {
        distance = Compat.measure(from.center, to.center);
      } catch {
        distance = null;
      }
    }
    const ranged = typeof a.ranged === "boolean" ? a.ranged : a.melee === true ? false : null;
    return { distance, charged: !!a.charged, explosive: !!a.explosive, ranged, acid: String(a.ammoType ?? "").toLowerCase() === "acid", fire: isFire(a) };
  },

  /* ---------------------------------------- */
  /*  Damage on its way in                    */
  /* ---------------------------------------- */

  /**
   * CPRActor#_applyDamage, with what the target's gear changes before armor:
   *   Blast Resistance Kit   an Explosive gives no Critical Injury: its Bonus Damage is left out
   *   ProxiShield            the first hit each Round from within 6 m is 1 less (a Peripheral
   *                          Inverse: every one, 2 less; an Ablative Grid: 1 less SP ablated)
   *   Nanoweave, Padded      nothing halves the armor's SP but a charged Tech shot
   *   Anti-Blast Layer       an Explosive that destroys the shield carries on at half
   *   ThermaSkin             on chrome armor of SP11 or lower: fire damage (Incendiary ammo, a flamethrower) is halved
   *   RangeGuard             a ranged hit that isn't acid ablates its chrome armor 1 less (Neon Hub does it, told here)
   */
  async applyDamage(actor, original, args) {
    let [damage, bonusDamage, location, ablation, ammoVariety, ignoreArmorPercent, ignoreBelowSP, damageLethal, formData] = args;
    if (!this.on || !CPR.isMeat(actor) || location === "brain") return original.apply(actor, args);
    const items = [...(actor.items ?? [])];
    const worn = wornUpgrades(items);
    const src = this.sourceFor(actor);
    const explosive = isExplosive(ammoVariety);
    const notes = [];
    try {
      if (explosive && Number(bonusDamage) > 0 && worn.some((u) => /^blast resistance kit\b/i.test(u.name) && u.host.body)) {
        bonusDamage = 0;
        notes.push(L(`${LANG}.Guard.BlastKit`));
      }
      const mark = roundMark();
      const rec = actor.flags?.[MODULE_ID]?.proxi;
      const used = rec?.mark === mark ? Number(rec.n) || 0 : 0;
      const proxi = Number(damage) > 0 ? proxiPlan(items, { distance: src?.distance ?? null, used }) : { off: 0 };
      if (proxi.off) {
        damage = Math.max(0, Number(damage) - proxi.off);
        ablation = Math.max(0, (Number(ablation) || 0) - proxi.ablateOff);
        if (actor.isOwner) await actor.update({ [`flags.${MODULE_ID}.proxi`]: { mark, n: used + 1 } }, QUIET);
        notes.push(L(`${LANG}.Guard.Proxi`, { off: proxi.off }) + (proxi.ablateOff ? ` ${L(`${LANG}.Guard.ProxiGrid`)}` : ""));
      }
      if (location === "body" && Number(ignoreArmorPercent) > 0 && !src?.charged && worn.some((u) => /^nanoweave rebuild\b/i.test(u.name) && u.variant === "padded" && u.host.body)) {
        ignoreArmorPercent = 0;
        notes.push(L(`${LANG}.Guard.Padded`));
      }
      if (src?.fire && Number(damage) > 0 && thermaRule(actor) === "halve") {
        const to = halved(damage);
        notes.push(L(`${LANG}.Guard.ThermaHalved`, { from: damage, to }));
        damage = to;
      }
      this._ctx.set(actor, { explosive });
      // An Explosive about to destroy a shield with an Anti-Blast Layer: the shield goes, and half carries on.
      if (explosive && formData?.useShield) {
        const shield = items.filter((i) => i.type === "armor" && i.system?.isShield && i.system?.equipped === "equipped" && Number(i.system?.shieldHitPoints?.value) > 0)
          .sort((a, b) => Number(b.system.shieldHitPoints.value) - Number(a.system.shieldHitPoints.value))[0];
        if (shield && worn.some((u) => u.host.id === shield.id && /^anti-blast layer\b/i.test(u.name))) {
          const hp = Number(shield.system.shieldHitPoints.value);
          const loss = Math.min((Number(damage) || 0) + (Number(bonusDamage) || 0), hp);
          const relief = actor.flags?.[MODULE_ID]?.shieldHit === mark ? 0 : shieldRelief(worn.filter((u) => u.host.id === shield.id).map((u) => u.name), { explosive });
          if (hp - Math.max(0, loss - relief) <= 0 && typeof actor._ablateArmor === "function") {
            await actor._ablateArmor("shield", loss);
            const half = Math.ceil((Number(damage) || 0) / 2);
            notes.push(L(`${LANG}.Guard.AntiBlast`, { shield: esc(shield.name), from: damage, to: half }));
            damage = half;
            formData = { ...formData, useShield: false };
          }
        }
      }
      // What the armor's own ablation rule needs to know of the hit (a RangeGuard on chrome armor).
      const done = sayHit(actor, { ranged: src?.ranged === true, acid: !!src?.acid });
      try {
        return await original.call(actor, damage, bonusDamage, location, ablation, ammoVariety, ignoreArmorPercent, ignoreBelowSP, damageLethal, formData);
      } finally {
        if (done()) notes.push(L(`${LANG}.Guard.RangeGuard`));
      }
    } finally {
      this._ctx.delete(actor);
      if (notes.length) this.say(actor, notes);
    }
  },

  /**
   * CPRActor#_ablateArmor, with what's fitted to the armor:
   *   Armored Hide, Tower Style   the first HP a shield loses each Round: 1 less, 2 less (4 from an Explosive)
   *   Nanoweave, Multilayered     the first ablation of body armor each Round is 1 less
   *   Reactive Armor Panels       gone, and their SP with them, once the armor is ablated
   */
  async ablateArmor(actor, original, args) {
    let [location, ablation] = args;
    if (!this.on || !(Number(ablation) > 0) || !CPR.isMeat(actor)) return original.apply(actor, args);
    const worn = wornUpgrades([...(actor.items ?? [])]);
    const mark = roundMark();
    const notes = [];
    if (location === "shield") {
      const names = worn.filter((u) => u.host.shield && Number(u.host.item.system?.shieldHitPoints?.value) > 0).map((u) => u.name);
      const off = shieldRelief(names, { explosive: !!this._ctx.get(actor)?.explosive });
      if (off && actor.flags?.[MODULE_ID]?.shieldHit !== mark) {
        if (actor.isOwner) await actor.update({ [`flags.${MODULE_ID}.shieldHit`]: mark }, QUIET);
        const less = Math.max(0, Number(ablation) - off);
        notes.push(L(`${LANG}.Guard.Shield`, { from: ablation, to: less }));
        ablation = less;
      }
    } else if (location === "body" && worn.some((u) => /^nanoweave rebuild\b/i.test(u.name) && u.variant === "multilayered" && u.host.body) && actor.flags?.[MODULE_ID]?.layerHit !== mark) {
      if (actor.isOwner) await actor.update({ [`flags.${MODULE_ID}.layerHit`]: mark }, QUIET);
      ablation = Math.max(0, Number(ablation) - 1);
      notes.push(L(`${LANG}.Guard.Multilayered`));
    }
    const out = await original.call(actor, location, ablation);
    if (location === "body" && Number(ablation) > 0) {
      for (const u of worn.filter((x) => /^reactive armor panels\b/i.test(x.name) && x.host.body)) {
        const had = Number(u.item.system?.modifiers?.bodySp?.value) || 0;
        if (!had || u.item.flags?.[MODULE_ID]?.spent) continue;
        await u.item.update({ "system.modifiers.bodySp.value": 0, [`flags.${MODULE_ID}.spent`]: { bodySp: had } });
        notes.push(L(`${LANG}.Guard.Panels`, { armor: esc(u.host.name) }));
      }
    }
    if (notes.length) this.say(actor, notes);
    return out;
  },

  /** GM: fresh Reactive Armor Panels on a character's armor (their SP is back). */
  async restorePanels(actor) {
    let n = 0;
    for (const i of [...(actor?.items ?? [])]) {
      const spent = i.flags?.[MODULE_ID]?.spent;
      if (i.type !== "itemUpgrade" || !spent) continue;
      await i.update({ "system.modifiers.bodySp.value": Number(spent.bodySp) || 1, [`flags.${MODULE_ID}.-=spent`]: null });
      n++;
    }
    return n;
  },

  say(actor, lines) {
    return Cards.note(actor, lines.map((l) => `<p>${l}</p>`).join(""), { title: L(`${LANG}.Guard.Kicker`, { name: esc(actor.name) }) }).catch(() => null);
  },

  /* ---------------------------------------- */
  /*  Critical Injuries                       */
  /* ---------------------------------------- */

  /**
   * A Critical Injury item has just landed on someone (the active GM; before it's shown on the
   * token). True when chrome kept it off: the item is gone again, and nothing more is to be done.
   * Otherwise a card offers what their chrome can still do about it.
   */
  async onCritical(item, actor) {
    if (!this.on || !actor || !item || !CPR.isMeat(actor)) return false;
    const plan = critPlan([...(actor.items ?? [])], item.name);
    const injury = esc(item.name);
    if (plan.immune) {
      await actor.deleteEmbeddedDocuments("Item", [item.id], { [MODULE_ID]: { fromCondition: true } });
      const back = plan.immune.refund ? await CPR.healHP(actor, plan.immune.refund) : 0;
      await Cards.note(actor, `<p>${L(`${LANG}.Guard.Immune`, { name: esc(actor.name), injury, chrome: esc(plan.immune.by) })}${back ? ` ${L(`${LANG}.Guard.Refund`, { n: back })}` : ""}</p>`, { title: L(`${LANG}.Guard.CritTitle`, { injury }) });
      return true;
    }
    const lines = [];
    const buttons = [];
    if (plan.refund) {
      const back = await CPR.healHP(actor, plan.refund);
      lines.push(L(`${LANG}.Guard.Countershell`, { n: back, of: COUNTERSHELL_REFUND }));
    }
    if (plan.ask) {
      lines.push(L(`${LANG}.Guard.LimbAsk`, { chrome: esc(plan.ask.by) }));
      buttons.push({ action: "guard-limb", label: L(`${LANG}.Guard.LimbButton`), icon: "fa-solid fa-shield-halved", owner: true, data: { item: item.id, chrome: plan.ask.by } });
    }
    if (plan.shrug && Uses.plan(actor, USE.titanium.key, USE.titanium.rule).ready) {
      lines.push(L(`${LANG}.Guard.TitaniumAsk`));
      buttons.push({ action: "guard-shrug", label: L(`${LANG}.Guard.TitaniumButton`), icon: "fa-solid fa-bone", owner: true, data: { item: item.id } });
    }
    if (plan.crumple && Uses.plan(actor, USE.crumple.key, USE.crumple.rule).ready) {
      lines.push(L(`${LANG}.Guard.CrumpleAsk`));
      buttons.push({ action: "guard-crumple", label: L(`${LANG}.Guard.CrumpleButton`), icon: "fa-solid fa-helmet-safety", owner: true });
    }
    if (lines.length) {
      await Cards.post({ actor, kicker: L(`${LANG}.Guard.Kicker`, { name: esc(actor.name) }), title: L(`${LANG}.Guard.CritTitle`, { injury }), tone: "cyan", body: `<ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`, buttons, whisper: Cards.owners(actor) });
    }
    return false;
  },

  /** A Crumple Shell takes a head Critical Injury's Bonus Damage (once a fight): the HP come back. */
  async crumple(actor) {
    if (!actor?.isOwner) return null;
    if (!(await Uses.spend(actor, USE.crumple.key, USE.crumple.rule))) {
      ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: L(`${LANG}.Gear.Hud.CrumpleShell`) }));
      return null;
    }
    const back = await CPR.healHP(actor, 5);
    await Cards.note(actor, `<p>${L(`${LANG}.Guard.CrumpleDone`, { name: esc(actor.name), n: back })}</p>`);
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return back;
  },

  /** A card's button. */
  async click(message, btn, event, actor) {
    const d = btn.dataset;
    if (!actor?.isOwner) return ui.notifications?.warn(L(`${LANG}.Error.NotOwner`));
    const item = d.item ? actor.items.get(d.item) : null;
    switch (d.ncmAction) {
      case "guard-limb": {
        btn.disabled = true;
        if (item) await actor.deleteEmbeddedDocuments("Item", [item.id]);
        return Cards.note(actor, `<p>${L(`${LANG}.Guard.LimbDone`, { name: esc(actor.name), injury: esc(item?.name ?? ""), chrome: esc(d.chrome ?? "") })}</p>`);
      }
      case "guard-shrug": {
        if (!item) return null;
        if (!(await Uses.spend(actor, USE.titanium.key, USE.titanium.rule))) return ui.notifications?.warn(L(`${LANG}.Gear.Spent`, { name: "Titanium Bones" }));
        btn.disabled = true;
        const name = item.name;
        await actor.deleteEmbeddedDocuments("Item", [item.id]);
        return Cards.note(actor, `<p>${L(`${LANG}.Guard.TitaniumDone`, { name: esc(actor.name), injury: esc(name) })}</p>`);
      }
      case "guard-crumple":
        btn.disabled = true;
        return this.crumple(actor);
      default:
        return null;
    }
  },

  /* ---------------------------------------- */
  /*  Scar Coalescer                          */
  /* ---------------------------------------- */

  /** HP went down (the active GM): dropped to Seriously or Mortally Wounded with a Scar Coalescer, once a day. */
  async wounded(actor, before) {
    if (!CPR.isMeat(actor) || Registry.get(SCAR)?.disabled) return false;
    const hp = actor.system?.derivedStats?.hp ?? {};
    if (!woundDrop(before, Number(hp.value), { max: hp.max, serious: actor.system?.derivedStats?.seriouslyWounded })) return false;
    if (!hasChrome([...(actor.items ?? [])], /^scar coalescer\b/i) || Conditions.has(SCAR, actor)) return false;
    if (!(await Uses.spend(actor, USE.scar.key, USE.scar.rule))) return false;
    const combat = game.combat?.started ? game.combat : null;
    // Until the end of their next Turn: the one under way, if it's theirs, isn't the next.
    const mine = !!combat && combat.combatant?.actor === actor;
    await Conditions.add(SCAR, actor, { managed: "gear", ...(combat ? {} : { duration: 6 }), flags: { [MODULE_ID]: { skipTurn: mine } } });
    await Cards.note(actor, `<p>${L(`${LANG}.Guard.Scar`, { name: esc(actor.name) })}</p>`);
    return true;
  },

  /* ---------------------------------------- */
  /*  Aboard a vehicle                        */
  /* ---------------------------------------- */

  /** The ride a token's character sits in: { vehicle, names: its mounted upgrades, sealed: no window broken }, or null. */
  rideOf(tok, scene = tok?.parent ?? globalThis.canvas?.scene) {
    const doc = tok?.document ?? tok;
    const { ride } = Cover.riding(doc, scene) ?? {};
    const vehicle = ride ? scene?.tokens?.get?.(ride)?.actor ?? null : null;
    if (!Vehicles.isVehicle(vehicle)) return null;
    const names = Vehicles.upgrades(vehicle).map((i) => i.name);
    const sealed = !Vehicles.seats(vehicle).some((p) => p.glass.max > 0 && p.glass.hp <= 0);
    return { vehicle, names, sealed };
  },

  /** Inside a vehicle with Climate Control: the weather outside doesn't reach them. */
  climateControlled(tok) {
    return !!this.rideOf(tok)?.names.some((n) => /^climate control\b/i.test(n));
  },

  /** Inside a vehicle with a Sealed Environment and every window whole: gas outside stays outside. */
  sealedIn(tok, scene) {
    const ride = this.rideOf(tok, scene);
    return !!ride && ride.sealed && ride.names.some((n) => /^sealed environment\b/i.test(n));
  },

  /** Can't be pushed or thrown back (Mag Boots on worn armor). */
  rooted(actor) {
    return wearing([...(actor?.items ?? [])], /^mag boots\b/i);
  },

  /**
   * What keeps fire from catching on someone hit for this much: "thermaSkin" (a ThermaSkin on chrome
   * armor of SP12 or more: never), "dragonSkin" (Dragon Skin, unless the damage beat their SP by 4 or
   * more; damage not known: it catches), or null.
   */
  fireStop(actor, damage) {
    if (thermaRule(actor) === "immune") return "thermaSkin";
    if (damage === null || damage === undefined || !Number.isFinite(Number(damage))) return null;
    if (!wearing([...(actor?.items ?? [])], /^dragon skin\b/i)) return null;
    return dragonSkinHolds(damage, CPR.armor(actor).body) ? "dragonSkin" : null;
  },

  /** May fire catch on someone hit for this much? */
  fireCatches(actor, damage) {
    return !this.fireStop(actor, damage);
  }
};

// The end of a Turn takes what lasts "until the end of your next Turn" (scripts/combat/turns.js runs the conditions' own `endsTurn`).
export const TURN_HOOKS = HOOKS;
export const MANAGED_FLAG = FLAGS.managed;
