/** Neon Conditions: the built-in set, the registry, the engine and its hooks, and CLT support. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { makeActor, registerSettings, settle, root, chat, notes, dice, worldSettings, asGM, missingKeys } from "./helpers/foundry.mjs";

const Settings = await registerSettings();
const { CONDITIONS, BY_ID, CORE_STATUS_IDS } = await import("../scripts/conditions/data.js");
const { Registry, sightChanges } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { Triggers } = await import("../scripts/conditions/triggers.js");
const { Environment } = await import("../scripts/environment/environment.js");
const { CLT, fromClt } = await import("../scripts/conditions/clt.js");
const { needsRepair } = await import("../scripts/conditions/cpr-flags.js");
// The engine loads this the first time a Critical Injury item is made. Loaded here, so that first hook isn't
// still reading files from disk when a test stops waiting for it.
await import("../scripts/neonfx/defence.js");

// Wire the document hooks as main.js does.
Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Hooks.on("createItem", (i, o, u) => Conditions.onCreateItem(i, o, u));
Hooks.on("deleteItem", (i, o, u) => Conditions.onDeleteItem(i, o, u));
Registry.refresh();

const SYS = "cyberpunk-red-core";
const M = "cpr-neon-combat-manager";

test("the built-in set: unique ids, valid references, names for all", () => {
  const ids = CONDITIONS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of CONDITIONS) {
    for (const id of [...(c.also ?? []), ...(c.suppressedBy ?? [])]) assert.ok(BY_ID[id], `${c.id} names ${id}`);
    if (c.secondary) assert.ok(BY_ID[c.secondary.adds]?.addiction, `${c.id} leads to an addiction`);
    assert.notEqual(Registry.get(c.id).name, `NEONCOMBAT.Condition.${c.id}.name`);
  }
  // Every Critical Injury in Cyberpunk RED's two tables.
  assert.equal(CONDITIONS.filter((c) => c.critical?.location === "body").length, 11);
  assert.equal(CONDITIONS.filter((c) => c.critical?.location === "head").length, 11);
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("the token HUD gets the Cyberpunk RED set; Foundry's generic statuses go, other modules' stay", () => {
  const ids = CONFIG.statusEffects.map((s) => s.id);
  assert.ok(ids.includes("brokenLeg") && ids.includes("onFireMild") && ids.includes("dead"));
  assert.ok(!ids.includes("bless"), "Foundry's fantasy statuses are replaced");
  assert.ok(ids.includes("neonhomeEncumbered"), "Neon At Home's statuses stay");
  assert.equal(ids.filter((i) => i === "dead").length, 1);
  // Every status that carries changes carries CPR's flags too, so one placed from the HUD is safe.
  for (const s of CONFIG.statusEffects.filter((x) => x.changes?.length)) assert.equal(needsRepair(s), false, s.id);
  assert.equal(CONFIG.statusEffects.find((s) => s.id === "wxHeavyRain").hud, false, "weather stays out of the HUD");
  assert.ok(CORE_STATUS_IDS.includes("bless"));
});

test("a sight penalty spreads over the configured keys as situational, ticked modifiers", async () => {
  assert.deepEqual(Registry.get("darkness").rawChanges.map((c) => c.key), ["bonuses.perceptionSight", "bonuses.ranged", "bonuses.melee"]);
  await Settings.set("sightKeys", "perceptionSight, ranged");
  Registry.refresh();
  assert.deepEqual(Registry.get("darkness").rawChanges.map((c) => [c.key, c.value, c.situational, c.onByDefault]), [["bonuses.perceptionSight", -4, true, true], ["bonuses.ranged", -4, true, true]]);
  assert.deepEqual(sightChanges(0), []);
});

test("conditions are found by id, shown name, system name or loosely", () => {
  assert.equal(Registry.get("brokenLeg").id, "brokenLeg");
  assert.equal(Registry.get("Broken Leg").id, "brokenLeg");
  assert.equal(Registry.get("foreign object (h)").id, "foreignObjectHead");
  assert.equal(Registry.get("On Fire (Mild)").id, "onFireMild");
  assert.equal(Registry.get("nonsense"), null);
});

test("adding a condition makes a well-formed effect; removing takes it off", async () => {
  const actor = makeActor({ name: "Rogue" });
  const [effect] = await Conditions.add("grappled", actor);
  assert.equal(effect.name, "Grappled");
  assert.deepEqual([...effect.statuses], ["grappled"]);
  assert.equal(effect.getFlag(M, "condition"), "grappled");
  assert.deepEqual(effect.changes, [{ key: "bonuses.allActions", mode: 2, value: "-2", priority: null }]);
  assert.deepEqual(effect.flags[SYS].changes.cats, { 0: "misc" });
  assert.equal(Conditions.has("Grappled", actor), true);
  // a second add doesn't duplicate
  await Conditions.add("grappled", actor);
  assert.equal(Conditions.effects(actor, "grappled").length, 1);
  await Conditions.remove("grappled", actor);
  assert.equal(Conditions.has("grappled", actor), false);
});

test("a group holds one at a time: a stronger fire replaces a milder one", async () => {
  const actor = makeActor({ name: "Torch" });
  await Conditions.add("onFireMild", actor);
  await Conditions.add("onFireDeadly", actor);
  await settle();
  assert.deepEqual(Conditions.active(actor).map((c) => c.id), ["onFireDeadly"]);
});

test("gear makes a character immune (Anti-Dazzle and flashbangs)", async () => {
  const shades = makeActor({ name: "Shades" }, [{ name: "Anti-Dazzle", type: "cyberware", system: { isInstalled: true } }]);
  const [none] = await Conditions.add("flashbanged", shades);
  assert.equal(none, undefined);
  assert.equal(Conditions.has("flashbanged", shades), false);
  assert.ok(notes.some(([, m]) => m.includes("protected")));
  // the same through the token HUD (a raw effect from the status entry)
  const status = CONFIG.statusEffects.find((s) => s.id === "flashbanged");
  const made = await shades.createEmbeddedDocuments("ActiveEffect", [{ ...status, statuses: ["flashbanged"] }]);
  assert.equal(made.length, 0);
});

test("timed conditions start their clock and end when world time passes them", async () => {
  const actor = makeActor({ name: "Teary" });
  game.time.worldTime = 1000;
  const [effect] = await Conditions.add("teargassed", actor);
  assert.deepEqual(effect.duration, { seconds: 60, startTime: 1000 });
  game.time.worldTime = 1057;
  await Conditions.expire();
  assert.equal(Conditions.has("teargassed", actor), true, "19 Rounds in, still crying");
  game.time.worldTime = 1060;
  await Conditions.expire();
  assert.equal(Conditions.has("teargassed", actor), false);
});

test("a drug wearing off asks for the Secondary Effect roll; its addiction is off while it runs", async () => {
  const actor = makeActor({ name: "Lacer" });
  game.time.worldTime = 0;
  chat.length = 0;
  await Conditions.add("blackLaceAddiction", actor);
  assert.equal(Conditions.effects(actor, "blackLaceAddiction")[0].changes.length, 1);
  await Conditions.add("blackLace", actor);
  await settle();
  const addiction = Conditions.effects(actor, "blackLaceAddiction")[0];
  assert.equal(addiction.changes.length, 0, "REF penalty off under the Primary Effect");
  assert.equal(addiction.getFlag(M, "suppressed").length, 1);
  game.time.worldTime = 86400;
  await Conditions.expire();
  await settle();
  assert.equal(Conditions.effects(actor, "blackLaceAddiction")[0].changes[0].key, "system.stats.ref.value", "and back on after");
  assert.ok(chat.some((m) => m.content.includes("DV17")), "Resist Torture/Drugs card");
});

test("Rapidetox purges drugs but not addictions; Speedheal heals BODY + WILL", async () => {
  const actor = makeActor({ name: "Clean", system: { derivedStats: { hp: { value: 20, max: 40 } } } });
  await Conditions.add(["synthcoke", "smash", "smashAddiction"], actor);
  await Conditions.add("rapidetox", actor);
  await settle();
  assert.deepEqual(Conditions.active(actor).map((c) => c.id).sort(), ["rapidetox", "smashAddiction"]);
  await Conditions.add("speedheal", actor);
  await settle();
  assert.equal(actor.system.derivedStats.hp.value, 31, "6 BODY + 5 WILL");
});

test("Stabilizing a Mortally Wounded character: 1 HP, Unconscious for a minute, penalty reset", async () => {
  const actor = makeActor({ name: "Bleeder", system: { derivedStats: { hp: { value: -3, max: 40 }, deathSave: { penalty: 3, basePenalty: 1 } } } });
  await Conditions.add("stabilized", actor);
  await settle();
  assert.equal(actor.system.derivedStats.hp.value, 1);
  assert.equal(actor.system.derivedStats.deathSave.penalty, 1);
  assert.equal(Conditions.effects(actor, "unconscious")[0].duration.seconds, 60);
});

test("Critical Injury conditions add CPR's own item; the item and the marker go together", async () => {
  const brokenLeg = { _id: "yBy9rlhgZeaWGtHh", name: "Broken Leg", type: "criticalInjury", system: { location: "body" } };
  game.packs.set("cyberpunk-red-core.core_critical-injuries-body", {
    getIndex: async () => [{ _id: brokenLeg._id, name: brokenLeg.name }],
    getDocument: async () => ({ toObject: () => structuredClone(brokenLeg) })
  });
  const actor = makeActor({ name: "Limp" });
  await Conditions.add("brokenLeg", actor);
  await settle(12); // the condition is on first, then the item and the marker
  const item = actor.items.find((i) => i.type === "criticalInjury");
  assert.equal(item?.name, "Broken Leg");
  const marker = Conditions.effects(actor, "brokenLeg")[0];
  assert.deepEqual(marker.changes.map((c) => [c.key, c.value]), [["bonuses.evasion", "-2"], ["system.stats.move.value", "1"]], "CPR's item carries the -4 MOVE; the marker the 2070 Evasion penalty and MOVE's floor of 1");
  assert.equal(marker.changes[1].mode, 4, "the floor is an UPGRADE, applied after CPR's ADD");
  assert.match(marker.description, /Critical Injury item carries/);
  assert.equal(marker.getFlag(M, "item"), item.id);
  await Conditions.remove("brokenLeg", actor);
  await settle();
  assert.equal(actor.items.size, 0, "removing the condition removes the item");

  // An item from CPR's own Critical Injury roll shows on the token, and leaves with it.
  const [rolled] = await actor.createEmbeddedDocuments("Item", [structuredClone(brokenLeg)]);
  await settle();
  assert.equal(Conditions.effects(actor, "brokenLeg")[0]?.getFlag(M, "item"), rolled.id);
  assert.deepEqual(Conditions.effects(actor, "brokenLeg")[0].changes.map((c) => c.value), ["-2", "1"], "a rolled Broken Leg gets the Evasion penalty (and MOVE's floor) too");
  assert.match(Conditions.effects(actor, "brokenLeg")[0].description, /Critical Injury item carries/, "the marker says CPR's item does the rest");
  // The other leg: its own item, its own marker, -4 Evasion in all.
  const { _id, ...otherLeg } = structuredClone(brokenLeg);
  const [second] = await actor.createEmbeddedDocuments("Item", [otherLeg]);
  await settle();
  assert.equal(Conditions.effects(actor, "brokenLeg").length, 2);
  assert.equal(Conditions.effects(actor, "brokenLeg").flatMap((e) => e.changes).filter((c) => c.key === "bonuses.evasion").reduce((s, c) => s + Number(c.value), 0), -4);
  await actor.deleteEmbeddedDocuments("Item", [second.id]);
  await settle();
  await actor.deleteEmbeddedDocuments("Item", [rolled.id]);
  await settle();
  assert.equal(Conditions.has("brokenLeg", actor), false);
});

test("Wound States follow CPR's own as HP changes", async () => {
  const actor = makeActor({ name: "Hurt" });
  await actor.update({ "system.derivedStats.hp.value": 30 });
  await Triggers.syncWound(actor);
  assert.deepEqual(Conditions.active(actor).map((c) => c.id), ["lightlyWounded"]);
  await actor.update({ "system.derivedStats.hp.value": 0 });
  await Triggers.syncWound(actor);
  assert.deepEqual(Conditions.active(actor).map((c) => c.id), ["mortallyWounded"]);
  assert.deepEqual(Conditions.effects(actor, "mortallyWounded")[0].changes.map((c) => [c.key, c.value]), [["system.stats.move.value", "-6"], ["system.stats.move.value", "1"]], "CPR applies the -4 itself; the -6 MOVE (minimum 1) is ours (2070)");
  await actor.update({ "system.derivedStats.hp.value": 40 });
  await Triggers.syncWound(actor);
  assert.deepEqual(Conditions.active(actor), []);
});

test("triggers add a condition when the test passes and undo it when it stops", async () => {
  const actor = makeActor({ name: "Lucky" });
  await Settings.set("triggers", [{ id: "t1", path: "system.stats.luck.value", op: "lte", value: "0", condition: "extremeStress", action: "add", revert: true, types: ["character"] }]);
  await actor.update({ "system.stats.luck.value": 0 });
  await Triggers.evaluate(actor);
  assert.equal(Conditions.has("extremeStress", actor), true);
  await actor.update({ "system.stats.luck.value": 3 });
  await Triggers.evaluate(actor);
  assert.equal(Conditions.has("extremeStress", actor), false);
  await Settings.set("triggers", []);
});

test("an override from the Condition Lab changes the condition everywhere", async () => {
  await Settings.set("conditionOverrides", { tornMuscle: { changes: [{ key: "bonuses.melee", value: -3 }], name: "Shredded" } });
  Registry.refresh();
  assert.equal(Registry.get("tornMuscle").name, "Shredded");
  assert.equal(CONFIG.statusEffects.find((s) => s.id === "tornMuscle").changes[0].value, "-3");
  await Settings.set("conditionOverrides", { tornMuscle: { disabled: true } });
  Registry.refresh();
  assert.equal(CONFIG.statusEffects.some((s) => s.id === "tornMuscle"), false);
  await Settings.set("conditionOverrides", {});
  Registry.refresh();
});

test("game.clt stand-in: CLT-style calls work on Neon Conditions", async () => {
  delete game.clt;
  CLT.install();
  assert.equal(game.clt.neon, M);
  const actor = makeActor({ name: "Macro" });
  await game.clt.addCondition("Prone", actor);
  assert.equal(game.clt.hasCondition("Prone", actor), true);
  assert.equal(game.clt.getCondition("Prone").id, "prone");
  assert.deepEqual(game.clt.getConditions(actor).map((c) => c.name), ["Prone"]);
  await game.clt.toggleCondition("Prone", actor);
  assert.equal(game.clt.hasCondition("Prone", actor), false);
});

test("Condition Lab & Triggler's Cyberpunk RED map imports, typos and all; its effects move over", async () => {
  const map = [
    { id: "rlwo5d6rzwl5rnup", name: "Brain Injury" },
    { id: "bbjmpwk9nkloxo1i", name: "Aspyhixiating" },
    { id: "r4kadyvk4trrgh8p", name: "Unconcious" },
    { id: "ed97q4btoj3ggpip", name: "Smash Addicition" },
    { id: "rd2fh4knrle6g0jb", name: "Foreign Object (Body)" },
    { id: "dx5p60wq8zh7owm1", name: "Quick Fix", icon: "systems/cyberpunk-red-core/icons/compendium/status/quickfix.svg" },
    { id: "zzz", name: "Doused", activeEffect: { changes: [{ key: "bonuses.stealth", value: "-1", mode: 2 }] } }
  ];
  const { matches, custom } = fromClt(map);
  assert.equal(matches.rlwo5d6rzwl5rnup, "brainInjury");
  assert.equal(matches.bbjmpwk9nkloxo1i, "asphyxiating");
  assert.equal(matches.r4kadyvk4trrgh8p, "unconscious");
  assert.equal(matches.ed97q4btoj3ggpip, "smashAddiction");
  assert.equal(matches.rd2fh4knrle6g0jb, "foreignObject");
  assert.deepEqual(custom.map((c) => c.name), ["Quick Fix", "Doused"]);

  // The world still has CLT's saved map though the module is off.
  worldSettings.set("clt", { key: "condition-lab-triggler.activeConditionMap", value: JSON.stringify(map) });
  const actor = makeActor({ name: "Old" });
  actor.effects.set("old1", { _id: "old1", id: "old1", name: "Unconcious", changes: [], statuses: new Set(["r4kadyvk4trrgh8p"]), flags: { "condition-lab-triggler": { conditionId: "r4kadyvk4trrgh8p" } },
    async update(u) {
      for (const [k, v] of Object.entries(u)) foundry.utils.setProperty(this, k, v);
    },
    getFlag(s, k) {
      return this.flags?.[s]?.[k];
    } });
  asGM(true);
  const result = await CLT.migrate();
  assert.equal(result.added, 2);
  assert.equal(result.effects, 1);
  assert.equal(Conditions.has("unconscious", actor), true, "the old CLT effect now counts as Unconscious");
  assert.ok(Registry.get("Doused"), "a custom condition now");
  assert.equal(Settings.get("migratedClt"), true);
});

test("effects other modules make with changes get CPR's bookkeeping, so the sheet keeps opening", async () => {
  const actor = makeActor({ name: "Modded" });
  const [e] = await actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Someone's buff", changes: [{ key: "bonuses.stealth", value: "1", mode: 2 }] }]);
  assert.deepEqual(e.flags[SYS].changes.cats, { 0: "skill" });
  assert.deepEqual(e.flags[SYS].changes.situational, { 0: { isSituational: false, onByDefault: false } });
});

test("formulas: stats, sums and dice", () => {
  const actor = makeActor({ name: "Calc" });
  assert.equal(Conditions.formula("@body", actor).total, 6);
  assert.equal(Conditions.formula("@body+@will", actor).total, 11);
  assert.equal(Conditions.formula("2", actor).total, 2);
  dice.push(6, 6, 1, 1, 1, 1);
  assert.equal(Conditions.formula("6d6", actor).total, 16);
});

test("the set's own icons are in the module", () => {
  const own = `modules/${M}/`;
  const ours = CONDITIONS.filter((c) => c.img.startsWith(own));
  assert.ok(ours.length);
  assert.deepEqual(ours.filter((c) => !existsSync(path.join(root, c.img.slice(own.length)))).map((c) => `${c.id}: ${c.img}`), []);
});

/** Deletes as Foundry's server does: one id that's gone and the whole batch is refused, naming it. */
function strictDeletes(actor) {
  const real = actor.deleteEmbeddedDocuments;
  const gone = new Set();
  const asked = [];
  actor.deleteEmbeddedDocuments = async function (type, ids, options) {
    asked.push([...ids]);
    await new Promise((r) => setTimeout(r, 5));
    const missing = ids.find((id) => gone.has(id) || !this.effects.get(id));
    if (missing) throw new Error(`ActiveEffect "${missing}" does not exist!`);
    return real.call(this, type, ids, options);
  };
  return { gone, asked };
}

