/**
 * Neon Conditions: the built-in Cyberpunk RED condition set.
 *
 * Mechanics follow the Cyberpunk RED core rulebook (page numbers are the printed pages) and,
 * for weather, R. Talsorian's free Night City Weather DLC (NCW). Every name and hint shown in
 * Foundry is this module's own wording (lang/en.json, NEONCOMBAT.Condition.<id>); nothing here
 * reproduces the book's text.
 *
 * A condition:
 *   id          status id (Foundry's own id where the meaning matches: dead, unconscious, prone, blind, deaf, sleep)
 *   category    wound | critical | combat | hazard | situation | drug | chrome | quickhack | awareness | weather | visibility
 *   img         icon (Cyberpunk RED's own status icons where it has one)
 *   page        rulebook reference shown in the Condition Lab
 *   changes     [{ key, value, situational?, onByDefault?, mode? }] in CPR roll keys (see cpr-flags.js);
 *               a "minimum 1" MOVE is a second change in UPGRADE mode (4), which Foundry applies last
 *   sight       a penalty to "tasks that need sight", expanded at runtime into the keys set in
 *               the module settings (default Perception (sight), ranged and melee attacks)
 *   duration    seconds of world time (a Round is 3 s, so 60 s is 20 Rounds)
 *   overlay     shown large over the token
 *   defeated    marks the combatant defeated
 *   group       only one condition of a group at a time (adding one removes the others)
 *   also        other conditions added with this one
 *   critical    { location, name }: the Critical Injury item in CPR's compendium it stands for
 *   extra       changes CPR's Critical Injury item doesn't carry (newer rulings): the marker keeps
 *               them while the item applies the rest. Also part of `changes` for when there's no item
 *   turnStart / turnEnd  { damage, armor?, note? } automation when the bearer's Turn starts or ends
 *   moveDamage  bonus damage when the bearer moves more than 4 m/yds on foot in a Turn
 *   moveLock    no Move Action next Turn after moving more than 4 m/yds
 *   remindOnce  a reminder on the bearer's next Turn start, once
 *   suppressedBy  conditions whose presence switches this one's changes off (addictions)
 *   purges      categories removed when this is added (Rapidetox)
 *   immune      { items: [names], conditions: [ids] } gear or cyberware in use, or a condition running, that makes the bearer immune
 *   alsoUnless  { <also id>: [condition ids] }: one of `also` left out for a bearer with one of those running
 *   endsTurn    goes at the end of the bearer's Turn (the next one, when it's marked to sit the current one out)
 *   loseMove    the bearer's next Turn has no Move Action; the condition goes as that Turn starts
 *   heal        HP healed when added (Speedheal), unless Mortally Wounded
 *   healBonus   { items: [names], value }: chrome that adds to that heal (a Universal Booster)
 *   stabilize   a Mortally Wounded bearer goes to 1 HP, Unconscious for a minute, Death Save penalty reset
 *   addiction   an addiction (Rapidetox doesn't purge it)
 *   secondary   { dv, adds }: when the drug wears off, a Resist Torture/Drugs Check against dv or gain `adds`
 *   hud         false to keep it out of the token HUD (added automatically instead)
 *   mirror      "wound": follows CPR's Wound State, which applies its roll penalties itself;
 *               "rebuild": follows the 2070 guns in hand (Neon Arsenal adds their numbers on the roll)
 *   fire        a fire's stage (1 Mild, 2 Strong, 3 Deadly): "Already On Fire" pushes a repeat up a stage
 *   wakeOnDamage  ends when the bearer takes damage (unless drugged asleep or choked out)
 *   chrome      { kind, os? }: speedware or Berserk running (scripts/neonfx/chrome.js keeps it in step with the
 *               chrome's "(active)" effect, the token's Neon FX switch and the current Initiative)
 *   consume     "check": gone once the bearer's next Cyberpunk RED roll card is posted (the Plot Die)
 *
 * A change's value may be a dice formula ("-1d6"): it is rolled when the condition is added.
 * Pages marked "2070" are the Unification Era Core Rules (the 2070 update to the core book).
 */

const S = "systems/cyberpunk-red-core/icons/compendium/status";
const A = "modules/cpr-neon-combat-manager/assets/icons";
const DAY = 86400;
const HOUR = 3600;

/** Initiative up by n while speedware runs. */
const init = (n) => ({ key: "bonuses.initiative", value: n });
const ds = (n = 1) => ({ key: "bonuses.deathSavePenalty", value: n });
/** MOVE down by n, but not below 1 (an UPGRADE change, applied after every ADD). */
const move = (n) => [{ key: "system.stats.move.value", value: n }, MOVE_MIN];
const MOVE_MIN = { key: "system.stats.move.value", value: 1, mode: 4 };

export const CATEGORIES = ["wound", "critical", "combat", "hazard", "situation", "drug", "chrome", "quickhack", "awareness", "weather", "visibility"];

const R3 = 9; // 3 Rounds
/** Berserk's Operating Systems, on a body with no FBC or Cyberspine to carry them: -4 to ranged attacks. */
const NO_FRAME = { key: "bonuses.ranged", value: -4 };
const R20 = 60; // 20 Rounds

