/**
 * Cyberpunk RED - CORE 0.93.3's rolls (and 0.93.2's, with `asOf`), as far as this module touches them (src/modules/rolls/cpr-rolls.js
 * and cpr-die-extended.js): rolls that are Foundry rolls, made by create(), whose formula setter does
 * nothing; a fumble's second die as a negative criticalRoll; damage whose Critical Injury is the dice's own.
 */
import { Die } from "./foundry.mjs";

const compare = { ">=": (a, b) => a >= b, ">": (a, b) => a > b, "<=": (a, b) => a <= b, "<": (a, b) => a < b, "=": (a, b) => a === b };

/** Which release's rolls these are: 0.93.2 left an Autofire roll's formula at the weapon's own damage. */
export const system = { version: "0.93.3" };

/** Run something under another release's rolls. */
export async function asOf(version, fn) {
  const was = system.version;
  system.version = version;
  try {
    return await fn();
  } finally {
    system.version = was;
  }
}

export class CPRDie extends Die {
  red() {
    for (const r of [...this.results].filter((x) => x.active && !x.cprProcessed)) {
      r.cprProcessed = true;
      if (r.result !== this.faces && r.result !== 1) continue;
      const extra = this.roll();
      extra.cprBonus = extra.cprProcessed = true;
      if (r.result === 1) Object.assign(extra, { cprFailure: true, count: -extra.result });
      else extra.cprSuccess = true;
    }
  }
  dmg(modifier) {
    const [, n1, op, n2] = /dmg([0-9]+)?([<>=]+)?([0-9]+)?/i.exec(modifier);
    const alone = n1 && n1 !== "0" && !op && !n2;
    const count = alone ? 2 : n1 === undefined ? 2 : Number(n1);
    const threshold = alone ? Number(n1) : n2 === undefined ? this.faces : Number(n2);
    const hits = this.results.filter((r) => r.active && compare[op ?? ">="](r.result, threshold));
    this.options.cprDamage = true;
    this.options.cprDamageCrit = { count, op: op ?? ">=", threshold };
    this.options.cprDamageIsCrit = count > 0 && hits.length >= count;
    if (this.options.cprDamageIsCrit) for (const r of hits) r.cprDamageCrit = true;
  }
}

export class CPRRoll extends globalThis.Roll {
  static Die = CPRDie;
  constructor(formula = "1d10", data = {}, options = {}) {
    super(formula, data, options);
    Object.assign(this, { rollTitle: this.constructor.name, die: /d\d+/i.exec(formula)?.[0] ?? "d10", mods: [], additionalMods: [], faces: [], initialRoll: 0, criticalRoll: 0, resultTotal: 0, luck: 0, calculateCritical: true, rollCardExtraArgs: {}, rollCard: "modules/cpr-neon-combat-manager/templates/chat-card.hbs" });
    if (options.cprState) Object.assign(this, options.cprState);
  }
  get formula() {
    return super.formula;
  }
  set formula(_value) {
    // As in Cyberpunk RED: writing it does nothing.
  }
  static appendDieModifier(formula, modifier) {
    return modifier ? String(formula).replace(/(\d*d\d+)([^\s(){}[\]+\-*/]*)/i, (m) => `${m}${modifier}`) : String(formula);
  }
  addMod(list) {
    for (const m of list) if (m && m.value !== 0 && !this.mods.some((x) => m.id && x.id === m.id)) this.mods.push(m);
  }
  removeMod(id) {
    const i = this.mods.findIndex((m) => m.id === id);
    if (i !== -1) this.mods.splice(i, 1);
  }
  totalMods() {
    return this.mods.reduce((n, m) => n + m.value, 0) + this.additionalMods.reduce((n, v) => n + (v ? Number.parseInt(v, 10) : 0), 0);
  }
  async roll() {
    if (!this._evaluated) await this.evaluate();
    this._readDiceResults();
    this._computeResult();
    return this;
  }
  _readDiceResults() {
    const results = this.dice[0]?.results ?? [];
    const sum = (list) => list.reduce((n, r) => n + (r.count ?? r.result), 0);
    const base = results.filter((r) => r.active && !r.cprBonus);
    this.faces = base.map((r) => r.result);
    this.initialRoll = sum(base);
    this.criticalRoll = sum(results.filter((r) => r.cprBonus));
  }
  _diceTotal() {
    return this._evaluated ? this.total : 0;
  }
  _computeBase() {
    return this._diceTotal() + this.totalMods() + this.luck;
  }
  _computeResult() {
    this.resultTotal = this._computeBase();
  }
  wasCritSuccess() {
    return this.dice.some((t) => t.results.some((r) => r.cprSuccess));
  }
  wasCritFail() {
    return this.dice.some((t) => t.results.some((r) => r.cprFailure));
  }
  wasCritical() {
    return this.wasCritFail() || this.wasCritSuccess();
  }
}