test("an effect someone else deleted first doesn't keep the rest in place", async () => {
  const actor = makeActor({ name: "Raced" });
  const [a] = await Conditions.add("prone", actor);
  const [b] = await Conditions.add("grappled", actor);
  const [c] = await Conditions.add("deaf", actor);
  await settle();
  const { gone, asked } = strictDeletes(actor);
  // The server has lost two of them, and this client hasn't heard.
  gone.add(a.id);
  gone.add(b.id);
  await Conditions.removeAll(actor);
  assert.deepEqual(asked, [[a.id, b.id, c.id], [b.id, c.id], [c.id]]);
  assert.equal(Conditions.has("deaf", actor), false);
  // One that isn't here at all is never asked for.
  asked.length = 0;
  assert.deepEqual(await Conditions.deleteEffects(actor, ["nothing"]), []);
  assert.deepEqual(asked, []);
  // Anything else that goes wrong is still said.
  actor.deleteEmbeddedDocuments = async () => { throw new Error("lacks permission"); };
  await assert.rejects(Conditions.deleteEffects(actor, [a.id]), /lacks permission/);
});

test("an actor's trigger passes run one after another, each on what the last one left", async () => {
  const actor = makeActor({ name: "Busy" });
  await actor.update({ "system.derivedStats.hp.value": 30 });
  await Triggers.evaluate(actor);
  await settle();
  assert.ok(Conditions.has("lightlyWounded", actor));
  const { asked } = strictDeletes(actor);
  await actor.update({ "system.derivedStats.hp.value": 40 });
  await Promise.all([Triggers.evaluate(actor), Triggers.evaluate(actor), Triggers.evaluate(actor)]);
  assert.equal(asked.length, 1, "only the first had anything to delete");
  assert.deepEqual(Conditions.active(actor), []);
  // A pass that fails is its caller's to hear of, and doesn't stop the next.
  const bad = Conditions.queued(actor, async () => { throw new Error("no"); });
  const next = Conditions.queued(actor, async () => "ran");
  await assert.rejects(bad, /no/);
  assert.equal(await next, "ran");
  assert.equal(Conditions._queue.size, 0);
});

