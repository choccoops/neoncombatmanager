/** Quickhacking (the flow, its rules and its animations) and chrome that runs (Sandevistan, Berserk, their Operating Systems). */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { makeActor, makeCombat, registerSettings, settle, root, asGM, missingKeys, notes, chat, dice, testUsers } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const HOME = "cpr-neon-at-home";
const Settings = await registerSettings();

/* ---------------------------------------- */
/*  Sequencer and a canvas                  */
/* ---------------------------------------- */

const played = [];
const live = [];
const sounds = [];
let jb2aDb = [];
const call = (s, m) => s.calls.find(([n]) => n === m)?.[1];
class Sequence {
  constructor() {
    this.sections = [];
  }
  _section(kind) {
    const rec = { kind, calls: [] };
    this.sections.push(rec);
    const proxy = new Proxy({}, { get: (_, m) => (m === "then" ? undefined : (...args) => (rec.calls.push([m, args]), proxy)) });
    return proxy;
  }
  effect() {
    return this._section("effect");
  }
  sound() {
    return this._section("sound");
  }
  play() {
    for (const s of this.sections) {
      played.push(s);
      if (s.kind === "effect" && call(s, "persist")) live.push({ name: call(s, "name")?.[0], users: call(s, "forUsers")?.[0] ?? null });
      if (s.kind === "sound") sounds.push(call(s, "file")[0]);
    }
    return new Promise(() => {});
  }
}
globalThis.Sequence = Sequence;
globalThis.Sequencer = {
  Database: {
    getEntry: (p) => jb2aDb.some((e) => e === p || e.startsWith(`${p}.`)),
    getPathsUnder: (p) => [...new Set(jb2aDb.filter((e) => e.startsWith(`${p}.`)).map((e) => e.slice(p.length + 1).split(".")[0]))]
  },
  EffectManager: {
    getEffects: () => live.map((e) => ({ data: { name: e.name } })),
    endEffects({ name }) {
      for (let i = live.length - 1; i >= 0; i--) if (live[i].name === name) live.splice(i, 1);
    }
  },
  SoundManager: { endSounds() {} }
};
game.modules.set("sequencer", { id: "sequencer", active: true });

globalThis.canvas = {
  ready: true,
  scene: { id: "scene1" },
  grid: { size: 100 },
  app: { ticker: { add() {}, remove() {} } },
  tokens: {
    placeables: [],
    controlled: [],
    get(id) {
      return this.placeables.find((t) => t.id === id);
    }
  }
};

let tokenCount = 0;
function makeToken(actor, { x = 0, y = 0 } = {}) {
  const id = `tok${++tokenCount}`;
  const token = { id, name: actor.name, actor, w: 100, h: 100, visible: true, center: { x: x + 50, y: y + 50 }, position: { x, y }, mesh: { position: { x, y, set() {} }, rotation: 0, texture: { width: 400, height: 400 } }, renderFlags: { set() {} } };
  token.document = {
    id, object: token, isOwner: true, width: 1, height: 1, flags: {}, texture: { src: "t.webp", scaleX: 1, scaleY: 1, fit: "contain" },
    async update(data, options = {}, userId = game.user.id) {
      const changes = {};
      for (const [k, v] of Object.entries(data)) {
        foundry.utils.setProperty(changes, k, v);
        const parts = k.split(".");
        const last = parts.at(-1);
        if (last.startsWith("-=")) {
          const parent = foundry.utils.getProperty(this, parts.slice(0, -1).join("."));
          if (parent) delete parent[last.slice(2)];
        } else foundry.utils.setProperty(this, k, v);
      }
      Hooks.callAll("updateToken", this, changes, options, userId);
    },
    setFlag(scope, key, value) {
      return this.update({ [`flags.${scope}.${key}`]: value });
    },
    unsetFlag(scope, key) {
      const parts = key.split(".");
      return this.update({ [`flags.${scope}.${[...parts.slice(0, -1), `-=${parts.at(-1)}`].join(".")}`]: null });
    }
  };
  actor.getActiveTokens = () => [token];
  canvas.tokens.placeables.push(token);
  return token;
}

/* ---------------------------------------- */
/*  The module                              */
/* ---------------------------------------- */

const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { BY_ID } = await import("../scripts/conditions/data.js");
const { NeonFX } = await import("../scripts/neonfx/neonfx.js");
const { Core, SOUNDS } = await import("../scripts/neonfx/core.js");
const Rules = await import("../scripts/hack/rules.js");
const Plan = await import("../scripts/hack/fx-plan.js");
const Timing = await import("../scripts/hack/fx-timing.js");
const { HackFx, JB, soundFor, hueTurn, linkName } = await import("../scripts/hack/fx.js");
const { Hack } = await import("../scripts/hack/hack.js");
const { catalog } = await import("../scripts/hud/catalog.js");
const { chromeKind, chromeState, conditionFor, withoutGiven, chromeConditions, tintOf, Chrome, OS } = await import("../scripts/neonfx/chrome.js");

Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Registry.refresh();
NeonFX.init();
Hack.init();
Hack.wait = async () => {};

const FREE = [
  "jb2a.energy_strands.range.standard.purple.01", "jb2a.energy_beam.normal.bluepink.02", "jb2a.shield.01.intro.blue", "jb2a.shield.01.outro_explode.blue",
  "jb2a.static_electricity.03.blue", "jb2a.impact.004.blue", "jb2a.extras.tmfx.outpulse.circle.01.normal", "jb2a.extras.tmfx.radar.circle.pulse.01.normal",
  "jb2a.shimmer.01.blue", "jb2a.flames.01.orange"
];

const qh = (name, type, dv, cooldown, quiet, needs = "") => ({ _id: `qh${Rules.hackKey(name)}`, name, type: "program", flags: { [HOME]: { quickhack: { type, dv, cooldown, quiet, needs } } } });
const HACKS = [qh("Short Circuit", "Control", 8, 6, true), qh("Overheat", "Combat", 8, 6, false), qh("Synapse Burnout", "Combat", 10, 10, false), qh("Scannerz", "Intel", 6, 3, true), qh("Total System Kill", "Ultimate", 16, "single use", false)];

/** A Netrunner (Interface `rank`) running a deck with the quickhacks slotted, and their token. */
function netrunner(rank = 6, name = "Lattice") {
  const actor = makeActor({ name, system: { roleInfo: { activeNetRole: "roleNet" } } }, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank, mainRoleAbility: "Interface" } },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: HACKS.map((h) => h._id) } } },
    ...HACKS
  ]);
  return { actor, token: makeToken(actor) };
}
/** A target with WILL 5 and `ice` Self-ICE, and their token `squares` away. */
function mark(name = "Guard", { ice = 0, defender = false, squares = 3 } = {}) {
  const items = Array.from({ length: ice }, (_, i) => ({ name: "Self-ICE", type: "cyberware", system: { isInstalled: true }, _id: `ice${i}${name}` }));
  if (defender) items.push({ name: "Self-ICE: Defender", type: "cyberware", system: { isInstalled: true } });
  const actor = makeActor({ name, type: "mook" }, items);
  return { actor, token: makeToken(actor, { x: squares * 100 }) };
}
const aim = (token) => {
  game.user.targets = new Set([token]);
};
const beats = () => played.filter((s) => s.kind === "effect" && !call(s, "persist"));
const files = () => beats().map((s) => String(call(s, "file")?.[0]));
const lastCard = () => chat.at(-1);

beforeEach(async () => {
  asGM(true);
  played.length = 0;
  live.length = 0;
  sounds.length = 0;
  notes.length = 0;
  chat.length = 0;
  dice.length = 0;
  jb2aDb = [...FREE];
  Core.clearCache();
  game.combat = null;
  game.time.worldTime = 0;
  game.user.targets = new Set();
  canvas.tokens.placeables.length = 0;
  for (const [k, v] of Object.entries({ fxEnabled: true, fxConditions: true, fxVolume: 0.4, hackFlow: true, hackFx: true, hackGhostFx: "owners", fxChrome: true, conditionChat: "off", hackRange: "enforce" })) await Settings.set(k, v);
  CONFIG.Canvas = undefined;
});

/* ---------------------------------------- */
/*  Rules (pure)                            */
/* ---------------------------------------- */

test("a Check has to beat what it's against: Jack In gets you in either way, and a loss tells them", () => {
  assert.deepEqual(Rules.jackIn({ attack: 12, defense: 11 }), { won: true, aware: false, ghosted: false });
  assert.deepEqual(Rules.jackIn({ attack: 11, defense: 11 }), { won: false, aware: true, ghosted: false });
  assert.deepEqual(Rules.jackIn({ attack: 12, defense: 11, ghost: true }), { won: true, aware: false, ghosted: true });
  assert.deepEqual(Rules.jackIn({ attack: 9, defense: 11, ghost: true }), { won: false, aware: true, ghosted: false });
});

test("the firewall, Passwalls and NET Actions follow Interface and Self-ICE", () => {
  assert.equal(Rules.firewallDv(2), 6);
  assert.equal(Rules.firewallDv(3), null);
  assert.deepEqual([0, 1, 2, 3, 4].map(Rules.breachDv), [null, 6, 8, 10, 10]);
  assert.deepEqual([1, 3, 4, 6, 7, 9, 10].map(Rules.netActions), [2, 2, 3, 3, 4, 4, 5]);
  const items = [{ name: "Self-ICE", type: "cyberware", installed: true }, { name: "Self-ICE", type: "cyberware", installed: true }, { name: "Self-ICE: Defender", type: "cyberware", installed: true }, { name: "Self-ICE", type: "cyberware", installed: false }];
  assert.equal(Rules.passwalls(items), 2);
  assert.equal(Rules.hasDefender(items), true);
  assert.equal(Rules.soaked(9, true), 5);
  assert.equal(Rules.soaked(3, true), 0);
  assert.deepEqual(Rules.breach({ total: 8, dv: 8 }), { down: false });
});

test("a quickhack that lands tells the target, unless it's Quiet and the Netrunner is Ghosted", () => {
  assert.deepEqual(Rules.quickhack({ total: 8, dv: 8 }), { hit: false, aware: false, ghostBroken: false, noticeRoll: false });
  assert.deepEqual(Rules.quickhack({ total: 9, dv: 8 }), { hit: true, aware: true, ghostBroken: false, noticeRoll: false });
  assert.deepEqual(Rules.quickhack({ total: 9, dv: 8, quiet: true, ghosted: true }), { hit: true, aware: false, ghostBroken: false, noticeRoll: false });
  assert.deepEqual(Rules.quickhack({ total: 9, dv: 8, quiet: true, ghosted: true, targetNetrunner: true }), { hit: true, aware: false, ghostBroken: false, noticeRoll: true });
  assert.deepEqual(Rules.quickhack({ total: 9, dv: 8, quiet: false, ghosted: true }), { hit: true, aware: true, ghostBroken: true, noticeRoll: false });
  assert.deepEqual(Rules.quickhack({ total: 5, dv: 8, quiet: false, ghosted: true }).ghostBroken, false, "a miss changes nothing");
  assert.equal(Rules.ghostHolds({ runner: 10, target: 10 }), true);
  assert.equal(Rules.ghostHolds({ runner: 10, target: 11 }), false);
  assert.deepEqual(Rules.eject({ target: 15, runner: 15 }), { ejected: false });
});

test("Cooldowns run in Rounds in a fight and in time outside it; a single-use chip burns out", () => {
  const cd = Rules.startCooldown(6, { combat: "c1", round: 2, time: 100, roundSeconds: 3 });
  assert.equal(Rules.cooldownLeft(cd, { combat: "c1", round: 5, time: 109 }), 3);
  assert.equal(Rules.cooldownLeft(cd, { combat: "c1", round: 8, time: 118 }), 0);
  assert.equal(Rules.cooldownLeft(cd, { combat: null, time: 110 }), 8);
  assert.equal(Rules.cooldownLeft(cd, { combat: null, time: 118 }), 0);
  assert.equal(Rules.cooldownLeft(Rules.startCooldown("1 hour", { time: 0 }), { time: 3599 }), 1);
  assert.equal(Rules.cooldownLeft(Rules.startCooldown("single use", {}), { time: 1e9 }), Infinity);
  assert.equal(Rules.hackedThisTurn({ at: { combat: "c1", round: 2, turn: 1 } }, { combat: "c1", round: 2, turn: 1 }), true);
  assert.equal(Rules.hackedThisTurn({ at: { combat: "c1", round: 2, turn: 1 } }, { combat: "c1", round: 3, turn: 1 }), false);
  assert.equal(Rules.hackedThisTurn({ at: null }, { combat: null }), false);
});

test("every quickhack condition the flow places exists, and Neon At Home's Programs read as quickhacks", () => {
  for (const [key, id] of Object.entries(Rules.HACK_CONDITIONS)) assert.ok(BY_ID[id], `${key} -> ${id}`);
  const q = Rules.quickhackOf({ id: "x", name: "Q-KRASH", type: "program", flags: { [HOME]: { quickhack: { type: "Combat", dv: 12, cooldown: 15, quiet: false, needs: "Netrunner's deck" } } } });
  assert.deepEqual([q.key, q.family, q.dv, q.condition, q.damage], ["qkrash", "combat", 12, "qhQKrash", null]);
  assert.equal(Rules.quickhackOf({ name: "Sword", type: "program", flags: {} }), null);
  assert.equal(Rules.quickhackOf(HACKS[2]).damage, "3d6");
});

/* ---------------------------------------- */
/*  The looks (pure)                        */
/* ---------------------------------------- */

test("the pulse's timing follows the clip Sequencer picks for the distance", () => {
  assert.deepEqual(Timing.strandFor(1), { launch: 170, arrive: 430, gone: 800 });
  assert.deepEqual(Timing.strandFor(6), { launch: 70, arrive: 500, gone: 800 });
  assert.deepEqual(Timing.strandFor(20), { launch: 100, arrive: 1270, gone: 1900 });
  for (const k of ["launch", "arrive", "gone"]) assert.equal(Timing.STRAND[k].length, 5);
  assert.ok(Timing.STRAND.arrive.every((a, i) => a > Timing.STRAND.launch[i] && a < Timing.STRAND.gone[i]));
  assert.equal(Timing.tracerFor(0).arrive, 250);
  assert.equal(Plan.arrival(6, true), 500);
  assert.equal(Plan.arrival(6, false), 250);
});

test("who sees a Ghost Hack: the GM and the Netrunner's players, everyone, or no one", () => {
  assert.equal(Plan.audience({ ghost: false, setting: "off" }), "all");
  assert.equal(Plan.audience({ ghost: true, setting: "owners" }), "owners");
  assert.equal(Plan.audience({ ghost: true, setting: "all" }), "all");
  assert.equal(Plan.audience({ ghost: true, setting: "off" }), "none");
  assert.equal(Plan.sees("owners", { isGM: true }), true);
  assert.equal(Plan.sees("owners", { ownsRunner: true }), true);
  assert.equal(Plan.sees("owners", {}), false);
  assert.equal(Plan.sees("all", {}), true);
  assert.equal(Plan.sees("none", { isGM: true }), false);
});

