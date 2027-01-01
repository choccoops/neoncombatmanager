/**
 * Quickhacking in the field (Cyberpunk: The Unification Era, Core Rules ch.10, Part 1), pure
 * (tests import it): Jack In, Breach, the quickhack's own Check, Ghost runs, getting kicked out.
 * A Check must beat what it's against; a tie fails.
 */
import { countsAs } from "../util.js";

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
  overheat: "onFireStrong",
  // vehicles
  killradio: "vhKillRadio",
  lockdoors: "vhLockDoors",
  killheadlights: "vhKillHeadlights",
  seatbeltlock: "vhSeatbeltLock",
  emergencybrake: "vhEmergencyBrake",
  jammedignition: "vhJammedIgnition",
  steeringlock: "vhSteeringLock",
  enginekill: "vhEngineKill",
  hydraulicleak: "vhHydraulicLeak",
  burnout: "vhBurnout",
  bilgeflood: "vhBilgeFlood",
  throttlesurge: "vhThrottleSurge",
  onboardhijack: "vhOnboardHijack",
  systemoverride: "vhSystemOverride",
  enginefire: "vhEngineFire",
  totalblackout: "vhTotalBlackout",
  reverseping: "vhReversePing"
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

/** Vehicle quickhacks by key (2070 ch.10, Hacking Vehicles): [DV, Cooldown, Quiet, Needs]. */
export const VEHICLE_HACKS = {
  alarmtrigger: [6, 3, false, ""],
  killradio: [6, 6, true, ""],
  lockdoors: [6, 6, true, ""],
  killheadlights: [6, 3, true, ""],
  seatbeltlock: [8, 6, true, ""],
  opendoor: [8, 2, false, ""],
  emergencybrake: [8, 2, false, ""],
  jammedignition: [8, 6, false, ""],
  reverseping: [8, 20, true, "Communications Center"],
  steeringlock: [10, 10, false, ""],
  enginekill: [10, 6, false, ""],
  reverseoverride: [10, 6, false, ""],
  hydraulicleak: [10, 6, false, "Air or sea vehicle"],
  burnout: [12, 10, false, ""],
  selfeject: [12, 15, false, "Ejector seats"],
  flightdisruptor: [12, 2, false, "Air vehicle"],
  bilgeflood: [12, 10, false, "Sea vehicle"],
  throttlesurge: [12, 6, false, ""],
  onboardhijack: [12, 6, false, "Onboard weapons"],
  neurospike: [12, 20, false, "Driver linked by Personal Link"],
  systemoverride: [14, 20, false, ""],
  enginefire: [14, 20, false, ""],
  totalblackout: [16, 20, false, ""]
};
for (const [key, [dv, cooldown, quiet, needs]] of Object.entries(VEHICLE_HACKS)) QUICKHACKS[key] = ["vehicle", dv, cooldown, quiet, needs];

/** Neuro-Spike: the linked driver resists, or takes this straight to HP. */
export const NEURO_SPIKE = { dv: 14, damage: "3d6", skill: "Resist Torture/Drugs" };

/** A Manual System Reboot: an Action and this Check throws every Netrunner out of a vehicle and clears its quickhacks. */
export const REBOOT = { dv: 13, skills: ["Land Vehicle Tech", "Air Vehicle Tech", "Sea Vehicle Tech"] };

const upgrade = (i) => i?.type === "itemUpgrade" || i?.type === "cyberware";

/** Passwalls on a vehicle: one per Drive-ICE upgrade, three at most. */
export const driveIce = (items = []) => Math.min(3, [...items].filter((i) => upgrade(i) && /drive.?ice/i.test(i.name ?? "")).reduce((n, i) => n + Math.max(1, Number(i.system?.amount) || 1), 0));

/**
 * The Vehicle ICE a vehicle carries, as what it does:
 * { breachDv (+ to every Breach), bite (a failed Breach: dice or a number to the Netrunner's HP),
 *   disconnect (a failed Breach throws them out), trace, stun (DV13 or lose an Action), gridlock, counterhack }.
 */
export function vehicleIce(items = []) {
  const has = (re) => [...items].some((i) => upgrade(i) && re.test(i.name ?? ""));
  const bites = [has(/neural shock/i) && "2d6", has(/adaptive ice/i) && "1d6", has(/zap feedback/i) && "2"].filter(Boolean);
  return {
    breachDv: has(/adaptive ice/i) ? 2 : 0,
    bite: bites.join("+"),
    disconnect: has(/counter.?breach/i),
    trace: has(/trace protocol/i),
    stun: has(/neural shock/i),
    gridlock: has(/gridlock/i),
    counterhack: has(/counterhack/i)
  };
}

/**
 * What a vehicle is to a quickhack, by its kind or, when nothing says that, its seats' Skills:
 * "air", "sea" or "land"; null when nothing says.
 */