test("everything at once on one actor: nothing is left, and nothing is asked for twice", async () => {
  const actor = makeActor({ name: "Crowded" });
  const ids = ["sleep", "blind", "deaf", "grappled", "suppressed"];
  await Conditions.add(ids, actor);
  await settle();
  assert.ok(Conditions.has("prone", actor), "Sleep brought Prone along");
  const { asked } = strictDeletes(actor);
  const strict = actor.deleteEmbeddedDocuments;
  const refused = [];
  actor.deleteEmbeddedDocuments = function (...args) {
    return strict.apply(this, args).catch((err) => {
      refused.push(err.message);
      throw err;
    });
  };
  const all = Conditions.active(actor).map((c) => c.id);
  assert.equal(all.length, 6);
  const done = await Promise.allSettled([
    Conditions.removeAll(actor),
    Conditions.removeAll(actor),
    Conditions.remove(["prone", "sleep", "onFireMild", "blind"], actor),
    Conditions.remove(all, actor)
  ]);
  await settle();
  assert.deepEqual(done.map((d) => d.status), Array(4).fill("fulfilled"));
  assert.deepEqual(Conditions.active(actor), []);
  assert.deepEqual(refused, []);
  assert.equal(asked.flat().length, 6, "each effect once");
  // The cascades, a toggle, the environment and the triggers in between: still no clash, and no one waits for themselves.
  await Promise.all([
    Conditions.add("sleep", actor),
    Conditions.toggle("grappled", actor),
    Conditions.removeAll(actor),
    Environment.apply(actor, new Map()),
    Triggers.evaluate(actor),
    Conditions.removeAll(actor)
  ]);
  for (let i = 0; i < 50 && Conditions._queue.size; i++) await settle();
  assert.equal(Conditions._queue.size, 0);
  assert.deepEqual(Conditions.active(actor), [], "Sleep, gone again, brings no Prone");
  assert.deepEqual(refused, []);
});