test("Jack In: the pulse, then the ring as it arrives; losing adds the alert and the trace back", () => {
  const won = Plan.jackIn({ squares: 6 });
  assert.deepEqual(won.map((s) => [s.kind, s.at]), [["strand", 0], ["sound", 70], ["port", 500]]);
  const lost = Plan.jackIn({ squares: 6, aware: true });
  assert.deepEqual(lost.filter((s) => s.at >= 750).map((s) => s.kind), ["alert", "sound", "beam", "spark"]);
  assert.deepEqual(lost.find((s) => s.kind === "beam"), { at: 950, kind: "beam", from: "target", to: "runner", colour: "red", life: 900 });
  const ghost = Plan.jackIn({ squares: 6, ghosted: true });
  assert.ok(ghost.every((s) => s.kind !== "port") && ghost[0].dim && ghost.find((s) => s.kind === "sound").key === "ghost");
});

test("Self-ICE: a Passwall that holds flares up as the pulse arrives and throws it back; one that goes down shatters", () => {
  const held = Plan.breach({ squares: 6, down: false });
  const shield = held.find((s) => s.kind === "shield");
  assert.deepEqual([shield.result, shield.at], ["hold", 500 - Timing.SHIELD_INTRO.up]);
  assert.ok(held.some((s) => s.kind === "strand" && s.from === "target" && s.at === 600));
  assert.equal(held.find((s) => s.kind === "sound").key, "iceBlock");
  const down = Plan.breach({ squares: 6, down: true });
  assert.deepEqual([down.find((s) => s.kind === "shield").result, down.find((s) => s.kind === "shield").at], ["shatter", 500]);
  assert.deepEqual(down.find((s) => s.kind === "sound"), { at: 500 + Timing.SHIELD_EXPLODE.burst - Timing.SHIELD_EXPLODE.skip, kind: "sound", key: "iceBreak" });
});

test("each family of quickhack lands its own way, some quickhacks their own; a miss fizzles; a Ghost's is a small glitch", () => {
  const looks = Object.fromEntries(["intel", "covert", "control", "combat", "ultimate"].map((f) => [f, Plan.lookFor(f).look]));
  assert.equal(new Set(Object.values(looks)).size, 5);
  assert.equal(Plan.lookFor("combat", "overheat").look, "fire");
  assert.equal(Plan.lookFor("ultimate", "systemreset").look, "shutdown");
  for (const key of Object.keys(Plan.HACK_LOOKS)) assert.ok(/^[a-z0-9]+$/.test(key));
  const hit = Plan.upload({ squares: 6, hit: true, family: "combat", key: "synapseburnout" });
  assert.deepEqual(hit.find((s) => s.kind === "burst"), { at: 500, kind: "burst", on: "target", look: "static", colour: "red", dim: false });
  assert.deepEqual(hit.filter((s) => s.kind === "sound").map((s) => s.key), ["upload", "zap"]);
  // A condition's own burst and sound play as it's placed: the upload doesn't double them.
  assert.deepEqual(Plan.upload({ squares: 6, hit: true, family: "control", key: "shortcircuit", condition: true }).filter((s) => s.kind === "sound").map((s) => s.key), ["zap"]);
  const miss = Plan.upload({ squares: 6, hit: false, family: "combat" });
  assert.deepEqual(miss.map((s) => s.kind), ["strand", "fizzle"]);
  const ghost = Plan.upload({ squares: 6, hit: true, family: "control", ghosted: true });
  assert.deepEqual(ghost.find((s) => s.kind === "burst").look, "glitch");
  assert.ok(ghost[0].dim);
  assert.deepEqual(Plan.conditionEnd().map((s) => s.kind), ["open", "burst", "sound"]);
  assert.ok(Plan.length(Plan.eject({ squares: 6 })) >= 500);
});

test("every beat has its own quiet sound, and a missing one falls back or stays silent", () => {
  for (const key of ["jackIn", "jackOut", "eject", "iceBlock", "iceBreak", "alert", "reboot", "ghost"]) assert.match(soundFor(key), /^hack/, key);
  assert.ok(SOUNDS.hackGhost.level < SOUNDS.hackJackIn.level, "a Ghost is quieter still");
  assert.equal(soundFor("upload"), "upload");
  assert.equal(soundFor("jackIn", { upload: {} }), "upload");
  assert.equal(soundFor("jackIn", { upload: {}, hackJackIn: {} }), "hackJackIn");
  assert.equal(soundFor("alert", { upload: {} }), null);
  for (const key of Object.keys(SOUNDS)) for (const f of SOUNDS[key].files) assert.ok(existsSync(path.join(root, f.replace(`modules/${M}/`, ""))), f);
});

test("a clip JB2A only has in another colour is turned to the one wanted", () => {
  assert.equal(hueTurn("jb2a.energy_strands.range.standard.purple.01", "cyan"), -90);
  assert.equal(hueTurn("jb2a.energy_strands.range.standard.blue", "cyan"), -30);
  assert.equal(hueTurn("jb2a.x.dark_red", "red"), 0);
  assert.equal(hueTurn("jb2a.x.nocolour", "red"), 0);
  // Every JB2A entry the looks ask for is in the free pack's database (checked against JB2A_DnD5e's list).
  const free = ["energy_strands.range.standard", "energy_beam.normal", "shield.01.intro", "shield.01.outro_explode", "extras.tmfx.radar.circle.pulse.01", "shimmer.01", "static_electricity.03", "impact.004",
    "extras.tmfx.outpulse.circle.02", "extras.tmfx.inpulse.circle.01", "flames.01", "soundwave.01", "energy_strands.complete"];
  for (const [k, bases] of Object.entries(JB)) assert.ok(free.includes(bases[0].replace("jb2a.", "")), `${k}: ${bases[0]}`);
  const src = readFileSync(path.join(root, "scripts", "hack", "fx.js"), "utf8");
  for (const m of src.matchAll(/img\("([^"$]+)"\)/g)) assert.ok(existsSync(path.join(root, "assets", "fx", "img", m[1])), m[1]);
});

/* ---------------------------------------- */
/*  The flow                                */
/* ---------------------------------------- */

test("WILL against a Netrunner is 2 at least, before what lowers it: on the card, to eject, against a Neuro-Spike", async () => {
  assert.deepEqual([Rules.resistWill(0, 0), Rules.resistWill(1, 1), Rules.resistWill(5, 5)], [2, 2, 5]);
  assert.deepEqual([Rules.resistWill(0, -1), Rules.resistWill(4, 1), Rules.resistWill(3, -1)], [1, 1, -1], "a penalty still counts, below 2 too");
  assert.equal(Rules.resistWill(0, 6, true), 6, "an effect that sets it: that number");
  const run = netrunner(6);
  const mook = mark("Mook");
  const sheet = (base, now) => {
    mook.actor._source = { system: { stats: { will: { value: base } } } };
    mook.actor.system.stats.will.value = now;
  };
  sheet(0, 0);
  aim(mook.token);
  dice.push(2, 9); // Interface 8 against WILL 2 + 9: lost, and the mook knows
  await Hack.jackIn(run.actor, { token: run.token });
  assert.match(lastCard().content, /Interface 8 against WILL 11/);
  assert.ok(chat.some((m) => /WILL against the Jack In<\/b><p>2 \+ 1d10/.test(m.content)), "the roll's card shows the 2");
  sheet(0, -1);
  assert.equal(Hack.will(mook.actor), 1);
  // Cyberpunk RED's own roll gets it as its STAT.
  const made = [];
  mook.actor.createRoll = () => {
    const roll = { statValue: 0, roll: async () => {}, resultTotal: 0 };
    made.push(roll);
    return roll;
  };
  sheet(0, 0);
  dice.push(5);
  await Hack.eject(mook.actor, run.token.id, { token: mook.token });
  await Hack.spike(mook.actor, null);
  assert.deepEqual(made.map((r) => r.statValue), [2, 2]);
});

test("Jack In: Interface against WILL, a link on the Netrunner, a card, and the pulse to the target", async () => {
  const run = netrunner(6);
  const guard = mark("Guard", { ice: 2 });
  aim(guard.token);
  dice.push(7, 4); // Interface 6 + 7 = 13 against WILL 5 + 4 = 9
  const out = await Hack.jackIn(run.actor, { token: run.token });
  await settle();
  assert.deepEqual(out, { won: true, aware: false, ghosted: false, walls: 2 });
  const link = Hack.state(run.actor).links[guard.token.id];
  assert.deepEqual([link.ghost, link.aware, link.walls, link.scene], [false, false, 2, "scene1"]);
  assert.match(lastCard().content, /Lattice jacks in to Guard/);
  assert.match(lastCard().content, /Interface 13 against WILL 9/);
  assert.match(lastCard().content, /Passwalls up: 2 \(Breach DV8 each\)/);
  assert.equal(lastCard().whisper, undefined);
  assert.ok(files().some((f) => f.includes("energy_strands.range")), "the pulse");
  assert.ok(files().some((f) => f.endsWith("data-ring.webp")), "the ring on the port");
  assert.deepEqual(live.map((e) => e.name), [linkName(run.token.id, guard.token.id)], "the link stays drawn");
  // Twice is once.
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null);
  assert.match(notes.at(-1)[1], /Already jacked in/);
});

test("lose the Jack In and they know: the alert, the trace back, and an Eject button for the target's player", async () => {
  const run = netrunner(6);
  const guard = mark();
  aim(guard.token);
  dice.push(2, 9); // 8 against 14
  const out = await Hack.jackIn(run.actor, { token: run.token });
  assert.equal(out.aware, true);
  assert.match(lastCard().content, /and they know it/);
  assert.match(lastCard().content, /data-ncm-action="hack-eject"/);
  assert.ok(files().some((f) => f.endsWith("reticle-red.webp")), "the alert");
  assert.ok(files().some((f) => f.includes("energy_beam")), "the trace back");
  assert.deepEqual(Hack.intruders(guard.token).map((x) => x.runner.id), [run.token.id]);
  assert.ok(catalog(guard.actor, { token: guard.token }).net.some((e) => e.run === `hack:eject:${run.token.id}`), "Eject on the target's Action HUD");
});

test("Interface 1-2 has to beat the firewall first; failing tells no one", async () => {
  const run = netrunner(2);
  const guard = mark();
  aim(guard.token);
  dice.push(3); // 2 + 3 = 5 against DV6
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null);
  assert.deepEqual(Hack.state(run.actor).links, {});
  assert.match(lastCard().content, /can&#x27;t get through|can't get through/);
  assert.ok(lastCard().whisper?.length, "only the Netrunner's side hears of it");
  assert.equal(beats().length, 0);
});

test("Breach: Self-ICE holds or goes down, and quickhacks wait for the last Passwall", async () => {
  const run = netrunner(6);
  const guard = mark("Guard", { ice: 2 });
  aim(guard.token);
  dice.push(7, 4);
  await Hack.jackIn(run.actor, { token: run.token });
  assert.equal(await Hack.quickhack(run.actor, "qhshortcircuit"), null);
  assert.match(notes.at(-1)[1], /2 Passwalls up/);
  played.length = 0;
  dice.push(2); // 8 against DV8: a tie fails
  assert.deepEqual(await Hack.breach(run.actor), { down: false, broken: false });
  assert.match(lastCard().content, /Self-ICE holds/);
  assert.ok(files().some((f) => f.includes("shield.01.intro")));
  played.length = 0;
  dice.push(5, 5);
  assert.equal((await Hack.breach(run.actor)).down, true);
  assert.ok(files().some((f) => f.includes("shield.01.outro_explode")));
  assert.equal((await Hack.breach(run.actor)).down, true);
  assert.equal(Hack.state(run.actor).links[guard.token.id].walls, 0);
  assert.match(lastCard().content, /Passwalls left: 0/);
  assert.equal(await Hack.breach(run.actor), null);
});

test("a quickhack that lands places its condition as the upload arrives, starts its Cooldown, and tells the target", async () => {
  const run = netrunner(6);
  const guard = mark();
  aim(guard.token);
  game.combat = makeCombat([run.actor, guard.actor], { round: 2, turn: 0 });
  dice.push(7, 4);
  await Hack.jackIn(run.actor, { token: run.token });
  played.length = 0;
  dice.push(5); // 11 against DV8
  const out = await Hack.quickhack(run.actor, "qhshortcircuit");
  await settle();
  assert.deepEqual([out.hit, out.aware, out.condition], [true, true, "qhShortCircuit"]);
  assert.ok(Conditions.has("qhShortCircuit", guard.actor));
  assert.match(chat.find((m) => /runs Short Circuit on Guard/.test(m.content)).content, /Interface 11 against DV8/);
  assert.ok(files().some((f) => f.includes("static_electricity")), "Control's look");
  assert.ok(files().some((f) => f.endsWith("reticle-red.webp")), "they know now");
  assert.equal(Hack.state(run.actor).links[guard.token.id].aware, true);
  // One quickhack per target per Turn, and the Cooldown in Rounds.
  assert.equal(await Hack.quickhack(run.actor, "qhoverheat"), null);
  assert.match(notes.at(-1)[1], /One quickhack per target per Turn/);
  game.combat.turn = 1;
  assert.equal(await Hack.quickhack(run.actor, "qhshortcircuit"), null);
  assert.match(notes.at(-1)[1], /Cooldown for 6 more Rounds/);
  const entry = catalog(run.actor, { token: run.token }).net.find((e) => e.run === "hack:run:qhshortcircuit");
  assert.deepEqual([entry.off, entry.sub], [true, "6 R"]);
  // The condition ending plays the reboot.
  played.length = 0;
  await Conditions.remove("qhShortCircuit", guard.actor);
  await settle();
  assert.ok(files().some((f) => f.includes("outpulse") || f.endsWith("ring-pulse.webp")), "the reboot beat");
});

test("a miss runs the Cooldown and leaves nothing; damage goes straight to HP, less Self-ICE: Defender", async () => {
  const run = netrunner(6);
  const guard = mark("Guard", { defender: true });
  aim(guard.token);
  dice.push(7, 4);
  await Hack.jackIn(run.actor, { token: run.token });
  dice.push(2); // 8 against DV8
  const miss = await Hack.quickhack(run.actor, "qhoverheat");
  assert.equal(miss.hit, false);
  assert.equal(Conditions.has("onFireStrong", guard.actor), false);
  assert.ok(Hack.state(run.actor).cooldowns.qhoverheat);
  dice.push(8); // 14 against DV10
  const hp = guard.actor.system.derivedStats.hp.value;
  const hit = await Hack.quickhack(run.actor, "qhsynapseburnout");
  await settle();
  // The damage isn't rolled for them: the card carries the roll, and nothing is applied until it's rolled and applied.
  assert.deepEqual([hit.damage, hit.soak], ["3d6", 4]);
  assert.equal(guard.actor.system.derivedStats.hp.value, hp);
  const card = chat.find((m) => /Synapse Burnout/.test(m.content) && /hack-damage/.test(m.content)).content;
  assert.match(card, /Self-ICE: Defender takes 4 off/);
  assert.match(card, /data-formula="3d6"/);
  assert.match(card, new RegExp(`data-targets="${guard.token.id}"`));
  dice.push(4, 4, 4); // 3d6 = 12, less 4
  const rolled = await Hack.rollDamage(run.actor, { title: "Synapse Burnout", formula: hit.damage, targets: guard.token.id, soak: hit.soak });
  assert.deepEqual([rolled.total, rolled.faces], [8, [4, 4, 4]]);
  assert.match(chat.at(-2).content, /3d6.*= <b>8<\/b>/s, "the dice are in chat");
  assert.match(chat.at(-1).content, /applyDamage/, "and a card to apply them from");
  assert.equal(guard.actor.system.derivedStats.hp.value, hp, "still nothing applied by itself");
});

