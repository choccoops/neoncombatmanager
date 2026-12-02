/** Chrome, armor upgrades and vehicle upgrades with a rule of their own: what's done to the bearer, what the bearer does, and how often. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, settle, asGM, missingKeys, chat, lang } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
await registerSettings();
game.socket.emit = () => {};
globalThis.canvas ??= { ready: true, scene: { id: "sc1", tokens: new Map() }, dimensions: { size: 100, distance: 2 }, grid: { size: 100 }, tokens: { placeables: [], controlled: [], get: () => null }, walls: { placeables: [] } };

const { usePlan, useSpend, Uses, DAY } = await import("../scripts/neonfx/uses.js");
const G = await import("../scripts/neonfx/gear-data.js");
const { Defence, woundRank, woundDrop, dragonSkinHolds, SCAR, USE } = await import("../scripts/neonfx/defence.js");
const { Gear, deathSaveFailed, synapticRoll, ROCKET, ASSAULT, GEAR_USES } = await import("../scripts/neonfx/gear.js");
const { Timed } = await import("../scripts/neonfx/timed.js");
const { framed } = await import("../scripts/neonfx/os.js");
const { switchesOf } = await import("../scripts/neonfx/switches.js");
const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { Triggers } = await import("../scripts/conditions/triggers.js");
const { Turns } = await import("../scripts/combat/turns.js");
const { reach } = await import("../scripts/ruler/ruler-core.js");
const { parseSpecials } = await import("../scripts/arsenal/specials.js");
const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
const { weatherFor } = await import("../scripts/environment/weather-data.js");
const { CPR } = await import("../scripts/cpr.js");
const { catalog } = await import("../scripts/hud/catalog.js");
const { CONDITIONS } = await import("../scripts/conditions/data.js");
Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Hooks.on("createItem", (i, o, u) => Conditions.onCreateItem(i, o, u));
Hooks.on("deleteItem", (i, o, u) => Conditions.onDeleteItem(i, o, u));
Registry.refresh();
Defence.init();

const chrome = (id, name, fitted = [], extra = {}) => ({ _id: id, name, type: "cyberware", system: { isInstalled: true, installedItems: { list: fitted } }, ...extra });
const upgrade = (id, name, extra = {}) => ({ _id: id, name, type: "itemUpgrade", system: { modifiers: {}, installedItems: { list: [] }, ...(extra.system ?? {}) }, flags: extra.flags ?? {} });
const armor = (id, name, fitted = [], system = {}) => ({ _id: id, name, type: "armor", system: { equipped: "equipped", isBodyLocation: true, isHeadLocation: false, isShield: false, installedItems: { list: fitted }, ...system } });
const shield = (id, name, fitted = [], hp = 10) => armor(id, name, fitted, { isShield: true, isBodyLocation: false, shieldHitPoints: { value: hp, max: hp } });
const pure = (items) => items.map((i) => ({ ...i, id: i._id }));
function crew(name, items = [], data = {}) {
  const actor = makeActor({ name, ...data }, items);
  for (const i of actor.items) i.actor = actor;
  actor.isOwner = true;
  return actor;
}
const said = () => chat.map((m) => String(m.content ?? "")).join("\n");

test("uses: once a fight, so many a day by the world clock, and a cooldown", async () => {
  // A day is 24 hours of world time from the first use.
  const day = { per: "day", max: 3 };
  let rec = null;
  assert.deepEqual(usePlan(rec, day, { now: 100 }), { left: 3, max: 3, ready: true, until: 0 });
  rec = useSpend(rec, day, { now: 100 });
  rec = useSpend(rec, day, { now: 5000 });
  assert.deepEqual(rec, { n: 2, at: 100 }, "the day counts from the first");
  rec = useSpend(rec, day, { now: 6000 });
  assert.deepEqual(usePlan(rec, day, { now: 7000 }), { left: 0, max: 3, ready: false, until: 100 + DAY });
  assert.equal(useSpend(rec, day, { now: 7000 }), null);
  assert.equal(usePlan(rec, day, { now: 100 + DAY }).left, 3, "24 hours on, they're back");
  assert.equal(usePlan(rec, day, { now: 50 }).left, 3, "a clock set back before the use");
  // A fight: its own count; outside one there's always one to use.
  const fight = { per: "fight" };
  const used = useSpend(null, fight, { now: 0, combat: "c1" });
  assert.equal(usePlan(used, fight, { combat: "c1" }).ready, false);
  assert.equal(usePlan(used, fight, { combat: "c2" }).ready, true);
  assert.equal(usePlan(used, fight, { combat: null }).ready, true);
  // A cooldown.
  const cool = { per: "cooldown", cooldown: 3600 };
  const fired = useSpend(null, cool, { now: 10 });
  assert.deepEqual(usePlan(fired, cool, { now: 20 }), { left: 0, max: 1, ready: false, until: 3610 });
  assert.equal(usePlan(fired, cool, { now: 3610 }).ready, true);

  const a = crew("User");
  game.time.worldTime = 0;
  assert.equal(await Uses.spend(a, "x", { per: "day" }), true);
  assert.equal(await Uses.spend(a, "x", { per: "day" }), false);
  await Uses.reset(a, "x");
  assert.equal(Uses.plan(a, "x", { per: "day" }).ready, true, "the GM's reset");
  await Uses.spend(a, "x", { per: "day" });
  game.time.worldTime = DAY;
  assert.equal(Uses.plan(a, "x", { per: "day" }).ready, true, "and the clock's");
  game.time.worldTime = 0;
});

test("the sums: Critical Injury guards, a ProxiShield, shields, weapon BODY, dazzle, durations, cooldowns, ride mods", () => {
  // Critical Injuries.
  const link = pure([chrome("a", "Advanced Neural Link"), chrome("b", "Rocklin RacerBracer")]);
  assert.deepEqual(G.critPlan(link, "Whiplash").immune, { id: "neuralLink", by: "Advanced Neural Link", refund: 5 }, "the one that gives the Bonus Damage back");
  assert.equal(G.critPlan(link, "crushed windpipe").immune.refund, 5);
  assert.equal(G.critPlan(link, "Broken Arm").immune, null);
  assert.deepEqual(G.critPlan(pure([chrome("b", "Rocklin RacerBracer")]), "Whiplash").immune, { id: "racerBracer", by: "Rocklin RacerBracer", refund: 0 });
  const limbs = pure([chrome("r", "Reinforced Cyberlimb Upgrade"), chrome("t", "Titanium Bones"), chrome("c", "Countershell"), chrome("s", "Cyberskull", ["cs"]), upgrade("cs", "Crumple Shell")]);
  const arm = G.critPlan(limbs, "Broken Arm");
  assert.ok(!arm.immune && arm.ask.by === "Reinforced Cyberlimb Upgrade" && arm.shrug && !arm.refund && !arm.crumple);
  const ribs = G.critPlan(limbs, "Broken Ribs");
  assert.ok(!ribs.ask && ribs.shrug && ribs.refund === 5);
  const skull = G.critPlan(limbs, "Cracked Skull");
  assert.ok(skull.crumple && skull.refund === 5 && !skull.shrug);
  assert.deepEqual(G.critPlan([], "Whiplash"), { immune: null, ask: null, refund: 0, shrug: false, crumple: false });
  assert.equal(framed([{ name: "Advanced Neural Link", type: "cyberware", installed: true }]), true, "it counts as a Cyberspine for chrome");

  // ProxiShield: the first hit each Round from within 6 m; two installs, two hits; an Inverse, every one for 2.
  const one = pure([chrome("p", "ProxiShield")]);
  assert.deepEqual(G.proxiPlan(one, { distance: 4, used: 0 }), { off: 1, ablateOff: 0, spend: true });
  assert.equal(G.proxiPlan(one, { distance: 4, used: 1 }).off, 0);
  assert.equal(G.proxiPlan(one, { distance: 7, used: 0 }).off, 0);
  assert.equal(G.proxiPlan(one, { distance: null, used: 0 }).off, 0, "no attacker known: nothing");
  const two = pure([chrome("p", "ProxiShield", ["g"]), chrome("q", "ProxiShield"), upgrade("g", "Ablative Grid")]);
  assert.deepEqual(G.proxiPlan(two, { distance: 6, used: 1 }), { off: 1, ablateOff: 0, spend: true });
  assert.equal(G.proxiPlan(two, { distance: 6, used: 0 }).ablateOff, 1, "the Ablative Grid, on the first");
  assert.equal(G.proxiPlan(two, { distance: 6, used: 2 }).off, 0);
  assert.equal(G.proxiPlan(pure([chrome("p", "ProxiShield"), chrome("i", "Peripheral Inverse")]), { distance: 2, used: 5 }).off, 2);
  assert.equal(G.proxiPlan(pure([chrome("i", "Peripheral Inverse")]), { distance: 2 }).off, 0, "it needs the ProxiShield");

  // Shields.
  assert.equal(G.shieldRelief(["Armored Hide"]), 1);
  assert.equal(G.shieldRelief(["Tower Style"]), 2);
  assert.equal(G.shieldRelief(["Tower Style"], { explosive: true }), 4);
  assert.equal(G.shieldRelief(["Better Coverage"]), 0);
  assert.equal(G.isExplosive("grenade") && G.isExplosive("rocket") && !G.isExplosive("heavyPistol"), true);
  assert.equal(dragonSkinHolds(14, 11), true);
  assert.equal(dragonSkinHolds(15, 11), false, "by 4 or more");

  // Worn upgrades, and the choice made on one that covers several.
  const worn = G.wornUpgrades(pure([armor("a1", "Kevlar", ["n1"]), upgrade("n1", "Nanoweave Rebuild (Padded)"), armor("a2", "Old vest", ["n2"], { equipped: "carried" }), upgrade("n2", "Mag Boots"),
    armor("a3", "Jacket", ["n3"]), upgrade("n3", "Nanoweave Rebuild (Insulated / Multilayered / Padded)", { flags: { [M]: { variant: "multilayered" } } })]));
  assert.deepEqual(worn.map((u) => [u.host.name, u.variant]), [["Kevlar", "padded"], ["Jacket", "multilayered"]]);
  assert.equal(G.wornUpgrades(pure([armor("a3", "Jacket", ["n3"]), upgrade("n3", "Nanoweave Rebuild (Insulated / Multilayered / Padded)")]))[0].variant, null, "not chosen yet");

  // Weapons.
  assert.equal(G.weaponBody(pure([chrome("c1", "Clutch Padding"), chrome("c2", "Clutch Padding")]), 6), 8);
  assert.equal(G.weaponBody(pure([1, 2, 3, 4].map((n) => chrome(`c${n}`, "Clutch Padding"))), 6), 9, "three at most");
  assert.equal(G.weaponBody(pure([chrome("c1", "Clutch Padding"), chrome("i", "Isometric Stabilizer")]), 6), 9);
  assert.equal(G.weaponBody(pure([chrome("i", "Isometric Stabilizer")]), 6), 6, "it needs the padding");
  assert.equal(G.rerollOnes("4d6"), "4d6rr1");
  assert.equal(G.rerollOnes("3d6 + 2"), "3d6rr1 + 2");
  assert.equal(G.speedBoost([{ chrome: { kind: "sandevistan" }, rawChanges: [{ key: "bonuses.initiative", value: 3 }] }]), false);
  assert.equal(G.speedBoost([{ chrome: { kind: "sandevistan" }, rawChanges: [{ key: "bonuses.initiative", value: 3 }] }, { id: "weaponEdge", rawChanges: [{ key: "bonuses.initiative", value: 1 }] }]), true);
  assert.equal(G.speedBoost([{ id: "weaponEdge", rawChanges: [{ key: "bonuses.initiative", value: 5 }] }]), false, "no speedware running");

  // Dazzle.
  assert.deepEqual(G.dazzleOf(pure([chrome("f", "Flashbulb")])), { dv: 15, name: "Flashbulb" });
  assert.equal(G.dazzleOf(pure([chrome("s", "Hello Cutie Sparkle-ize")])), null, "only as a pair");
  assert.equal(G.dazzleOf(pure([chrome("s", "Hello Cutie Sparkle-ize"), chrome("t", "Hello Cutie Sparkle-ize")])).dv, 15);
  assert.equal(G.dazzleOf(pure([1, 2, 3].map((n) => chrome(`l${n}`, "Laser Pointer Cyberfinger")))), null);
  assert.equal(G.dazzleOf(pure([1, 2, 3, 4].map((n) => chrome(`l${n}`, "Laser Pointer Cyberfinger")))).dv, 13);
  assert.equal(G.dazzleOf(pure([{ _id: "g", name: "Flashbulb Beacon", type: "gear", system: {} }])), null);
  assert.equal(G.dazzleBlock(pure([chrome("a", "Anti-Dazzle")]), []), "antiDazzle");
  assert.equal(G.dazzleBlock([], ["chromeOptiShield"]), "optiShield");
  assert.equal(G.dazzleBlock(pure([chrome("o", "Kiroshi OptiShield")]), []), null, "only while it's out");

  // Durations and cooldowns.
  const adr = [chrome("a", "Adrenaline Convertor")];
  assert.equal(G.runRounds(pure(adr), "Adrenaline Convertor"), 2);
  assert.equal(G.runRounds(pure([...adr, chrome("t", "Adreno-Trigger")]), "Adrenaline Convertor"), 4);
  assert.equal(G.runRounds(pure([...adr, chrome("x", "Axolotl", [], { flags: { [M]: { target: "Adrenaline Convertor" } } })]), "Adrenaline Convertor"), 4, "an Axolotl set on it");
  assert.equal(G.runRounds(pure([...adr, chrome("x", "Axolotl")]), "Adrenaline Convertor"), 2, "one that isn't");
  assert.equal(G.runRounds([], "Sandevistan"), null, "not in the table");
  const newton = (id, on) => chrome(id, "Newton Module", [], { flags: { [M]: { target: on } } });
  assert.equal(G.coolSeconds([], "Sandevistan", 3600), 3600);
  assert.equal(G.coolSeconds(pure([newton("n1", "Sandevistan")]), "Sandevistan", 3600), 1800);
  assert.equal(G.coolSeconds(pure([newton("n1", "Sandevistan")]), "Berserk", 3600), 3600);
  assert.equal(G.coolSeconds(pure([newton("n1", "Sandevistan"), newton("n2", "sandevistan"), chrome("q", "Quantum Tuner")]), "Sandevistan", 3600), 450, "they stack");
  assert.equal(G.coolSeconds(pure([newton("n1", "Sandevistan"), chrome("q", "Quantum Tuner")]), "Berserk", 3600), 1800, "the Tuner, for everything else");
  assert.equal(G.coolSeconds(pure([chrome("q", "Quantum Tuner")]), "Berserk", 3600), 3600, "the Tuner needs a Newton Module");
  assert.equal(G.coolSeconds(pure([newton("n1", "X"), newton("n2", "X"), newton("n3", "X")]), "X", 9), 3, "never under a Round");

  // Vehicles.
  const racing = [{ name: "Racing/Offroad Tires", variant: "racing" }];
  assert.equal(G.rideMods(racing, { what: "maneuver", kind: "land", surface: "pavement" }).value, 1);
  assert.equal(G.rideMods(racing, { what: "maneuver", kind: "land", surface: "offroad" }).value, 0);
  assert.equal(G.rideMods(racing, { what: "position", kind: "land" }).value, 0, "Maneuvers only");
  assert.equal(G.rideMods(["Racing/Offroad Tires"], { what: "maneuver" }).value, 0, "no choice made");
  assert.equal(G.rideMods(["Offroad Tires", "Improved Tires/Thrusters"], { what: "maneuver", surface: "offroad" }).value, 2);
  assert.equal(G.rideMods(racing, { what: "maneuver", kind: "air" }).value, 0, "not in the air");
  assert.equal(G.rideMods(["Rapid Thrusters"], { what: "maneuver", kind: "air" }).value, 1);
  assert.equal(G.rideMods(["Rapid Thrusters"], { what: "maneuver", kind: "land" }).value, 0);
  assert.equal(G.rideMods(["Stunt Frame"], { what: "maneuver", kind: "bike" }).value, 2);
  assert.equal(G.rideMods(["Trailer Hitch"], { what: "position", kind: "land", towing: true }).value, -2);
  assert.equal(G.rideMods(["Trailer Hitch"], { what: "maneuver", kind: "land", towing: false }).value, 0);
  assert.deepEqual(G.wheelKit(["Trailer Hitch", "AV-4 Engine Upgrade", "Optical Camo Chassis", "Barbed Wire Trim"]), { hitch: true, av4: true, camo: true, barbed: false }, "the trim goes on a Combat Plow");
  assert.equal(G.wheelKit(["Combat Plow", "Barbed Wire Trim"]).barbed, true);

  // Reminders as a fight starts.
  assert.deepEqual(G.fightReminders(pure([chrome("a", "Adrenaline Convertor"), chrome("t", "Adreno-Trigger"), chrome("g", "Subdermal Grip", ["h"]), upgrade("h", "Haptic Lock"), chrome("f", "Linear Frame Ω (Omega)", ["s"]), upgrade("s", "Siege Actuators")])),
    ["adrenoTrigger", "hapticLock", "siegeActuators"]);
  for (const k of ["adrenoTrigger", "hapticLock", "prehensileServo", "hardenedBus", "kneeMounting", "bionicJoints", "siegeActuators", "magBoots"]) assert.ok(lang.NEONCOMBAT.Gear.Remind[k], k);

  // The run band, and the weather's weight by STAT.
  assert.deepEqual(reach(5, { runBonus: 6 }), { move: 10, run: 26, why: null });
  assert.deepEqual(reach(5, { noMove: true, runBonus: 6 }), { move: 0, run: 16, why: "noMove" });
  const heat = (p) => weatherFor(["heatWave"], {}, { armorPenalty: p }).conditions.flatMap((c) => c.changes ?? []).filter((c) => /stats/.test(c.key)).map((c) => c.key.split(".")[2]).sort();
  assert.deepEqual(heat({ ref: 2, dex: 0, move: 2 }), heat(2).filter((s) => s !== "dex"), "heat weighs only on the STATs the armor does");
});

test("a weapon's card: claws under SP11, an arc that stuns, blades both out, a net", async () => {
  const d = (t) => parseSpecials(`<p>${t}</p><p><strong>Install:</strong> x</p>`);
  assert.equal(d("Cyberarm Option. Ignores armor entirely if it's below SP11. While they're out, that hand can't hold anything.").ignoreBelowSP, 11);
  const arc = d("Fires only as a Shotgun Shell, for 4d6. No crits, no ablation; a target that would drop below 1 HP is Unconscious at 1.");
  assert.ok(arc.noCrit && arc.noAblate && arc.nonLethal);
  const blades = d("Each is a Mantis Blade. Both out: wield them as one Excellent ROF2 Very Heavy Melee Weapon with 4m reach, no climbing penalty. Their Critical Injuries roll three times; you choose.");
  assert.equal(blades.bothOut, "4d6");
  assert.deepEqual(blades.switches, [{ id: "bothOut" }]);
  assert.equal(blades.remind[0].on, "crit");
  assert.equal(d("Hit: the net grapples (one net per target).").net, true);
  assert.ok(lang.NEONCOMBAT.Arsenal.Switch.bothOut);

  class CPRDamageRoll {
    constructor(formula) {
      this.formula = formula;
      this.mods = [];
      this.rollCardExtraArgs = { ablationValue: 1 };
      this.bonusDamage = 5;
    }
  }
  const desc = (t) => ({ value: `<p>${t}</p>` });
  const paw = { _id: "w1", name: "Hello Cutie Mono-Paw", type: "cyberware", system: { isInstalled: true, isWeapon: true, isRanged: false, weaponType: "medMelee", weaponSkill: "Melee Weapon", installedItems: { list: [] }, description: desc("Ignores armor entirely if it's below SP11.") } };
  const thrower = { _id: "w2", name: "Radline Blitzkrieg Arc-Thrower Cyberarm", type: "cyberware", system: { isInstalled: true, isWeapon: true, isRanged: true, weaponType: "shotgun", installedItems: { list: [] }, description: desc("No crits, no ablation; a target that would drop below 1 HP is Unconscious at 1.") } };
  const fist = { _id: "w3", name: "Unarmed", type: "weapon", system: { isRanged: false, equipped: "equipped", weaponType: "unarmed", weaponSkill: "Brawling", installedItems: { list: [] } } };
  const cat = crew("Cat", [paw, thrower, fist, chrome("m", "Dense Marrow"), chrome("s", "Shock Tip Cyberfinger")]);
  game.user.targets = new Set();
  let r = new CPRDamageRoll("1d6");
  await Arsenal.preRoll(cat.items.get("w1"), r);
  assert.equal(r.rollCardExtraArgs.ignoreBelowSP, 11);
  assert.ok(Arsenal.pending.tag.marrow && !Arsenal.pending.tag.shockTip, "Dense Marrow in melee; the Shock Tip only on Brawling");
  r = new CPRDamageRoll("4d6");
  await Arsenal.preRoll(cat.items.get("w2"), r);
  assert.equal(r.bonusDamage, 0);
  assert.equal(r.rollCardExtraArgs.ablationValue, 0);
  assert.equal(r.rollCardExtraArgs.ammoType, "rubber", "what the system's card spares the last HP for");
  assert.deepEqual(Arsenal.pending.tag.effect, { id: "unconscious", own: true });
  assert.ok(!Arsenal.pending.tag.marrow);
  // Rocket Boosters: the Brawling attack halves SP and floors.
  r = new CPRDamageRoll("2d6");
  await Arsenal.preRoll(cat.items.get("w3"), r);
  assert.ok(Arsenal.pending.tag.shockTip && !Arsenal.pending.tag.rocket);
  await Conditions.add(ROCKET, cat);
  r = new CPRDamageRoll("2d6");
  await Arsenal.preRoll(cat.items.get("w3"), r);
  assert.equal(r.rollCardExtraArgs.ignoreArmorPercent, 50);
  assert.deepEqual(Arsenal.pending.tag.effect, { id: "prone", own: true });
});

test("Critical Injuries that don't land: immune chrome, a limb that's asked about, Titanium Bones, a Countershell, a Crumple Shell", async () => {
  asGM(true);
  const injury = (name) => ({ name, type: "criticalInjury", system: {} });
  const tank = crew("Tank", [chrome("a", "Advanced Neural Link"), chrome("r", "Reinforced Cyberlimb Upgrade"), chrome("t", "Titanium Bones"), chrome("c", "Countershell"), chrome("s", "Cyberskull", ["cs"]), upgrade("cs", "Crumple Shell")]);
  tank.system.derivedStats.hp.value = 20;
  chat.length = 0;
  await tank.createEmbeddedDocuments("Item", [injury("Whiplash")]);
  await settle();
  assert.equal(tank.items.find((i) => i.type === "criticalInjury"), undefined, "gone again");
  assert.equal(tank.system.derivedStats.hp.value, 25, "and its Bonus Damage with it");
  assert.equal(Conditions.has("whiplash", tank), false);
  assert.match(said(), /Advanced Neural Link/);

  // A limb: someone has to say; Titanium Bones once a day.
  chat.length = 0;
  const [arm] = await tank.createEmbeddedDocuments("Item", [injury("Broken Arm")]);
  await settle();
  assert.ok(tank.items.get(arm.id), "it stays until someone says");
  assert.ok(Conditions.has("brokenArm", tank), "and shows");
  assert.match(said(), /guard-limb/);
  assert.match(said(), /guard-shrug/);
  await Defence.click({}, { dataset: { ncmAction: "guard-shrug", item: arm.id } }, null, tank);
  await settle();
  assert.equal(tank.items.get(arm.id), undefined);
  assert.equal(Conditions.has("brokenArm", tank), false, "the marker goes with it");
  assert.equal(tank.system.derivedStats.hp.value, 25, "the Bonus Damage stays");
  chat.length = 0;
  const [leg] = await tank.createEmbeddedDocuments("Item", [injury("Broken Leg")]);
  await settle();
  assert.doesNotMatch(said(), /guard-shrug/, "spent for the day");
  await Defence.click({}, { dataset: { ncmAction: "guard-limb", item: leg.id, chrome: "Reinforced Cyberlimb Upgrade" } }, null, tank);
  assert.equal(tank.items.get(leg.id), undefined);

  // A Countershell gives 5 back as it lands; a Crumple Shell takes a head one's, once a fight.
  tank.system.derivedStats.hp.value = 10;
  game.combat = makeCombat([tank], { round: 1 });
  chat.length = 0;
  await tank.createEmbeddedDocuments("Item", [injury("Cracked Skull")]);
  await settle();
  assert.equal(tank.system.derivedStats.hp.value, 15);
  assert.match(said(), /guard-crumple/);
  assert.equal(await Defence.crumple(tank), 5);
  assert.equal(await Defence.crumple(tank), null, "once a fight");
  const hud = catalog(tank).chrome.find((e) => e.key === "gear:crumple");
  assert.ok(hud && hud.off && hud.sub === "0/1");
  game.combat = null;
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("damage on its way in: a ProxiShield, a Blast Resistance Kit, Padded and Multilayered Nanoweave, shields, Reactive Armor Panels, an Anti-Blast Layer", async () => {
  asGM(true);
  game.combat = makeCombat([crew("Other")], { round: 1 });
  const calls = [];
  const wire = (actor) => {
    actor._ablateArmor = function (...a) {
      return Defence.ablateArmor(this, async (loc, n) => {
        calls.push(["ablate", loc, n]);
        if (loc === "shield") for (const s of this.items.filter((i) => i.system?.isShield)) s.system.shieldHitPoints.value = Math.max(0, s.system.shieldHitPoints.value - n);
      }, a);
    };
    actor.applied = (...a) => Defence.applyDamage(actor, async (...b) => {
      calls.push(["apply", ...b.slice(0, 6), b[8]?.useShield]);
    }, a);
    return actor;
  };
  const form = { useShield: true };
  const near = wire(crew("Near", [chrome("p", "ProxiShield", ["g"]), upgrade("g", "Ablative Grid"), armor("a", "Flak", ["k", "n"]), upgrade("k", "Blast Resistance Kit"), upgrade("n", "Nanoweave Rebuild (Padded)")]));
  // Who did it: the card's attacker, 4 m away.
  const from = { id: "atk", center: { x: 0, y: 0 } };
  near.getActiveTokens = () => [{ id: "tgt", center: { x: 200, y: 0 }, actor: near }];
  canvas.tokens.get = (id) => (id === "atk" ? from : null);
  Defence.setSource({ tokenId: "atk" });
  await near.applied(12, 5, "body", 1, "heavyPistol", 50, 0, true, form);
  assert.deepEqual(calls.pop(), ["apply", 11, 5, "body", 0, "heavyPistol", 0, true], "1 less before armor, 1 less ablated, and nothing halves the Padded weave");
  await near.applied(12, 5, "body", 1, "heavyPistol", 0, 0, true, form);
  assert.deepEqual(calls.pop().slice(1, 5), [12, 5, "body", 1], "only the first each Round");
  game.combat.round = 2;
  Defence.setSource({ tokenId: "atk", charged: true });
  await near.applied(12, 5, "body", 1, "grenade", 50, 0, true, form);
  assert.deepEqual(calls.pop(), ["apply", 11, 0, "body", 0, "grenade", 50, true], "an Explosive gives no Critical Injury; a charged Tech shot still halves");
  game.combat.round = 3;
  Defence.setSource(null);
  await near.applied(12, 0, "body", 1, "heavyPistol", 0, 0, true, form);
  assert.equal(calls.pop()[1], 12, "no attacker known: the ProxiShield leaves it");
  await near.applied(9, 0, "brain", 0, "", 0, 0, true, form);
  assert.equal(calls.pop()[1], 9);

  // A shield's first loss each Round; body armor's first ablation; panels that go with it.
  const wall = wire(crew("Wall", [shield("s", "Riot Shield", ["h", "t"], 20), upgrade("h", "Armored Hide"), upgrade("t", "Tower Style"),
    armor("a", "Kevlar", ["m", "rp"]), upgrade("m", "Nanoweave Rebuild", { flags: { [M]: { variant: "multilayered" } } }), upgrade("rp", "Reactive Armor Panels", { system: { modifiers: { bodySp: { type: "modifier", value: 1 } } } })]));
  calls.length = 0;
  await wall._ablateArmor("shield", 8);
  assert.deepEqual(calls.pop(), ["ablate", "shield", 5], "Armored Hide 1 and Tower Style 2");
  await wall._ablateArmor("shield", 8);
  assert.deepEqual(calls.pop(), ["ablate", "shield", 8]);
  await wall._ablateArmor("shield", -3);
  assert.deepEqual(calls.pop(), ["ablate", "shield", -3], "giving HP back isn't touched");
  await wall._ablateArmor("body", 1);
  assert.deepEqual(calls.pop(), ["ablate", "body", 0], "Multilayered: the first is 1 less");
  assert.equal(wall.items.get("rp").system.modifiers.bodySp.value, 1, "nothing ablated, the panels stand");
  await wall._ablateArmor("body", 1);
  assert.deepEqual(calls.pop(), ["ablate", "body", 1]);
  assert.equal(wall.items.get("rp").system.modifiers.bodySp.value, 0, "ablated: the panels are gone");
  assert.equal(await Defence.restorePanels(wall), 1);
  assert.equal(wall.items.get("rp").system.modifiers.bodySp.value, 1);

  // An Explosive that destroys a shield with an Anti-Blast Layer carries on at half.
  const riot = wire(crew("Riot", [shield("s", "Riot Shield", ["l"], 10), upgrade("l", "Anti-Blast Layer")]));
  calls.length = 0;
  await riot.applied(15, 0, "body", 1, "grenade", 0, 0, true, form);
  assert.deepEqual(calls, [["ablate", "shield", 10], ["apply", 8, 0, "body", 1, "grenade", 0, false]]);
  riot.items.get("s").system.shieldHitPoints.value = 30;
  calls.length = 0;
  await riot.applied(15, 0, "body", 1, "grenade", 0, 0, true, form);
  assert.deepEqual(calls, [["apply", 15, 0, "body", 1, "grenade", 0, true]], "a shield that holds: the system's own way");
  game.combat = null;
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("a Scar Coalescer, ThreatEvac, Dragon Skin, Mag Boots, and conditions a running one keeps off", async () => {
  asGM(true);
  assert.equal(woundRank(40, { max: 40 }), 0);
  assert.equal(woundRank(19, { max: 40 }), 2);
  assert.equal(woundDrop(30, 19, { max: 40 }), true);
  assert.equal(woundDrop(19, 5, { max: 40 }), false, "already there");
  assert.equal(woundDrop(19, 0, { max: 40 }), true);
  assert.equal(woundDrop(40, 30, { max: 40 }), false);

  const scarred = crew("Scarred", [chrome("s", "Scar Coalescer")]);
  const other = crew("Other");
  const combat = makeCombat([other, scarred], { round: 1 });
  game.combat = combat;
  game.time.worldTime = 0;
  await scarred.update({ "system.derivedStats.hp.value": 15 }, { [`${M}HpBefore`]: 40 });
  await settle();
  assert.ok(Conditions.has(SCAR, scarred));
  assert.deepEqual(Registry.get(SCAR).rawChanges.map((c) => [c.key, c.value]), [["bonuses.universalDamageReduction", 2]]);
  // Until the end of their next Turn.
  await Turns.turnEnd(combat, combat.turns[0]);
  assert.ok(Conditions.has(SCAR, scarred), "someone else's Turn ending");
  await Turns.turnEnd(combat, combat.turns[1]);
  await settle();
  assert.equal(Conditions.has(SCAR, scarred), false);
  await scarred.update({ "system.derivedStats.hp.value": 40 });
  await scarred.update({ "system.derivedStats.hp.value": 0 }, { [`${M}HpBefore`]: 40 });
  await settle();
  assert.equal(Conditions.has(SCAR, scarred), false, "once a day");
  game.combat = null;

  // ThreatEvac: Mortally Wounded takes no MOVE.
  const evac = crew("Evac", [chrome("t", "ThreatEvac")]);
  const meat = crew("Meat");
  for (const a of [evac, meat]) {
    a.system.derivedStats.hp.value = 0;
    a._setWoundState();
    await Triggers.syncWound(a);
  }
  assert.equal(Conditions.effects(evac, "mortallyWounded")[0].changes.length, 0);
  assert.ok(Conditions.effects(meat, "mortallyWounded")[0].changes.some((c) => c.key === "system.stats.move.value" && Number(c.value) === -6));
  await evac.deleteEmbeddedDocuments("Item", ["t"]);
  await Triggers.syncWound(evac);
  assert.equal(Conditions.effects(evac, "mortallyWounded").length, 1);
  assert.ok(Conditions.effects(evac, "mortallyWounded")[0].changes.length > 0, "taken out, the MOVE goes after all");

  // Dragon Skin and Mag Boots.
  const drake = crew("Drake", [armor("a", "Flak", ["d", "b"]), upgrade("d", "Dragon Skin"), upgrade("b", "Mag Boots")]);
  assert.equal(Defence.fireCatches(drake, 14), false, "SP 11: it takes 15");
  assert.equal(Defence.fireCatches(drake, 15), true);
  assert.equal(Defence.fireCatches(drake, null), true, "damage not known");
  assert.equal(Defence.fireCatches(meat, 1), true);
  assert.ok(Defence.rooted(drake) && !Defence.rooted(meat));
  canvas.scene = { id: "sc1", tokens: new Map([["d1", { id: "d1", actor: drake }]]) };
  game.scenes.set?.("sc1", canvas.scene);
  game.scenes.get = () => canvas.scene;
  await Arsenal.conditionsAsGM({ scene: "sc1", tokens: ["d1"], ids: ["onFireStrong"], damage: 12 });
  assert.equal(Conditions.has("onFireStrong", drake), false);
  await Arsenal.conditionsAsGM({ scene: "sc1", tokens: ["d1"], ids: ["onFireStrong"], damage: 20 });
  assert.ok(Conditions.has("onFireStrong", drake));

  // Mirrorshades that are out: no dazzle, and a flashbang only deafens.
  const shades = crew("Shades", [chrome("o", "Kiroshi OptiShield")]);
  assert.ok(switchesOf([{ id: "o", name: "Kiroshi OptiShield", type: "cyberware", installed: true, effects: [] }], []).some((s) => s.id === "chromeOptiShield"));
  await Conditions.add("dazzled", shades);
  await settle();
  assert.ok(Conditions.has("dazzled", shades) && Conditions.has("damagedEye", shades), "stowed, they do nothing");
  await Conditions.remove("dazzled", shades);
  await settle();
  await Conditions.add("chromeOptiShield", shades);
  await Conditions.add("dazzled", shades);
  assert.equal(Conditions.has("dazzled", shades), false);
  await Conditions.add("flashbanged", shades);
  await settle();
  assert.ok(Conditions.has("damagedEar", shades) && !Conditions.has("damagedEye", shades));
  // The new conditions carry what they say.
  const def = (id) => CONDITIONS.find((c) => c.id === id);
  assert.equal(def("adPopup").sight, -1);
  assert.deepEqual(def("denseMarrowHit").changes, [{ key: "bonuses.evasion", value: -2, situational: true, onByDefault: true }]);
  assert.ok(def("shockTipped").loseMove && def("rocketBoost").endsTurn && def("netted"));
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("what the bearer does: a flash, a detox, Rocket Boosters, a shield in the way, a Second Heart, a natural 1, timed chrome, skin armor", async () => {
  asGM(true);
  game.time.worldTime = 0;
  const victim = crew("Victim");
  const flasher = crew("Flasher", [chrome("f", "Flashbulb"), chrome("t", "Toxin Binders", ["d"]), upgrade("d", "Detox Cycle"), armor("a", "Metalgear", ["rb"]), upgrade("rb", "Rocket Boosters"),
    shield("s", "Riot Shield", ["as", "lf"]), upgrade("as", "Assault Style"), upgrade("lf", "Lightweight Frame"), chrome("h", "Second Heart", ["cs"]), upgrade("cs", "Cardiac Surge"), chrome("sa", "Synaptic Accelerator")]);
  const me = { id: "me", actor: flasher, center: { x: 0, y: 0 } };
  const them = { id: "them", name: "Victim", actor: victim, center: { x: 500, y: 0 } };
  game.user.targets = new Set([them]);
  const keys = catalog(flasher, { token: me }).chrome.map((e) => e.key);
  for (const k of ["gear:dazzle", "gear:detox", "gear:rocket", "gear:throw", "gear:interpose"]) assert.ok(keys.includes(k), k);
  assert.ok(!keys.includes("gear:scarab"), "no skin armor without Neon Hub's");

  // Dazzle: their roll, from the card.
  chat.length = 0;
  assert.deepEqual(await Gear.run(flasher, ["dazzle"], { token: me }), { dv: 15, target: "them" });
  assert.match(said(), /data-adds="dazzled"/);
  assert.match(said(), /data-dv="15"/);
  await Conditions.add("chromeOptiShield", victim);
  assert.deepEqual(await Gear.run(flasher, ["dazzle"], { token: me }), { blocked: "optiShield" });
  await Conditions.remove("chromeOptiShield", victim);
  them.center = { x: 2000, y: 0 };
  assert.equal(await Gear.run(flasher, ["dazzle"], { token: me }), null, "past 25 m");

  // A Detox Cycle, once a day.
  await Conditions.add("stim", flasher);
  assert.ok(await Gear.run(flasher, ["detox"]));
  assert.equal(Conditions.has("stim", flasher), false);
  await Conditions.add("stim", flasher);
  assert.equal(await Gear.run(flasher, ["detox"]), null);
  assert.ok(Conditions.has("stim", flasher));

  // Rocket Boosters: three a day, MOVE 10 until the Turn is over.
  const combat = makeCombat([flasher, victim], { round: 1 });
  game.combat = combat;
  await Gear.run(flasher, ["rocket"]);
  const boost = Conditions.effects(flasher, ROCKET)[0];
  assert.deepEqual(boost.changes.map((c) => [c.key, Number(c.value), Number(c.mode)]), [["system.stats.move.value", 10, 5]]);
  await Turns.turnEnd(combat, combat.turns[0]);
  await settle();
  assert.equal(Conditions.has(ROCKET, flasher), false);
  await Gear.run(flasher, ["rocket"]);
  await Gear.run(flasher, ["rocket"]);
  assert.equal(await Gear.run(flasher, ["rocket"]), null, "a fourth");
  assert.equal(Uses.plan(flasher, "rocket", GEAR_USES.rocket).left, 0);

  // Assault Style: each shot taken costs 1 MOVE next Turn.
  await Gear.run(flasher, ["interpose"]);
  await Gear.run(flasher, ["interpose"]);
  await Gear.turnStart(flasher);
  assert.deepEqual(Conditions.effects(flasher, ASSAULT)[0].changes.map((c) => [Number(c.value), Number(c.mode)]), [[-2, 2], [2, 4]]);
  assert.equal(flasher.flags[M].interposed, undefined);

  // A thrown shield: its damage from the card, the SP halved for a Lightweight Frame.
  chat.length = 0;
  await Gear.run(flasher, ["throw"]);
  assert.match(said(), /data-formula="3d6"/);
  assert.match(said(), /data-half="1"/);

  // A Second Heart: the first failed Death Save of a fight.
  assert.equal(deathSaveFailed({ initial: 10, total: 2 }, 8), true);
  assert.equal(deathSaveFailed({ initial: 4, total: 8 }, 8), true);
  assert.equal(deathSaveFailed({ initial: 4, total: 7 }, 8), false);
  flasher.system.derivedStats.hp.value = 0;
  flasher._setWoundState();
  chat.length = 0;
  assert.equal(await Gear.secondHeart(flasher), true);
  assert.match(said(), /gear-heart-pass/);
  await Gear.click({}, { dataset: { ncmAction: "gear-heart-stabilize", item: "h" } }, null, flasher);
  await settle();
  assert.ok(Conditions.has("unconscious", flasher), "stabilized");
  assert.ok(flasher.system.derivedStats.hp.value >= 2, "1 HP, and the Cardiac Surge's die");
  assert.equal(flasher.items.get("h").flags[M].damaged, true);
  assert.equal(await Gear.secondHeart(flasher), false, "Damaged");
  await Gear.repairHeart(flasher);
  assert.equal(await Gear.secondHeart(flasher), false, "and once a fight");
  assert.equal(await Gear.secondHeart(victim), false, "no heart");
  game.combat = null;

  // A Synaptic Accelerator: a natural 1 on the rolls it covers.
  assert.deepEqual(synapticRoll({ kind: "initiative", initial: 1 }), { what: "initiative" });
  assert.deepEqual(synapticRoll({ kind: "skill", initial: 1 }, "Stealth"), { what: "skill", skill: "Stealth" });
  assert.equal(synapticRoll({ kind: "skill", initial: 1 }, "Brawling"), null);
  assert.equal(synapticRoll({ kind: "skill", initial: 2 }, "Stealth"), null);
  chat.length = 0;
  await Gear.onRoll({ flags: { [M]: { roll: { kind: "initiative", initial: 1, actorId: flasher.id } } } }, game.user.id);
  assert.match(said(), /gear-reroll/);

  // A Chameleon Coating drops at 2 m.
  const borg = crew("Borg", [chrome("c", "FBC Chameleon Coating")]);
  await Conditions.add("chromeCloak", borg);
  assert.equal(await Gear.moved(borg, 1.5), false);
  assert.equal(await Gear.moved(borg, 2), true);
  assert.equal(Conditions.has("chromeCloak", borg), false);

  // Timed chrome: an Adrenaline Convertor's Rounds and its half hour.
  const runner = crew("Runner", [chrome("a", "Adrenaline Convertor"), chrome("t", "Adreno-Trigger")]);
  const conv = runner.items.get("a");
  game.time.worldTime = 100;
  assert.equal(await Timed.started(runner, conv), 4, "four Rounds with the Adreno-Trigger");
  assert.equal(runner.flags[M].timed.a.until, 112);
  game.time.worldTime = 112;
  assert.equal(await Timed.expire(), 1);
  assert.equal(Timed.cooling(runner, conv), 1800 - 12, "the half hour counts from when it was switched on (Ch05)");
  game.time.worldTime = 100 + 1800;
  assert.equal(Timed.cooling(runner, conv), 0);
  assert.equal(Timed.seconds(crew("Ax", [chrome("x", "Axolotl", [], { flags: { [M]: { target: "Sandevistan" } } })]), ["Sandevistan"], 60), 120);
  assert.equal(Timed.cooldown(crew("Nw", [chrome("n", "Newton Module", [], { flags: { [M]: { target: "Militech 'Apogee' OS" } } })]), ["Sandevistan", "Militech 'Apogee' OS"], 60), 30);
  game.time.worldTime = 0;

  // Skin armor, with Neon Hub's chrome armor there: a Scarab, the Nanomatrix, a Fleshweave; and the SP it gives.
  const calls = [];
  game.modules.set("cpr-neon-hub", { active: true, api: { items: { chromeArmor: {
    sp: () => ({ head: 7, body: 13 }), bonus: async (...a) => calls.push(["bonus", a[1], a[2]]), repair: async (a, o) => calls.push(["repair", o?.source ?? null])
  }, armorPenalty: () => ({ ref: 1, dex: 0, move: 3 }) } } });
  const skin = crew("Skin", [chrome("s", "Scarab"), chrome("t1", "Trauma Response Nanomatrix"), chrome("t2", "Trauma Response Nanomatrix"), chrome("f", "Sycust Fleshweave")]);
  assert.deepEqual(CPR.armor(skin), { head: 11, body: 13 }, "the higher of worn and skin, by location");
  assert.equal(CPR.armorPenalty(skin, "dex"), 0);
  assert.equal(CPR.armorPenalty(skin, "move"), 3);
  assert.equal(CPR.armorPenalty(skin), 3, "the worst of the three");
  await Gear.run(skin, ["scarab"]);
  assert.deepEqual(calls.pop(), ["bonus", "scarab", 2]);
  assert.equal(await Gear.run(skin, ["scarab"]), null, "an hour's cooldown");
  await Gear.turnStart(skin);
  assert.deepEqual(calls.pop(), ["bonus", "scarab", 0], "over at their next Turn");
  await Gear.run(skin, ["trauma"]);
  await Gear.run(skin, ["trauma"]);
  assert.equal(await Gear.run(skin, ["trauma"]), null, "one a day for each install");
  assert.deepEqual(calls.filter((c) => c[0] === "repair").length, 2);
  await Gear.run(skin, ["fleshweave"]);
  assert.deepEqual(calls.pop(), ["repair", "Sycust Fleshweave"]);
  game.modules.delete("cpr-neon-hub");
  assert.equal(CPR.armorPenalty(skin), 0);
  assert.equal(await Gear.run(skin, ["fleshweave"]), null, "without it, nothing to mend");
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("skin armor by what hit it: a RangeGuard is told of a ranged hit, a ThermaSkin halves fire or keeps it from catching", async () => {
  asGM(true);
  const { thermaRule, halved, sayHit, isFire } = await import("../scripts/neonfx/chrome-armor.js");
  assert.deepEqual([isFire({ ammoType: "incendiary" }), isFire({ weapon: "flamethrower" }), isFire({ kind: "flamethrower" }), isFire({ ammoType: "basic", weapon: "pistol" }), isFire(null)], [true, true, true, false, false]);
  assert.deepEqual([halved(9), halved(8), halved(1), halved(0)], [5, 4, 1, 0], "half, rounded up");
  const skin = crew("Skin");
  // Without Neon Hub nothing is known of the armor: no rule.
  assert.equal(thermaRule(skin), null);
  assert.equal(sayHit(skin, { ranged: true })(), 0);
  const said = [];
  let fire = null;
  let cut = 1;
  game.modules.set("cpr-neon-hub", { active: true, api: { items: { chromeArmor: {
    sp: () => ({ head: 11, body: 11 }), fire: () => fire,
    hit: (actor, what) => { const rec = { ...what, used: 0, done: () => said.push(["done", rec.used]) }; said.push(["hit", what.ranged, what.acid]); rec.used = cut; return rec; }
  } } } });
  const calls = [];
  skin.applied = (...a) => Defence.applyDamage(skin, async (...b) => { calls.push(b.slice(0, 5)); }, a);
  const form = { useShield: false };
  const cards = new Map();
  const getMessage = game.messages.get;
  game.messages.get = (id) => cards.get(id) ?? getMessage?.call(game.messages, id);
  const card = (arsenal) => { const id = `m${cards.size}`; cards.set(id, { id, flags: { [M]: { arsenal } } }); Defence.source = { messageId: id, at: Date.now() }; };
  // A ranged hit from a damage card: Neon Hub is told before the damage is applied, and told it's over after.
  chat.length = 0;
  card({ ranged: true, melee: false, ammoType: "basic", weapon: "pistol" });
  await skin.applied(12, 0, "body", 1, "heavyPistol", 0, 0, true, form);
  assert.deepEqual(said.splice(0), [["hit", true, false], ["done", 1]]);
  assert.deepEqual(calls.pop(), [12, 0, "body", 1, "heavyPistol"], "the damage itself isn't touched: the armor's own ablation is");
  assert.match(String(chat.at(-1)?.content), /RangeGuard: a ranged hit ablates the subdermal armor 1 less/);
  // Acid is said to be acid; a melee hit, and damage with no card behind it, say nothing.
  card({ ranged: true, ammoType: "acid" });
  await skin.applied(12, 0, "body", 1, "heavyPistol", 0, 0, true, form);
  assert.deepEqual(said.splice(0), [["hit", true, true], ["done", 1]]);
  card({ ranged: false, melee: true });
  await skin.applied(12, 0, "body", 1, "", 0, 0, true, form);
  Defence.setSource(null);
  await skin.applied(12, 0, "body", 1, "heavyPistol", 0, 0, true, form);
  assert.deepEqual(said, [], "melee, or nothing known of the attack: the armor ablates in full");
  // An area is a ranged hit. No RangeGuard on the armor: nothing was cut, nothing is said.
  cut = 0;
  chat.length = 0;
  Defence.setSource({ tokenId: "atk", explosive: true, ranged: true, ammoType: "basic", kind: "grenade" });
  await skin.applied(20, 0, "body", 1, "grenade", 0, 0, true, form);
  assert.deepEqual(said.splice(0), [["hit", true, false], ["done", 0]]);
  assert.equal(chat.length, 0);

  // ThermaSkin on armor of SP11 or lower: fire damage is halved before armor. Only fire, and only what a card or area says is fire.
  fire = "halve";
  calls.length = 0;
  card({ ranged: true, ammoType: "incendiary", weapon: "shotgunShell" });
  await skin.applied(9, 0, "body", 1, "shotgunShell", 0, 0, true, form);
  assert.equal(calls.pop()[0], 5);
  assert.match(String(chat.at(-1)?.content), /ThermaSkin: fire damage is halved before armor \(9 to 5\)/);
  Defence.setSource({ tokenId: "atk", ranged: true, ammoType: "incendiary", kind: "flamethrower" });
  await skin.applied(10, 0, "body", 1, "shotgunShell", 0, 0, true, form);
  assert.equal(calls.pop()[0], 5, "a flamethrower's cone");
  card({ ranged: true, ammoType: "basic", weapon: "pistol" });
  await skin.applied(9, 0, "body", 1, "heavyPistol", 0, 0, true, form);
  assert.equal(calls.pop()[0], 9, "not fire");
  Defence.setSource(null);
  await skin.applied(9, 0, "body", 1, "shotgunShell", 0, 0, true, form);
  assert.equal(calls.pop()[0], 9, "typed in by hand: nothing says it's fire");
  // It still catches fire, and the burn at the end of the Turn is halved (on a card, with its button).
  assert.equal(Defence.fireStop(skin, 30), null);
  await Conditions.add("onFireStrong", skin);
  assert.ok(Conditions.has("onFireStrong", skin));
  const combat = makeCombat([skin], { round: 1 });
  game.combat = combat;
  chat.length = 0;
  await Turns.turnEnd(combat, combat.turns[0]);
  const burn = chat.find((m) => /ThermaSkin: 4 halved to 2/.test(String(m.content)));
  assert.ok(burn, "the burn's card says what the ThermaSkin did");
  assert.match(String(burn.content), /data-amount="2"/);
  await Conditions.remove(["onFireStrong"], skin);
  game.combat = null;

  // SP12 or more: nothing sets them On Fire, whatever tries; a fire weapon's damage counts in full.
  fire = "immune";
  assert.equal(Defence.fireStop(skin, 30), "thermaSkin");
  assert.equal(Defence.fireCatches(skin, null), false);
  assert.equal(Conditions.immune(skin, Registry.get("onFireDeadly")), true);
  assert.equal(Conditions.immune(skin, Registry.get("prone")), false);
  await Conditions.add("onFireMild", skin);
  assert.equal(Conditions.has("onFireMild", skin), false);
  card({ ranged: true, ammoType: "incendiary", weapon: "shotgunShell" });
  await skin.applied(9, 0, "body", 1, "shotgunShell", 0, 0, true, form);
  assert.equal(calls.pop()[0], 9, "fire weapons still hurt");
  chat.length = 0;
  canvas.scene.tokens.set("tk", { id: "tk", actor: skin });
  game.scenes.set?.("sc1", canvas.scene);
  await Arsenal.conditionsAsGM({ scene: "sc1", tokens: ["tk"], ids: ["onFireMild", "prone"], damage: 30 });
  assert.match(chat.map((m) => String(m.content)).join(" "), /Skin's ThermaSkin holds/);
  assert.equal(Conditions.has("onFireMild", skin), false);
  assert.ok(Conditions.has("prone", skin), "the rest of what the hit does still lands");
  game.modules.delete("cpr-neon-hub");
  game.messages.get = getMessage;
  Defence.setSource(null);
  assert.equal(Defence.fireStop(skin, 30), null);
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("a weapon in a popup mount: listed with the weapons while it's stowed, tagged, and the mount on the HUD asks which weapon it holds", async () => {
  asGM(true);
  const { weaponsOf, popupMountOf } = await import("../scripts/hud/catalog.js");
  const HUB = "cpr-neon-hub";
  const blade = (id, name, equipped, flags = {}) => ({ _id: id, name, type: "weapon", system: { isRanged: false, weaponType: "medMelee", damage: "2d6", handsReq: 1, equipped, installedItems: { list: [] } }, flags });
  const borg = crew("Popup", [
    chrome("arm", "Cyberarm", ["m"]), chrome("m", "Popup Melee Weapon", [], { flags: { [HUB]: { popup: "k" } } }), chrome("m2", "Popup Ranged Weapon"),
    blade("k", "Katana", "carried", { [HUB]: { popupOf: "m" } }), blade("b", "Baton", "carried"), blade("s", "Sword", "equipped"), blade("x", "Loose", "carried", { [HUB]: { popupOf: "gone" } })
  ]);
  // Without Neon Hub running its flags are still read: the mount has to be there, installed, and hold this weapon.
  assert.equal(popupMountOf(borg.items.get("k"), borg)?.name, "Popup Melee Weapon");
  assert.equal(popupMountOf(borg.items.get("b"), borg), null);
  assert.equal(popupMountOf(borg.items.get("x"), borg), null, "a mount that's gone holds nothing");
  assert.deepEqual(weaponsOf(borg).map((w) => w.name).sort(), ["Katana", "Sword"], "stowed in its mount it's still at hand; a weapon merely carried isn't");
  const listed = catalog(borg).weapons.filter((w) => String(w.key).startsWith("weapon:"));
  assert.deepEqual(listed.map((w) => [w.label, w.tag ?? null, w.sub]), [["Sword", null, "2d6"], ["Katana", "popup", "Popup · 2d6"]]);
  assert.deepEqual(listed[1].popup, { mount: "Popup Melee Weapon", stowed: true });
  assert.ok(listed[1].buttons.some((b) => b.key === "atk:k"), "it attacks from the mount: drawing it is free");
  borg.items.get("k").system.equipped = "equipped";
  assert.deepEqual(catalog(borg).weapons.find((w) => w.label === "Katana").popup, { mount: "Popup Melee Weapon", stowed: false });
  borg.items.get("m").system.isInstalled = false;
  assert.equal(popupMountOf(borg.items.get("k"), borg), null, "the mount is out");
  borg.items.get("m").system.isInstalled = true;
  // With Neon Hub: its word on the link, and each installed mount on the HUD, the empty one standing out.
  const asked = [];
  game.modules.set(HUB, { active: true, api: { items: { popupMounts: {
    of: (w) => (w.id === "k" ? borg.items.get("m") : null),
    mounts: () => [{ mount: borg.items.get("m"), kind: "melee", limb: "arm", weapon: borg.items.get("k") }, { mount: borg.items.get("m2"), kind: "ranged", limb: "arm", weapon: null }],
    pick: async (mount) => { asked.push(mount.id); return borg.items.get("b"); }
  } } } });
  assert.equal(popupMountOf(borg.items.get("k"), borg).id, "m");
  const hud = catalog(borg).chrome.filter((e) => String(e.key).startsWith("gear:popup:"));
  assert.deepEqual(hud.map((e) => [e.key, e.label, e.sub, !!e.alert]), [["gear:popup:m", "Popup Melee Weapon", "Katana", false], ["gear:popup:m2", "Popup Ranged Weapon", "Empty: pick a weapon", true]]);
  assert.equal((await Gear.run(borg, ["popup", "m2"]))?.name, "Baton");
  assert.deepEqual(asked, ["m2"]);
  game.modules.delete(HUB);
  assert.deepEqual(catalog(borg).chrome.filter((e) => String(e.key).startsWith("gear:popup:")), [], "the mounts are Neon Hub's to know");
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});