test("the same automatic condition put on by two clients at once: one stays, whichever client clears it", async () => {
  const actor = makeActor({ name: "Twice" });
  const twin = async (id, managed, more = {}) => {
    const c = Registry.get(id);
    // What another client's write looks like from here: an effect that arrives without this client's queue.
    await actor.createEmbeddedDocuments("ActiveEffect", [Registry.effectData(c, { flags: { [M]: { managed, ...more } } })], {});
  };
  await Conditions.add("darkness", actor, { managed: "env" });
  await twin("darkness", "env");
  await settle();
  for (let i = 0; i < 50 && Conditions._queue.size; i++) await settle();
  assert.equal(Conditions.effects(actor, "darkness").length, 1, "cleared as it arrives");

  // Doubles already in the world (no hook saw them made): the next pass clears them, and keeps the lowest id.
  const loaded = async (n) => {
    const on = Hooks.callAll;
    Hooks.callAll = (name, ...args) => (name === "createActiveEffect" ? true : on.call(Hooks, name, ...args));
    try {
      for (let i = 0; i < n; i++) {
        await twin("darkness", "env");
        await twin("lightlyWounded", "wound");
      }
    } finally {
      Hooks.callAll = on;
    }
  };
  await loaded(2);
  const low = Conditions.effects(actor, "darkness").map((e) => e.id).sort()[0];
  assert.equal(Conditions.effects(actor, "darkness").length, 3);
  await Environment.apply(actor, new Map([["darkness", { changes: null }]]));
  assert.deepEqual(Conditions.effects(actor, "darkness").map((e) => e.id), [low]);
  assert.equal(Conditions.effects(actor, "lightlyWounded").length, 1, "a Wound State's double too");

  // Put there on purpose, or for different reasons: not spares.
  await Conditions.add("foreignObject", actor, { allowDuplicates: true, flags: {} });
  await Conditions.add("foreignObject", actor, { allowDuplicates: true, flags: {} });
  await twin("darkness", "gear");
  assert.deepEqual(Conditions.spares(actor), []);
});

test("passes at the same time put a condition on once, each token's own actor by itself", async () => {
  const linked = makeActor({ name: "Linked" });
  const loose = makeActor({ name: "Loose" });
  const dark = new Map([["darkness", { changes: null }], ["wxBlackout", { changes: null }]]);
  // A linked actor with three tokens is one actor: three passes over it.
  await Promise.all([linked, loose, linked, loose, linked].map((a) => Environment.apply(a, dark)));
  await settle();
  for (const a of [linked, loose]) assert.deepEqual(["darkness", "wxBlackout"].map((id) => Conditions.effects(a, id).length), [1, 1]);
});
