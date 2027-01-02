import { MODULE_ID, SYSTEM_ID, LANG } from "./constants.js";
import { Compat } from "./compat.js";
import { slug, esc, countsAs } from "./util.js";
import { unnamed } from "./chase/occupants-data.js";
import { Bridge } from "./roller/bridge.js";
import { thresholdOf, setCrit, replaceLowest } from "./roller/formula.js";

const { getProperty } = foundry.utils;

/**
 * The Cyberpunk RED - CORE behaviour this module relies on, verified against the v0.93.2 source.
 * Each check guards its call so a system update that renames something degrades instead of
 * throwing.
 */
export const CPR = {
  /**
   * Who may not know a character by name (scripts/chase/occupants.js sets it: someone aboard a
   * vehicle, concealed): (actor) => null | { alias, hide: user ids, show: user ids }.
   */
  masker: null,

  /** The GM and an actor's players, by id. */
  _privy(actor) {
    return game.users.filter((u) => u.isGM || actor?.testUserPermission?.(u, "OWNER")).map((u) => u.id);
  },

  /**
   * Post a character's roll. Someone whose name isn't everyone's to know (the masker's word) gets
   * two cards for one roll: the real one, whispered to those who know them, and the same dice and
   * total under their vehicle and seat, whispered to the rest. Foundry lets the one who posts a
   * whisper read it, so when this user is one of "the rest" the real card is the GM's to post;
   * with no GM on, only the second card is posted, to everyone.
   * @param {object} data - the message: content, speaker, flags
   * @param {object} [o] - secret: the GM's and the actor's players' alone (no second card: they all know them);
   *   gmOnly: the GMs' alone, blind; whisper: these users' alone (ids)
   */
  async say(actor, data, { secret = false, gmOnly = false, whisper = null } = {}) {
    // A whisper with dice in it shows everyone else that something was rolled: a kept roll carries its card only.
    const { rolls, ...quiet } = data;
    if (gmOnly) return ChatMessage.create({ ...quiet, whisper: game.users.filter((u) => u.isGM).map((u) => u.id), blind: true });
    if (secret) return ChatMessage.create({ ...quiet, whisper: this._privy(actor) });
    if (whisper?.length) return ChatMessage.create({ ...quiet, whisper: [...whisper] });
    let mask = null;
    try {
      mask = this.masker?.(actor) ?? null;
    } catch (err) {
      console.warn(`${MODULE_ID} | who may know them`, err);
    }
    if (!mask?.hide?.length) return ChatMessage.create(data);
    const flags = { ...(data.flags ?? {}), [MODULE_ID]: { ...(data.flags?.[MODULE_ID] ?? {}) } };
    const twin = { ...quiet, content: unnamed(data.content, actor?.name, mask.alias), speaker: { alias: mask.alias }, flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], maskedRoll: "alias" } } };
    const real = { ...quiet, whisper: [...mask.show], flags: { ...flags, [MODULE_ID]: { ...flags[MODULE_ID], maskedRoll: "real" } } };
    let posted = null;
    if (!mask.hide.includes(game.user?.id)) posted = await ChatMessage.create(real);
    else {
      try {
        const { Socket } = await import("./socket.js");
        posted = await Socket.request("maskedRoll", real);
      } catch (err) {
        console.warn(`${MODULE_ID} | no GM to post the roll for those who know them`, err);
      }
    }
    // (with no real card posted, the one under the vehicle and seat is everyone's)
    await ChatMessage.create(posted ? { ...twin, whisper: [...mask.hide] } : twin);
    return posted;
  },

  /** Actor types that take part in combat as meat (Black ICE and Demons have no body). */
  /** A person: a character or a mook, but not a Neon Cover piece (a mook that's a table or a wall) or a security device's token. */
  isMeat(actor) {
    return (actor?.type === "character" || actor?.type === "mook") && !actor.flags?.[MODULE_ID]?.cover && !actor.flags?.[MODULE_ID]?.securityDevice;
  },

  /**
   * Is this character in a Full Body Conversion? Neon Hub's Full Borg module says so first: a
   * character moved into a body (Go Metal) carries it as a flag, a body from its compendium is
   * one, and every piece a body put in is marked. Without that module, by the chrome's name
   * ("FBC ...", "Full Body Conversion").
   */
  isBorg(actor) {
    const FULL_BORG = "cpr-neon-full-borg";
    const f = actor?.flags?.[FULL_BORG];
    if (f?.fbc?.body || f?.fbcBody) return true;
    return [...(actor?.items ?? [])].some((i) => !!i.flags?.[FULL_BORG]?.body
      || (i.type === "cyberware" && !!i.system?.isInstalled && /\bfbc\b|full[- ]body (?:conversion|cyborg|replacement)/i.test(i.name ?? "")));
  },

  hp(actor) {
    const hp = getProperty(actor, "system.derivedStats.hp") ?? {};
    return { value: Number(hp.value) || 0, max: Number(hp.max) || 0 };
  },

  /** CPR's Wound State: notWounded | lightlyWounded | seriouslyWounded | mortallyWounded. */
  woundState(actor) {
    const set = getProperty(actor, "system.derivedStats.currentWoundState");
    if (set && set !== "invalidState") return set;
    const { value, max } = this.hp(actor);
    const serious = Number(getProperty(actor, "system.derivedStats.seriouslyWounded")) || Math.ceil(max / 2);
    if (!max) return "notWounded";
    if (value < 1) return "mortallyWounded";
    if (value < serious) return "seriouslyWounded";
    if (value < max) return "lightlyWounded";
    return "notWounded";
  },

  deathSave(actor) {
    const ds = getProperty(actor, "system.derivedStats.deathSave") ?? {};
    return { value: Number(ds.value) || 0, penalty: Number(ds.penalty) || 0, base: Number(ds.basePenalty) || 0 };
  },

  stat(actor, name) {
    return Number(getProperty(actor, `system.stats.${name}.value`)) || 0;
  },

  /**
   * Worn armor SP: { head, body } (current values, after ablation), with what the armor's
   * upgrades add (Carbon Plated's +1...). The system counts an upgrade's SP when it soaks damage
   * (CPRActorUtils.calculateArmorSP) but not in the value it tracks on the actor, so it's worked
   * out here the same way: the armor's SP, plus or overridden by its upgrades, less its ablation.
   * @param {object} [o] - chrome: false for what's worn alone, chrome armor left out
   */
  armor(actor, { chrome = true } = {}) {
    const read = (loc, key) => {
      const cur = getProperty(actor, `system.externalData.${key}`) ?? {};
      const tracked = Number(cur.value) || 0;
      const item = cur.id ? actor?.items?.get?.(cur.id) : null;
      let up = null;
      try {
        up = typeof item?.getTotalUpgradeValues === "function" ? item.getTotalUpgradeValues(`${loc}Sp`) : null;
      } catch {
        up = null;
      }
      const place = item?.system?.[`${loc}Location`];
      if (!up || !Number(up.value) || !place) return tracked;
      const sp = up.type === "override" ? Number(up.value) : (Number(place.sp) || 0) + Number(up.value);
      const ablation = Number(place.ablation) || 0;
      return ablation < 0 ? Math.min(sp - ablation, sp) : Math.max(sp - ablation, 0);
    };
    const worn = { head: read("head", "currentArmorHead"), body: read("body", "currentArmorBody") };
    if (!chrome) return worn;
    // Skin armor (Neon Hub's chrome armor): the higher of the two counts, per location.
    let skin = null;
    try {
      skin = game.modules?.get?.("cpr-neon-hub")?.api?.items?.chromeArmor?.sp?.(actor) ?? null;
    } catch {
      skin = null;
    }
    return skin ? { head: Math.max(worn.head, Number(skin.head) || 0), body: Math.max(worn.body, Number(skin.body) || 0) } : worn;
  },

  /**
   * Worn armor SP with nothing ablated: { head, body }. The armor's own SP with what its upgrades
   * add, else what the system tracks as the location's maximum; never less than what it has now.
   */
  armorFull(actor, { chrome = true } = {}) {
    const now = this.armor(actor, { chrome });
    const read = (loc, key) => {
      const cur = getProperty(actor, `system.externalData.${key}`) ?? {};
      const item = cur.id ? actor?.items?.get?.(cur.id) : null;
      const place = item?.system?.[`${loc}Location`];
      let up = null;
      try {
        up = typeof item?.getTotalUpgradeValues === "function" ? item.getTotalUpgradeValues(`${loc}Sp`) : null;
      } catch {
        up = null;
      }
      const base = Number(place?.sp) || Number(cur.max) || 0;
      const full = place && up && Number(up.value) ? (up.type === "override" ? Number(up.value) : base + Number(up.value)) : base;
      return Math.max(full, now[loc]);
    };
    return { head: read("head", "currentArmorHead"), body: read("body", "currentArmorBody") };
  },

  /**
   * The armor penalty on a STAT ("ref", "dex" or "move"), as a positive number (0 without one).
   * With Neon Hub's armor upgrades it differs by STAT; with no STAT asked for, the worst of the three.
   */
  armorPenalty(actor, stat = null) {
    const one = (s) => {
      try {
        const hub = game.modules?.get?.("cpr-neon-hub")?.api?.items?.armorPenalty?.(actor);
        if (hub && Number.isFinite(Number(hub[s]))) return Math.abs(Number(hub[s]));
      } catch {
        /* an older Neon Hub */
      }
      try {
        if (typeof actor?.getArmorPenaltyMods === "function") return Math.abs(Number(actor.getArmorPenaltyMods(s)) || 0);
      } catch {
        /* not a character */
      }
      return 0;
    };
    return ["ref", "dex", "move"].includes(stat) ? one(stat) : Math.max(one("ref"), one("dex"), one("move"));
  },

  /** Active role names, for display. */
  roles(actor) {
    const earned = this.earnedRole(actor);
    // With Neon Hub tracking earned Roles, an old Exec or Lawman Role item on the sheet no longer counts.
    const old = this.credApi() ? /^(exec|lawman|ganger)$/i : null;
    const out = (actor?.items ?? []).filter((i) => i.type === "role" && !(old && old.test(String(i.name ?? "").trim()))).map((r) => ({ name: r.name, rank: Number(r.system?.rank) || 0 }));
    if (earned) out.push({ name: earned.role === "exec" ? "Exec" : "Ganger", rank: earned.rank });
    return out;
  },

  /** Neon Hub's Street Cred API when it tracks earned Roles (1.38.0 and later), else null. */
  credApi() {
    const hub = globalThis.game?.modules?.get?.("cpr-neon-hub");
    const api = hub?.active ? hub.api?.cred : null;
    return typeof api?.earnedRole === "function" ? api : null;
  },

  /**
   * The Ganger or Exec Role a character has earned (Neon Hub's Street Cred holds it; its Rank is the
   * Standing with the faction joined): { role: "ganger"|"exec", rank, faction } or null.
   */
  earnedRole(actor) {
    try {
      const e = this.credApi()?.earnedRole(actor);
      return e && Number(e.rank) > 0 ? { role: e.role, rank: Number(e.rank), faction: e.faction ?? null } : null;
    } catch {
      return null;
    }
  },

  /**
   * Does the actor have one of these items in use? Names match loosely (case, spaces and
   * punctuation ignored; "Low Light" matches "Cybereye Option: Low Light / Infrared / UV").
   * In use: cyberware installed, anything else equipped (worn) or installed as an upgrade. A Corpochrome
   * model goes by its base piece's name too (a Biodyne WR-098 Infiniti is Skydrivers).
   */
  hasGear(actor, names) {
    const wanted = (names ?? []).map(slug).filter(Boolean);
    if (!wanted.length) return false;
    return (actor?.items ?? []).some((item) => {
      const s = [slug(item.name), slug(countsAs(item))];
      if (!wanted.some((w) => s.some((n) => n.includes(w)))) return false;
      return this.inUse(item);
    });
  },

  inUse(item) {
    const sys = item?.system ?? {};
    try {
      if (sys.isInstalled) return true;
    } catch {
      /* getter may throw outside an actor */
    }
    if (item?.type === "cyberware") return !!sys.isInstalled;
    return sys.equipped === "equipped";
  },

  /* ---------------------------------------- */
  /*  Damage and healing                      */
  /* ---------------------------------------- */

  /**
   * Damage straight to Hit Points, as fire, drowning and Critical Injury bonus damage do
   * (armor isn't touched). Wound States follow from CPR's own data preparation.
   */
  async damageHP(actor, amount, { reason = "" } = {}) {
    const n = Math.max(0, Math.round(Number(amount) || 0));
    if (!n || !actor) return 0;
    const { value } = this.hp(actor);
    await actor.update({ "system.derivedStats.hp.value": value - n }, { [MODULE_ID]: { reason } });
    return n;
  },

  async healHP(actor, amount) {
    const n = Math.max(0, Math.round(Number(amount) || 0));
    if (!n || !actor) return 0;
    const { value, max } = this.hp(actor);
    const next = Math.min(max, value + n);
    if (next !== value) await actor.update({ "system.derivedStats.hp.value": next });
    return next - value;
  },

  /** Ablate worn armor on a location by an amount, through CPR's own method. */
  async ablate(actor, location, amount = 1) {
    if (typeof actor?._ablateArmor !== "function") return false;
    await actor._ablateArmor(location, amount);
    return true;
  },

  /** Reset the Death Save penalty to its base (Stabilization). */
  async resetDeathPenalty(actor) {
    const { base } = this.deathSave(actor);
    await actor.update({ "system.derivedStats.deathSave.penalty": base });
  },

  /**
   * Roll a Death Save through Cyberpunk RED's own roll: its dialog (unless Ctrl-clicked), its
   * modifiers, its card, and its bookkeeping (a passed save raises the penalty).
   * @returns {Promise<{passed: boolean}|null>} null when cancelled or unsupported
   */
  async rollDeathSave(actor, event = null) {
    if (typeof actor?.createRoll !== "function") return null;
    const roll = actor.createRoll("deathsave");
    if (!roll) return null;
    const ev = event ?? { type: "click", ctrlKey: false, metaKey: false };
    if (typeof roll.handleRollDialog === "function") {
      const go = await roll.handleRollDialog(ev, actor, null);
      if (!go) return null;
    }
    await roll.roll();
    let result = null;
    if (typeof actor.processDeathSave === "function") result = actor.processDeathSave(roll);
    roll.saveResult = result;
    roll.entityData = { actor: actor.id, token: actor.token?.id ?? null };
    if (roll.rollCard) await this.say(actor, { ...(await this.rollCard(roll)), speaker: ChatMessage.getSpeaker({ actor }) });
    const failed = game.i18n.localize("CPR.rolls.failed");
    const passed = result ? result !== failed : Number(roll.resultTotal) < this.stat(actor, "body") && roll.initialRoll !== 10;
    return { passed };
  },

  /**
   * Roll Initiative for combatants. Cyberpunk RED's own roll reads the combatant's token, and fails
   * on someone without one (aboard a vehicle, with only the vehicle on the scene): theirs is made
   * here, from the system's own Initiative roll where it can be, else REF + 1d10.
   * @param {Combat} combat
   * @param {string[]} ids - combatant ids
   */
  async rollInitiative(combat, ids) {
    const list = ids.map((id) => combat?.combatants?.get(id)).filter(Boolean);
    const placed = list.filter((cb) => cb.token).map((cb) => cb.id);
    if (placed.length) await combat.rollInitiative(placed);
    for (const cb of list) {
      const actor = cb.actor;
      if (cb.token || !actor || !cb.isOwner) continue;
      const current = combat.combatant?.id ?? null;
      let total;
      if (typeof cb.getInitiativeRoll === "function") {
        // The system's roll asks a combatant for its token's actor and its own: that much of one will do.
        const roll = await cb.getInitiativeRoll.call({ token: { actor }, actor }, combat.constructor._getInitiativeFormula?.(cb) ?? "1d10");
        total = Number(roll.resultTotal) || 0;
        await this.showRoll(actor, roll, { gmOnly: !!cb.hidden });
      } else {
        const die = Number((await new Roll("1d10").evaluate()).total) || 0;
        const base = this.stat(actor, "ref");
        total = base + die;
        await this.showPlain(actor, { title: game.i18n.localize(`${LANG}.Hud.Initiative`), base, faces: [die], total, secret: !!cb.hidden });
      }
      await cb.update({ initiative: total });
      // The order has changed under whoever's Turn it is: it stays theirs.
      const turn = current ? (combat.turns ?? []).findIndex((t) => t.id === current) : -1;
      if (turn >= 0 && turn !== combat.turn) await combat.update({ turn });
    }
  },

  /** Roll for everyone this user may who hasn't yet (`npc`: only those no player owns), as Foundry's Roll All and Roll NPCs do. */
  async rollMissing(combat, { npc = false } = {}) {
    const ids = [...(combat?.combatants ?? [])].filter((cb) => cb.isOwner && (cb.initiative === null || cb.initiative === undefined) && (!npc || !cb.actor?.hasPlayerOwner)).map((cb) => cb.id);
    return this.rollInitiative(combat, ids);
  },

  /** A character's skill item by name (ignoring case, spaces and slashes), or null. */
  skill(actor, skillName) {
    const want = slug(skillName);
    return actor?.items?.find((i) => i.type === "skill" && slug(i.name) === want) ?? null;
  },

  /**
   * Roll a Skill Check through Cyberpunk RED's own roll: its dialog (unless Ctrl-clicked), LUCK,
   * situational modifiers (including this module's conditions), critical dice and its roll card.
   * Without the skill it's the STAT alone. `secret`, `gmOnly` and `whisper`: who its card is for (see `say`).
   * `statValue`: what `stat` counts as on this roll, when it isn't the sheet's number.
   * @returns {Promise<{total: number}|null>} null when cancelled
   */
  async skillCheck(actor, skillName, { event = null, stat = "will", statValue = null, secret = false, gmOnly = false, whisper = null } = {}) {
    const skill = this.skill(actor, skillName);
    let roll = null;
    if (skill && typeof skill.createRoll === "function") roll = skill.createRoll("skill", actor);
    else if (typeof actor?.createRoll === "function") roll = actor.createRoll("stat", stat);
    if (!roll) return null;
    if (statValue !== null && (skill?.system?.stat ?? stat) === stat) roll.statValue = statValue;
    const ev = event ?? { type: "click", ctrlKey: false, metaKey: false };
    if (typeof roll.handleRollDialog === "function") {
      const go = await roll.handleRollDialog(ev, actor, skill);
      if (!go) return null;
    }
    if (skill && typeof skill.confirmRoll === "function") roll = await skill.confirmRoll(roll);
    // A kept roll's Chain Reaction dice are for the same people (scripts/roller/roller.js, after).
    if (gmOnly || secret || whisper?.length) (roll[MODULE_ID] ??= {}).reach = { whisper: gmOnly ? game.users.filter((u) => u.isGM).map((u) => u.id) : secret ? this._privy(actor) : whisper, gmOnly };
    await roll.roll();
    const luck = Number(roll.luck) || 0;
    if (luck > 0) {
      const have = this.stat(actor, "luck");
      await actor.update({ "system.stats.luck.value": Math.max(0, have - luck) });
    }
    await this.showRoll(actor, roll, { item: skill, secret, gmOnly, whisper });
    return { total: Number(roll.resultTotal) || 0 };
  },

  /**
   * A made roll's card, as Cyberpunk RED's own chat code builds it: Foundry's dice drawn into the
   * card, and the roll with the message (for Dice So Nice and for whoever reads the message).
   * @returns {Promise<{ content: string, rolls: object[] }>}
   */
  async rollCard(roll, { crit = false } = {}) {
    roll.criticalCard = crit || (typeof roll.wasCritical === "function" ? roll.wasCritical() : false);
    const made = !!roll._evaluated;
    if (made && typeof roll.render === "function") roll.diceHTML = await roll.render();
    return { content: await Compat.renderTemplate(roll.rollCard, roll), rolls: made ? [roll] : [] };
  },

  /**
   * Put a roll that's been made in chat as Cyberpunk RED's own roll card: the dice, the modifiers,
   * the criticals. Whispered to the GM and the actor's players when it's a secret; for someone aboard
   * a vehicle and concealed, see `say`.
   * @param {object} roll - a CPRRoll, rolled
   * @param {object} [o] - { item, token, tokens: the tokens a damage card offers to apply to, secret, gmOnly, whisper }
   */
  async showRoll(actor, roll, { item = null, token = null, tokens = [], secret = false, gmOnly = false, whisper = null, crit = false } = {}) {
    if (!roll?.rollCard) return null;
    roll.entityData = { actor: actor?.id ?? null, token: token?.id ?? null, item: item?.id ?? null, tokens };
    return this.say(actor, { ...(await this.rollCard(roll, { crit })), speaker: ChatMessage.getSpeaker({ actor }) }, { secret, gmOnly, whisper });
  },

  /**
   * A roll with no Cyberpunk RED roll behind it (a mook with no deck, the other side of a contest):
   * the dice in chat all the same.
   * @param {object} o - { title, base: what's added to the die, faces: the d10s rolled, total, secret }
   */
  async showPlain(actor, { title, base = 0, faces = [], total = 0, secret = false } = {}) {
    const dice = faces.map((f, i) => `<span class="ncm-die">${i ? (faces[0] === 1 ? "−" : "+") : ""}${f}</span>`).join(" ");
    const content = `<div class="neon-combat ncm-plain-roll"><b>${esc(title)}</b><p>${base} + 1d10 ${dice} = <b>${total}</b></p></div>`;
    return this.say(actor, { content, speaker: ChatMessage.getSpeaker({ actor }), flags: { [MODULE_ID]: { plainRoll: true } } }, { secret });
  },

  /**
   * Roll damage in the open, as Cyberpunk RED's damage card: the dice, and its own Apply buttons
   * (one per target token, and one for whatever is selected). Straight to HP, as NET damage is
   * (the card's "brain" location: no armor, no ablation), or with `net: false` the ordinary damage
   * card, which armor soaks. Nothing is applied here.
   * @param {object} o
   * @param {string} o.title
   * @param {string} o.formula - "3d6"
   * @param {Token[]} [o.targets] - the tokens it's meant for
   * @param {{ value: number, source: string }[]} [o.mods]
   * @param {boolean} [o.rerollLowest] - the lowest die is rolled again (a Zetatech Byteforce)
   * @param {boolean} [o.halfArmor] - the target's SP counts for half (a thrown Lightweight Frame shield)
   * @param {number} [o.critFace] - this face counts as a 6 for a Critical Injury (Barbed Wire Trim: 5)
   * @param {number[]} [o.critOn] - the faces two of which make a Critical Injury, for damage that otherwise makes none (a Bioconductor's Synapse Burnout: [6]; with a COX-2, [4, 5, 6])
   * @returns {Promise<{ total: number, faces: number[], rerolled: { was: number, now: number }|null }>}
   */
  async damageCard(actor, { title, formula, targets = [], mods = [], rerollLowest = false, secret = false, net = true, halfArmor = false, critFace = 0, critOn = null } = {}) {
    if (!Bridge.rolls) await Bridge.load();
    const Damage = Bridge.rolls?.CPRDamageRoll;
    const extra = mods.filter((m) => Number(m?.value));
    if (Damage) {
      // CPR warns when a damage roll has no target: these are the ones it's for.
      try {
        if (targets.length && !game.user?.targets?.size) targets.forEach((t, i) => t.setTarget?.(true, { releaseOthers: i === 0, groupSelection: true }));
      } catch {
        /* a token the user can't target */
      }
      // NET damage is the "brain" card (no armor); anything else is the ordinary one, soaked by armor.
      // Its Critical Injuries: two 6s on ordinary damage, none on NET damage, unless the attack has a rule of its own.
      const sides = Number(/d(\d+)/i.exec(formula)?.[1]) || 6;
      const own = Array.isArray(critOn) && critOn.length ? critOn.map(Number) : critFace ? [Number(critFace), sides] : null;
      const threshold = own ? thresholdOf(own, sides) : null;
      const config = own ? { threshold: threshold ?? 0, count: 2, bonus: 5 } : { threshold: 0, count: net ? 0 : 2, bonus: net ? 0 : 5 };
      const roll = Damage.create(title, formula, net ? "program" : "weapon", config);
      if (net) roll.setNetCombat(title);
      if (extra.length) roll.addMod(extra.map((m) => ({ value: Number(m.value), source: String(m.source ?? "") })));
      await roll.roll();
      let rerolled = null;
      if (rerollLowest && roll.faces?.length) {
        rerolled = replaceLowest(roll, Number((await new Roll(`1d${sides}`).evaluate()).total) || 1);
      }
      if (halfArmor) (roll.rollCardExtraArgs ??= {}).ignoreArmorPercent = 50;
      // Faces that don't run up to the die's top one are more than the marker can say: counted here.
      if (own && threshold === null) setCrit(roll, (roll.faces ?? []).filter((f) => own.includes(Number(f))).length >= 2, own);
      await this.showRoll(actor, roll, { tokens: targets, secret });
      return { total: Number(roll.resultTotal) || 0, faces: roll.faces ?? [], rerolled, crit: !!roll.wasCritSuccess?.() };
    }
    // Another system build: the dice in a message of our own, and an Apply card per target.
    const [, n, sides] = /^(\d+)d(\d+)$/.exec(String(formula).trim()) ?? [null, 1, 6];
    const die = async () => Number((await new Roll(`1d${sides}`).evaluate()).total) || 0;
    const faces = [];
    for (let i = 0; i < Number(n); i++) faces.push(await die());
    let rerolled = null;
    if (rerollLowest && faces.length) {
      const was = Math.min(...faces);
      const now = await die();
      faces[faces.indexOf(was)] = now;
      rerolled = { was, now };
    }
    const bonus = extra.reduce((sum, m) => sum + Number(m.value), 0);
    const total = Math.max(0, faces.reduce((sum, f) => sum + f, 0) + bonus);
    const shown = `${faces.map((f) => `<span class="ncm-die">${f}</span>`).join(" ")}${bonus ? ` ${bonus > 0 ? "+" : "−"} ${Math.abs(bonus)}` : ""}`;
    const data = { content: `<div class="neon-combat ncm-plain-roll"><b>${esc(title)}</b><p>${esc(formula)}: ${shown} = <b>${total}</b></p></div>`, speaker: ChatMessage.getSpeaker({ actor }), flags: { [MODULE_ID]: { plainRoll: true } } };
    if (secret) data.whisper = game.users.filter((u) => u.isGM || actor?.testUserPermission?.(u, "OWNER")).map((u) => u.id);
    const crit = Array.isArray(critOn) && critOn.length ? faces.filter((f) => critOn.map(Number).includes(f)).length >= 2 : false;
    if (crit) data.content = data.content.replace("</div>", `<p>${game.i18n.localize(`${LANG}.Hack.Card.CritRolled`)}</p></div>`);
    await ChatMessage.create(data);
    const { Cards } = await import("./combat/cards.js");
    for (const t of targets) if (t?.actor) await Cards.damage(t.actor, { amount: total, roll: { formula, total }, reason: title, button: true });
    return { total, faces, rerolled, crit };
  },

  /* ---------------------------------------- */
  /*  Critical Injuries                       */
  /* ---------------------------------------- */

  /** CPR's Critical Injury compendium for a location. */
  critPack(location) {
    const ids = location === "head"
      ? [`${SYSTEM_ID}.core_critical-injuries-head`, `${SYSTEM_ID}.criticalInjuriesHead`]
      : [`${SYSTEM_ID}.core_critical-injuries-body`, `${SYSTEM_ID}.criticalInjuriesBody`];
    for (const id of ids) {
      const pack = game.packs?.get(id);
      if (pack) return pack;
    }
    return null;
  },

  /** The Critical Injury item data from CPR's compendium, or null. */
  async critItemData(location, name) {
    const pack = this.critPack(location);
    if (!pack) return null;
    const index = await pack.getIndex();
    const entry = index.find((e) => slug(e.name) === slug(name));
    if (!entry) return null;
    const doc = await pack.getDocument(entry._id);
    const data = doc?.toObject() ?? null;
    if (data) delete data._id;
    return data;
  },

  /** The actor's Critical Injury item of a name, or null. */
  critItem(actor, name) {
    return (actor?.items ?? []).find((i) => i.type === "criticalInjury" && slug(i.name) === slug(name)) ?? null;
  }
};
