/** Active Effects that outlive their cause: found, cleared, and deletable by the GM. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerSettings, asGM, notes } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
await registerSettings();
const { EffectsCheck, stateOf, stale } = await import("../scripts/conditions/effects-check.js");

test("the state of an effect: fine, left behind (and why), run out, or an item's own", () => {
  const ctx = { itemIds: new Set(["inj1"]), effectIds: new Set(["e1", "e2"]), now: 1000, own: ["Actor.a"], resolves: (u) => u === "Actor.a.Item.gun" };
  assert.deepEqual(stateOf({ id: "e1", flags: {} }, ctx), { state: "ok", reason: null });
  // A Critical Injury's marker, with the injury still on the sheet, and with it gone.
  assert.equal(stateOf({ id: "e1", flags: { [M]: { item: "inj1" } } }, ctx).state, "ok");
  assert.deepEqual(stateOf({ id: "e1", flags: { [M]: { item: "gone" } } }, ctx), { state: "orphan", reason: "injury" });
  // One that came along with a condition since removed.
  assert.deepEqual(stateOf({ id: "e9", flags: { [M]: { alsoOf: "e7" } } }, ctx), { state: "orphan", reason: "also" });
  assert.equal(stateOf({ id: "e9", flags: { [M]: { alsoOf: "e2" } } }, ctx).state, "ok");
  // A source that no longer exists; the character as its own source is fine.
  assert.deepEqual(stateOf({ id: "e1", origin: "Actor.a.Item.deleted", flags: {} }, ctx), { state: "orphan", reason: "source" });
  assert.equal(stateOf({ id: "e1", origin: "Actor.a.Item.gun", flags: {} }, ctx).state, "ok");
  assert.equal(stateOf({ id: "e1", origin: "Actor.a", flags: {} }, ctx).state, "ok");
  // Time.
  assert.deepEqual(stateOf({ id: "e1", duration: { seconds: 60, startTime: 900 }, flags: {} }, ctx), { state: "expired", reason: "time" });
  assert.equal(stateOf({ id: "e1", duration: { seconds: 600, startTime: 900 }, flags: {} }, ctx).state, "ok");
  assert.equal(stateOf({ id: "e1", duration: { seconds: null }, flags: {} }, ctx).state, "ok", "no clock");
  // An item's own effect is the item's business.
  assert.deepEqual(stateOf({ id: "x", onItem: "Cyberarm", origin: "nowhere", flags: {} }, ctx), { state: "item", reason: null });
  assert.deepEqual([stale({ state: "orphan" }), stale({ state: "expired" }), stale({ state: "ok" }), stale({ state: "item" })], [true, true, false, false]);
});

/** A character with effects that delete the way Foundry's do. */
function character() {
  const fx = (id, name, extra = {}) => ({ id, uuid: `Actor.a.ActiveEffect.${id}`, name, img: "i.svg", disabled: false, changes: [], flags: {}, ...extra });
  const effects = [
    fx("ok", "Stunned"),
    fx("brain", "Brain Injury", { flags: { [M]: { item: "gone", condition: "brainInjury" } }, changes: [{ key: "x" }] }),
    fx("arm", "Broken Arm", { flags: { [M]: { item: "inj1" } } }),
    fx("old", "Smoke", { duration: { seconds: 30, startTime: 0 } }),
    fx("src", "Blessing", { origin: "Actor.a.Item.deleted" })
  ];
  const actor = { name: "Hank", uuid: "Actor.a", items: [{ id: "inj1", name: "Broken Arm", effects: [fx("ie", "Broken Arm (item)")] }], deleted: [] };
  actor.effects = effects;
  actor.effects.get = (id) => effects.find((e) => e.id === id) ?? null;
  actor.deleteEmbeddedDocuments = async (type, ids) => { actor.deleted.push(...ids); for (const id of ids) effects.splice(effects.findIndex((e) => e.id === id), 1); };
  return actor;
}

test("the report, the purge and a GM's own delete", async () => {
  globalThis.fromUuidSync = () => null;
  game.time.worldTime = 1000;
  const actor = character();
  const rows = EffectsCheck.report(actor);
  assert.deepEqual(rows.map((r) => [r.name, r.state, r.reason]), [
    ["Stunned", "ok", null], ["Brain Injury", "orphan", "injury"], ["Broken Arm", "ok", null], ["Smoke", "expired", "time"], ["Blessing", "orphan", "source"], ["Broken Arm (item)", "item", null]
  ]);
  assert.equal(rows.at(-1).source, "Broken Arm");
  // A player can't clear anything.
  asGM(false);
  assert.deepEqual(await EffectsCheck.purge(actor), []);
  assert.equal(await EffectsCheck.remove(actor, "ok"), false);
  asGM(true);
  // As the world loads only what was left behind goes; a clock that ran out is the condition engine's to end.
  game.actors = [actor];
  game.scenes = [];
  notes.length = 0;
  assert.equal(await EffectsCheck.ready(), 2);
  assert.deepEqual(actor.deleted, ["brain", "src"]);
  assert.ok(notes.some(([, text]) => /Effects\.Swept|whose cause was gone/.test(String(text))));
  assert.equal(await EffectsCheck.ready(), 0, "nothing left to clear");
  // From the window: the run-out one too.
  assert.deepEqual(await EffectsCheck.purge(actor), ["Smoke"]);
  // And any of the character's own, by hand; never an item's.
  assert.equal(await EffectsCheck.remove(actor, "ok"), true);
  assert.equal(await EffectsCheck.remove(actor, "ie"), false);
  assert.deepEqual(actor.effects.map((e) => e.id), ["arm"]);
  asGM(false);
});
