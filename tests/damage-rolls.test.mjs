/** Damage under Cyberpunk RED 0.93: formulas changed through the roll's terms, the dice's own Critical Injury, cards with their dice. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, registerSettings, asGM, chat, dice } from "./helpers/foundry.mjs";
import { damageRoll, showing, CPRDamageRoll, CPRStatRoll } from "./helpers/cpr-rolls.mjs";

await registerSettings();
const F = await import("../scripts/roller/formula.js");
const { CPR } = await import("../scripts/cpr.js");
const { Bridge } = await import("../scripts/roller/bridge.js");

beforeEach(() => {
  asGM(true);
  chat.length = 0;
  dice.length = 0;
});

test("the marker is taken off a formula and put back on its first dice", () => {
  assert.equal(F.markerOf("4d6dl1dmg2>=5 + 1d10"), "dmg2>=5");
  assert.equal(F.markerOf("4d6"), "");
  assert.equal(F.plainFormula("4d6dl1dmg + 2"), "4d6dl1 + 2");
  assert.equal(F.withMarker("2d6 + 1d10", "dmg"), "2d6dmg + 1d10");
  assert.equal(F.withMarker("4d6dl1dmg", "dmg0"), "4d6dl1dmg0");
  assert.equal(F.withMarker("4d6dmg", ""), "4d6");
  assert.deepEqual([F.thresholdOf([4, 5, 6], 6), F.thresholdOf([6], 6), F.thresholdOf([1, 6], 6), F.thresholdOf([], 6)], [4, 6, null, null]);
});

test("a roll's dice really change (its formula can only be read), and keep what makes a Critical Injury", async () => {
  const roll = damageRoll("3d6");
  roll.formula = "9d6";
  assert.equal(roll.formula, "3d6dmg", "as in the system: writing it does nothing");
  F.setFormula(roll, "4d6dl1");
  assert.equal(roll.formula, "4d6dl1dmg");
  await showing(roll, [6, 6, 1, 2]);
  assert.deepEqual([roll.faces, roll.resultTotal, roll.wasCritical()], [[6, 6, 2], 14, true]);
  const five = damageRoll("3d6");
  F.setFormula(five, five.formula, { marker: F.critMarker(5) });
  await showing(five, [5, 6, 1]);
  assert.equal(five.wasCritical(), true);
});

test("the lowest die rerolled: crossed out on the card, the sum and the Critical Injury read again", async () => {
  const r = damageRoll("3d6");
  await showing(r, [6, 1, 3]);
  assert.deepEqual(F.replaceLowest(r, 6), { was: 1, now: 6 });
  assert.deepEqual([r.faces, r.total, r.resultTotal, r.wasCritical()], [[6, 3, 6], 15, 15, true]);
  assert.equal(r.dice[0].results[1].rerolled, true);
});

/** The system's damage roll, where Bridge finds it. */
function withRolls(fn) {
  return async () => {
    const saved = Bridge.rolls;
    Bridge.rolls = { ...(saved ?? {}), CPRDamageRoll };
    try {
      await fn();
    } finally {
      Bridge.rolls = saved;
    }
  };
}

test("a damage card of ours: the system's roll with its dice drawn and the roll on the message", withRolls(async () => {
  const actor = makeActor({ name: "Fury" });
  dice.push(6, 6, 2);
  const plain = await CPR.damageCard(actor, { title: "Bite", formula: "3d6", net: false });
  assert.deepEqual([plain.total, plain.crit], [14, true]);
  const card = chat.at(-1);
  assert.equal(card.rolls.length, 1);
  assert.match(card.rolls[0].diceHTML, /dice-roll/);
  assert.equal(card.rolls[0].criticalCard, true);
  // Kept from the table: the card alone, since a whisper with dice says something was rolled.
  await CPR.damageCard(actor, { title: "Bite", formula: "3d6", secret: true, net: false });
  assert.equal(chat.at(-1).rolls, undefined);
  assert.ok(chat.at(-1).whisper.length);
}));

test("Critical Injury rules on those cards: none on NET damage, a face of its own, and faces no marker can say", withRolls(async () => {
  const actor = makeActor({ name: "Lattice" });
  dice.push(6, 6);
  const net = await CPR.damageCard(actor, { title: "Zap", formula: "2d6", net: true });
  assert.equal(net.crit, false);
  dice.push(5, 6, 1);
  assert.equal((await CPR.damageCard(actor, { title: "Claws", formula: "3d6", critFace: 5, net: false })).crit, true);
  dice.push(4, 4, 1);
  assert.equal((await CPR.damageCard(actor, { title: "Claws", formula: "3d6", critOn: [4, 5, 6], net: false })).crit, true);
  dice.push(1, 1, 4);
  assert.equal((await CPR.damageCard(actor, { title: "Odd", formula: "3d6", critOn: [1, 6], net: false })).crit, true);
  dice.push(1, 2, 4);
  assert.equal((await CPR.damageCard(actor, { title: "Odd", formula: "3d6", critOn: [1, 6], net: false })).crit, false);
  dice.push(6, 1, 6, 3);
  const re = await CPR.damageCard(actor, { title: "Bite", formula: "3d6", rerollLowest: true, net: false });
  assert.deepEqual([re.rerolled, re.total, re.crit], [{ was: 1, now: 3 }, 15, true]);
}));

test("a fumble's second die comes as a negative number", async () => {
  const roll = CPRStatRoll.create("REF", 8);
  dice.push(1, 7);
  await roll.roll();
  assert.deepEqual([roll.initialRoll, roll.criticalRoll, roll.resultTotal, roll.wasCritFail()], [1, -7, 2, true]);
});