test("a Ghost run stays between the GM and the Netrunner until it breaks", async () => {
  const run = netrunner(6);
  const guard = mark("Guard", { ice: 1 });
  aim(guard.token);
  dice.push(7, 4);
  const out = await Hack.jackIn(run.actor, { token: run.token, ghost: true });
  await settle();
  assert.equal(out.ghosted, true);
  assert.ok(lastCard().whisper?.length, "the card is whispered");
  assert.match(lastCard().content, /NET Actions: 2/);
  assert.ok(beats().every((s) => !String(call(s, "file")?.[0]).endsWith("data-ring.webp")), "nothing shows on the target");
  assert.deepEqual(live.map((e) => e.name), [linkName(run.token.id, guard.token.id, true)]);
  assert.deepEqual(live[0].users, [testUsers.gm.id], "the link is drawn for the GM and the Netrunner's players");
  assert.deepEqual(Hack.intruders(guard.token), [], "no Eject for someone who doesn't know");

  // Another player's client gets the beat and doesn't play it.
  played.length = 0;
  asGM(false);
  run.token.document.isOwner = false;
  assert.equal(HackFx.receive({ beat: "upload", runner: run.token.id, target: guard.token.id, scene: "scene1", hit: true, family: "control", ghosted: true, audience: "owners" }), null);
  assert.equal(played.length, 0);
  assert.ok(HackFx.receive({ beat: "upload", runner: run.token.id, target: guard.token.id, scene: "scene1", hit: true, family: "control", audience: "all" }));
  run.token.document.isOwner = true;
  asGM(true);

  // A failed Breach rattles the port: the target wins the roll and the Ghost is broken.
  dice.push(1, 5, 2, 9); // Breach 6+1-5 = 2 against DV6; stay Ghosted 6+2 = 8 against WILL 5+9 = 14
  const b = await Hack.breach(run.actor);
  await settle();
  assert.deepEqual(b, { down: false, broken: true });
  const link = Hack.state(run.actor).links[guard.token.id];
  assert.deepEqual([link.ghost, link.aware], [false, true]);
  assert.deepEqual(live.map((e) => e.name), [linkName(run.token.id, guard.token.id)], "now everyone's link");
});

test("Quiet quickhacks keep a Ghost; anything else breaks it", async () => {
  const run = netrunner(6);
  const guard = mark();
  aim(guard.token);
  dice.push(7, 4);
  await Hack.jackIn(run.actor, { token: run.token, ghost: true });
  played.length = 0;
  dice.push(5);
  const quiet = await Hack.quickhack(run.actor, "qhshortcircuit");
  await settle();
  assert.deepEqual([quiet.hit, quiet.aware, quiet.broken], [true, false, false]);
  assert.ok(chat.find((m) => /runs Short Circuit/.test(m.content)).whisper?.length);
  assert.equal(Hack.state(run.actor).links[guard.token.id].ghost, true);
  assert.ok(!files().some((f) => f.endsWith("reticle-red.webp")), "no alert");
  dice.push(5);
  const loud = await Hack.quickhack(run.actor, "qhoverheat");
  await settle();
  assert.equal(loud.broken, true);
  assert.equal(Hack.state(run.actor).links[guard.token.id].ghost, false);
  assert.equal(chat.find((m) => /runs Overheat/.test(m.content)).whisper, undefined, "a broken Ghost is everyone's news");
  assert.ok(Conditions.has("onFireStrong", guard.actor));
});

test("the target kicks the Netrunner out: the link goes, and so does hacking them for an hour", async () => {
  const run = netrunner(6);
  const guard = mark();
  guard.actor.createRoll = () => ({ roll: async () => {}, resultTotal: 0, total: 0 });
  aim(guard.token);
  dice.push(2, 9);
  await Hack.jackIn(run.actor, { token: run.token });
  const { CPR } = await import("../scripts/cpr.js");
  const real = CPR.skillCheck;
  CPR.skillCheck = async () => ({ total: 16 });
  dice.push(5); // Interface 6 + 5 = 11
  const out = await Hack.eject(guard.actor, run.token.id, { token: guard.token });
  CPR.skillCheck = real;
  await settle();
  assert.deepEqual(out, { ejected: true });
  assert.deepEqual(Hack.state(run.actor).links, {});
  assert.deepEqual(live, []);
  assert.match(lastCard().content, /Guard kicks Lattice out/);
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null);
  assert.match(notes.at(-1)[1], /no hacking them for another 60 min/);
  game.time.worldTime = 3601;
  dice.push(7, 4);
  assert.ok(await Hack.jackIn(run.actor, { token: run.token }));
});

test("a Kirama Entry or Advanced Deck: kicked out, or the link lost, is a safe Jack Out, with no lockout", async () => {
  const run = netrunner(6);
  run.actor.items.get("deck1").name = "Kirama Advanced Deck";
  const guard = mark();
  aim(guard.token);
  dice.push(2, 9);
  await Hack.jackIn(run.actor, { token: run.token });
  const { CPR } = await import("../scripts/cpr.js");
  const real = CPR.skillCheck;
  CPR.skillCheck = async () => ({ total: 16 });
  dice.push(5);
  const out = await Hack.eject(guard.actor, run.token.id, { token: guard.token });
  CPR.skillCheck = real;
  await settle();
  assert.deepEqual(out, { ejected: true });
  assert.deepEqual(Hack.state(run.actor).links, {});
  assert.deepEqual(Hack.state(run.actor).lockouts, {});
  assert.match(lastCard().content, /Kirama Advanced Deck's safety cutouts make it a safe Jack Out/);
  dice.push(7, 4);
  assert.ok(await Hack.jackIn(run.actor, { token: run.token }), "straight back in");

  // Out of range with the setting enforced: dropped, and no lockout either.
  await Settings.set("hackRange", "enforce");
  moveTo(guard.token, 10);
  assert.equal(await Hack.sweep(), 1);
  assert.deepEqual(Hack.state(run.actor).links, {});
  assert.deepEqual(Hack.state(run.actor).lockouts, {});
  assert.doesNotMatch(lastCard().content, /An unsafe Jack Out/);
  assert.match(lastCard().content, /safe Jack Out: no lockout/);
  await Settings.set("hackRange", "off");
});

test("Jack Out takes the link away; the Action HUD lists the steps; the flow can be switched off", async () => {
  const run = netrunner(6);
  const guard = mark("Guard", { ice: 1 });
  aim(guard.token);
  let net = catalog(run.actor, { token: run.token }).net.map((e) => e.run ?? e.key);
  assert.ok(net.includes("hack:jackIn") && net.includes("hack:ghost") && net.includes("hack:run:qhoverheat"));
  assert.ok(catalog(run.actor, { token: run.token }).net.find((e) => e.run === "hack:run:qhoverheat").off, "nothing to hack yet");
  dice.push(7, 4);
  await Hack.run(run.actor, ["jackIn"], { token: run.token });
  net = catalog(run.actor, { token: run.token }).net.map((e) => e.run ?? e.key);
  assert.ok(net.includes(`hack:breach:${guard.token.id}`) && net.includes(`hack:out:${guard.token.id}`));
  await Hack.run(run.actor, ["out", guard.token.id], { token: run.token });
  await settle();
  assert.deepEqual(Hack.state(run.actor).links, {});
  assert.deepEqual(live, []);
  assert.match(lastCard().content, /jacks out of Guard/);
  await Settings.set("hackFlow", false);
  assert.ok(!catalog(run.actor, { token: run.token }).net.some((e) => String(e.key).startsWith("hack:")));
  // Animations off: the flow still runs, nothing is drawn.
  await Settings.set("hackFlow", true);
  await Settings.set("hackFx", false);
  played.length = 0;
  dice.push(7, 4);
  assert.ok(await Hack.jackIn(run.actor, { token: run.token }));
  assert.equal(played.length, 0);
});

test("a quickhack is known by its name too: a Program with no flag, a Cybersuite's built-in one; an empty deck says so", async () => {
  const bare = { _id: "p1", name: "Cyberpsychosis", type: "program", flags: {} };
  const q = Rules.quickhackOf(bare);
  assert.deepEqual([q.key, q.family, q.dv, q.cooldown, q.condition], ["cyberpsychosis", "ultimate", 14, "1 hour", "qhCyberpsychosis"]);
  assert.equal(Rules.quickhackOf({ name: "Cyberpsychosis", type: "gear", flags: {} }), null, "a Program, not anything by that name");
  assert.equal(Rules.quickhackNamed("Short Circuit").id, "builtin-shortcircuit");
  for (const [key, row] of Object.entries(Rules.QUICKHACKS)) assert.ok(Rules.hackKey(key) === key && row.length === 5 && row[1] >= 6, key);

  const actor = makeActor({ name: "Bare", system: { roleInfo: { activeNetRole: "roleNet" } } }, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank: 6 } },
    { _id: "spare", name: "Old deck", type: "cyberdeck", system: { equipped: "owned", isInstalled: true, installedItems: { list: [] } } },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: ["p1"] } } },
    bare
  ]);
  const token = makeToken(actor);
  assert.equal(Hack.rig(actor).deck.id, "deck1", "the deck that's equipped, before one that's only installed");
  const entry = catalog(actor, { token }).net.find((e) => e.run === "hack:run:p1");
  assert.ok(entry && entry.off && /Jack In first/.test(entry.sub) && /qh-cyberpsychosis\.svg$/.test(entry.img));

  // Neon At Home says what the Cybersuite has built in.
  game.modules.set(HOME, { id: HOME, active: true, api: { rig: () => ({ builtIn: [{ name: "Overheat" }, { name: "Cyberpsychosis" }] }) } });
  try {
    assert.deepEqual(Hack.rig(actor).hacks.map((h) => h.id), ["p1", "builtin-overheat"], "the slotted one isn't listed twice");
    const guard = mark("Guard");
    aim(guard.token);
    dice.push(7, 4, 9);
    await Hack.run(actor, ["jackIn"], { token });
    const out = await Hack.run(actor, ["run", "builtin-overheat"], { token });
    await settle();
    assert.equal(out.hit, true);
    assert.ok(Conditions.has("onFireStrong", guard.actor));
    assert.ok(Hack.state(actor).cooldowns["builtin-overheat"]);
  } finally {
    game.modules.delete(HOME);
  }

  const empty = makeActor({ name: "Empty" }, [{ _id: "d", name: "Cyberdeck (Poor)", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: [] } } }]);
  const none = catalog(empty, { token: makeToken(empty) }).net.find((e) => e.key === "hack:none");
  assert.ok(none?.off && none.sub === "Cyberdeck (Poor)");
});

test("what each quickhack does: Scannerz tells only the Netrunner, deck Hardware stops some, a Heat Sink halves Cooldowns, Needs are checked", async () => {
  assert.equal(Rules.meetsNeed("rebootoptics", []), null, "a Mook with no chrome listed: can't tell");
  assert.equal(Rules.meetsNeed("rebootoptics", [{ type: "cyberware", name: "Cyberarm", system: { isInstalled: true } }]), false);
  assert.equal(Rules.meetsNeed("rebootoptics", [{ type: "cyberware", name: "Cybereye", system: { isInstalled: true } }]), true);
  assert.equal(Rules.meetsNeed("qkrash", []), false);
  assert.equal(Rules.meetsNeed("overheat", []), null);
  assert.equal(Rules.shieldAgainst("puppet", [{ type: "itemUpgrade", name: "Override Lock" }]), "Override Lock");
  assert.equal(Rules.shieldAgainst("overheat", [{ type: "itemUpgrade", name: "Override Lock" }]), null);
  assert.deepEqual([Rules.cooled(6, true), Rules.cooled(1, true), Rules.cooled("1 hour", true), Rules.cooled("single use", true), Rules.cooled(6, false)], [3, 1, "30 min", "single use", 6]);

  const run = netrunner(6);
  const guard = mark("Guard", { ice: 0 });
  guard.actor.items.set("arm", { id: "arm", name: "Cyberarm", type: "cyberware", system: { isInstalled: true } });
  guard.actor.items.set("lock", { id: "lock", name: "Heat Diffuser", type: "itemUpgrade", system: {} });
  aim(guard.token);
  dice.push(7, 4);
  await Hack.run(run.actor, ["jackIn"], { token: run.token });
  assert.equal(/netrunning\.svg/.test(chat.at(-1).content) && /modules\/cpr-neon-combat-manager\/assets\/icons\/netrunning/.test(chat.at(-1).content), false, "the card's picture is one that exists");
  chat.length = 0;
  dice.push(9);
  await Hack.run(run.actor, ["run", "qhscannerz"], { token: run.token });
  await settle();
  const scan = chat.find((m) => /what's in Guard/i.test(m.content));
  assert.ok(scan && /Cyberarm/.test(scan.content) && scan.whisper?.length, "whispered: the Netrunner's and the GM's");
  // Heat Diffuser: Overheat lands and does nothing.
  game.time.worldTime += 3600;
  dice.push(9);
  const out = await Hack.run(run.actor, ["run", "qhoverheat"], { token: run.token });
  await settle();
  assert.equal(out.hit, true);
  assert.equal(out.condition, null);
  assert.equal(Conditions.has("onFireStrong", guard.actor), false);
  assert.match(lastCard().content, /Heat Diffuser stops it/);
});

test("the rest by itself: Memory Wipe calms the Ladder, Contagion jumps, Hardware adds to rolls, Cyberpsychosis ends in Humanity Loss", async () => {
  assert.deepEqual(Rules.rollMods("limbseize", ["Rocklin Limb Exploit", "Raven Heat Sink"]), [{ value: 2, source: "Rocklin Limb Exploit" }]);
  assert.deepEqual(Rules.rollMods("overheat", ["Rocklin Limb Exploit", "Kiroshi Backdoor"]), []);
  assert.equal(Rules.rollMods("ghost", ["Zetatech Ghost Protocol"])[0].value, 2);
  assert.equal(Rules.rollMods("eject", ["QKRASH Net"])[0].value, 2);
  assert.deepEqual([Rules.dvBonus("limbseize", [{ type: "itemUpgrade", name: "Partition Wall" }]), Rules.dvBonus("overheat", [{ type: "itemUpgrade", name: "Partition Wall" }]), Rules.dvBonus("limbseize", [])], [2, 0, 0]);
  // Every quickhack with a Needs entry, the two that need the target's deck included (Ch06).
  const wall = [{ type: "itemUpgrade", name: "Partition Wall" }];
  assert.deepEqual(["weaponglitch", "speedwarecrash", "framelock", "poisonpointers", "qkrash", "shortcircuit"].map((k) => Rules.dvBonus(k, wall)), [2, 2, 2, 2, 2, 0]);
  // A Kirama Entry or Advanced Deck: an unsafe Jack Out counts as safe (not the Training Deck).
  assert.deepEqual(["Kirama Entry Deck", "Kirama Advanced Deck", "Kirama Training Deck", "Cyberdeck"].map((name) => Rules.safeExit({ name })), [true, true, false, false]);
  assert.equal(Rules.safeExit(null), false);
  assert.deepEqual([Rules.spread("contagion", []), Rules.spread("overheat", ["Spreader"]), Rules.spread("overheat", [])], [2, 1, 0]);
  assert.deepEqual(["unaware", "suspicious", "searching", "alert"].map(Rules.wipeCalms), [false, true, true, false]);

  const extra = [qh("Contagion", "Combat", 10, 10, false), qh("Memory Wipe", "Covert", 10, 10, true), qh("Limb Seize", "Control", 10, 10, true, "Cyberarm"), qh("Cyberpsychosis", "Ultimate", 14, "1 hour", false)];
  const hw = [{ _id: "hw1", name: "Rocklin Limb Exploit", type: "itemUpgrade" }, { _id: "hw2", name: "Militech Overclock", type: "itemUpgrade" }];
  const actor = makeActor({ name: "Lattice", system: { roleInfo: { activeNetRole: "roleNet" } } }, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank: 6 } },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: [...extra, ...hw].map((h) => h._id) } } },
    ...extra, ...hw
  ]);
  const token = makeToken(actor);
  const guard = mark("Guard", { squares: 3 });
  const near = mark("Near", { squares: 4 });
  const iced = mark("Iced", { ice: 1, squares: 4 });
  const far = mark("Far", { squares: 9 });
  assert.deepEqual(Hack.nearby(guard.token, token).map((t) => t.name), ["Near"], "within 4m of the target, no Self-ICE, not the Netrunner");
  aim(guard.token);
  dice.push(7, 4);
  await Hack.run(actor, ["jackIn"], { token });

  // Limb Seize: 6 + 3, +2 from the Rocklin = 11 beats DV10.
  dice.push(3);
  let out = await Hack.run(actor, ["run", "qhlimbseize"], { token });
  await settle();
  assert.equal(out.hit, true);
  assert.match(lastCard().content, /Rocklin Limb Exploit \+2/);

  // Contagion, overclocked: 1d6 + 1d6, the same to whoever's picked; the heat costs the Netrunner 1.
  const picker = Hack.pickOthers;
  Hack.pickOthers = async (candidates, max) => candidates.slice(0, max);
  try {
    game.time.worldTime += 600;
    const hp = () => [guard, near, iced, far, { actor }].map((x) => x.actor.system.derivedStats.hp.value);
    const before = hp();
    dice.push(9);
    out = await Hack.run(actor, ["run", "qhcontagion"], { token });
    await settle();
    assert.deepEqual([out.damage, out.others], ["2d6", [near.token.id]]);
    assert.deepEqual(hp().map((v, i) => before[i] - v), [0, 0, 0, 0, 1], "only the deck's heat lands by itself");
    assert.match(lastCard().content, new RegExp(`data-targets="${guard.token.id},${near.token.id}"`), "one roll for everyone it reached");
    assert.match(lastCard().content, /It jumps to: Near/);
  } finally {
    Hack.pickOthers = picker;
  }

  // Memory Wipe: Searching drops to Suspicious; at Alert it does nothing.
  const { Ladder } = await import("../scripts/roller/ladder.js");
  await Settings.set("awarenessLadder", true);
  game.combat = makeCombat([actor, guard.actor]);
  await Ladder.set(game.combat, "searching");
  dice.push(9);
  await Hack.run(actor, ["run", "qhmemorywipe"], { token });
  await settle();
  assert.equal(Ladder.level(game.combat), "suspicious");
  assert.equal((await Hack._ladder(-1, { wipe: true })).after, "unaware");
  await Ladder.set(game.combat, "alert");
  assert.equal((await Hack._ladder(-1, { wipe: true })).after, "alert");
  game.combat = null;

  // Cyberpsychosis running out (not taken off by hand): 2d6 Humanity Loss.
  const hum = () => guard.actor.system.derivedStats.humanity.value;
  const had = hum();
  dice.push(4, 3);
  Hooks.callAll(`${M}.conditionExpired`, guard.actor, { id: "qhCyberpsychosis" });
  await settle();
  assert.equal(had - hum(), 7);
  Hooks.callAll(`${M}.conditionExpired`, guard.actor, { id: "qhSlow" });
  await settle();
  assert.equal(had - hum(), 7);
});