export function vehicleKind(seats = [], said = null) {
  const kind = { air: "air", sea: "sea", land: "land", bike: "land" }[said];
  if (kind) return kind;
  const text = [...seats].map((p) => String(p?.skills ?? "")).join(" ").toLowerCase();
  if (/air vehicle/.test(text)) return "air";
  if (/sea vehicle/.test(text)) return "sea";
  if (/land vehicle|athletics/.test(text)) return "land";
  return null;
}

/** The Vehicle Tech Skill a Manual System Reboot rolls, by what the vehicle is (null: whichever the character has). */
export const rebootSkill = (kind) => ({ air: "Air Vehicle Tech", sea: "Sea Vehicle Tech", land: "Land Vehicle Tech" })[kind] ?? null;

/**
 * Does a vehicle have what a vehicle quickhack Needs? true or false when it can be told; null when it can't.
 * @param {string} key - the quickhack
 * @param {object} v - { kind: air|sea|land|null, text: its upgrades as written (items' names, its description), weapons: mounted weapons, driver: someone's at the wheel }
 */
export function vehicleNeed(key, { kind = null, text = "", weapons = 0, driver = false, linked = false } = {}) {
  const listed = String(text).trim().length > 0;
  const has = (re) => (re.test(text) ? true : listed ? false : null);
  switch (key) {
    case "hydraulicleak": return kind ? kind !== "land" : null;
    case "flightdisruptor": return kind ? kind === "air" : null;
    case "bilgeflood": return kind ? kind === "sea" : null;
    case "reverseping": return has(/comm(unication)?s? cent(er|re)/i);
    // seldom written down: found is a yes, not found says nothing
    case "selfeject": return /eject/i.test(text) ? true : null;
    case "onboardhijack": return weapons > 0 || /onboard (weapon|machine|rocket|flame|gun)|weapon mount/i.test(text) ? true : listed ? false : null;
    // the spike rides the wire: someone at the wheel isn't enough, they must be driving by Personal Link
    case "neurospike": return !!driver && !!linked;
    default: return null;
  }
}

/** Is this a drone: by its name, or the folder it's kept in. */
export const isDrone = (actor) => /\bdrones?\b/i.test(`${actor?.name ?? ""} ${actor?.folder?.name ?? ""}`);

/** Short Circuit on a drone: this, straight to it, in place of the condition. */
export const DRONE_SHORT = "3d6";

/** The quickhacks a Zetatech Byteforce has built in: it rerolls the lowest damage die on them. */
export const BYTEFORCE_BUILT_IN = ["shortcircuit", "overheat"];

/**
 * Dice as rolled one by one, with the lowest rolled again when asked (the new roll is kept).
 * @param {string} formula - "3d6", "1d6+1d6", "2"
 * @param {(sides: number) => Promise<number>} die
 * @returns {Promise<{ total: number, rerolled: { was: number, now: number }|null }>}
 */
export async function rollDice(formula, die, { rerollLowest = false } = {}) {
  let flat = 0;
  const dice = [];
  for (const term of String(formula).replace(/\s+/g, "").split("+").filter(Boolean)) {
    const m = /^(\d+)d(\d+)$/i.exec(term);
    if (!m) {
      flat += Number(term) || 0;
      continue;
    }
    for (let i = 0; i < Number(m[1]); i++) dice.push({ sides: Number(m[2]), value: await die(Number(m[2])) });
  }
  let rerolled = null;
  if (rerollLowest && dice.length) {
    const low = dice.reduce((a, b) => (b.value < a.value ? b : a));
    const now = await die(low.sides);
    rerolled = { was: low.value, now };
    low.value = now;
  }
  return { total: flat + dice.reduce((n, d) => n + d.value, 0), rerolled };
}

/** A Counterhack Protocol's Interface. */
export const COUNTERHACK_INTERFACE = 6;

/* ---------------------------------------- */
/*  Cybersuites                             */
/* ---------------------------------------- */

const SUITES = [
  ["watchdog", /polska watchdog/i],
  ["circuitBreaker", /circuit breaker/i],
  ["tunneler", /militech tunneler/i],
  ["byteforce", /byteforce/i],
  ["nagamasa", /nagamasa/i],
  ["dataRanger", /data ranger/i]
];

/** The branded Cybersuite installed in someone, by what its perk is: { key, name } or null. */
export function suiteOf(items = []) {
  for (const i of items) {
    if (!installed(i)) continue;
    const hit = SUITES.find(([, re]) => re.test(i.name ?? ""));
    if (hit) return { key: hit[0], name: i.name };
  }
  return null;
}