export const CONDITIONS = [
  /* ------------------------------------------------------------------ */
  /*  Wound States (p.186): CPR applies these penalties itself          */
  /* ------------------------------------------------------------------ */
  { id: "lightlyWounded", category: "wound", img: `${S}/wounded_lightly.svg`, page: 186, mirror: "wound", group: "wound", hud: false },
  { id: "seriouslyWounded", category: "wound", img: `${S}/wounded_seriously.svg`, page: 186, mirror: "wound", group: "wound", hud: false },
  // CPR takes the -4 off rolls itself; the book's -6 MOVE (min 1) is ours.
  { id: "mortallyWounded", category: "wound", img: `${S}/wounded_mortally.svg`, page: "186 · 2070", mirror: "wound", group: "wound", hud: false,
    changes: move(-6) },
  { id: "dead", category: "wound", img: "icons/svg/skull.svg", page: 188, overlay: true, defeated: true },
  { id: "unconscious", category: "wound", img: `${S}/unconcious.svg`, page: "177 · 2070", overlay: true, wakeOnDamage: true },
  { id: "stabilized", category: "wound", img: "icons/svg/regen.svg", page: 186, stabilize: true },

  /* ------------------------------------------------------------------ */
  /*  Critical Injuries (p.187-188): CPR's own items carry the effects  */
  /* ------------------------------------------------------------------ */
  { id: "dismemberedArm", category: "critical", img: `${S}/dismembered_arm.svg`, page: 187, critical: { location: "body", name: "Dismembered Arm" }, changes: [ds()] },
  { id: "dismemberedHand", category: "critical", img: `${S}/dismembered_hand.svg`, page: 187, critical: { location: "body", name: "Dismembered Hand" }, changes: [ds()] },
  { id: "collapsedLung", category: "critical", img: `${S}/collapsed_lung.svg`, page: 187, critical: { location: "body", name: "Collapsed Lung" }, changes: [...move(-2), ds()], extra: [MOVE_MIN] },
  { id: "brokenRibs", category: "critical", img: `${S}/broken_ribs.svg`, page: 187, critical: { location: "body", name: "Broken Ribs" }, moveDamage: 5 },
  { id: "brokenArm", category: "critical", img: `${S}/broken_arm.svg`, page: 187, critical: { location: "body", name: "Broken Arm" } },
  { id: "foreignObject", category: "critical", img: `${S}/foreign_object_body.svg`, page: 187, critical: { location: "body", name: "Foreign Object" }, moveDamage: 5 },
  // 2070: a Broken Leg also costs -2 Evasion; each leg is its own injury, so two make -4.
  { id: "brokenLeg", category: "critical", img: `${S}/broken_leg.svg`, page: "187 · 2070", critical: { location: "body", name: "Broken Leg" },
    changes: [...move(-4), { key: "bonuses.evasion", value: -2 }], extra: [{ key: "bonuses.evasion", value: -2 }, MOVE_MIN] },
  { id: "tornMuscle", category: "critical", img: `${S}/torn_muscle.svg`, page: 187, critical: { location: "body", name: "Torn Muscle" }, changes: [{ key: "bonuses.melee", value: -2 }] },
  { id: "spinalInjury", category: "critical", img: `${S}/spinal_injury.svg`, page: 187, critical: { location: "body", name: "Spinal Injury" }, changes: [ds()], remindOnce: true },
  { id: "crushedFingers", category: "critical", img: `${S}/crushed_fingers.svg`, page: 187, critical: { location: "body", name: "Crushed Fingers" }, changes: [{ key: "bonuses.allActionsHands", value: -4 }] },
  { id: "dismemberedLeg", category: "critical", img: `${S}/dismembered_leg.svg`, page: 187, critical: { location: "body", name: "Dismembered Leg" }, changes: [...move(-6), ds()], extra: [MOVE_MIN] },
  { id: "lostEye", category: "critical", img: `${S}/lost_eye.svg`, page: 188, critical: { location: "head", name: "Lost Eye" }, changes: [{ key: "bonuses.ranged", value: -4 }, { key: "bonuses.perceptionSight", value: -4 }, ds()] },
  { id: "brainInjury", category: "critical", img: `${S}/brain_injury.svg`, page: 188, critical: { location: "head", name: "Brain Injury" }, changes: [{ key: "bonuses.allActions", value: -2 }, ds()] },
  { id: "damagedEye", category: "critical", img: `${S}/damaged_eye.svg`, page: 188, critical: { location: "head", name: "Damaged Eye" }, changes: [{ key: "bonuses.ranged", value: -2 }, { key: "bonuses.perceptionSight", value: -2 }] },
  { id: "concussion", category: "critical", img: `${S}/concussion.svg`, page: 188, critical: { location: "head", name: "Concussion" }, changes: [{ key: "bonuses.allActions", value: -2 }] },
  { id: "brokenJaw", category: "critical", img: `${S}/broken_jaw.svg`, page: 188, critical: { location: "head", name: "Broken Jaw" }, changes: [{ key: "bonuses.allActionsSpeech", value: -4 }] },
  { id: "foreignObjectHead", category: "critical", img: `${S}/foreign_object_head.svg`, page: 188, critical: { location: "head", name: "Foreign Object (H)" }, moveDamage: 5 },
  { id: "whiplash", category: "critical", img: `${S}/whiplash.svg`, page: 188, critical: { location: "head", name: "Whiplash" }, changes: [ds()] },
  { id: "crackedSkull", category: "critical", img: `${S}/cracked_skull.svg`, page: 188, critical: { location: "head", name: "Cracked Skull" }, changes: [ds()] },
  { id: "damagedEar", category: "critical", img: `${S}/damaged_ear.svg`, page: 188, critical: { location: "head", name: "Damaged Ear" }, changes: [{ key: "bonuses.perceptionHearing", value: -2 }], moveLock: true },
  { id: "crushedWindpipe", category: "critical", img: `${S}/crushed_windpipe.svg`, page: 188, critical: { location: "head", name: "Crushed Windpipe" }, changes: [ds()] },
  { id: "lostEar", category: "critical", img: `${S}/lost_ear.svg`, page: 188, critical: { location: "head", name: "Lost Ear" }, changes: [{ key: "bonuses.perceptionHearing", value: -4 }, ds()], moveLock: true },

  /* ------------------------------------------------------------------ */
  /*  Combat (p.168-185)                                                */
  /* ------------------------------------------------------------------ */
  // 2070: -4 Evasion against melee attacks and to resist or break Grapples (each a toggle in the roll dialog).
  { id: "prone", category: "combat", img: `${S}/prone.svg`, page: "169 · 2070",
    changes: [{ key: "bonuses.evasion", value: -4, situational: true, onByDefault: true }, { key: "bonuses.brawling", value: -4, situational: true, onByDefault: false }] },
  { id: "grappled", category: "combat", img: `${S}/grappled.svg`, page: 177, changes: [{ key: "bonuses.allActions", value: -2 }] },
  { id: "grappling", category: "combat", img: `${A}/grappling.svg`, page: 177, changes: [{ key: "bonuses.allActions", value: -2 }] },
  { id: "ironGrip", category: "combat", img: `${S}/iron_grip.svg`, page: 179, changes: [{ key: "bonuses.brawling", value: -2, situational: true }] },
  { id: "choking1", category: "combat", img: `${S}/choking1.svg`, page: 177, group: "choke" },
  { id: "choking2", category: "combat", img: `${S}/choking2.svg`, page: 177, group: "choke" },
  { id: "humanShield", category: "combat", img: `${S}/human_shield.svg`, page: 184 },
  { id: "cover", category: "combat", img: `${S}/cover.svg`, page: 182 },
  { id: "hidden", category: "combat", img: `${S}/hidden.svg`, page: "130 · 2070" },
  // 2070: thrown, Lariated or blown back into cover: Spinal Injury for one Round, no Bonus Damage.
  { id: "intoTheWall", category: "combat", img: `${A}/into-the-wall.svg`, page: "2070", duration: 3, also: ["spinalInjury"] },
  { id: "readiedAction", category: "combat", img: `${S}/readied_action.svg`, page: 169 },
  { id: "suppressed", category: "combat", img: `${S}/suppressed.svg`, page: 174 },
  { id: "netrunning", category: "combat", img: `${S}/netrunning.svg`, page: 197 },
  { id: "blind", category: "combat", img: `${S}/blinded.svg`, page: 130, sight: -4 },
  { id: "deaf", category: "combat", img: `${S}/deafened.svg`, page: 130, changes: [{ key: "bonuses.perceptionHearing", value: -4 }], immune: { items: ["Level Damper"] } },
  // 2070: a flashbang is a Damaged Eye and a Damaged Ear for a minute (no Bonus Damage).
  { id: "flashbanged", category: "combat", img: `${A}/flashbang.svg`, page: "346 · 2070", duration: 60, immune: { items: ["Anti-Dazzle"] }, also: ["damagedEye", "damagedEar"], alsoUnless: { damagedEye: ["chromeOptiShield"] } },
  // A light thrown in the eyes (a Flashbulb, paired Sparkle-ize, four laser fingers): a Damaged Eye for a minute, no Bonus Damage.
  { id: "dazzled", category: "combat", img: `${A}/flashbang.svg`, page: "2070", duration: 60, hud: false, immune: { items: ["Anti-Dazzle"], conditions: ["chromeOptiShield"] }, also: ["damagedEye"] },
  // Caught in a net launcher's net: no Move Action, -2 to anything physical (a toggle in the roll), until cut or wriggled out of.
  { id: "netted", category: "combat", img: `${S}/grappled.svg`, page: "2070", changes: [{ key: "bonuses.allActions", value: -2, situational: true, onByDefault: true }] },
  // Hit in melee by someone with Dense Marrow: -2 to the next Evasion, for a Round.
  { id: "denseMarrowHit", category: "combat", img: `${A}/into-the-wall.svg`, page: "2070", hud: false, duration: 3, changes: [{ key: "bonuses.evasion", value: -2, situational: true, onByDefault: true }] },
  // A Shock Tip's jolt: what was in hand is dropped, and the next Turn has no Move Action.
  { id: "shockTipped", category: "combat", img: `${A}/electrocuted.svg`, page: "2070", hud: false, duration: 6, loseMove: true },
  // A Blazing Fury that missed: the attacker's next Turn opens with an Action spent recovering (scripts/arsenal/defense.js).
  { id: "furyRecovering", category: "combat", img: `${A}/into-the-wall.svg`, page: "2070", hud: false, endsTurn: true, remindOnce: true },
  // Gear that lasts until a Turn is over (scripts/neonfx/defence.js, gear.js).
  { id: "scarCoalescer", category: "combat", img: `${A}/chrome-running.svg`, page: "2070", hud: false, endsTurn: true, changes: [{ key: "bonuses.universalDamageReduction", value: 2 }] },
  { id: "rocketBoost", category: "combat", img: `${A}/chrome-running.svg`, page: "2070", hud: false, endsTurn: true, changes: [{ key: "system.stats.move.value", value: 10, mode: 5, priority: 60 }] },
  { id: "assaultStyle", category: "combat", img: `${S}/cover.svg`, page: "2070", hud: false, endsTurn: true, changes: [{ key: "system.stats.move.value", value: -1 }, { key: "system.stats.move.value", value: 2, mode: 4 }] },
  { id: "teargassed", category: "combat", img: `${A}/teargas.svg`, page: 347, duration: 60, changes: [{ key: "bonuses.ranged", value: -2 }, { key: "bonuses.perceptionSight", value: -2 }] },
  { id: "sleep", category: "combat", img: `${S}/sedative.svg`, page: 346, duration: 60, overlay: true, also: ["prone"] },
  { id: "emp", category: "combat", img: `${S}/emp.svg`, page: 345, duration: 60 },

  /* ------------------------------------------------------------------ */
  /*  Tarot Criticals (2070, Night City Tarot DLC): what the cards leave */
  /* ------------------------------------------------------------------ */
  { id: "tarotWinded", category: "combat", img: `${A}/tarot-justice.svg`, page: "2070", duration: 60,
    changes: [{ key: "bonuses.evasion", value: -5, situational: true, onByDefault: true }] },
  { id: "tarotNoPain", category: "combat", img: `${A}/tarot-tower.svg`, page: "2070", duration: HOUR,
    changes: [{ key: "bonuses.hasPainSuppression", value: 1 }] },
  // The extra -4 is only for someone left with no other way to sense the enemy: a toggle, off.
  { id: "tarotChromeShutdown", category: "combat", img: `${A}/tarot-fool.svg`, page: "2070", duration: HOUR,
    changes: [{ key: "bonuses.allActions", value: -4, situational: true, onByDefault: false }] },
  { id: "tarotFated", category: "combat", img: `${A}/tarot-empress.svg`, page: "2070" },

  /* ------------------------------------------------------------------ */
  /*  Other ways to get hurt (p.180-181)                                */
  /* ------------------------------------------------------------------ */
  { id: "onFireMild", category: "hazard", img: `${S}/on_fire_mild.svg`, page: 180, group: "fire", fire: 1, turnEnd: { damage: 2 }, immune: { items: ["Brimstone Coating"] } },
  { id: "onFireStrong", category: "hazard", img: `${S}/on_fire_strong.svg`, page: 180, group: "fire", fire: 2, turnEnd: { damage: 4 }, immune: { items: ["Brimstone Coating"] } },
  { id: "onFireDeadly", category: "hazard", img: `${S}/on_fire_deadly.svg`, page: 180, group: "fire", fire: 3, turnEnd: { damage: 6 }, immune: { items: ["Brimstone Coating"] } },
  { id: "drowning", category: "hazard", img: `${S}/drowning.svg`, page: 180, turnStart: { damage: "@body" } },
  { id: "asphyxiating", category: "hazard", img: `${S}/asphyxiating.svg`, page: 180, turnStart: { damage: "@body" } },
  { id: "electrocuted", category: "hazard", img: `${A}/electrocuted.svg`, page: 180, turnEnd: { damage: "6d6", armor: true } },
  { id: "radiationLow", category: "hazard", img: `${S}/radiation_low.svg`, page: 181, group: "radiation" },
  { id: "radiationHigh", category: "hazard", img: `${S}/radiation_high.svg`, page: 181, group: "radiation", turnEnd: { damage: 2 } },
  { id: "falling", category: "hazard", img: `${S}/falling.svg`, page: 181 },
  { id: "exposure", category: "hazard", img: `${A}/exposure.svg`, page: 181 },
  { id: "acid", category: "hazard", img: `${S}/acid.svg`, page: 347 },

  /* ------------------------------------------------------------------ */
  /*  Situational Modifiers (p.129)                                     */
  /* ------------------------------------------------------------------ */
  { id: "exhausted", category: "situation", img: `${A}/exhausted.svg`, page: 129, group: "rest", changes: [{ key: "bonuses.allActions", value: -4 }] },
  { id: "badSleep", category: "situation", img: `${A}/bad-sleep.svg`, page: "129 · 2070", group: "rest", changes: [{ key: "bonuses.allActions", value: -2 }] },
  { id: "extremeStress", category: "situation", img: `${A}/stress.svg`, page: 129, changes: [{ key: "bonuses.allActions", value: -2 }] },
  { id: "drunk", category: "situation", img: `${S}/drugged.svg`, page: 129, changes: [{ key: "bonuses.allActions", value: -4 }] },
  // The psychotic break below 0 Humanity (2070 Ch09): the GM plays the character, sometimes with a
  // bonus (off until the GM switches it on in the roll). Follows Humanity when mirrorCyberpsychosis is on.
  { id: "extremeCyberpsychosis", category: "situation", img: `${A}/extreme-cyberpsychosis.svg`, page: "2070", remindOnce: true,
    changes: [{ key: "bonuses.allActions", value: 2, situational: true }] },
  // A Sponsored Cybereye's ad, when the GM likes: -1 to anything by sight until an Action closes it.
  { id: "adPopup", category: "situation", img: `${A}/qh-popup.svg`, page: "2070", sight: -1 },
  { id: "smoke", category: "situation", img: `${A}/smoke.svg`, page: 347, duration: 60, sight: -4 },
  // The 2070 gun in hand (2070 Ch07, The Three Flavors): put on and taken off by Neon Arsenal as
  // weapons are equipped. No changes: Neon Arsenal adds the numbers on the roll itself.
  { id: "powerRebuild", category: "combat", img: `${A}/power-rebuild.svg`, page: "2070", mirror: "rebuild", hud: false },
  { id: "smartRebuild", category: "combat", img: `${A}/smart-rebuild.svg`, page: "2070", mirror: "rebuild", hud: false },
  { id: "techRebuild", category: "combat", img: `${A}/tech-rebuild.svg`, page: "2070", mirror: "rebuild", hud: false },
  { id: "monoRebuild", category: "combat", img: `${A}/mono-rebuild.svg`, page: "2070", mirror: "rebuild", hud: false },
  { id: "improvedSmart", category: "combat", img: `${A}/improved-smart.svg`, page: "2070", mirror: "rebuild", hud: false },
  // Holding a weapon without the BODY its card asks for: the numbers come from the weapon (scripts/arsenal/equipped.js).
  { id: "weaponStrain", category: "combat", img: `${A}/weapon-strain.svg`, page: "2070", mirror: "rebuild", hud: false },
  // A weapon in hand whose attachments add to Initiative (a Race Build, a Reflex Sight, Low Latency): the number comes from the weapon.
  { id: "weaponEdge", category: "combat", img: `${A}/smart-rebuild.svg`, page: "2070", mirror: "rebuild", hud: false, changes: [init(1)] },
  // A Tower Style shield carried (scripts/arsenal/equipped.js keeps it in step with the shield).
  { id: "towerShield", category: "combat", img: `${S}/cover.svg`, page: "2070", hud: false, changes: [{ key: "system.stats.ref.value", value: -1 }, { key: "system.stats.dex.value", value: -1 }, { key: "system.stats.move.value", value: -1 }] },

  /* ------------------------------------------------------------------ */
  /*  The NewDash (2070 ch.11): at the wheel. Kept by scripts/chase/rides.js. */
  /* ------------------------------------------------------------------ */
  // Driving through a Personal Link: nothing a roll key carries, the hint says what it does.
  { id: "personalLinkDrive", category: "situation", img: `${A}/chrome-running.svg`, page: "2070", hud: false },
  // At the wheel of a vehicle with no NewDash.
  { id: "noNewDash", category: "situation", img: `${A}/qh-frame-lock.svg`, page: "2070", hud: false, changes: [{ key: "bonuses.driveLandVehicle", value: -2 }] },

  /* ------------------------------------------------------------------ */
  /*  Raising the Stakes (2070): the Plot Die. Each rides one Check.    */
  /*  The numbers are set when added (Stakes).                          */
  /* ------------------------------------------------------------------ */
  { id: "stakesBonus", category: "situation", img: `${A}/plot-bonus.svg`, page: "2070", consume: "check", hud: false },
  { id: "stakesAided", category: "situation", img: `${A}/plot-aided.svg`, page: "2070", consume: "check", hud: false,
    changes: [{ key: "bonuses.allActions", value: 2, situational: true, onByDefault: true }] },
  { id: "stakesHindered", category: "situation", img: `${A}/plot-hindered.svg`, page: "2070", consume: "check", hud: false,
    changes: [{ key: "bonuses.allActions", value: -2, situational: true, onByDefault: true }] },

  /* ------------------------------------------------------------------ */
  /*  Quickhacks (2070 ch.10): what a Netrunner's hack leaves behind    */
  /*  (Overheat is On Fire (Strong); damage hacks leave nothing.)       */
  /* ------------------------------------------------------------------ */
  { id: "qhCommsJam", category: "quickhack", img: `${A}/qh-comms-jam.svg`, page: "2070", duration: R20 },
  { id: "qhVitalsSpoof", category: "quickhack", img: `${A}/qh-vitals-spoof.svg`, page: "2070", duration: HOUR },
  { id: "qhPopupGeddon", category: "quickhack", img: `${A}/qh-popup.svg`, page: "2070", duration: R3, sight: -2 },
  { id: "qhImpairMovement", category: "quickhack", img: `${A}/qh-impair.svg`, page: "2070", duration: R20, changes: [{ key: "system.stats.move.value", value: -1 }] },
  { id: "qhSlow", category: "quickhack", img: `${A}/qh-slow.svg`, page: "2070", duration: R20, changes: [{ key: "system.stats.move.value", value: "-1d6" }] },
  { id: "qhShortCircuit", category: "quickhack", img: `${A}/qh-short-circuit.svg`, page: "2070", duration: R20 },
  { id: "qhCyberwareMalfunction", category: "quickhack", img: `${A}/qh-malfunction.svg`, page: "2070", duration: R20 },
  { id: "qhRebootOptics", category: "quickhack", img: `${A}/qh-reboot-optics.svg`, page: "2070", duration: R3, sight: -4 },
  { id: "qhCrippleMovement", category: "quickhack", img: `${A}/qh-cripple.svg`, page: "2070", duration: R20, changes: [{ key: "system.stats.move.value", value: -2 }], remindOnce: true },
  { id: "qhWeaponGlitch", category: "quickhack", img: `${A}/qh-weapon-glitch.svg`, page: "2070", duration: R3,
    changes: [{ key: "bonuses.ranged", value: -2, situational: true, onByDefault: true }] },
  { id: "qhLimbSeize", category: "quickhack", img: `${A}/qh-limb-seize.svg`, page: "2070", duration: R3 },
  { id: "qhSpeedwareCrash", category: "quickhack", img: `${A}/qh-speedware.svg`, page: "2070", duration: R20 },
  { id: "qhSonicShock", category: "quickhack", img: `${A}/qh-sonic.svg`, page: "2070", duration: R20, also: ["damagedEar"], immune: { items: ["Level Damper"] } },
  { id: "qhFrameLock", category: "quickhack", img: `${A}/qh-frame-lock.svg`, page: "2070", duration: R3,
    changes: [{ key: "bonuses.allActions", value: -4, situational: true, onByDefault: true }] },
  { id: "qhQKrash", category: "quickhack", img: `${A}/qh-qkrash.svg`, page: "2070", duration: R20 },
  { id: "qhSystemReset", category: "quickhack", img: `${A}/qh-system-reset.svg`, page: "2070", duration: R20, also: ["unconscious", "prone"], wakeOnDamage: true },
  { id: "qhPuppet", category: "quickhack", img: `${A}/qh-puppet.svg`, page: "2070", duration: 3, remindOnce: true },
  { id: "qhCyberpsychosis", category: "quickhack", img: `${A}/qh-cyberpsychosis.svg`, page: "2070", duration: R3, remindOnce: true },
  // Vehicle quickhacks (2070 ch.10, Hacking Vehicles): on the vehicle, until they run out or a Manual System Reboot clears them.
  { id: "vhKillRadio", category: "quickhack", img: `${A}/qh-comms-jam.svg`, page: "2070", duration: R20 },
  { id: "vhLockDoors", category: "quickhack", img: `${A}/qh-frame-lock.svg`, page: "2070", duration: R20 },
  { id: "vhKillHeadlights", category: "quickhack", img: `${A}/darkness.svg`, page: "2070" },
  { id: "vhSeatbeltLock", category: "quickhack", img: `${A}/qh-limb-seize.svg`, page: "2070" },
  { id: "vhEmergencyBrake", category: "quickhack", img: `${A}/qh-impair.svg`, page: "2070", duration: 3 },
  { id: "vhJammedIgnition", category: "quickhack", img: `${A}/qh-malfunction.svg`, page: "2070", duration: R3 },
  { id: "vhSteeringLock", category: "quickhack", img: `${A}/qh-frame-lock.svg`, page: "2070", duration: R3 },
  { id: "vhEngineKill", category: "quickhack", img: `${A}/qh-system-reset.svg`, page: "2070" },
  { id: "vhHydraulicLeak", category: "quickhack", img: `${A}/qh-malfunction.svg`, page: "2070", duration: R3 },
  { id: "vhBurnout", category: "quickhack", img: `${A}/smoke.svg`, page: "2070", duration: R3 },
  { id: "vhBilgeFlood", category: "quickhack", img: `${A}/flooding.svg`, page: "2070" },
  { id: "vhThrottleSurge", category: "quickhack", img: `${A}/qh-speedware.svg`, page: "2070", duration: 6 },
  { id: "vhOnboardHijack", category: "quickhack", img: `${A}/qh-puppet.svg`, page: "2070", duration: R3 },
  { id: "vhSystemOverride", category: "quickhack", img: `${A}/qh-puppet.svg`, page: "2070", duration: R3 },
  { id: "vhEngineFire", category: "quickhack", img: `${S}/on_fire_mild.svg`, page: "2070", turnEnd: { damage: "1d6" } },
  { id: "vhTotalBlackout", category: "quickhack", img: `${A}/blackout.svg`, page: "2070" },
  { id: "vhReversePing", category: "quickhack", img: `${A}/qh-popup.svg`, page: "2070", duration: 86400 },

  /* ------------------------------------------------------------------ */
  /*  Chrome running (2070 Item Compendium): a Sandevistan, Berserk,    */
  /*  and the Operating Systems on them. One of a kind at a time.       */
  /* ------------------------------------------------------------------ */
  { id: "chromeSandevistan", category: "chrome", img: `${A}/sandevistan.svg`, page: "2070", duration: R20, group: "sandevistan", changes: [init(3)], chrome: { kind: "sandevistan" } },
  { id: "chromeApogee", category: "chrome", img: `${A}/sandevistan.svg`, page: "2070", duration: R3, group: "sandevistan", changes: [init(6), { key: "bonuses.aimedShot", value: 2 }], chrome: { kind: "sandevistan", os: "apogee" } },
  { id: "chromeProfessional", category: "chrome", img: `${A}/sandevistan.svg`, page: "2070", duration: R3, group: "sandevistan", changes: [init(3)], chrome: { kind: "sandevistan", os: "professional" } },
  { id: "chromeWarpDancer", category: "chrome", img: `${A}/sandevistan.svg`, page: "2070", duration: 12, group: "sandevistan", changes: [init(3)], chrome: { kind: "sandevistan", os: "warpdancer" } },
  { id: "chromeFalcon", category: "chrome", img: `${A}/sandevistan.svg`, page: "2070", duration: R3, group: "sandevistan", changes: [init(4)], chrome: { kind: "sandevistan", os: "falcon" } },
  { id: "chromeReflexPlus", category: "chrome", img: `${A}/sandevistan.svg`, page: "2070", duration: 15, group: "sandevistan", changes: [init(3), { key: "system.stats.ref.value", value: 1 }], chrome: { kind: "sandevistan", os: "reflexplus" } },
  { id: "chromeBerserk", category: "chrome", img: `${A}/berserk.svg`, page: "2070", duration: R20, group: "berserk", chrome: { kind: "berserk" } },
  { id: "chromeBerserker", category: "chrome", img: `${A}/berserk.svg`, page: "2070", duration: 15, group: "berserk", changes: [NO_FRAME], chrome: { kind: "berserk", os: "berserker", unframed: ["bonuses.ranged"] } },
  { id: "chromeBaldur", category: "chrome", img: `${A}/berserk.svg`, page: "2070", duration: 12, group: "berserk", changes: [NO_FRAME], chrome: { kind: "berserk", os: "baldur", unframed: ["bonuses.ranged"] } },
  { id: "chromeMatterhorn", category: "chrome", img: `${A}/berserk.svg`, page: "2070", duration: 30, group: "berserk", changes: [NO_FRAME], chrome: { kind: "berserk", os: "matterhorn", unframed: ["bonuses.ranged"] } },
  { id: "chromeBrawler", category: "chrome", img: `${A}/berserk.svg`, page: "2070", duration: 15, group: "berserk", changes: [NO_FRAME, { key: "bonuses.universalDamageReduction", value: 2 }], chrome: { kind: "berserk", os: "brawler", unframed: ["bonuses.ranged"] } },
  // A Falcon's choice at the start of each of its Turns (scripts/neonfx/os.js asks; the next Turn clears it).
  { id: "chromeFalconMove", category: "chrome", img: `${A}/sandevistan.svg`, page: "2070", hud: false, changes: [{ key: "system.stats.move.value", value: 2 }] },
  { id: "chromeFalconEvasion", category: "chrome", img: `${A}/sandevistan.svg`, page: "2070", hud: false, changes: [{ key: "bonuses.evasion", value: 4, situational: true, onByDefault: false }] },
  // A Kerenzikov runs from the day it's installed (scripts/neonfx/switches.js keeps it on); the +2 Initiative is its Boost System's.
  // Enhancements with a rule of their own (scripts/neonfx/enhancements.js, os.js).
  { id: "defenzikov", category: "combat", img: `${A}/qh-speedware.svg`, page: "2070", hud: false, duration: 3, changes: [{ key: "bonuses.universalDamageReduction", value: 2 }] },
  { id: "painducer", category: "combat", img: `${A}/chrome-running.svg`, page: "2070", hud: false, changes: [{ key: "bonuses.allActions", value: 2 }, { key: "system.stats.move.value", value: 6 }] },
  { id: "rageCrash", category: "combat", img: `${A}/berserk.svg`, page: "2070", duration: R3, changes: [{ key: "bonuses.allActions", value: -2 }] },
  { id: "chromeKerenzikov", category: "chrome", img: `${A}/qh-speedware.svg`, page: "2070", hud: false, changes: [init(2), { key: "bonuses.perception", value: 2, situational: true, onByDefault: false }] },
  // Chrome switched on from the Action HUD or the Token HUD, with nothing a roll key can carry: the hint says what it does.
  { id: "chromeOpticalCamo", category: "chrome", img: `${A}/chrome-running.svg`, page: "2070", duration: R20 },
  // A cloak other than Optical Camo: an FBC's Chameleon Coating, a Ghostsuit. Hidden from all sight, enhanced sight included, short of DV17 Perception.
  { id: "chromeCloak", category: "chrome", img: `${A}/chrome-running.svg`, page: "2070" },
  { id: "chromeMicrorotors", category: "chrome", img: `${A}/chrome-running.svg`, page: "2070", duration: 6 },
  { id: "chromeKers", category: "chrome", img: `${A}/chrome-running.svg`, page: "2070" },
  // Kiroshi OptiShield: the mirrorshades are out. No flash blinds (a flashbang still deafens).
  { id: "chromeOptiShield", category: "chrome", img: `${A}/chrome-running.svg`, page: "2070" },
  // Tactile Boost (p.359): a hand on a surface feels motion within 20 m/yds; Neon FX shows it (scripts/neonfx/tactile.js).
  { id: "tactileBoost", category: "chrome", img: `${A}/tactile-boost.svg`, page: "p.359" },

  /* ------------------------------------------------------------------ */
  /*  The Awareness Ladder (2070 ch.06) on an encounter's enemies:      */
  /*  placed and removed as the Ladder moves (scripts/stealth/alert.js) */
  /* ------------------------------------------------------------------ */
  { id: "awareSuspicious", category: "awareness", img: `${A}/aware-suspicious.svg`, page: "2070", group: "awareness" },
  { id: "awareSearching", category: "awareness", img: `${A}/aware-searching.svg`, page: "2070", group: "awareness" },
  { id: "awareAlert", category: "awareness", img: `${A}/aware-alert.svg`, page: "2070", group: "awareness" },
  { id: "awareSpotted", category: "awareness", img: `${A}/aware-spotted.svg`, page: "2070", group: "awareness" },

  /* ------------------------------------------------------------------ */
  /*  Pharmaceuticals (p.150) and Street Drugs (p.227-228)              */
  /* ------------------------------------------------------------------ */
  { id: "antibiotics", category: "drug", img: `${S}/antibiotics.svg`, page: 150, duration: 7 * DAY },
  { id: "rapidetox", category: "drug", img: `${S}/rapiddetox.svg`, page: 150, purges: ["drug"] },
  { id: "speedheal", category: "drug", img: `${S}/speedheal.svg`, page: 150, duration: DAY, heal: "@body+@will", healBonus: { items: ["Universal Booster"], value: 5 } },
  { id: "stim", category: "drug", img: `${S}/stim.svg`, page: 150, duration: HOUR, changes: [{ key: "bonuses.hasPainSuppression", value: 1 }] },
  { id: "surge", category: "drug", img: `${S}/surge.svg`, page: 150, duration: DAY },
  { id: "blackLace", category: "drug", secondary: { dv: 17, adds: "blackLaceAddiction" }, img: `${S}/black_lace.svg`, page: 227, duration: DAY, changes: [{ key: "bonuses.hasPainSuppression", value: 1 }] },
  { id: "blackLaceAddiction", category: "drug", img: `${S}/black_lace_addiction.svg`, page: 227, addiction: true, suppressedBy: ["blackLace"], changes: [{ key: "system.stats.ref.value", value: -2 }] },
  { id: "blueGlass", category: "drug", secondary: { dv: 15, adds: "blueGlassAddiction" }, img: `${S}/blue_glass.svg`, page: 228, duration: 4 * HOUR },
  { id: "blueGlassAddiction", category: "drug", img: `${S}/blue_glass_addiction.svg`, page: 228, addiction: true },
  { id: "boost", category: "drug", secondary: { dv: 17, adds: "boostAddiction" }, img: `${S}/boost.svg`, page: 228, duration: DAY, changes: [{ key: "system.stats.int.value", value: 2 }] },
  { id: "boostAddiction", category: "drug", img: `${S}/boost_addiction.svg`, page: 228, addiction: true, changes: [{ key: "system.stats.int.value", value: -2 }] },
  { id: "smash", category: "drug", secondary: { dv: 15, adds: "smashAddiction" }, img: `${S}/smash.svg`, page: 229, duration: 4 * HOUR,
    changes: ["dance", "contortionist", "conversation", "humanPerception", "persuasion", "acting"].map((s) => ({ key: `bonuses.${s}`, value: 2 })) },
  { id: "smashAddiction", category: "drug", img: `${S}/smash_addiciton.svg`, page: 229, addiction: true,
    changes: ["dance", "contortionist", "conversation", "humanPerception", "persuasion", "acting"].map((s) => ({ key: `bonuses.${s}`, value: -2 })) },
  { id: "synthcoke", category: "drug", secondary: { dv: 15, adds: "synthcokeAddiction" }, img: `${S}/synthcoke.svg`, page: 229, duration: 4 * HOUR, changes: [{ key: "system.stats.ref.value", value: 1 }] },
  { id: "synthcokeAddiction", category: "drug", img: `${S}/synthcoke_addiciton.svg`, page: 229, addiction: true, suppressedBy: ["synthcoke"], changes: [{ key: "system.stats.ref.value", value: -2 }] },

  /* ------------------------------------------------------------------ */
  /*  Night City Weather (NCW p.4-5): added by the weather system       */
  /*  Their changes are worked out per character (gear, armor, eyes).   */
  /* ------------------------------------------------------------------ */
  { id: "wxLightRain", category: "weather", img: `${A}/light-rain.svg`, page: "NCW 5", hud: false },
  { id: "wxHeavyRain", category: "weather", img: `${A}/heavy-rain.svg`, page: "NCW 5", hud: false },
  { id: "wxAcidRain", category: "weather", img: `${A}/acid-rain.svg`, page: "NCW 4", hud: false },
  { id: "wxBloodRain", category: "weather", img: `${A}/blood-rain.svg`, page: "NCW 4", hud: false },
  { id: "wxAshStorm", category: "weather", img: `${A}/ash-storm.svg`, page: "NCW 4", hud: false },
  { id: "wxDustStorm", category: "weather", img: `${A}/dust-storm.svg`, page: "NCW 5", hud: false },
  { id: "wxInversionSmog", category: "weather", img: `${A}/smog.svg`, page: "NCW 5", hud: false },
  { id: "wxThunderstorm", category: "weather", img: `${A}/thunderstorm.svg`, page: "NCW 5", hud: false },
  { id: "wxRadioactiveWind", category: "weather", img: `${A}/radioactive-wind.svg`, page: "NCW 5", hud: false },
  { id: "wxColdSnap", category: "weather", img: `${A}/cold-snap.svg`, page: "NCW 4", hud: false },
  { id: "wxHeatWave", category: "weather", img: `${A}/heat-wave.svg`, page: "NCW 5", hud: false },
  { id: "wxHot", category: "weather", img: `${A}/hot.svg`, page: "NCW 4", hud: false },
  { id: "wxCold", category: "weather", img: `${A}/cold.svg`, page: "NCW 4", hud: false },
  { id: "wxFlooding", category: "weather", img: `${A}/flooding.svg`, page: "NCW 5", hud: false },
  { id: "wxBlackout", category: "weather", img: `${A}/blackout.svg`, page: "NCW 4", hud: false },

  /* ------------------------------------------------------------------ */
  /*  Visibility (p.129): added by the visibility system                */
  /* ------------------------------------------------------------------ */
  { id: "lowLight", category: "visibility", img: `${A}/low-light.svg`, page: 129, sight: -1, group: "visibility" },
  { id: "darkness", category: "visibility", img: `${A}/darkness.svg`, page: 129, sight: -4, group: "visibility" },
  // Not in the visibility group: rain or smoke in the way sits beside Low Light or Darkness, each showing for what it is.
  { id: "obscured", category: "visibility", img: `${A}/obscured.svg`, page: 129, sight: -4 }
];

/** Built-in conditions by id. */
export const BY_ID = Object.fromEntries(CONDITIONS.map((c) => [c.id, c]));

/** The Foundry core status ids this set replaces (Foundry's fantasy list has no place in Night City). */
export const CORE_STATUS_IDS = [
  "dead", "unconscious", "sleep", "stun", "prone", "restrain", "paralysis", "fly", "blind", "deaf", "silence", "fear",
  "burning", "frozen", "shock", "corrode", "bleeding", "disease", "poison", "curse", "regen", "degen", "hover", "burrow",
  "upgrade", "downgrade", "invisible", "target", "eye", "bless", "fireShield", "coldShield", "magicShield", "holyShield"
];

/** Wound State (CPR's derivedStats.currentWoundState) to condition id. */
export const WOUND_CONDITION = {
  lightlyWounded: "lightlyWounded",
  seriouslyWounded: "seriouslyWounded",
  mortallyWounded: "mortallyWounded"
};