test("a Cybersuite's perk rides on the rolls it's for (pure)", () => {
  const worn = (name) => [{ type: "cyberware", name, system: { isInstalled: true } }];
  assert.equal(Rules.suiteOf([{ type: "cyberware", name: "Militech Tunneler", system: { isInstalled: false } }]), null, "installed, not just owned");
  const s = (name) => Rules.suiteOf(worn(name));
  const v = (suite, c) => Rules.suiteMods(suite, c).reduce((n, m) => n + m.value, 0);
  assert.deepEqual([v(s("Militech Tunneler"), { step: "jackIn" }), v(s("Militech Tunneler"), { step: "quickhack" })], [1, 0]);
  assert.deepEqual([v(s("Kang Tao Circuit Breaker"), { step: "quickhack", target: "person" }), v(s("Kang Tao Circuit Breaker"), { step: "breach", target: "vehicle" }), v(s("Kang Tao Circuit Breaker"), { step: "control", target: "device" })], [-1, 2, 2]);
  assert.deepEqual([v(s("NetWatch Data Ranger"), { step: "quickhack", netrunner: true }), v(s("NetWatch Data Ranger"), { step: "quickhack" })], [1, 0]);
  assert.deepEqual([v(s("Arasaka Nagamasa"), { step: "quickhack", first: true, unseen: true }), v(s("Arasaka Nagamasa"), { step: "quickhack", first: false, unseen: true }), v(s("Arasaka Nagamasa"), { step: "quickhack", first: true, unseen: false })], [2, 0, 0]);
  assert.deepEqual([Rules.watchdog(worn("Polska Watchdog")), Rules.watchdog(worn("Zetatech Poolshark"))], [2, 0]);
  const hot = s("Zetatech Byteforce");
  assert.deepEqual([Rules.fries(hot, 10, 8), Rules.fries(hot, 11, 8), Rules.fries(hot, 8, 8), Rules.fries(null, 10, 8)], [true, false, false, false]);
  assert.equal(Rules.driveLink(["Drive Link"])[0].value, 2);
  const ice = Rules.vehicleIce([{ type: "itemUpgrade", name: "Adaptive ICE" }, { type: "itemUpgrade", name: "Zap Feedback" }, { type: "itemUpgrade", name: "Counter-Breach" }]);
  assert.deepEqual([ice.breachDv, ice.bite, ice.disconnect, ice.counterhack], [2, "1d6+2", true, false]);
  assert.equal(Rules.driveIce([{ type: "itemUpgrade", name: "Drive-ICE" }, { type: "itemUpgrade", name: "Drive-ICE" }, { type: "itemUpgrade", name: "Drive-ICE", system: { amount: 3 } }]), 3, "three at most");
  for (const key of Object.keys(Rules.VEHICLE_HACKS)) assert.equal(Rules.quickhackNamed(key).vehicle, true, key);
});

test("hacking a vehicle: against the driver, Drive-ICE and Vehicle ICE, vehicle quickhacks only, and a Manual System Reboot", async () => {
  const VAS = "mmutons-cyberpunk-red-vas";
  const vq = (name) => ({ _id: `qh${Rules.hackKey(name)}`, name, type: "program", flags: { [HOME]: { quickhack: { dv: Rules.VEHICLE_HACKS[Rules.hackKey(name)][0], cooldown: Rules.VEHICLE_HACKS[Rules.hackKey(name)][1], quiet: false, vehicle: true, needs: "" } } } });
  const progs = [vq("Engine Kill"), vq("Neuro-Spike"), qh("Overheat", "Combat", 8, 6, false)];
  const hw = [{ _id: "hw1", name: "Drive Link", type: "itemUpgrade" }];
  const actor = makeActor({ name: "Lattice", system: { roleInfo: { activeNetRole: "roleNet" } } }, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank: 6 } },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: [...progs, ...hw].map((h) => h._id) } } },
    ...progs, ...hw
  ]);
  const token = makeToken(actor);
  const wheel = makeActor({ name: "Wheelman" }, [{ _id: "lvt", name: "Land Vehicle Tech", type: "skill", system: { level: 6 } }]);
  wheel.uuid = `Actor.${wheel.id}`;
  const car = makeActor({ name: "Thorton Galena", type: "mook" }, [{ _id: "di", name: "Drive-ICE", type: "itemUpgrade" }, { _id: "zf", name: "Zap Feedback", type: "itemUpgrade" }]);
  car.flags[VAS] = { positions: [{ id: "s1", order: 0, occupants: [wheel.uuid] }] };
  const carTok = makeToken(car, { x: 300 });
  const prevFrom = globalThis.fromUuidSync;
  globalThis.fromUuidSync = (uuid) => (uuid === wheel.uuid ? wheel : prevFrom?.(uuid) ?? null);
  const prevCheck = (await import("../scripts/cpr.js")).CPR.skillCheck;
  const { CPR } = await import("../scripts/cpr.js");
  try {
    assert.equal(Hack.driver(car), wheel);
    aim(carTok);
    // Jack In: Interface 6 + 7 against the driver's WILL 5 + 4.
    dice.push(7, 4);
    const inn = await Hack.run(actor, ["jackIn"], { token });
    assert.deepEqual([inn.won, inn.walls], [true, 1]);
    assert.equal(Hack.state(actor).links[carTok.id].vehicle, true);
    assert.match(lastCard().content, /At the wheel: Wheelman/);
    // A failed Breach: 6 + 1 - (the 1 explodes down: 1 - 3) ... keep it simple: 6 + 2, +2 Drive Link = 10 beats DV6.
    const hp = actor.system.derivedStats.hp.value;
    dice.push(2);
    assert.deepEqual(await Hack.run(actor, ["breach", carTok.id], { token }), { down: true, broken: false });
    assert.match(lastCard().content, /Drive Link \+2/);
    assert.equal(actor.system.derivedStats.hp.value, hp, "the ICE only bites a Breach that fails");
    // A Neuroport quickhack doesn't run on a car.
    assert.equal(await Hack.run(actor, ["run", "qhoverheat"], { token }), null);
    assert.ok(notes.some((n) => /takes a vehicle quickhack/.test(n.message ?? n)));
    // Engine Kill: 6 + 5 + 2 beats DV10; the car gains the condition, and the driver's card has the reboot.
    dice.push(5);
    const out = await Hack.run(actor, ["run", "qhenginekill"], { token });
    await settle();
    assert.equal(out.hit, true);
    assert.ok(Conditions.has("vhEngineKill", car));
    // The driver's HUD offers the reboot; it clears the car and throws the Netrunner out.
    const wheelTok = makeToken(wheel, { x: 300 });
    assert.ok(Hack.entries(wheel, wheelTok).some((e) => e.run === `hack:reboot:${carTok.id}`));
    CPR.skillCheck = async () => ({ total: 15 });
    const re = await Hack.reboot(wheel, carTok.id);
    await settle();
    assert.equal(re.ok, true);
    assert.equal(Conditions.has("vhEngineKill", car), false);
    assert.deepEqual(Hack.state(actor).links, {});

    // Parked: no roll at all, and nobody knows.
    car.flags[VAS].positions[0].occupants = [];
    chat.length = 0;
    const parked = await Hack.run(actor, ["jackIn"], { token });
    assert.deepEqual([parked.won, parked.aware], [true, false]);
    assert.match(lastCard().content, /Parked/);
    // A Breach that fails: 6 + 2 - ... roll 1 then 5: 6 + (1 - 5) + 2 = 4 against DV6, and Zap Feedback takes 2.
    await Hack._write(actor, { [`flags.${M}.hack.links.${carTok.id}.walls`]: 1 });
    dice.push(1, 5);
    const fail = await Hack.run(actor, ["breach", carTok.id], { token });
    assert.equal(fail.down, false);
    assert.equal(hp - actor.system.derivedStats.hp.value, 2);
  } finally {
    globalThis.fromUuidSync = prevFrom;
    CPR.skillCheck = prevCheck;
  }
});

test("loose ends: what a vehicle is and has, drones, the Byteforce's reroll, a Need that isn't there", async () => {
  const seats = (skills) => [{ skills }];
  assert.deepEqual([Rules.vehicleKind(seats("Pilot Air Vehicle, Evasion")), Rules.vehicleKind(seats("Pilot Sea Vehicle, Sea Vehicle Tech")), Rules.vehicleKind(seats("Drive Land Vehicle")), Rules.vehicleKind(seats("Evasion"))], ["air", "sea", "land", null]);
  assert.deepEqual([Rules.rebootSkill("air"), Rules.rebootSkill("sea"), Rules.rebootSkill(null)], ["Air Vehicle Tech", "Sea Vehicle Tech", null]);
  assert.deepEqual([Rules.vehicleNeed("flightdisruptor", { kind: "land" }), Rules.vehicleNeed("flightdisruptor", { kind: "air" }), Rules.vehicleNeed("flightdisruptor", {})], [false, true, null]);
  assert.deepEqual([Rules.vehicleNeed("hydraulicleak", { kind: "sea" }), Rules.vehicleNeed("bilgeflood", { kind: "air" })], [true, false]);
  assert.deepEqual([Rules.vehicleNeed("reverseping", { text: "Upgrades: Communications Center" }), Rules.vehicleNeed("reverseping", { text: "Upgrades: NOS" }), Rules.vehicleNeed("reverseping", {})], [true, false, null]);
  assert.deepEqual([Rules.vehicleNeed("onboardhijack", { weapons: 1 }), Rules.vehicleNeed("onboardhijack", { text: "Onboard Machine Gun" }), Rules.vehicleNeed("selfeject", { text: "NOS" }), Rules.vehicleNeed("neurospike", { driver: false })], [true, true, null, false]);
  assert.deepEqual([Rules.isDrone({ name: "Nomad Scout Drone" }), Rules.isDrone({ name: "Rex", folder: { name: "Drones" } }), Rules.isDrone({ name: "Androne" })], [true, true, false]);

  // Dice one by one; the lowest again, and the new roll kept (even when it's worse).
  const rolls = [5, 2, 6, 1];
  const die = async () => rolls.shift();
  assert.deepEqual(await Rules.rollDice("3d6", die, { rerollLowest: true }), { total: 12, rerolled: { was: 2, now: 1 } });
  assert.deepEqual(await Rules.rollDice("2", die), { total: 2, rerolled: null });

  // A Byteforce runner Short Circuits a drone: 3d6 to it, the lowest die again, +2 from... nothing: the Byteforce has no bonus.
  const progs = [qh("Short Circuit", "Control", 8, 6, true), qh("Limb Seize", "Control", 10, 10, true, "Cyberarm")];
  const actor = makeActor({ name: "Lattice", system: { roleInfo: { activeNetRole: "roleNet" } } }, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank: 6 } },
    { _id: "suite", name: "Zetatech Byteforce", type: "cyberware", system: { isInstalled: true } },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: progs.map((h) => h._id) } } },
    ...progs
  ]);
  const token = makeToken(actor);
  const drone = mark("Nomad Scout Drone");
  aim(drone.token);
  dice.push(7, 4);
  await Hack.run(actor, ["jackIn"], { token });
  const hp = drone.actor.system.derivedStats.hp.value;
  // Interface 6 + 9 = 15 against DV8 (no fry); 3d6 = 4, 1, 6, and the 1 again as a 5: 15.
  dice.push(9);
  const out = await Hack.run(actor, ["run", "qhshortcircuit"], { token });
  await settle();
  assert.deepEqual([out.hit, out.condition, out.damage], [true, null, "3d6"]);
  assert.equal(hp - drone.actor.system.derivedStats.hp.value, 0);
  assert.match(lastCard().content, /data-reroll="1"/);
  dice.push(4, 1, 6, 5);
  const rolled = await Hack.rollDamage(actor, { title: "Short Circuit", formula: out.damage, targets: drone.token.id, reroll: true });
  assert.deepEqual([rolled.total, rolled.rerolled], [15, { was: 1, now: 5 }]);

  // A player's Limb Seize on someone whose listed chrome has no cyberarm: stopped, no roll, no Cooldown.
  const guard = mark("Guard");
  guard.actor.items.set("eye", { id: "eye", name: "Cybereye", type: "cyberware", system: { isInstalled: true } });
  aim(guard.token);
  dice.push(7, 4);
  await Hack.jackIn(actor, { token });
  asGM(false);
  chat.length = 0;
  assert.equal(await Hack.quickhack(actor, "qhlimbseize", guard.token.id, { token }), null);
  assert.equal(chat.length, 0);
  assert.equal(Hack.state(actor).cooldowns.qhlimbseize, undefined);
  asGM(true);
});