/**
 * What the Netrunner's Cybersuite adds to a roll.
 * @param {{ key, name }|null} suite
 * @param {object} c - { step: "jackIn"|"breach"|"quickhack"|"control", target: "person"|"vehicle"|"device", netrunner: the target's one, first: their first quickhack on this target, unseen: Ghosted and unnoticed }
 */
export function suiteMods(suite, { step, target = "person", netrunner = false, first = false, unseen = false } = {}) {
  if (!suite) return [];
  const mod = (value) => [{ value, source: suite.name }];
  switch (suite.key) {
    case "tunneler": return step === "jackIn" ? mod(1) : [];
    // drones, turrets and vehicles; people are the exception
    case "circuitBreaker": return target === "person" ? mod(-1) : mod(2);
    case "dataRanger": return step === "quickhack" && netrunner ? mod(1) : [];
    case "nagamasa": return step === "quickhack" && first && unseen ? mod(2) : [];
    default: return [];
  }
}

/** A Polska Watchdog in the target: +2 to notice a Ghosted Netrunner in the port, and to eject one. */
export const watchdog = (items = []) => (suiteOf(items)?.key === "watchdog" ? 2 : 0);

/** A Zetatech Byteforce: a quickhack that beats its DV by 2 or less fries the Netrunner for 1d6. */
export const fries = (suite, total, dv) => suite?.key === "byteforce" && Number(total) > Number(dv) && Number(total) - Number(dv) <= 2;

/**
 * A Kirama Entry or Advanced Deck: an unsafe Jack Out counts as a safe one, so being thrown out of a
 * Neuroport or losing the link leaves no 60-minute lockout (2070 Item Compendium, Chapter 06).
 */
export const safeExit = (deck) => /\bkirama\s+(?:entry|advanced)\b/i.test(deck?.name ?? "");

/** A Drive Link in the deck: +2 to Breach, and to quickhacks, against vehicles. */
export const driveLink = (hardware = []) => {
  const name = hardware.find((n) => /drive link/i.test(n ?? ""));
  return name ? [{ value: 2, source: name }] : [];
};

/** A quickhack by its name alone (a Cybersuite's built-in one has no item): its id is "builtin-<key>". */
export function quickhackNamed(name, extra = {}) {
  const key = hackKey(name);
  const row = QUICKHACKS[key];
  if (!row) return null;
  const [family, dv, cooldown, quiet, needs] = row;
  return { id: `builtin-${key}`, name: String(name), key, family, dv, cooldown, quiet, needs, vehicle: family === "vehicle", effect: "", builtIn: true, condition: HACK_CONDITIONS[key] ?? null, damage: HACK_DAMAGE[key] ?? null, ...extra };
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
  // A Corpochrome model goes by its base piece too (an Arasaka Kohama MZ is a Cyberarm).
  return chrome.some((i) => re.test(i.name ?? "") || re.test(countsAs(i)));
}

/** Deck Hardware that can't be thrown out of a system: a forced Jack Out fails against it (not the QKRASH Net). */
export const holdsOn = (hardware = []) => hardware.find((n) => /(?:^|[^a-z])krash barrier/i.test(String(n ?? ""))) ?? null;

/**
 * Deck Hardware on the target that stops a quickhack cold: its name, or null. Hardened Circuitry
 * stops the quickhacks that go for the deck and its programs.
 */