/** A d10 Check: STAT + 1d10. */
export class CPRStatRoll extends CPRRoll {
  static create(rollTitle, statValue) {
    return new this("1d10red", {}, { cprState: { rollTitle, statValue, die: "d10" } });
  }
  _computeBase() {
    return this._diceTotal() + this.totalMods() + (this.statValue ?? 0) + this.luck;
  }
}
export class CPRSkillRoll extends CPRStatRoll {}
export class CPRAttackRoll extends CPRSkillRoll {}
export class CPRAimedAttackRoll extends CPRAttackRoll {}
export class CPRAutofireRoll extends CPRAttackRoll {}
export class CPRSuppressiveFireRoll extends CPRAttackRoll {}

export class CPRDamageRoll extends CPRRoll {
  static dmgModifier(config, faces) {
    const count = config?.count ?? 2;
    if (count === 0) return "dmg0";
    const threshold = config?.threshold > 0 ? config.threshold : faces;
    return count === 2 && threshold === faces ? "dmg" : `dmg${count}>=${threshold}`;
  }
  static create(rollTitle, formula, weaponType, config = {}) {
    const die = /d\d+/i.exec(formula)?.[0] ?? "d6";
    const next = this.appendDieModifier(formula, this.dmgModifier(config, Number(die.slice(1))));
    return new CPRDamageRoll(next, {}, { cprState: { die, mods: [], rollTitle, weaponType, calculateCritical: false, bonusDamage: config.bonus ?? 5, isAimed: false, location: "body", isAutofire: false, autofireMultiplier: 0, autofireMultiplierMax: 0 } });
  }
  _computeBase() {
    this.autofireMultiplier = Math.min(this.autofireMultiplier, this.autofireMultiplierMax);
    return (this.isAutofire ? this.initialRoll * this.autofireMultiplier : this._diceTotal()) + this.totalMods();
  }
  wasCritFail() {
    return false;
  }
  wasCritSuccess() {
    return this.dice[0]?.options.cprDamageIsCrit === true;
  }
  setAutofire() {
    this.isAutofire = true;
    if (system.version !== "0.93.2") this._formula = "2d6dmg";
    this.terms = this.constructor.parse("2d6dmg", this.data);
    this.die = "d6";
  }
  setNetCombat(title) {
    this.rollTitle = title;
  }
}

/** A weapon's damage roll as its item makes it, before the dice; `extra` is set on it (isAutofire, location...). */
export function damageRoll(formula = "3d6", extra = {}) {
  const roll = CPRDamageRoll.create("Damage", formula, "weapon");
  if (extra.isAutofire) roll.setAutofire();
  roll.rollCardExtraArgs = { ablationValue: 1 };
  return Object.assign(roll, extra);
}

/** An attack roll before the dice, with these modifiers; its total is set as if it had been rolled. */
export function attackRoll(mods = [], { Type = CPRAttackRoll, total = 14 } = {}) {
  const roll = Type.create("Attack", 8);
  roll.mods = [...mods];
  roll.resultTotal = total;
  return roll;
}

/** The dice a made damage roll came to, set by hand: what a card's reader sees. */
export async function showing(roll, faces) {
  const { dice } = await import("./foundry.mjs");
  dice.unshift(...faces);
  return roll.roll();
}