test("without JB2A the module's own art carries every beat", async () => {
  jb2aDb = [];
  Core.clearCache();
  const run = netrunner(6);
  const guard = mark("Guard", { ice: 1 });
  for (const [beat, ctx] of [["jackIn", { aware: true }], ["breach", { down: true }], ["breach", { down: false }], ["upload", { hit: true, family: "ultimate" }], ["upload", { hit: false }], ["eject", {}], ["jackOut", {}]]) {
    played.length = 0;
    assert.ok(HackFx.send(beat, { runner: run.token.id, target: guard.token.id, ...ctx }), beat);
    assert.ok(beats().length >= 1, beat);
    assert.ok(files().every((f) => f.includes(`modules/${M}/assets/fx/img/`)), beat);
  }
});

/* ---------------------------------------- */
/*  Chrome that runs                        */
/* ---------------------------------------- */

test("chrome is read off its name: a Sandevistan, Berserk, and whose Operating System it is", () => {
  assert.deepEqual(chromeKind("Sandevistan"), { kind: "sandevistan", os: null });
  assert.deepEqual(chromeKind("Sandevistan Overdrive System (SOS)"), { kind: "sandevistan", os: null });
  assert.deepEqual(chromeKind("MILITECH ‘FALCON’ OS"), { kind: "sandevistan", os: "falcon" });
  assert.deepEqual(chromeKind("Militech 'Apogee' OS"), { kind: "sandevistan", os: "apogee" });
  assert.deepEqual(chromeKind("ZETATECH ‘REFLEX-PLUS’ OS"), { kind: "sandevistan", os: "reflexplus" });
  assert.deepEqual(chromeKind("QIANT ‘WARP DANCER’ OS"), { kind: "sandevistan", os: "warpdancer" });
  assert.deepEqual(chromeKind("BIODYNE ‘BERSERKER’ OS"), { kind: "berserk", os: "berserker" });
  assert.deepEqual(chromeKind("Berserk"), { kind: "berserk", os: null });
  assert.deepEqual(chromeKind("Kerenzikov"), { kind: "kerenzikov", os: null });
  assert.equal(chromeKind("ARASAKA ‘SHADOW’ OS"), null, "a deck's OS isn't speedware");
  assert.equal(chromeKind("Cybereye"), null);
  // Every Operating System has its running condition and its colour.
  const conds = chromeConditions();
  for (const [kind, words] of Object.entries(OS)) {
    for (const w of words) {
      const os = w.replace(/[^a-z]/g, "");
      assert.ok(conds.some((c) => c.kind === kind && c.os === os), `${w} condition`);
      assert.notEqual(tintOf(kind, os), tintOf(kind, true), `${w} colour`);
    }
  }
  assert.equal(conds.length, 11);
  const items = [{ name: "Sandevistan", type: "cyberware", installed: true, effects: [{ name: "Sandevistan (active)", disabled: false }] }, { name: "MILITECH ‘FALCON’ OS", type: "cyberware", installed: true }];
  assert.equal(conditionFor(items, "sandevistan", conds).id, "chromeFalcon");
  assert.equal(conditionFor(items.slice(0, 1), "sandevistan", conds).id, "chromeSandevistan");
  assert.equal(conditionFor([], "berserk", conds).id, "chromeBerserk");
  assert.deepEqual(chromeState(items), { sandevistan: true });
  assert.deepEqual(withoutGiven([{ key: "bonuses.initiative", value: 3 }, { key: "system.stats.ref.value", value: 1 }], ["bonuses.initiative"]), [{ key: "system.stats.ref.value", value: 1 }]);
});

test("Berserk from the macro: the condition, the token's red look and a burst; it all goes when the condition does", async () => {
  const actor = makeActor({ name: "Stop Sign" }, [{ name: "Berserk", type: "cyberware", system: { isInstalled: true } }, { name: "MILITECH ‘BALDUR’ OS", type: "cyberware", system: { isInstalled: true } }]);
  const token = makeToken(actor);
  await NeonFX.activate("berserk", [token]);
  await settle();
  assert.ok(Conditions.has("chromeBaldur", actor), "their Operating System's condition");
  assert.equal(token.document.flags[M].fx.berserk, "baldur");
  assert.ok(live.some((e) => e.name === `ncm-fx-berserk-${token.id}`), "the look while it runs");
  assert.ok(beats().length >= 2, "the burst as it kicks in");
  assert.ok(sounds.some((f) => String(f).includes("berserk-activate")), "and its surge");
  await Conditions.remove("chromeBaldur", actor);
  await settle();
  assert.equal(token.document.flags[M].fx.berserk, undefined);
  assert.ok(sounds.some((f) => String(f).includes("berserk-deactivate")), "winding down");
  assert.ok(!live.some((e) => e.name === `ncm-fx-berserk-${token.id}`));
});

test("a Sandevistan switched on and off again and again leaves Initiative where it was (chrome and its Operating System both switch)", async () => {
  await Settings.set("fxChrome", true);
  const actor = makeActor({ name: "Rogue" }, [
    { _id: "sande", name: "Sandevistan", type: "cyberware", system: { isInstalled: true } },
    { _id: "falcon", name: "MILITECH ‘FALCON’ OS", type: "cyberware", system: { isInstalled: true } }
  ]);
  const token = makeToken(actor);
  const mk = (item, id, name) => {
    const sw = { documentName: "ActiveEffect", id, name, disabled: true, changes: [{ key: "bonuses.initiative", value: "3" }], parent: item, statuses: new Set(), flags: {},
      async update(u) {
        Object.assign(this, u);
        Hooks.callAll("updateActiveEffect", this, u, {}, game.user.id);
      } };
    item.effects = [sw];
    item.documentName = "Item";
    return sw;
  };
  const a = mk(actor.items.get("sande"), "sw1", "Sandevistan (active)");
  const b = mk(actor.items.get("falcon"), "sw2", "Falcon OS (active)");
  // Every write takes a trip to the server, as it does at the table.
  const lag = (obj, fn) => {
    const real = obj[fn].bind(obj);
    obj[fn] = async (...args) => {
      await settle(4);
      return real(...args);
    };
  };
  lag(actor, "createEmbeddedDocuments");
  lag(actor, "deleteEmbeddedDocuments");
  lag(a, "update");
  lag(b, "update");
  const combat = makeCombat([actor]);
  game.combat = combat;
  const cb = combat.turns[0];
  lag(cb, "update");
  const start = cb.initiative;
  let up = null;
  for (let i = 0; i < 4; i++) {
    await NeonFX.activate("sandevistan", [token]);
    await settle(120);
    assert.equal(a.disabled, true, "the bare Sandevistan's switch stays off under an Operating System");
    assert.equal(b.disabled, false);
    assert.equal(Chrome.running(actor, "sandevistan")?.id, "chromeFalcon", `on, time ${i + 1}`);
    up ??= cb.initiative;
    assert.ok(up > start, "up while it runs");
    assert.equal(cb.initiative, up, `the same bonus, time ${i + 1}`);
    await NeonFX.activate("sandevistan", [token]);
    await settle(120);
    assert.equal(a.disabled, true);
    assert.equal(b.disabled, true);
    assert.equal(Chrome.running(actor, "sandevistan"), null, `off, time ${i + 1}`);
    assert.equal(cb.initiative, start, `back where it was, time ${i + 1}`);
  }
  assert.equal(Conditions.effects(actor, "chromeFalcon").length, 0);

  // The sum itself: on twice adds once, off twice takes back once.
  const { initiativeMove } = await import("../scripts/neonfx/chrome.js");
  assert.deepEqual(initiativeMove({ initiative: 12, had: undefined, bonus: 6, on: true }), { initiative: 18, keep: 6 });
  assert.equal(initiativeMove({ initiative: 18, had: 6, bonus: 6, on: true }), null, "already in");
  assert.deepEqual(initiativeMove({ initiative: 18, had: 6, bonus: 6, on: false }), { initiative: 12, keep: 0 });
  assert.equal(initiativeMove({ initiative: 12, had: 0, bonus: 6, on: false }), null, "already taken back");
  assert.deepEqual(initiativeMove({ initiative: 20, had: undefined, bonus: 6, on: false }), { initiative: 14, keep: 0 }, "rolled while it ran");
  assert.equal(initiativeMove({ initiative: null, had: undefined, bonus: 6, on: true }), null, "not rolled yet");
});

test("an Operating System fitted in its chrome (an Item Upgrade) runs as itself: the Apogee's condition and switch, not the bare Sandevistan's on top", async () => {
  await Settings.set("fxChrome", true);
  const actor = makeActor({ name: "V" }, [
    { _id: "sande", name: "Sandevistan", type: "cyberware", system: { isInstalled: true, installedItems: { list: ["apogee"] } } },
    { _id: "apogee", name: "Militech 'Apogee' OS", type: "itemUpgrade", system: { type: "cyberware", isInstalled: true } },
    { _id: "spare", name: "Militech ‘Falcon’ OS", type: "itemUpgrade", system: { type: "cyberware" } }
  ]);
  const token = makeToken(actor);
  const mk = (id, sid, name, changes) => {
    const item = actor.items.get(id);
    const sw = { documentName: "ActiveEffect", id: sid, name, disabled: true, changes, parent: item, statuses: new Set(), flags: {},
      async update(u) {
        Object.assign(this, u);
        Hooks.callAll("updateActiveEffect", this, u, {}, game.user.id);
      } };
    item.effects = [sw];
    item.documentName = "Item";
    return sw;
  };
  const base = mk("sande", "sw1", "Sandevistan (active)", [{ key: "bonuses.initiative", value: "3" }]);
  const os = mk("apogee", "sw2", "Militech 'Apogee' OS (active)", [{ key: "bonuses.aimedShot", value: "2" }, { key: "bonuses.initiative", value: "6" }]);
  const spare = mk("spare", "sw3", "Militech ‘Falcon’ OS (active)", [{ key: "bonuses.initiative", value: "4" }]);
  assert.deepEqual(Chrome.fitted(actor).map((i) => i.id).sort(), ["apogee", "sande"], "an Operating System lying in the gear isn't fitted");
  assert.deepEqual(Chrome.switches(actor, "sandevistan"), [os]);
  const combat = makeCombat([actor]);
  game.combat = combat;
  const cb = combat.turns[0];
  const start = cb.initiative;

  await NeonFX.activate("sandevistan", [token]);
  await settle(40);
  assert.equal(Chrome.running(actor, "sandevistan")?.id, "chromeApogee");
  assert.equal(Conditions.has("chromeSandevistan", actor), false, "not the bare Sandevistan's");
  assert.equal(os.disabled, false);
  assert.equal(base.disabled, true, "the Apogee's +6 stands in for the Sandevistan's +3");
  assert.equal(spare.disabled, true);
  assert.equal(cb.initiative, start + 6);
  assert.equal(token.document.flags[M].fx.sandevistan, "apogee");

  await NeonFX.activate("sandevistan", [token]);
  await settle(40);
  assert.equal(Chrome.running(actor, "sandevistan"), null);
  assert.equal(os.disabled, true);
  assert.equal(cb.initiative, start);

  // Switched on by hand at the bare Sandevistan: the Apogee's takes over.
  await base.update({ disabled: false });
  await settle(40);
  assert.equal(Chrome.running(actor, "sandevistan")?.id, "chromeApogee");
  assert.equal(os.disabled, false);
  assert.equal(base.disabled, true);
  assert.equal(cb.initiative, start + 6);
  await Conditions.remove("chromeApogee", actor);
  await settle(40);
  assert.equal(os.disabled, true);
  assert.equal(cb.initiative, start);
});

test("a Sandevistan's \"(active)\" effect, the condition and Initiative move together, and nothing counts twice", async () => {
  const actor = makeActor({ name: "Fury" }, [{ _id: "sande", name: "Sandevistan", type: "cyberware", system: { isInstalled: true } }]);
  const token = makeToken(actor);
  const item = actor.items.get("sande");
  const sw = { documentName: "ActiveEffect", id: "sw1", name: "Sandevistan (active)", disabled: true, changes: [{ key: "bonuses.initiative", value: "3" }], parent: item, statuses: new Set(), flags: {},
    async update(u) {
      Object.assign(this, u);
      Hooks.callAll("updateActiveEffect", this, u, {}, game.user.id);
    } };
  item.effects = [sw];
  item.documentName = "Item";
  const combat = makeCombat([actor]);
  game.combat = combat;
  const cb = combat.turns[0];
  assert.equal(cb.initiative, 20);

  await sw.update({ disabled: false });
  await settle(20);
  assert.ok(Conditions.has("chromeSandevistan", actor));
  const effect = Conditions.effects(actor, "chromeSandevistan")[0];
  assert.ok(!effect.changes.some((c) => c.key === "bonuses.initiative"), "the item's effect already gives the +3");
  assert.equal(cb.initiative, 23, "their place in the fight moves up");
  assert.equal(token.document.flags[M].fx.sandevistan, true);

  // The condition running out switches the chrome off again.
  await Conditions.remove("chromeSandevistan", actor);
  await settle(20);
  assert.equal(sw.disabled, true);
  assert.equal(cb.initiative, 20);
  assert.equal(token.document.flags[M].fx.sandevistan, undefined);

  // The macro goes through the chrome's own switch.
  await NeonFX.activate("sandevistan", [token]);
  await settle(20);
  assert.equal(sw.disabled, false);
  assert.ok(Conditions.has("chromeSandevistan", actor));
  await NeonFX.activate("sandevistan", [token]);
  await settle(20);
  assert.equal(sw.disabled, true);
  assert.equal(Conditions.has("chromeSandevistan", actor), false);

  // Switched off in the settings: the macro is the look alone, as before.
  await Settings.set("fxChrome", false);
  await NeonFX.activate("sandevistan", [token]);
  await settle();
  assert.equal(Conditions.has("chromeSandevistan", actor), false);
  assert.equal(token.document.flags[M].fx.sandevistan, true);
  assert.equal(Chrome.on, false);
});

/* ---------------------------------------- */
/*  Chrome for quickhacking                 */
/* ---------------------------------------- */