export function shieldAgainst(key, items = []) {
  const want = key === "puppet" || key === "cyberpsychosis" ? /override lock/i : key === "overheat" ? /heat diffuser/i : DECK_NEEDS.includes(key) ? /hardened circuitry/i : null;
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

/** A Partition Wall on the target: every quickhack with a Needs entry (a piece of their chrome, or their deck) is +2 DV. */
export const dvBonus = (key, items = []) => ((NEEDS[key] || DECK_NEEDS.includes(key)) && hasHardware(items, /partition wall/i) ? 2 : 0);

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
    vehicle: !!f.vehicle || family === "vehicle",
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

/** Passwalls on a Neuroport: one per Self-ICE installed (Self-ICE: Defender is no Passwall); an Integrated Netstation is one more. */
export function passwalls(items = []) {
  return [...items].filter((i) => installed(i) && ((/self.?ice/i.test(i.name ?? "") && !isDefender(i)) || NETSTATION.test(i.name ?? ""))).length;
}

/* ---------------------------------------- */
/*  Chrome for quickhacking                 */
/* ---------------------------------------- */

const NETSTATION = /^\s*integrated netstation\b/i;

/**
 * The quickhacking chrome installed in someone, each by the name it goes by (or null):
 * { manager, reallocator, feenX, recoup, bioconductor, cox2, netstation }.
 * A RAM Reallocator works through a RAM Manager, a COX-2 through a Bioconductor: alone they do nothing.
 */
export function hackGear(items = []) {
  const all = [...(items ?? [])];
  const has = (re) => all.find((i) => installed(i) && re.test(String(i.name ?? "").trim()))?.name ?? null;
  const manager = has(/^ram manager\b/i);
  const bioconductor = has(/^bioconductor\b/i);
  return {
    manager,
    reallocator: manager ? has(/^ram reallocator\b/i) : null,
    feenX: has(/^feen-?x\b/i),
    recoup: has(/^ram recoup\b/i),
    bioconductor,
    cox2: bioconductor ? has(/^cox-?2\b/i) : null,
    netstation: has(NETSTATION)
  };
}

/** A RAM Manager rests this many Rounds after it gives its bonus. */
export const RAM_COOLDOWN = 20;

/**
 * What a failed Interface Check leaves for the next one: { value, source }, or null.
 * A RAM Manager answers a failed quickhack or Breach with +1; with a RAM Reallocator, any failed
 * Interface Check with +2.
 * @param {"quickhack"|"breach"|"other"} what - the Check that failed
 */
export function ramBoost(gear, what) {
  if (gear?.reallocator) return { value: 2, source: gear.reallocator };
  if (gear?.manager && (what === "quickhack" || what === "breach")) return { value: 1, source: gear.manager };
  return null;
}

/**
 * Is a boost that's waiting ({ value, combat, round }) still there? Until a Check succeeds (it's
 * cleared then) or the Netrunner's next Turn starts; one left outside a fight waits for the next Check.
 * @param {object} now - { combat, round, turn, myTurn }
 */
export function ramLive(ram, now = {}) {
  if (!ram || !Number(ram.value)) return false;
  if (!ram.combat) return true;
  if (ram.combat !== now.combat) return false;
  if (now.round === ram.round) return true;
  return now.round === ram.round + 1 && Number.isFinite(now.myTurn) && Number(now.turn) < now.myTurn;
}

/**
 * Whose penalties an Interface Check gets half back of: { kinds, source } or null. A RAM Recoup
 * halves Wound State and Critical Injury penalties, a Feen-X the Wound State's; with both, the
 * RAM Recoup counts (they don't add).
 */
export function penaltyRelief(gear) {
  if (gear?.recoup) return { kinds: ["wound", "injury"], source: gear.recoup };
  if (gear?.feenX) return { kinds: ["wound"], source: gear.feenX };
  return null;
}

/**
 * How much comes back when penalties of some kinds are halved: each one's half, rounded in the
 * penalty's favor (a −3 stays −2).
 * @param {object[]} mods - the roll's modifiers ({ value })
 * @param {string[]} kinds
 * @param {(mod: object) => string} kindOf
 */
export function halvedBack(mods = [], kinds = [], kindOf = () => "other") {
  return (mods ?? []).filter((m) => Number(m?.value) < 0 && kinds.includes(kindOf(m))).reduce((n, m) => n + Math.floor(-Number(m.value) / 2), 0);
}

/**
 * The faces that count toward a Critical Injury on this Netrunner's Synapse Burnout: null (it makes
 * none), [6] with a Bioconductor, [4, 5, 6] with a COX-2 as well.
 */
export const burnoutCrit = (gear) => (gear?.bioconductor ? (gear.cox2 ? [4, 5, 6] : [6]) : null);

/** Do the dice make a Critical Injury: two or more showing one of those faces? */
export const critByFaces = (faces = [], on = [6]) => !!on?.length && faces.map(Number).filter((f) => on.includes(f)).length >= 2;

/** What Overheat leaves on someone: Strongly On Fire; only Mildly on a body with an Integrated Netstation. */
export const overheatOn = (items = []) => (hackGear(items).netstation ? "onFireMild" : "onFireStrong");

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

/** The least WILL anyone resists a Netrunner with, before what lowers it (most mooks' sheets say 0). */
export const WILL_MIN = 2;

/**
 * The WILL a target resists with: the sheet's own number is at least WILL_MIN, and what raises or
 * lowers it still counts on top (so a penalty may take it below).
 * @param {number} sheet - the STAT before any effect
 * @param {number} now - the STAT with its effects
 * @param {boolean} [set] - an effect sets the STAT to a number of its own: that number stands
 */
export function resistWill(sheet, now, set = false) {
  return set ? now : now + Math.max(0, WILL_MIN - sheet);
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

/**
 * Several lots of dice as one roll: ["3d6", "1d6"] is "4d6". They're all the same die here (d6);
 * a different one keeps the first lot's.
 * @returns {string|null}
 */
export function sumDice(parts = []) {
  let count = 0;
  let sides = 0;
  for (const p of parts) {
    for (const m of String(p ?? "").matchAll(/(\d+)d(\d+)/g)) {
      if (!sides) sides = Number(m[2]);
      if (Number(m[2]) === sides) count += Number(m[1]);
    }
  }
  return count ? `${count}d${sides}` : null;
}
