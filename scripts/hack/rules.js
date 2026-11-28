/**
 * Quickhacking in the field (Cyberpunk: The Unification Era, Core Rules ch.10, Part 1), pure
 * (tests import it): Jack In, Breach, the quickhack's own Check, Ghost runs, getting kicked out.
 * A Check must beat what it's against; a tie fails.
 */

/** Neon At Home flags its quickhack Programs: flags["cpr-neon-at-home"].quickhack. */
export const HOME_ID = "cpr-neon-at-home";

/** Ejected (or booted any way but your own Jack Out): no hacking that person for an hour. */
export const LOCKOUT_SECONDS = 3600;

/** A name as a key: "Q-KRASH" and "q krash" are the same quickhack. */
export const hackKey = (name) => String(name ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** What a quickhack that lands leaves on the target: this module's condition, by quickhack. */
export const HACK_CONDITIONS = {
  commsjam: "qhCommsJam",
  vitalsspoof: "qhVitalsSpoof",
  popupgeddon: "qhPopupGeddon",
  impairmovement: "qhImpairMovement",
  slow: "qhSlow",
  shortcircuit: "qhShortCircuit",
  cyberwaremalfunction: "qhCyberwareMalfunction",
  rebootoptics: "qhRebootOptics",
  cripplemovement: "qhCrippleMovement",
  weaponglitch: "qhWeaponGlitch",
  limbseize: "qhLimbSeize",
  speedwarecrash: "qhSpeedwareCrash",
  sonicshock: "qhSonicShock",
  framelock: "qhFrameLock",
  qkrash: "qhQKrash",
  systemreset: "qhSystemReset",
  puppet: "qhPuppet",
  cyberpsychosis: "qhCyberpsychosis",
  // On Fire, 4 a Turn
  overheat: "onFireStrong"
};

/** Quickhacks that go straight to HP (no armor, no ablation). */
export const HACK_DAMAGE = { synapseburnout: "3d6", contagion: "1d6", totalsystemkill: "6d6" };

/** Self-ICE: Defender takes this off a quickhack's damage. */
export const DEFENDER_SOAK = 4;

const FAMILIES = ["intel", "covert", "control", "combat", "ultimate", "vehicle"];

/**
 * The Neuroport quickhacks by key, for a Program that carries no Neon At Home flag (made by hand,
 * or a Cybersuite's built-in one): [family, DV, Cooldown (Rounds or text), Quiet, Needs].
 */
export const QUICKHACKS = {
  scannerz: ["intel", 6, 3, true, ""],
  ping: ["intel", 8, 10, true, ""],
  earw1g: ["intel", 8, 10, true, ""],
  ereader: ["intel", 8, 6, true, ""],
  whistle: ["covert", 8, 3, true, ""],
  commsjam: ["covert", 6, 6, true, ""],
  vitalsspoof: ["covert", 8, 20, true, ""],
  memorywipe: ["covert", 10, 10, true, ""],
  popupgeddon: ["covert", 6, 6, true, ""],
  impairmovement: ["control", 6, 3, true, ""],
  slow: ["control", 10, 10, true, ""],
  shortcircuit: ["control", 8, 6, true, ""],
  cyberwaremalfunction: ["control", 10, 10, true, ""],
  rebootoptics: ["control", 8, 10, true, "Cybereye"],
  cripplemovement: ["control", 8, 6, true, "Cyberleg"],
  weaponglitch: ["control", 8, 6, true, "Smart weapon or Smartgun Link"],
  limbseize: ["control", 10, 10, true, "Cyberarm"],
  speedwarecrash: ["control", 10, 10, true, "Kerenzikov, Sandevistan or other speedware"],
  sonicshock: ["control", 6, 6, false, ""],
  shardejection: ["control", 12, 10, false, ""],
  framelock: ["control", 12, 20, false, "Linear Frame, Borgware limbs or FBC"],
  overheat: ["combat", 8, 6, false, ""],
  synapseburnout: ["combat", 10, 10, false, ""],
  contagion: ["combat", 10, 10, false, ""],
  poisonpointers: ["combat", 12, 10, false, "Netrunner's deck"],
  qkrash: ["combat", 12, 15, false, "Netrunner's deck"],
  systemreset: ["ultimate", 12, 40, false, ""],
  puppet: ["ultimate", 12, 40, false, ""],
  cyberpsychosis: ["ultimate", 14, "1 hour", false, ""],
  totalsystemkill: ["ultimate", 16, "single use", false, ""]
};

/** A quickhack by its name alone (a Cybersuite's built-in one has no item): its id is "builtin-<key>". */
export function quickhackNamed(name, extra = {}) {
  const key = hackKey(name);
  const row = QUICKHACKS[key];
  if (!row) return null;
  const [family, dv, cooldown, quiet, needs] = row;
  return { id: `builtin-${key}`, name: String(name), key, family, dv, cooldown, quiet, needs, vehicle: false, effect: "", builtIn: true, condition: HACK_CONDITIONS[key] ?? null, damage: HACK_DAMAGE[key] ?? null, ...extra };
}

/** What a quickhack Needs, as something to look for on the target: the names of installed chrome (or a deck). */
const NEEDS = {
  rebootoptics: /cyber\s*eye|cyberoptic/i,
  cripplemovement: /cyber\s*leg/i,
  limbseize: /cyber\s*arm/i,
  weaponglitch: /smart\s*(gun|link)|subdermal grip|interface plug/i,
  speedwarecrash: /kerenzikov|sandevistan|speedware/i,
  framelock: /linear frame|borg|full body|\bfbc\b/i
};
const DECK_NEEDS = ["poisonpointers", "qkrash"];

/**
 * Does the target have what a quickhack Needs? true or false when it can be told from their
 * items; null when it can't (nothing is needed, or a Mook's chrome isn't listed).
 */
export function meetsNeed(key, items = []) {
  const all = [...items];
  if (DECK_NEEDS.includes(key)) return all.some((i) => i?.type === "cyberdeck");
  const re = NEEDS[key];
  if (!re) return null;
  const chrome = all.filter((i) => installed(i));
  if (!chrome.length) return null;
  return chrome.some((i) => re.test(i.name ?? ""));
}

/** Deck Hardware on the target that stops a quickhack cold: its name, or null. */
export function shieldAgainst(key, items = []) {
  const want = key === "puppet" || key === "cyberpsychosis" ? /override lock/i : key === "overheat" ? /heat diffuser/i : null;
  if (!want) return null;
  return [...items].find((i) => i?.type === "itemUpgrade" && want.test(i.name ?? ""))?.name ?? null;
}

/** Deck Hardware that adds to a roll: what it helps, by quickhack key or by step ("ghost", "eject"). */
const HARDWARE_MODS = [
  { re: /kiroshi backdoor/i, on: ["rebootoptics", "popupgeddon"], value: 2 },
  { re: /rocklin limb exploit/i, on: ["cripplemovement", "limbseize", "framelock"], value: 2 },
  { re: /ghost protocol/i, on: ["ghost"], value: 2 },
  { re: /qkrash net/i, on: ["eject"], value: 2 }
];

/**
 * What the Netrunner's deck Hardware adds to a roll.
 * @param {string} what - a quickhack's key, "ghost" (a Ghost Jack In, staying Ghosted) or "eject" (holding on when they kick)
 * @param {string[]} hardware - the names of what's slotted
 * @returns {{ value: number, source: string }[]}
 */
export function rollMods(what, hardware = []) {
  const out = [];
  for (const h of HARDWARE_MODS) {
    const name = hardware.find((n) => h.re.test(n ?? ""));
    if (name && h.on.includes(what)) out.push({ value: h.value, source: name });
  }
  return out;
}

const hasHardware = (items, re) => [...items].find((i) => i?.type === "itemUpgrade" && re.test(i.name ?? ""))?.name ?? null;

/** A Partition Wall on the target: quickhacks that need a piece of their chrome are +2 DV. */
export const dvBonus = (key, items = []) => (NEEDS[key] && hasHardware(items, /partition wall/i) ? 2 : 0);

/** Counter-ICE Feedback on the target: a failed Jack In or Breach costs the Netrunner 1d6. Its name, or null. */
export const feedback = (items = []) => hasHardware(items, /counter.?ice feedback/i);

/** Trace-Back on the target: a quickhack that hits tells them where the Netrunner is. Its name, or null. */
export const traceBack = (items = []) => hasHardware(items, /trace.?back/i);

/** A Militech Overclock adds 1d6 to these (Overheat: on the Turn it lands), and costs the Netrunner 1 HP each time. */
export const OVERCLOCKED = ["overheat", "synapseburnout", "contagion"];

/** Who else a quickhack can reach from its target: Contagion two more, a Spreader one more. 0: no one. */
export const spread = (key, hardware = []) => (key === "contagion" ? 2 : hardware.some((n) => /^spreader/i.test(n ?? "")) ? 1 : 0);

/** How far from the target the others can stand, in metres. */
export const SPREAD_METRES = 4;

/** Memory Wipe calms a group that's Suspicious or Searching by one step; anything else it leaves. */
export const wipeCalms = (level) => level === "suspicious" || level === "searching";

/** A Raven Heat Sink halves a Cooldown (round down, at least 1 Round; an hour becomes 30 minutes). */
export function cooled(cooldown, heatSink = false) {
  if (!heatSink) return cooldown;
  if (typeof cooldown === "number") return Math.max(1, Math.floor(cooldown / 2));
  const hours = /(\d+)\s*hour/i.exec(String(cooldown));
  return hours ? `${Number(hours[1]) * 30} min` : cooldown;
}

/**
 * A quickhack Program as the flow needs it, from a Neon At Home item (or null).
 * @returns {{ id, name, key, family, dv, cooldown, quiet, needs, vehicle, condition, damage }|null}
 */
export function quickhackOf(item) {
  if (item?.type !== "program") return null;
  const f = item?.flags?.[HOME_ID]?.quickhack;
  // No flag (made by hand, or carried over from somewhere else): the name says which it is.
  if (!f || typeof f !== "object") {
    const named = quickhackNamed(item.name, { id: item.id, builtIn: false });
    return named;
  }
  const key = hackKey(item.name);
  const family = FAMILIES.includes(String(f.type ?? "").toLowerCase()) ? String(f.type).toLowerCase() : f.vehicle ? "vehicle" : "control";
  return {
    id: item.id,
    name: item.name,
    key,
    family,
    dv: Number(f.dv) || 0,
    cooldown: f.cooldown ?? 0,
    quiet: !!f.quiet,
    needs: f.needs ?? "",
    vehicle: !!f.vehicle,
    effect: String(f.effect ?? ""),
    builtIn: false,
    condition: HACK_CONDITIONS[key] ?? null,
    damage: HACK_DAMAGE[key] ?? null
  };
}

/** NET Actions a Turn by Interface rank. */
export const netActions = (rank) => (rank >= 10 ? 5 : rank >= 7 ? 4 : rank >= 4 ? 3 : 2);

/** The basic firewall: Interface 1-2 beats DV6 before the Jack In; Interface 3+ walks through (null). */
export const firewallDv = (rank) => (Number(rank) >= 3 ? null : 6);

const installed = (i) => i?.type === "cyberware" && !!(i.installed ?? i.system?.isInstalled);
const isDefender = (i) => /self.?ice\W*defender/i.test(i?.name ?? "");

/** Passwalls on a Neuroport: one per Self-ICE installed (Self-ICE: Defender is no Passwall). */
export function passwalls(items = []) {
  return [...items].filter((i) => installed(i) && /self.?ice/i.test(i.name ?? "") && !isDefender(i)).length;
}

/** Self-ICE: Defender installed? */
export const hasDefender = (items = []) => [...items].some((i) => installed(i) && isDefender(i));

/** A Breach's DV by how many Passwalls the port has: 6, 8, 10. null with none. */
export function breachDv(walls) {
  const n = Number(walls) || 0;
  return n <= 0 ? null : n === 1 ? 6 : n === 2 ? 8 : 10;
}

/**
 * Jack In: you get in either way. Lose (or tie) and they know. A Ghost Jack In that wins leaves
 * you Ghosted.
 */
export function jackIn({ attack, defense, ghost = false }) {
  const won = Number(attack) > Number(defense);
  return { won, aware: !won, ghosted: !!ghost && won };
}

/** A Breach: beat the DV and that Passwall is down. */
export const breach = ({ total, dv }) => ({ down: Number(total) > Number(dv) });

/** A rattled port (a failed Breach, or a Netrunner feeling a Quiet hack): they win, the Ghost is broken. */
export const ghostHolds = ({ runner, target }) => Number(target) <= Number(runner);

/**
 * A quickhack's Check and what the target knows after it.
 * - a miss changes nothing (and tells them nothing)
 * - a hit makes them aware, unless it's Quiet and you're Ghosted: then only a Netrunner gets a roll
 * - any other hit breaks the Ghost
 */
export function quickhack({ total, dv, quiet = false, ghosted = false, targetNetrunner = false }) {
  const hit = Number(total) > Number(dv);
  if (!hit) return { hit, aware: false, ghostBroken: false, noticeRoll: false };
  const stays = ghosted && quiet;
  return { hit, aware: !stays, ghostBroken: ghosted && !stays, noticeRoll: stays && targetNetrunner };
}

/** Getting kicked out: WILL + Concentration + 1d10 against Interface + 1d10. */
export const eject = ({ target, runner }) => ({ ejected: Number(target) > Number(runner) });

/**
 * A Cooldown as stored when the quickhack runs (hit or miss).
 * @param {number|string} cooldown - Rounds, "1 hour", "single use"
 * @param {object} now - { combat: id|null, round, time: world seconds, roundSeconds }
 * @returns {{ combat, round, until, burned }}
 */
export function startCooldown(cooldown, { combat = null, round = 0, time = 0, roundSeconds = 3 } = {}) {
  if (typeof cooldown === "number") {
    return { combat, round: (Number(round) || 0) + cooldown, until: time + cooldown * (Number(roundSeconds) || 3), burned: false };
  }
  const text = String(cooldown).toLowerCase();
  if (/single/.test(text)) return { combat: null, round: 0, until: null, burned: true };
  const hours = /(\d+)\s*hour/.exec(text);
  const minutes = /(\d+)\s*min/.exec(text);
  const seconds = hours ? Number(hours[1]) * 3600 : minutes ? Number(minutes[1]) * 60 : 0;
  return { combat: null, round: 0, until: time + seconds, burned: false };
}

/** Rounds (or seconds, outside that fight) a Cooldown still has; 0 when the quickhack can run. Infinity once burned out. */
export function cooldownLeft(cd, { combat = null, round = 0, time = 0 } = {}) {
  if (!cd) return 0;
  if (cd.burned) return Infinity;
  if (cd.combat && cd.combat === combat) return Math.max(0, cd.round - (Number(round) || 0));
  return cd.until !== null && time < cd.until ? Math.max(1, Math.ceil(cd.until - time)) : 0;
}

/** One quickhack per target per Turn: was this link hacked in this very Turn? */
export function hackedThisTurn(link, { combat = null, round = 0, turn = 0 } = {}) {
  const at = link?.at;
  return !!combat && !!at && at.combat === combat && at.round === round && at.turn === turn;
}

/** Damage after Self-ICE: Defender. */
export const soaked = (amount, defender) => Math.max(0, (Number(amount) || 0) - (defender ? DEFENDER_SOAK : 0));