const ware = (name, installed = true) => ({ name, type: "cyberware", system: { isInstalled: installed } });

test("quickhacking chrome (pure): what's installed, a RAM Manager's answer to a failure, halved penalties, a Bioconductor's dice, a Netstation", () => {
  const none = Rules.hackGear([]);
  assert.deepEqual(Object.values(none), [null, null, null, null, null, null, null]);
  // A Reallocator works through a Manager, a COX-2 through a Bioconductor.
  assert.equal(Rules.hackGear([ware("RAM Reallocator")]).reallocator, null);
  assert.equal(Rules.hackGear([ware("COX-2 Cybersomatic Optimizer")]).cox2, null);
  assert.equal(Rules.hackGear([ware("RAM Manager", false)]).manager, null, "not installed");
  const manager = Rules.hackGear([ware("RAM Manager")]);
  const both = Rules.hackGear([ware("RAM Manager"), ware("RAM Reallocator")]);
  assert.deepEqual(Rules.ramBoost(manager, "quickhack"), { value: 1, source: "RAM Manager" });
  assert.deepEqual(Rules.ramBoost(manager, "breach"), { value: 1, source: "RAM Manager" });
  assert.equal(Rules.ramBoost(manager, "other"), null, "a Jack In that fails isn't its business");
  assert.deepEqual(Rules.ramBoost(both, "other"), { value: 2, source: "RAM Reallocator" });
  assert.equal(Rules.ramBoost(none, "quickhack"), null);
  // Until the Netrunner's next Turn starts.
  const ram = { value: 1, combat: "c", round: 2 };
  assert.equal(Rules.ramLive(ram, { combat: "c", round: 2, turn: 3, myTurn: 1 }), true);
  assert.equal(Rules.ramLive(ram, { combat: "c", round: 3, turn: 0, myTurn: 1 }), true, "next Round, before their Turn");
  assert.equal(Rules.ramLive(ram, { combat: "c", round: 3, turn: 1, myTurn: 1 }), false, "their Turn has come");
  assert.equal(Rules.ramLive(ram, { combat: "d", round: 2, turn: 0, myTurn: 1 }), false);
  assert.equal(Rules.ramLive({ value: 2, combat: null, round: 0 }, { combat: null }), true, "outside a fight it waits for the next Check");
  assert.equal(Rules.ramLive(null, {}), false);
  // Feen-X: the Wound State's penalty; a RAM Recoup: Critical Injuries' too. Together, the Recoup counts.
  assert.deepEqual(Rules.penaltyRelief(Rules.hackGear([ware("Feen-X")])), { kinds: ["wound"], source: "Feen-X" });
  assert.deepEqual(Rules.penaltyRelief(Rules.hackGear([ware("Feen-X"), ware("RAM Recoup")])), { kinds: ["wound", "injury"], source: "RAM Recoup" });
  assert.equal(Rules.penaltyRelief(none), null);
  const mods = [{ value: -4, k: "wound" }, { value: -3, k: "injury" }, { value: -2, k: "other" }, { value: 2, k: "wound" }];
  const kindOf = (m) => m.k;
  assert.equal(Rules.halvedBack(mods, ["wound"], kindOf), 2);
  assert.equal(Rules.halvedBack(mods, ["wound", "injury"], kindOf), 3, "a −3 halves to −2");
  assert.equal(Rules.halvedBack([{ value: -2, k: "wound" }], ["wound"], kindOf), 1);
  // Synapse Burnout's dice.
  assert.equal(Rules.burnoutCrit(none), null);
  assert.deepEqual(Rules.burnoutCrit(Rules.hackGear([ware("Bioconductor")])), [6]);
  assert.deepEqual(Rules.burnoutCrit(Rules.hackGear([ware("Bioconductor"), ware("COX-2 Cybersomatic Optimizer")])), [4, 5, 6]);
  assert.equal(Rules.critByFaces([6, 6, 1], [6]), true);
  assert.equal(Rules.critByFaces([6, 5, 4], [6]), false);
  assert.equal(Rules.critByFaces([6, 5, 1], [4, 5, 6]), true);
  // An Integrated Netstation: a Passwall of its own, and Overheat only smoulders on it.
  assert.equal(Rules.passwalls([ware("Integrated Netstation"), ware("Self-ICE")]), 2);
  assert.equal(Rules.overheatOn([ware("Integrated Netstation")]), "onFireMild");
  assert.equal(Rules.overheatOn([]), "onFireStrong");
});

test("a RAM Manager in the flow: a failed quickhack leaves +1 for the next Check, a success uses it up, and it rests 20 Rounds", async () => {
  const run = netrunner(6);
  await run.actor.createEmbeddedDocuments("Item", [ware("RAM Manager")]);
  const guard = mark();
  aim(guard.token);
  game.combat = makeCombat([run.actor, guard.actor], { round: 2, turn: 0 });
  dice.push(2, 9); // the Jack In is lost: not a RAM Manager's business
  await Hack.jackIn(run.actor, { token: run.token });
  assert.equal(run.actor.flags[M].hack.ram, undefined);
  dice.push(2); // 8 against DV8: a miss
  const miss = await Hack.quickhack(run.actor, "qhoverheat");
  assert.equal(miss.hit, false);
  assert.deepEqual([run.actor.flags[M].hack.ram.value, run.actor.flags[M].hack.ram.round], [1, 2]);
  assert.match(lastCard().content, /RAM Manager takes the failure in: \+1/);
  assert.equal(run.actor.flags[M].hack.ramCool.round, 22);
  game.combat.turn = 1; // the guard's Turn: one quickhack per target per Turn
  dice.push(2); // 6 + 2 + 1 = 9 against DV8
  const hit = await Hack.quickhack(run.actor, "qhshortcircuit");
  assert.equal(hit.hit, true);
  assert.match(chat.find((m) => /runs Short Circuit on Guard/.test(m.content)).content, /Interface 9 against DV8.*RAM Manager \+1/s);
  assert.equal(run.actor.flags[M].hack.ram, undefined, "used up by the success");
  // Inside its 20 Rounds another failure leaves nothing.
  game.combat.round = 3;
  game.combat.turn = 0;
  dice.push(1, 1);
  const again = await Hack.quickhack(run.actor, "qhsynapseburnout");
  assert.equal(again.hit, false);
  assert.equal(run.actor.flags[M].hack.ram, undefined);
});

test("a Bioconductor: Synapse Burnout can make a Critical Injury (4s and 5s count with a COX-2), and its Overheat burns as the Turn starts; a Netstation only smoulders", async () => {
  const { Turns } = await import("../scripts/combat/turns.js");
  const run = netrunner(6);
  await run.actor.createEmbeddedDocuments("Item", [ware("Bioconductor"), ware("COX-2 Cybersomatic Optimizer")]);
  const guard = mark();
  aim(guard.token);
  dice.push(7, 4);
  await Hack.jackIn(run.actor, { token: run.token });
  dice.push(8);
  const hit = await Hack.quickhack(run.actor, "qhsynapseburnout");
  const card = chat.find((m) => /Synapse Burnout/.test(m.content) && /hack-damage/.test(m.content)).content;
  assert.match(card, /two dice showing 4 or more/);
  assert.match(card, /data-crit="456"/);
  dice.push(5, 4, 1);
  const rolled = await Hack.rollDamage(run.actor, { title: "Synapse Burnout", formula: hit.damage, targets: guard.token.id, crit: "456" });
  assert.equal(rolled.crit, true);
  dice.push(5, 4, 1);
  assert.equal((await Hack.rollDamage(run.actor, { title: "Synapse Burnout", formula: hit.damage, targets: guard.token.id, crit: "6" })).crit, false);
  dice.push(6, 6, 1);
  assert.equal((await Hack.rollDamage(run.actor, { title: "Synapse Burnout", formula: hit.damage, targets: guard.token.id })).crit, false, "without the chrome it makes none");
  // Overheat: the fire is marked to burn at the start of the Turn.
  dice.push(8);
  await Hack.quickhack(run.actor, "qhoverheat");
  await settle();
  const fire = Conditions.effects(guard.actor, "onFireStrong")[0];
  assert.equal(fire.getFlag(M, "burnAtStart"), true);
  assert.equal(Turns.burnsAtStart(guard.actor, Registry.get("onFireStrong")), true);
  assert.match(chat.find((m) => /runs Overheat on Guard/.test(m.content)).content, /burns as their Turn starts/);
  // On a body with an Integrated Netstation: Mildly On Fire, and its Passwall has to come down first.
  const plain = netrunner(6, "Plain");
  const borg = mark("Borg");
  await borg.actor.createEmbeddedDocuments("Item", [ware("Integrated Netstation")]);
  aim(borg.token);
  dice.push(7, 4);
  const link = await Hack.jackIn(plain.actor, { token: plain.token });
  assert.equal(link.walls, 1);
  dice.push(8);
  await Hack.breach(plain.actor);
  dice.push(8);
  const heat = await Hack.quickhack(plain.actor, "qhoverheat");
  await settle();
  assert.equal(heat.condition, "onFireMild");
  assert.equal(Conditions.has("onFireMild", borg.actor), true);
  assert.equal(Turns.burnsAtStart(borg.actor, Registry.get("onFireMild")), false);
});

test("a Feen-X gives back half the Wound State's penalty on the Interface roll; a RAM Recoup takes its place", async () => {
  const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
  const run = netrunner(6);
  await run.actor.createEmbeddedDocuments("Item", [ware("Feen-X")]);
  const deck = run.actor.items.get("deck1");
  const made = [];
  deck.createRoll = () => {
    const roll = {
      mods: [{ value: -4, source: game.i18n.localize("CPR.rolls.modifiers.sources.woundStatePenalty") }], resultTotal: 0,
      addMod(list) {
        this.mods.push(...list);
      },
      async roll() {
        this.resultTotal = 10 + this.mods.reduce((n, m) => n + Number(m.value), 0);
      }
    };
    made.push(roll);
    return roll;
  };
  const rig = Hack.rig(run.actor);
  const mods = [];
  const total = await Hack.interfaceCheck(run.actor, rig, { title: "Check", mods });
  assert.equal(total, 8, "10, −4 for the wound, +2 back");
  assert.deepEqual(mods, [{ value: 2, source: "Feen-X" }]);
  assert.equal(Arsenal.penaltyKind(run.actor, made[0].mods[0]), "wound");
  await run.actor.createEmbeddedDocuments("Item", [ware("RAM Recoup")]);
  const more = [];
  await Hack.interfaceCheck(run.actor, rig, { title: "Check", mods: more });
  assert.deepEqual(more, [{ value: 2, source: "RAM Recoup" }], "one of them counts, not both");
});

test("no string the quickhack flow or the chrome conditions use is missing", () => {
  assert.deepEqual([...missingKeys].filter((k) => /Hack|chrome|FX/.test(k)), []);
});

/* ---------------------------------------- */
/*  What starting chrome costs and allows   */
/* ---------------------------------------- */

test("starting chrome: Humanity Loss unless the body carries it, the cooldown and what starting early costs, a Solo's free Combat Awareness (pure)", async () => {
  const { OS_RULES, rulesOf, framed, startPlan, AWARENESS_MODES, coolFrom } = await import("../scripts/neonfx/os.js");
  // The cooldown counts from when an Operating System's run stops, from when the bare chrome's started (Ch05).
  assert.equal(coolFrom({ kind: "sandevistan", os: "falcon" }, 40, 100), 100);
  assert.equal(coolFrom({ kind: "sandevistan", os: null }, 40, 100), 40);
  assert.equal(coolFrom({ kind: "berserk" }, undefined, 100), 100, "a run started before the start was kept");
  assert.equal(coolFrom({ kind: "berserk" }, 160, 100), 100, "never later than it stopped");
  // Every Operating System a condition names has its rules.
  for (const c of chromeConditions().filter((x) => x.kind !== "kerenzikov")) assert.ok(OS_RULES[c.os ?? c.kind], `${c.id} has rules`);
  const apogee = rulesOf({ kind: "sandevistan", os: "apogee" });
  assert.deepEqual(startPlan({ rules: apogee, now: 100 }), { humanity: "1d6", early: null, left: 0, blocked: false, awareness: false, keep: 0 });
  assert.equal(startPlan({ rules: apogee, framed: true }).humanity, null, "an FBC or Cyberspine carries it");
  assert.equal(startPlan({ rules: apogee, solo: true }).awareness, true);
  assert.equal(startPlan({ rules: rulesOf({ kind: "sandevistan", os: "falcon" }), solo: true }).awareness, false);
  // Inside the cooldown: 3, then 6, then 9, and 9 from there on.
  const cool = (early) => ({ until: 160, early });
  assert.deepEqual([0, 1, 2, 5].map((n) => startPlan({ rules: apogee, now: 100, cool: cool(n) }).early), [3, 6, 9, 9]);
  assert.equal(startPlan({ rules: apogee, now: 100, cool: cool(1) }).keep, 2);
  assert.equal(startPlan({ rules: apogee, now: 100, cool: cool(1) }).left, 60);
  // The cooldown over: the count starts again.
  assert.deepEqual(startPlan({ rules: apogee, now: 200, cool: cool(2) }), { humanity: "1d6", early: null, left: 0, blocked: false, awareness: false, keep: 0 });
  // A bare Sandevistan can't be started early: the GM's call.
  assert.equal(startPlan({ rules: rulesOf({ kind: "sandevistan" }), now: 100, cool: cool(0) }).blocked, true);
  assert.equal(framed([{ name: "Sycust Cyberspine", type: "cyberware", installed: true }]), true);
  assert.equal(framed([{ name: "Sycust Cyberspine", type: "cyberware", installed: false }]), false);
  assert.equal(framed([{ name: "FBC EMP Coating", type: "cyberware", installed: true }]), true);
  assert.equal(framed([{ name: "Sandevistan", type: "cyberware", installed: true }]), false);
  assert.deepEqual(AWARENESS_MODES, ["aimed", "autofire", "suppressive"]);
});

test("an Apogee starting: the card and its buttons; Humanity Loss taken once; stopping starts the cooldown and starting inside it costs 3; a Solo's free Combat Awareness", async () => {
  await Settings.set("fxChrome", true);
  await Settings.set("chromeCards", true);
  const { OS: Card } = await import("../scripts/neonfx/os.js");
  const { Awareness } = await import("../scripts/awareness/awareness.js");
  const actor = makeActor({ name: "Fury" }, [
    { _id: "solo", name: "Solo", type: "role", system: { rank: 4, mainRoleAbility: "Combat Awareness", abilities: [{ name: "Precision Attack", rank: 2 }, { name: "Spot Weakness", rank: 2 }] } }
  ]);
  game.combat = null;
  game.time.worldTime = 1000;
  const cards = () => chat.filter((m) => m.flags?.[M]?.card);
  chat.length = 0;
  await Conditions.add("chromeApogee", actor);
  await settle(40);
  let card = cards().find((m) => /switches on/.test(m.content));
  assert.ok(card, "a card as it starts");
  assert.match(card.content, /chrome-humanity/);
  assert.match(card.content, /data-formula="1d6"/);
  assert.match(card.content, /chrome-awareness/, "a Solo's free Combat Awareness");
  assert.doesNotMatch(card.content, /data-key="early"/);

  // The Humanity Loss, once.
  const before = actor.system.derivedStats.humanity.value;
  dice.length = 0;
  dice.push(4);
  const btn = (action, data = {}) => ({ dataset: { ncmAction: action, actor: actor.uuid, ...data }, disabled: false });
  await Card.click(card, btn("chrome-humanity", { formula: "1d6", key: "start" }), {}, actor);
  assert.equal(actor.system.derivedStats.humanity.value, before - 4);
  await Card.click(card, btn("chrome-humanity", { formula: "1d6", key: "start" }), {}, actor);
  assert.equal(actor.system.derivedStats.humanity.value, before - 4, "not twice off one card");

  // Free Combat Awareness: one reassignment, whoever's Turn it is.
  await Card.click(card, btn("chrome-awareness"), {}, actor).catch(() => {});
  assert.equal(Awareness.mode(actor), "free");
  await Awareness.assign(actor, { precisionAttack: 4 });
  assert.equal(Awareness._pass.has(actor.id), false, "spent");

  // Stopping: the cooldown starts (20 Rounds).
  await Conditions.remove("chromeApogee", actor);
  await settle(40);
  assert.deepEqual(Card.cool(actor, "sandevistan"), { until: 1060, early: 0 });
  // Started again 5 Rounds in: 3 Humanity Loss; and again: 6.
  for (const want of ["3", "6"]) {
    game.time.worldTime += 15;
    chat.length = 0;
    await Conditions.add("chromeApogee", actor);
    await settle(40);
    card = cards().find((m) => /switches on/.test(m.content));
    assert.match(card.content, new RegExp(`data-formula="${want}"[^>]*data-key="early"|data-key="early"[^>]*data-formula="${want}"`));
    await Conditions.remove("chromeApogee", actor);
    await settle(40);
  }
  // Let it cool: no early cost, and the count starts over.
  game.time.worldTime += 4000;
  chat.length = 0;
  await Conditions.add("chromeApogee", actor);
  await settle(40);
  assert.doesNotMatch(cards().find((m) => /switches on/.test(m.content)).content, /data-key="early"/);
  assert.equal(Card.cool(actor, "sandevistan").early, 0);
  await Conditions.remove("chromeApogee", actor);
  await settle(40);

  // Switched off in the settings: no cards.
  await Settings.set("chromeCards", false);
  chat.length = 0;
  await Conditions.add("chromeApogee", actor);
  await settle(40);
  assert.equal(cards().filter((m) => /switches on/.test(m.content)).length, 0);
  await Conditions.remove("chromeApogee", actor);
  await settle(40);
  await Settings.set("chromeCards", true);
});

test("Berserk's Operating Systems: -4 to ranged attacks unless an FBC or Cyberspine carries it; a Baldur gives 5 HP back as it stops; a Falcon asks each Turn", async () => {
  await Settings.set("fxChrome", true);
  await Settings.set("chromeCards", true);
  const { OS: Card } = await import("../scripts/neonfx/os.js");
  const ranged = (a, id) => Conditions.effects(a, id)[0]?.changes.find((c) => c.key === "bonuses.ranged")?.value;
  game.combat = null;
  const bare = makeActor({ name: "Meat" });
  await Conditions.add("chromeBaldur", bare);
  await settle(40);
  assert.equal(Number(ranged(bare, "chromeBaldur")), -4);
  const spine = makeActor({ name: "Chrome" }, [{ _id: "spine", name: "Sycust Cyberspine", type: "cyberware", system: { isInstalled: true } }]);
  await Conditions.add("chromeBaldur", spine);
  await settle(40);
  assert.equal(ranged(spine, "chromeBaldur"), undefined, "the Cyberspine carries it");
  const card = chat.filter((m) => /switches on/.test(m.content ?? "")).at(-1);
  assert.doesNotMatch(card.content, /chrome-humanity/, "and no Humanity Loss either");

  // 5 HP back as a Baldur stops.
  await spine.update({ "system.derivedStats.hp.value": 20 });
  await Conditions.remove("chromeBaldur", spine);
  await settle(40);
  assert.equal(spine.system.derivedStats.hp.value, 25);

  // A Falcon: the choice at the start of each of their Turns, one at a time.
  const pilot = makeActor({ name: "Pilot" });
  const other = makeActor({ name: "Ganger" });
  await Conditions.add("chromeFalcon", pilot);
  await settle(40);
  const combat = makeCombat([pilot, other]);
  game.combat = combat;
  chat.length = 0;
  const asked = await Card.turn(combat);
  assert.ok(asked, "asked on their Turn");
  assert.match(asked.content, /chromeFalconMove/);
  assert.match(asked.content, /chromeFalconEvasion/);
  const pick = (id, others) => Card.click(asked, { dataset: { ncmAction: "chrome-pick", condition: id, others } }, {}, pilot);
  await pick("chromeFalconMove", "chromeFalconEvasion");
  assert.ok(Conditions.has("chromeFalconMove", pilot));
  await pick("chromeFalconEvasion", "chromeFalconMove");
  assert.ok(Conditions.has("chromeFalconEvasion", pilot) && !Conditions.has("chromeFalconMove", pilot), "one or the other");
  combat.turn = 1;
  assert.equal(await Card.turn(combat), null, "nobody else is asked");
  combat.turn = 0;
  await Card.turn(combat);
  assert.ok(!Conditions.has("chromeFalconEvasion", pilot), "last Turn's choice is over");
  await pick("chromeFalconMove", "chromeFalconEvasion");
  await Conditions.remove("chromeFalcon", pilot);
  await settle(40);
  assert.ok(!Conditions.has("chromeFalconMove", pilot), "gone with the Falcon");
  game.combat = null;
});

test("while an Operating System runs: a Baldur halves damage, a Matterhorn takes half BODY off the first each Round, an Apogee dodges bullets, a card lists the half-Actions", async () => {
  await Settings.set("fxChrome", true);
  await Settings.set("chromeCards", true);
  const { OS: Card, soaked, OS_RULES } = await import("../scripts/neonfx/os.js");
  const { Defense, dodgeAbility } = await import("../scripts/arsenal/defense.js");
  // The sums, pure.
  assert.equal(soaked({ loss: 9, soak: "half" }), 5, "halved, rounded up");
  assert.equal(soaked({ loss: 1, soak: "half" }), 1);
  assert.equal(soaked({ loss: 9, soak: "first", body: 7, first: true }), 5, "half of BODY 7 is 4");
  assert.equal(soaked({ loss: 3, soak: "first", body: 12, first: true }), 0, "never below nothing");
  assert.equal(soaked({ loss: 9, soak: "first", body: 7, first: false }), 9, "only the first each Round");
  assert.equal(soaked({ loss: 9 }), 9);
  assert.equal(OS_RULES.apogee.dodge && OS_RULES.falcon.dodge, true);

  game.combat = null;
  game.time.worldTime = 5000;
  const hp = (a) => a.system.derivedStats.hp.value;
  const hit = (a, n) => {
    const changes = { system: { derivedStats: { hp: { value: hp(a) - n } } } };
    const options = {};
    const out = Card.soak(a, changes, options);
    return { out, changes, options, to: changes.system.derivedStats.hp.value };
  };
  // A Baldur: every loss halved; healing and no chrome untouched.
  const tank = makeActor({ name: "Tank" });
  assert.equal(hit(tank, 9).out, null, "nothing running");
  await Conditions.add("chromeBaldur", tank);
  await settle(40);
  let r = hit(tank, 9);
  assert.deepEqual(r.out, { from: 9, to: 5 });
  assert.equal(r.to, hp(tank) - 5);
  assert.equal(r.options[M].soaked, true);
  assert.equal(Card.soak(tank, r.changes, r.options), null, "not twice on one change");
  assert.equal(Card.soak(tank, { system: { derivedStats: { hp: { value: hp(tank) + 5 } } } }, {}), null, "healing is healing");
  assert.equal(Card.soak(tank, { name: "Tank II" }, {}), null);

  // A Matterhorn: the first damage each Round, by half their BODY.
  const wall = makeActor({ name: "Wall" });
  const body = Number(wall.system.stats.body.value);
  await Conditions.add("chromeMatterhorn", wall);
  await settle(40);
  r = hit(wall, 20);
  assert.deepEqual(r.out, { from: 20, to: 20 - Math.ceil(body / 2) });
  await wall.update({ "system.derivedStats.hp.value": r.to, [`flags.${M}.chromeHit`]: r.changes.flags[M].chromeHit });
  assert.equal(hit(wall, 20).out, null, "the second this Round lands whole");
  game.time.worldTime += 3;
  assert.ok(hit(wall, 20).out, "a new Round");

  // Switched off in the settings: nothing soaks.
  await Settings.set("chromeCards", false);
  assert.equal(hit(tank, 9).out, null);
  await Settings.set("chromeCards", true);

  // Dodging bullets: the running condition is enough, whatever the REF and the items.
  assert.deepEqual(dodgeAbility({ ref: 5 }), { can: false, why: null, blocked: null });
  assert.equal(dodgeAbility({ ref: 5, chrome: "Sandevistan: Apogee OS" }).can, true);
  assert.equal(dodgeAbility({ ref: 5, chrome: "Sandevistan: Apogee OS", attackerHidden: true }).can, false, "still not a shooter they can't see");
  const slow = makeActor({ name: "Slow" });
  await slow.update({ "system.stats.ref.value": 5 });
  assert.equal(Defense.ability(slow).can, false);
  await Conditions.add("chromeApogee", slow);
  await settle(40);
  assert.equal(Defense.ability(slow).can, true);
  assert.equal(Card.dodges(slow), Registry.get("chromeApogee").name);
  await Conditions.remove("chromeApogee", slow);
  await settle(40);
  assert.equal(Defense.ability(slow).can, false, "over when it stops");

  // Each Turn under a Baldur: what can be half of a ROF2 Action.
  const combat = makeCombat([tank, wall]);
  game.combat = combat;
  chat.length = 0;
  await Card.turn(combat);
  assert.ok(chat.some((m) => /half of a ROF2 Action/.test(m.content ?? "")), "a reminder on their Turn");
  chat.length = 0;
  combat.turn = 1;
  await Card.turn(combat);
  assert.equal(chat.length, 0, "a Matterhorn has none");
  game.combat = null;

  // A Brawler: 2 off all damage, through the system's own reduction.
  assert.ok(BY_ID.chromeBrawler.changes.some((c) => c.key === "bonuses.universalDamageReduction" && c.value === 2));
});

test("Humanity Loss the GM calls for: an amount as typed, a card each with what happened, rolled once and taken off; dice that can't be thrown without waiting still roll", async () => {
  const { Humanity, cleanFormula, afterLoss, FORMULAS } = await import("../scripts/humanity/humanity.js");
  assert.deepEqual(FORMULAS, ["1d6", "2d6", "3d6", "4d6"]);
  assert.equal(cleanFormula(" 2D6 "), "2d6");
  assert.equal(cleanFormula("d6"), "1d6");
  assert.equal(cleanFormula("3d6+2"), "3d6+2");
  assert.equal(cleanFormula("3"), "3");
  assert.equal(cleanFormula("0"), null);
  assert.equal(cleanFormula("lots"), null);
  assert.equal(cleanFormula("2d6; alert(1)"), null);
  assert.equal(afterLoss(5, 9), -4, "below nothing is where Cyberpsychosis lives");

  const a = makeActor({ name: "Fury" });
  const b = makeActor({ name: "Rogue" });
  const hum = (x) => x.system.derivedStats.humanity.value;
  const before = [hum(a), hum(b)];
  chat.length = 0;
  const cards = await Humanity.call([a, b, a], "2D6", "They watched the Trauma Team leave him there.");
  assert.equal(cards.length, 2, "one each");
  assert.match(cards[0].content, /humanity-roll/);
  assert.match(cards[0].content, /data-formula="2d6"/);
  assert.match(cards[0].content, /Trauma Team/);
  assert.deepEqual(await Humanity.call([a], "lots", ""), [], "not an amount: nothing posted");

  dice.length = 0;
  dice.push(3, 4);
  const btn = (formula) => ({ dataset: { ncmAction: "humanity-roll", formula, key: "event", actor: a.uuid }, disabled: false });
  const out = await Humanity.click(cards[0], btn("2d6"), {}, a);
  assert.deepEqual(out, { loss: 7, now: before[0] - 7 });
  assert.equal(hum(a), before[0] - 7);
  assert.equal(hum(b), before[1], "only whoever rolled");
  assert.ok(chat.some((m) => /loses 7 Humanity/.test(m.content ?? "") && /Trauma Team/.test(m.content ?? "")), "the table is told, with what happened");
  assert.equal(await Humanity.click(cards[0], btn("2d6"), {}, a), null, "once a card");
  assert.equal(hum(a), before[0] - 7);

  // Foundry v12: dice can't be rolled without waiting. The waiting roll is used; where there's none, the dice are thrown by hand.
  const RollWas = globalThis.Roll;
  globalThis.Roll = class extends RollWas {
    evaluateSync() {
      throw new Error("This Roll contains terms that cannot be synchronously evaluated.");
    }
  };
  dice.length = 0;
  dice.push(5);
  assert.equal((await Conditions.roll("1d6", a)).total, 5, "rolled Foundry's way");
  const byHand = Conditions.formula("2d6+1", a);
  assert.ok(byHand.total >= 3 && byHand.total <= 13 && byHand.roll === null, "and by hand where it can't wait");
  assert.equal(Conditions.formula("@body+2", a).total, Number(a.system.stats.body.value) + 2, "no dice: as before");
  globalThis.Roll = RollWas;
});

/* ---------------------------------------- */
/*  Range and line of sight                 */
/* ---------------------------------------- */

const Range = await import("../scripts/hack/range-data.js");
/** Move a test token (its middle goes with it). */
const moveTo = (token, squares) => {
  token.center = { x: squares * 100 + token.w / 2, y: token.h / 2 };
};
/** Walls for the sight test: a function of the two points, or null for none. */
const walls = (fn) => {
  CONFIG.Canvas = fn ? { polygonBackends: { sight: { testCollision: (a, b) => fn(a, b) } } } : undefined;
};

test("range by connection: 6 m hand-held, 8 with a Range Upgrade, 50 from a Cybersuite, +10 a Sigbooster", () => {
  assert.equal(Range.portRange("hand"), 6);
  assert.equal(Range.portRange("arm"), 6);
  assert.equal(Range.portRange("hand", { rangeUpgrade: true }), 8);
  assert.equal(Range.portRange("suite"), 50);
  assert.equal(Range.portRange("suite", { rangeUpgrade: true }), 50, "a Cybersuite reaches 50 m anyway");
  assert.equal(Range.portRange("hand", { sigboosters: 2 }), 26);
  assert.equal(Range.portRangeOf("hand", ["Range Upgrade", "Orbital Air Sigbooster", "Drive Link"]), 18);
  assert.equal(Range.portRangeOf("suite", []), 50);
  assert.deepEqual(Range.RANGE_MODES, ["enforce", "warn", "off"]);
});

test("in range and in sight, pure: the nearest edges of large tokens, heights counted, and what ends a link", () => {
  // A token one square across is its middle; a 3x3 one comes a square closer.
  assert.deepEqual(Range.nearPoint({ x: 0, y: 0, w: 100, h: 100 }, { x: 900, y: 50 }, 50), { x: 50, y: 50 });
  assert.deepEqual(Range.nearPoint({ x: 400, y: 0, w: 300, h: 300 }, { x: 50, y: 50 }, 50), { x: 450, y: 50 });
  assert.deepEqual(Range.nearPoint({ x: 400, y: 0, w: 300, h: 300 }, { x: 550, y: 900 }, 50), { x: 550, y: 250 });
  // Centre to centre 10 m, edge to edge 8 m.
  assert.equal(Range.edgeDistance(10, 10, 8), 8);
  // 6 m up as well (10 m all told across 8): the height stays, the squares shrink.
  assert.equal(Range.edgeDistance(10, 8, 6), Math.sqrt(72));
  assert.equal(Range.edgeDistance(4, 30, 28), 4, "a chase's range band or a linked area's distance stands");
  assert.equal(Range.edgeDistance(6, 6, 6), 6);

  assert.deepEqual(Range.reachVerdict({ distance: 6, range: 6 }), { ok: true, why: null, over: 0 });
  assert.deepEqual(Range.reachVerdict({ distance: 8.5, range: 6 }), { ok: false, why: "range", over: 2.5 });
  assert.deepEqual(Range.reachVerdict({ distance: 4, range: 6, sight: false }), { ok: false, why: "sight", over: 0 });
  assert.deepEqual(Range.reachVerdict({ distance: 40, range: 6, sight: false }).why, "range", "too far comes first");
  assert.deepEqual(Range.reachVerdict({ distance: 40, range: 6, sight: false, same: true }), { ok: true, why: null, over: 0 });

  // The book's list: ejected, out of range, you leave, or they die. Losing sight ends nothing.
  assert.equal(Range.linkEnds({ dead: true }), "dead");
  assert.equal(Range.linkEnds({ direct: true, plugged: false }), "cord");
  assert.equal(Range.linkEnds({ direct: true, plugged: true }), null);
  assert.equal(Range.linkEnds({ reach: { ok: false, why: "range" } }), "range");
  assert.equal(Range.linkEnds({ reach: { ok: false, why: "sight" } }), null);
  assert.equal(Range.linkEnds({ reach: { ok: true } }), null);
  assert.equal(Range.metres(8.04), "8");
  assert.equal(Range.metres(8.26), "8.3");
});

test("the deck's reach: the rule here, or Neon At Home's answer when it's on", () => {
  const { actor } = netrunner();
  assert.equal(Hack.reach(actor), 6);
  const up = makeActor({ name: "Upgraded", system: { roleInfo: { activeNetRole: "roleNet" } } }, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank: 6 } },
    { _id: "ru", name: "Range Upgrade", type: "itemUpgrade" },
    { _id: "sb", name: "Orbital Air Sigbooster", type: "itemUpgrade" },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: ["ru", "sb"] } } }
  ]);
  assert.equal(Hack.reach(up), 18);
  const suite = makeActor({ name: "Suited" }, [
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { isInstalled: true, installedItems: { list: [] } } },
    { _id: "cs", name: "Cybersuite", type: "cyberware", system: { isInstalled: true } }
  ]);
  assert.equal(Hack.reach(suite), 50);
  // Neon At Home knows how the deck is connected (a Cybersuite's owner running a hand-held deck).
  game.modules.set(HOME, { id: HOME, active: true, api: { rig: () => ({ builtIn: [], range: { arch: 6, port: 8 } }) } });
  assert.equal(Hack.reach(suite), 8);
  game.modules.set(HOME, { id: HOME, active: true, api: { rig: () => ({ builtIn: [] }) } });
  assert.equal(Hack.reach(suite), 50, "an older one that doesn't say");
  game.modules.delete(HOME);
});

test("Jack In out of range or out of sight: a card that says by how much, no roll, no link; the setting warns or stands down, and the GM can run it anyway", async () => {
  const { actor, token } = netrunner();
  const guard = mark("Guard", { squares: 5 });
  asGM(false);
  aim(guard.token);
  dice.push(9, 1);
  assert.equal(await Hack.run(actor, ["jackIn"], { token }), null);
  assert.equal(chat.length, 1, "no roll card: only the refusal");
  assert.match(lastCard().content, /Guard is out of Lattice&#39;s range|Guard is out of Lattice's range/);
  assert.match(lastCard().content, /10 m away, and the deck reaches 6 m: 4 m too far/);
  assert.match(lastCard().content, /No roll, no NET Action spent, no Cooldown/);
  assert.ok(lastCard().whisper?.length, "the Netrunner's and the GM's");
  assert.equal(dice.length, 2, "nothing rolled");
  assert.deepEqual(Hack.state(actor).links, {});
  // The HUD says it before they try.
  assert.match(Hack.entries(actor, token).find((e) => e.key === "hack:jackIn").sub, /10 m \/ 6 m · out of range$/);

  // 6 m is in range.
  moveTo(guard.token, 3);
  assert.match(Hack.entries(actor, token).find((e) => e.key === "hack:jackIn").sub, /6 m \/ 6 m$/);
  // A wall between them: in range, not in sight.
  walls(() => true);
  chat.length = 0;
  assert.equal(await Hack.run(actor, ["jackIn"], { token }), null);
  assert.match(lastCard().content, /no line of sight to Guard/);
  assert.equal(chat.length, 1);
  assert.equal(dice.length, 2);
  assert.match(Hack.entries(actor, token).find((e) => e.key === "hack:jackIn").sub, /no line of sight$/);

  // Warn only: the card warns, and it goes ahead.
  await Settings.set("hackRange", "warn");
  chat.length = 0;
  const warned = await Hack.run(actor, ["jackIn"], { token });
  assert.equal(warned.won, true);
  assert.match(chat[0].content, /A warning only/);
  assert.ok(Hack.state(actor).links[guard.token.id]);
  await Hack.jackOut(actor);

  // Off: as it always was.
  await Settings.set("hackRange", "off");
  moveTo(guard.token, 40);
  chat.length = 0;
  dice.push(9, 1);
  assert.equal((await Hack.run(actor, ["jackIn"], { token })).won, true);
  assert.ok(chat.every((m) => !/range|sight/i.test(m.content)));
  assert.equal(Hack.entries(actor, token).find((e) => e.key === "hack:out").sub, "");
  await Hack.jackOut(actor);

  // Enforced, the GM is told and runs it anyway.
  await Settings.set("hackRange", "enforce");
  walls(null);
  asGM(true);
  aim(guard.token);
  chat.length = 0;
  dice.length = 0;
  dice.push(9, 1);
  assert.equal((await Hack.run(actor, ["jackIn"], { token })).won, true);
  assert.match(chat[0].content, /out of Lattice/);
  assert.match(chat[0].content, /The GM runs it anyway/);
});

test("large tokens are measured edge to edge; a Cybersuite reaches across the street", async () => {
  const { actor, token } = netrunner();
  const truck = mark("Truck", { squares: 4 });
  // Three squares across, its middle 10 m away: its near side is 8 m.
  truck.token.w = 300;
  truck.token.h = 300;
  truck.token.center = { x: 550, y: 50 };
  const r = Hack.reachTo(actor, token, truck.token);
  assert.deepEqual([r.distance, r.range, r.ok, r.why, r.over], [8, 6, false, "range", 2]);
  truck.token.center = { x: 450, y: 50 };
  assert.deepEqual([Hack.reachTo(actor, token, truck.token).distance, Hack.reachTo(actor, token, truck.token).ok], [6, true]);
  // A wall across its middle, its near corner in the open: in sight.
  walls((a, b) => b.x === 450);
  assert.equal(Hack.reachTo(actor, token, truck.token).ok, true);
  walls(() => true);
  assert.equal(Hack.reachTo(actor, token, truck.token).why, "sight");
  walls(null);
  const bird = mark("Drone", { squares: 3 });
  // With no token to measure from, nothing's refused.
  assert.equal(Hack.reachTo(actor, null, bird.token).ok, true);
});

test("a link whose target leaves range drops, as tokens move and when it's used; out of sight it's kept and refused; the dead hold no link", async () => {
  const { actor, token } = netrunner();
  const guard = mark("Guard", { ice: 1, squares: 3 });
  aim(guard.token);
  dice.push(9, 1);
  await Hack.run(actor, ["jackIn"], { token });
  assert.equal(await Hack.sweep(), 0);
  assert.ok(Hack.state(actor).links[guard.token.id]);

  // Out of sight: no Breach, no roll, and the link stays (the book ends no link for that).
  walls(() => true);
  asGM(false);
  chat.length = 0;
  dice.push(9);
  assert.equal(await Hack.run(actor, ["breach", guard.token.id], { token }), null);
  assert.match(lastCard().content, /no line of sight to Guard/);
  assert.equal(dice.length, 1);
  assert.equal(Hack.state(actor).links[guard.token.id].walls, 1);
  assert.match(Hack.entries(actor, token).find((e) => e.key === "hack:breach").sub, /^DV6 ×1 · no line of sight$/);
  asGM(true);
  assert.equal(await Hack.sweep(), 0, "and moving about out of sight drops nothing");
  walls(null);
  dice.length = 0;

  // Warn only: one warning, and the link stays.
  moveTo(guard.token, 5);
  assert.match(Hack.entries(actor, token).find((e) => e.key === "hack:breach").sub, /out of range$/);
  await Settings.set("hackRange", "warn");
  chat.length = 0;
  assert.equal(await Hack.sweep(), 0);
  assert.equal(await Hack.sweep(), 0);
  assert.equal(chat.length, 1, "said once, till they're back in range");
  assert.match(chat[0].content, /By the book the connection would drop/);
  assert.ok(Hack.state(actor).links[guard.token.id]);
  await Settings.set("hackRange", "off");
  assert.equal(await Hack.sweep(), 0);

  // Enforced: the GM's client drops it as the token moves. They didn't know: the card is the Netrunner's and the GM's.
  await Settings.set("hackRange", "enforce");
  chat.length = 0;
  assert.equal(await Hack.sweep(), 1);
  assert.deepEqual(Hack.state(actor).links, {});
  assert.match(lastCard().content, /Lattice loses the connection to Guard/);
  assert.match(lastCard().content, /Out of range: 10 m away, and the deck reaches 6 m/);
  assert.ok(lastCard().whisper?.length);
  assert.match(lastCard().content, /An unsafe Jack Out: no hacking Guard again for 60 min/);
  assert.equal(Object.keys(Hack.state(actor).lockouts).length, 1, "booted some other way than their own Jack Out: an hour's lockout, as an Eject");
  await actor.update({ [`flags.cpr-neon-combat-manager.hack.lockouts`]: {} }); // (the rest of this test jacks in again)

  // A target who knew: the table reads the card. And the hook: a token's move looks again.
  moveTo(guard.token, 3);
  dice.push(1, 9);
  assert.equal((await Hack.run(actor, ["jackIn"], { token })).aware, true);
  moveTo(guard.token, 6);
  await guard.token.document.update({ x: 600 });
  // (the look is debounced)
  await new Promise((r) => setTimeout(r, 400));
  await settle();
  assert.deepEqual(Hack.state(actor).links, {}, "dropped by the move");
  assert.match(lastCard().content, /loses the connection/);
  assert.ok(!lastCard().whisper?.length);

  // Used from the player's side once out of range: it drops there too, with no roll.
  moveTo(guard.token, 3);
  await actor.update({ [`flags.cpr-neon-combat-manager.hack.lockouts`]: {} }); // (the hour passes)
  dice.push(9, 1);
  await Hack.run(actor, ["jackIn"], { token });
  moveTo(guard.token, 5);
  asGM(false);
  dice.length = 0;
  dice.push(9);
  assert.equal(await Hack.run(actor, ["breach", guard.token.id], { token }), null);
  assert.equal(dice.length, 1);
  assert.deepEqual(Hack.state(actor).links, {});
  assert.match(lastCard().content, /loses the connection/);
  asGM(true);

  // They die: the link goes, whatever the setting says about range.
  moveTo(guard.token, 3);
  await actor.update({ [`flags.cpr-neon-combat-manager.hack.lockouts`]: {} }); // (the hour passes)
  dice.length = 0;
  dice.push(9, 1);
  await Hack.run(actor, ["jackIn"], { token });
  await Settings.set("hackRange", "off");
  await Conditions.add("dead", guard.actor);
  await settle();
  await Hack.sweep();
  assert.deepEqual(Hack.state(actor).links, {});
  assert.ok(chat.some((m) => /Guard is dead/.test(m.content)));
  assert.deepEqual(Hack.state(actor).lockouts, {}, "the dead lock no one out");
});

test("a quickhack out of sight: refused before the roll, and no Cooldown runs", async () => {
  const { actor, token } = netrunner();
  const guard = mark("Guard", { squares: 3 });
  aim(guard.token);
  dice.push(9, 1);
  await Hack.run(actor, ["jackIn"], { token });
  walls(() => true);
  asGM(false);
  dice.length = 0;
  dice.push(9);
  chat.length = 0;
  assert.equal(await Hack.run(actor, ["run", "qhoverheat"], { token }), null);
  assert.equal(chat.length, 1);
  assert.match(lastCard().content, /no line of sight/);
  assert.equal(dice.length, 1);
  assert.deepEqual(Hack.state(actor).cooldowns, {});
  walls(null);
  const out = await Hack.run(actor, ["run", "qhoverheat"], { token });
  assert.equal(out.hit, true);
  asGM(true);
});

test("aboard the vehicle: plugged in, in range and in sight whatever the map says; getting out pulls the cord", async () => {
  const run = makeActor({ name: "Rider", system: { roleInfo: { activeNetRole: "roleNet" } } }, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank: 6 } },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: [] } } }
  ]);
  run.uuid = `Actor.${run.id}`;
  run.getActiveTokens = () => [];
  const car = makeActor({ name: "Thorton Galena", type: "mook" }, [{ _id: "nd", name: "NewDash", type: "itemUpgrade" }]);
  car.flags["mmutons-cyberpunk-red-vas"] = { positions: [{ id: "s1", order: 0, occupants: [] }, { id: "s2", order: 1, occupants: [run.uuid] }] };
  const carTok = makeToken(car, { x: 300 });
  car.getActiveTokens = () => [carTok];
  const prevFrom = globalThis.fromUuidSync;
  globalThis.fromUuidSync = (uuid) => (uuid === run.uuid ? run : prevFrom?.(uuid) ?? null);
  try {
    walls(() => true);
    aim(carTok);
    const inn = await Hack.run(run, ["jackIn"], {});
    if (inn) {
      assert.equal(Hack.state(run).links[carTok.id].direct, true);
      assert.equal(await Hack.sweep(), 0);
      // Out of the car, on foot beside it: within the deck's 6 m, but the cord is out.
      car.flags["mmutons-cyberpunk-red-vas"].positions[1].occupants = [];
      const own = makeToken(run, { x: 400 });
      run.getActiveTokens = () => [own];
      walls(null);
      chat.length = 0;
      assert.equal(await Hack.sweep(), 1);
      assert.deepEqual(Hack.state(run).links, {});
      assert.match(lastCard().content, /The direct connection came out/);
    } else assert.fail(`the Jack In didn't happen: ${JSON.stringify(notes.at(-1))} ${lastCard()?.content}`);
  } finally {
    walls(null);
    globalThis.fromUuidSync = prevFrom;
  }
});

test("every string the range rules use is in the language file", () => {
  assert.deepEqual([...missingKeys].filter((k) => /Hack|hackRange|HackRange/.test(k)), []);
});
