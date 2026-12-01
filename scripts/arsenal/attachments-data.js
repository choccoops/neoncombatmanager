/**
 * What a fitted attachment or enhancement adds to its weapon's own rules (2070 Item Compendium,
 * Attachments & Mods, Iconics, Cyberware enhancements), by the attachment's name. Reading an
 * attachment's text the way a weapon's card is read gets too much wrong, so each one is written
 * down here, in the keys scripts/arsenal/specials.js already runs. Pure: data, and the functions
 * that fold it into a weapon's rules.
 *
 * An entry: { id, match (source of a RegExp, against the attachment's name: any case, a quality or
 * variant after it), rules: [{ when?, set }] }.
 *
 * `when` (every gate must hold; one the moment can't answer counts as not holding):
 *   twoHands   the weapon's Two hands switch is on
 *   hands      the hands the weapon asks for (1 or 2)
 *   excellent  the weapon is Excellent Quality (or its card makes it so in two hands)
 *   flavor     "power" | "smart" | "tech"
 *   ammoType / ammoVariety   what's loaded (a string, or a list of them)
 *   charged    a Tech charge on the shot
 *   head / leg an Aimed Shot at that location (false: not one)
 *   ricochet   the attack was a ricochet
 *   ranged / explosive   the weapon's kind
 *   weaponType the system's weapon type (a string or a list); `notWeaponType` the reverse
 *   speedware  the wielder has speedware installed
 *   variant    the choice made on the attachment (its name, or a `variant` flag): one word, or a list of
 *              them (any); null: none made yet. A Weapon Tuning's choice is four words: each is asked for alone
 *   software   the Combat Software chip the wielder runs ("limiter" | "spatial" | "vulnerability" | "tunnelling" | "launch")
 *   recentHit  the weapon (or its pair) hit in the last 2 Rounds
 *   leaper     paired Jump Boosters or Reinforced Tendons in the wielder
 *   twinned    another weapon in hand carries a Twin-Linked too
 *   with / without   another attachment on the weapon, or none such (source of a RegExp against its name)
 *   hostHas    a key the weapon's own card already has
 *   sw         one of the weapon's switches is on (its id; on a damage roll, one that rode the attack too)
 *   mode       the fire mode: "single" | "aimed" | "autofire" | "suppressive" (a string or a list)
 *   gripped    held in two hands: a weapon that needs both, or the Two hands switch
 *   steady     the shooter is Prone, or the weapon's Bipod is deployed
 *   skilled    Skill 7+ in the weapon's Skill
 *   itemType   the host: "weapon" | "cyberware"
 *
 * `set` (how each folds into the weapon's rules):
 *   attackMod, aimedMod, autofireMod, critBonus, firstShot, aimedDodge   added
 *   aimedDice        the best among the attachments, added to the card's own
 *   ablate           { extra }: added (and to the charged number, when the card has one)
 *   twoHanded        { attack, aimed, autofire }: Excellent Quality's +1 once, the rest added
 *   mixed            ammo types the magazine takes, added to the card's own
 *   autofireDie      one more die on the Autofire damage roll, the lowest dropped
 *   chargeCost       "half", unless the card charges for nothing
 *   reload           { move } a Move Action reload; { actionsAdd, half } on top of one
 *   throughCover, noAimed, ap, noPowerBonus   switched on
 *   bodyReqAdd       added to the card's BODY requirement
 *   check / effect   the card's, when it has none (else they come up as a reminder)
 *   switch           { id, once?, pinned?, untilTurn?, needs?, card?, fight? }: a switch of the weapon's own on the
 *                    Action HUD (its label: Arsenal.Switch.<id>). What it does is a rule gated on `sw`.
 *                    once: it goes off with the roll it rode (an attack's carries to that attack's damage);
 *                    pinned: no Move Action and no dodging ranged attacks while on; untilTurn: off at the
 *                    holder's next Turn; needs "firedLast": only after firing it last Round ("recentHit": after
 *                    a hit in the last 2 Rounds; "loaded": with `rounds` in the magazine); card: says so in chat;
 *                    fight: once a fight, spent by the attack it rides
 *   band             { min?, max?, modes?, hands?, ammoVariety?, group, value, held?, scope? }: an attack
 *                    modifier by the distance to the target (metres), fire mode and grip. One per group
 *                    counts (the best), so two short-range sights don't add. held: the value while the Held
 *                    Action switch is on; scope: a scope's band (a Steadied Scope widens its modes)
 *   bandModes        fire modes added to every scope band on the weapon
 *   relief           { value, aimed?, of, within? }: that much of the roll's penalties given back, never
 *                    more than there is. of: "all", or a list of "armor" | "wound" | "injury"
 *   retry            { base?, within?, ap? }: an Improved Smart retry's number, its reach, Armor-Piercing on a retried hit
 *   noLinkBonus      the Smart Rebuild's (or a Smartgun Link's) +1 is given up
 *   initiative       added to Initiative while the weapon is in hand (the best weapon counts)
 *   dice             more damage dice (not on Autofire)
 *   capAdd           added to the Autofire rating
 *   autofireD10      one Autofire damage d6 is a d10 that stays out of Critical Injuries
 *   ammoAs           the ammo type the damage card goes by
 *   halfSP           the damage halves the target's SP
 *   critSwap         { effect }: a Critical Injury's Bonus Damage is traded for that condition
 *   lowDie           a 2 on the attack die counts +1, a 1 counts +2 (after the fumble)
 *   equalizer        a button on the damage card: one more d6 for a hit that didn't beat the SP
 *   coverBreach      metres: a ×2 button for cover hit within that range
 *   mounted, throughThick   switched on
 *   damageMod        added to the damage total (after an Autofire's multiplier, before armor)
 *   firstAblate      SP more ablated by the weapon's first damage roll each Round
 *   burstFire        rounds a Burst Fire adds to a Single Shot (named on the card; Neon Hub spends them)
 *   burstAp          a burst that had its rounds counts as Armor-Piercing
 *   fury             a Blazing Fury: the damage is halved (round up) and multiplied by how far the attack beat the Evasion
 *   noAutofire       switched on
 *   volley           { rounds, size, dodge }: a Single Shot fires that many rounds as one explosion over size × size m,
 *                    dodged at that penalty (the whole load goes; short of it, it's an ordinary shot)
 *   held             { value, stats }: that much off those stats while the weapon is in hand
 *   remind           [{ on, key }]: a line from the language file on the roll that triggers it.
 *                    on: "attack", "autofire", "suppressive" (attack cards); "damage",
 *                    "aimedDamage" (damage cards); "crit", "headCrit" (a Critical Injury)
 */
export const ATTACHMENTS = [
  { id: "autoCompensator", match: "auto-?compensator", rules: [{ set: { autofireMod: 1 } }] },
  { id: "bleedout", match: "bleedout", rules: [{ set: { critBonus: 5 } }] },
  { id: "bufferStock", match: "buffer stock", rules: [{ when: { twoHands: true }, set: { autofireDie: 1 } }] },
  { id: "firecracker", match: "firecracker", rules: [
    { set: { throughCover: true, ablate: { extra: 1 } } },
    { when: { hostHas: "throughCover" }, set: { remind: [{ on: "damage", key: "firecrackerCover" }] } }
  ] },
  { id: "foregrip", match: "foregrip", rules: [
    { when: { hands: 1, excellent: false }, set: { twoHanded: { attack: 1, aimed: 0, autofire: 0 } } },
    { when: { excellent: true }, set: { twoHanded: { attack: 0, aimed: 1, autofire: 1 } } },
    { when: { hands: 2, excellent: false, with: "laser sight" }, set: { twoHanded: { attack: 0, aimed: 1, autofire: 1 } } }
  ] },
  { id: "hackatomy", match: "hackatomy", rules: [{ when: { leg: false }, set: { remind: [{ on: "crit", key: "hackatomy" }] } }] },
  { id: "haemocide", match: "ha?emocide", rules: [{ set: { attackMod: -2, noAimed: true } }] },
  { id: "headhopper", match: "headhopper", rules: [{ when: { flavor: "smart", ammoType: "smart" }, set: { aimedDice: 1 } }] },
  { id: "headtoll", match: "headtoll", rules: [{ set: { aimedDice: 1 } }] },
  { id: "ko", match: "k\\.? ?o\\.?(?![a-z])", rules: [
    { set: { bodyReqAdd: 1 } },
    { when: { head: true }, set: { check: { dv: 13, skill: "Athletics", key: "ko" }, effect: { id: "prone", dv: 13, skill: "Athletics", own: true } } }
  ] },
  { id: "kneel", match: "kneel!?", rules: [{ when: { leg: true }, set: { remind: [{ on: "crit", key: "kneel" }] } }] },
  { id: "magCoupler", match: "mag coupler", rules: [{ set: { reload: { move: "twoHanded" } } }] },
  { id: "matchTrigger", match: "match trigger", rules: [{ set: { aimedDodge: -1 } }] },
  { id: "multiAmmoSelector", match: "multi-?ammo selector", rules: [{ set: { mixed: 3 } }] },
  // Its +1 to ricochets is a Rebuild trait (ricochetBonus), which Neon At Home registers.
  { id: "multiPurposeMuzzle", match: "multi-?purpose muzzle(?: device)?", rules: [{ set: { autofireMod: 1 } }] },
  { id: "shuffler", match: "shuffler", rules: [{ set: { reload: { actionsAdd: 1, half: true } } }] },
  { id: "sliceEmUp", match: "slice ['’]?em up", rules: [{ set: { remind: [{ on: "crit", key: "sliceEmUp" }] } }] },
  // An Acid Paintball takes 1 SP whether or not the shot got through: not ablation, so it's said, not done.
  { id: "solvent", match: "solvent", rules: [{ when: { excellent: true }, set: { remind: [{ on: "damage", key: "solvent" }] } }] },
  { id: "supercharger", match: "supercharger", rules: [{ set: { chargeCost: "half" } }] },
  { id: "vivisector", match: "vivisector", rules: [{ when: { ammoVariety: "shotgunShell" }, set: { remind: [{ on: "crit", key: "vivisector" }] } }] },
  { id: "zenith", match: "zenith", rules: [{ set: { firstShot: 1 } }] },
  { id: "critochet", match: "critochet", rules: [{ when: { ricochet: true }, set: { remind: [{ on: "crit", key: "critochet" }] } }] },
  { id: "pyro", match: "pyro", rules: [
    { set: { noPowerBonus: true, effect: { id: "onFireMild", crit: true }, remind: [{ on: "crit", key: "pyro" }] } }
  ] },
  // "A Critical Injury that ablates armor takes 1 more": the SP ablated is set before the dice are known, so it's said.
  { id: "swissCheese", match: "swiss cheese", rules: [{ set: { noPowerBonus: true, remind: [{ on: "crit", key: "swissCheese" }] } }] },
  // Reminders: rules the table runs, brought up on the roll they belong to.
  { id: "severance", match: "severance", rules: [{ set: { remind: [{ on: "aimedDamage", key: "severance" }] } }] },
  { id: "oppressor", match: "oppressor", rules: [{ set: { remind: [{ on: "suppressive", key: "oppressor" }] } }] },
  { id: "cyclone", match: "cyclone", rules: [{ set: { remind: [{ on: "damage", key: "cyclone" }] } }] },
  { id: "improvedSilencer", match: "improved silencer", rules: [{ set: { remind: [{ on: "attack", key: "improvedSilencer" }] } }] },
  { id: "covertBuild", match: "covert build", rules: [
    { when: { ranged: true, explosive: false, notWeaponType: "bow", without: "improved silencer" }, set: { remind: [{ on: "attack", key: "improvedSilencer" }] } }
  ] },
  { id: "elegantSpeed", match: "elegant speed", rules: [{ when: { speedware: true }, set: { remind: [{ on: "attack", key: "elegantSpeed" }] } }] },
  // Cyberware enhancements, in a weapon that's chrome.
  { id: "serratedEdge", match: "serrated edge", rules: [{ set: { ablate: { extra: 1 } } }] },
  { id: "springLoaded", match: "spring[- ]loaded", rules: [{ set: { ablate: { extra: 1 } } }] },
  { id: "quickDrawServo", match: "quick-?draw servo", rules: [{ set: { firstShot: 1 } }] },
  { id: "modifiedPlating", match: "modified plating", rules: [
    { when: { variant: "thermal" }, set: { ablate: { extra: 1 } } },
    { when: { variant: null }, set: { remind: [{ on: "damage", key: "modifiedPlating" }] } }
  ] },
  /* ---------------------------------------- */
  /*  Switches: a choice made on the HUD      */
  /* ---------------------------------------- */
  { id: "airburstLink", match: "airburst link", rules: [
    { when: { explosive: true }, set: { switch: { id: "airburst", once: true } } },
    { when: { explosive: true, sw: "airburst" }, set: { attackMod: -4, remind: [{ on: "crit", key: "airburst" }] } }
  ] },
  { id: "airstrike", match: "airstrike", rules: [
    { when: { ranged: false }, set: { switch: { id: "airstrike", once: true } } },
    { when: { ranged: false, sw: "airstrike" }, set: { dice: 1, effect: { id: "prone", dv: 13, skill: "Athletics", crit: true }, remind: [{ on: "crit", key: "airstrike" }] } }
  ] },
  { id: "bipod", match: "bipod", rules: [
    { when: { ranged: true }, set: { switch: { id: "deployed", pinned: true } } },
    { when: { ranged: true, sw: "deployed" }, set: { attackMod: 1, mounted: true } }
  ] },
  { id: "cockingLever", match: "cocking lever", rules: [
    { set: { switch: { id: "cocked", once: true } } },
    { when: { sw: "cocked" }, set: { dice: 1, ablate: { extra: 1 } } }
  ] },
  // Folded, the weapon is concealable: that's the weapon's own field, which Neon Hub keeps.
  { id: "foldingStructure", match: "folding structure", rules: [
    { set: { switch: { id: "folded" } } },
    { when: { sw: "folded" }, set: { attackMod: -2 } }
  ] },
  { id: "recoilPadding", match: "recoil padding", rules: [
    { set: { switch: { id: "padded", untilTurn: true, needs: "firedLast", card: true } } },
    { when: { sw: "padded" }, set: { attackMod: 1 } }
  ] },
  // The rounds act as Rubber ammo: the card goes by it, and the line says what that means (the system has no rule for Rubber).
  { id: "pax", match: "pax", rules: [
    { when: { ranged: true, explosive: false }, set: { switch: { id: "pax", once: true } } },
    { when: { ranged: true, explosive: false, sw: "pax" }, set: { ammoAs: "rubber", remind: [{ on: "damage", key: "pax" }] } }
  ] },
  { id: "heavyBarrel", match: "heavy barrel", rules: [
    { set: { switch: { id: "heavy" } } },
    { when: { sw: "heavy", mode: "autofire" }, set: { attackMod: -2, autofireD10: true, remind: [{ on: "autofire", key: "heavyBarrel" }] } }
  ] },
  // Thrown is the thrower's word: the system has no throw of its own for a melee weapon.
  { id: "javelin", match: "javelin", rules: [
    { when: { ranged: false }, set: { switch: { id: "thrown", once: true } } },
    { when: { ranged: false, sw: "thrown" }, set: { halfSP: true, remind: [{ on: "attack", key: "javelin" }] } }
  ] },
  /* ---------------------------------------- */
  /*  Bands: by the distance to the target    */
  /* ---------------------------------------- */
  { id: "shortScope", match: "short scope", rules: [{ set: { band: { max: 12, modes: ["single"], hands: 2, group: "short", value: 1, scope: true } } }] },
  { id: "glowSights", match: "glow sights?", rules: [{ set: { band: { max: 12, modes: ["single"], hands: 2, group: "short", value: 1 } } }] },
  { id: "longScope", match: "(?:jue )?long scope", rules: [{ set: { band: { min: 13, max: 50, modes: ["single"], hands: 2, group: "long", value: 1, scope: true } } }] },
  { id: "snipingScope", match: "sniping scope", rules: [{ set: { band: { min: 51, modes: ["single", "aimed"], group: "far", value: 1, scope: true } } }] },
  { id: "kanetsugu", match: "kanetsugu(?: short scope)?", rules: [
    { set: { band: { max: 12, modes: ["single"], hands: 2, group: "short", value: 1, held: 2, scope: true }, switch: { id: "held", once: true } } }
  ] },
  { id: "saika", match: "saika(?: long scope)?", rules: [
    { set: { band: { min: 13, max: 50, modes: ["single"], hands: 2, group: "long", value: 1, held: 2, scope: true }, switch: { id: "held", once: true } } }
  ] },
  { id: "chainsawGrip", match: "chainsaw grip", rules: [
    { set: { noAimed: true, band: { max: 12, modes: ["autofire"], group: "chainsaw", value: 1 } } },
    { set: { band: { max: 12, ammoVariety: "shotgunShell", group: "chainsaw", value: 1 } } }
  ] },
  { id: "steadiedScope", match: "steadied scope", rules: [{ set: { bandModes: ["autofire"] } }] },
  { id: "sawnOff", match: "sawn[- ]off", rules: [{ set: { attackMod: -2, bodyReqAdd: 3, band: { min: 51, group: "sawnOff", value: -2 } } }] },
  { id: "rapidFire", match: "rapid fire", rules: [{ set: { attackMod: -2, bodyReqAdd: 3 } }] },
  /* ---------------------------------------- */
  /*  Initiative while in hand, and the link  */
  /* ---------------------------------------- */
  { id: "raceBuild", match: "race build", rules: [{ when: { ranged: true }, set: { initiative: 2 } }] },
  { id: "reflexSight", match: "reflex sight", rules: [{ when: { ranged: true }, set: { initiative: 1 } }] },
  { id: "lowLatency", match: "low latency", rules: [{ set: { initiative: 2, noLinkBonus: true } }] },
  { id: "panorama", match: "panorama", rules: [{ when: { flavor: "smart" }, set: { noLinkBonus: true, retry: { within: 7 } } }] },
  { id: "gambiteer", match: "gambiteer", rules: [{ when: { flavor: "smart" }, set: { retry: { base: 10, ap: true } } }] },
  /* ---------------------------------------- */
  /*  Tech charges                            */
  /* ---------------------------------------- */
  { id: "spinetickler", match: "spinetickler", rules: [
    { when: { flavor: "tech", charged: true }, set: { critSwap: { effect: "emp" }, remind: [{ on: "crit", key: "spinetickler" }] } },
    { when: { flavor: "tech", charged: true, ammoType: "emp" }, set: { remind: [{ on: "damage", key: "spineticklerEmp" }] } }
  ] },
  { id: "wallpuncher", match: "wallpuncher", rules: [
    { when: { flavor: "tech", charged: true }, set: { ablate: { extra: 2 }, throughThick: true, capAdd: 1 } },
    { when: { flavor: "tech", charged: true, mode: ["single", "aimed"] }, set: { dice: 1 } }
  ] },
  /* ---------------------------------------- */
  /*  One of a kind                           */
  /* ---------------------------------------- */
  { id: "angledForegrip", match: "angled foregrip", rules: [
    { when: { ranged: true, gripped: true, skilled: true, without: "^foregrip" }, set: { relief: { value: 1, aimed: 2, of: ["armor", "wound", "injury"] } } }
  ] },
  { id: "rubberGrip", match: "rubber grip", rules: [{ when: { ranged: true, itemType: "weapon" }, set: { relief: { value: 1, of: "all", within: 50 } } }] },
  { id: "equalizer", match: "equalizer", rules: [{ when: { ranged: true, explosive: false }, set: { equalizer: true } }] },
  { id: "precisionStock", match: "precision stock", rules: [{ when: { steady: true, mode: "single" }, set: { lowDie: true } }] },
  { id: "breachingMuzzle", match: "breaching muzzle", rules: [
    { set: { coverBreach: 2, remind: [{ on: "attack", key: "breachingMuzzle" }] } },
    { when: { ammoVariety: "shotgunShell" }, set: { throughCover: true } }
  ] },
  /* ---------------------------------------- */
  /*  One entry, several options              */
  /* ---------------------------------------- */
  // One choice in each of four rows. +1 slot and +3 damage are the upgrade's own modifiers (Neon Hub writes them).
  { id: "weaponTuning", match: "weapon tuning", rules: [
    { when: { variant: "dmgminus" }, set: { damageMod: -3 } },
    { when: { variant: "hitminus" }, set: { attackMod: -1 } },
    { when: { variant: "hitplus" }, set: { attackMod: 1 } },
    { when: { variant: "ablation" }, set: { ablate: { extra: 1 } } },
    { when: { variant: "reload" }, set: { reloadAdd: 1 } },
    { when: { variant: "heavy" }, set: { held: { value: -1, stats: ["ref", "dex", "move"] } } },
    { when: { variant: null }, set: { remind: [{ on: "attack", key: "unpicked" }] } }
  ] },
  { id: "bladesmith", match: "bladesmith", rules: [
    { when: { ranged: false, variant: "barbed" }, set: { remind: [{ on: "crit", key: "bladesmithBarbed" }] } },
    { when: { ranged: false, variant: "guided" }, set: { remind: [{ on: "attack", key: "bladesmithGuided" }] } },
    { when: { ranged: false, variant: "serrated" }, set: { remind: [{ on: "crit", key: "bladesmithSerrated" }] } },
    { when: { ranged: false, variant: "sharpened" }, set: { firstAblate: 1 } },
    { when: { ranged: false, variant: "volatile" }, set: { effect: { id: "onFireMild" }, remind: [{ on: "damage", key: "bladesmithVolatile" }] } },
    { when: { variant: null }, set: { remind: [{ on: "damage", key: "unpicked" }] } }
  ] },
  // Fixed fires bursts only; Bimodal and Selective by a switch (and so does one nobody chose for yet).
  { id: "burstMod", match: "burst mod internals", rules: [
    { when: { ranged: true, variant: ["bimodal", "selective"] }, set: { switch: { id: "burst" } } },
    { when: { ranged: true, variant: null }, set: { switch: { id: "burst" } } },
    { when: { ranged: true, variant: "fixed", mode: ["single", "aimed"] }, set: { burstFire: 2, burstAp: true, burstEvery: true } },
    { when: { ranged: true, sw: "burst", mode: ["single", "aimed"] }, set: { burstFire: 2, burstAp: true } },
    { when: { variant: ["fixed", "bimodal"] }, set: { noAutofire: true } }
  ] },
  /* ---------------------------------------- */
  /*  Reminders and a toggle                  */
  /* ---------------------------------------- */
  // With another Twin-Linked gun in hand: the "linked" switch makes this gun's attack a Linked Attack (scripts/arsenal/twin.js).
  { id: "twinLinked", match: "twin-?linked", rules: [{ when: { ranged: true, twinned: true }, set: { switch: { id: "linked" } } }] },
  // The shield itself stays a carried armor item (a mount can't hold armor): the switch says it's up.
  { id: "gunShieldMount", match: "gun shield mount", rules: [
    { when: { ranged: true, notWeaponType: "bow" }, set: { switch: { id: "gunShield", card: true } } },
    { when: { ranged: true, sw: "gunShield" }, set: { remind: [{ on: "attack", key: "gunShield" }] } }
  ] },
  /* ---------------------------------------- */
  /*  Combat Software: charged attacks        */
  /* ---------------------------------------- */
  // Each needs its chip running in the wielder (scripts/neonfx/gear-data.js softwareOf); once a fight.
  { id: "limiterRemoval", match: "limiter removal", rules: [
    { when: { software: "limiter" }, set: { switch: { id: "limiter", once: true, fight: true, needs: "recentHit", card: true } } },
    { when: { software: "limiter", sw: "limiter" }, set: { dice: 3, effect: { id: "prone", dv: 19, skill: "Athletics" } } }
  ] },
  { id: "spatialMapping", match: "spatial mapping", rules: [
    { when: { software: "spatial", leaper: true }, set: { switch: { id: "leap", once: true, fight: true, needs: "recentHit", card: true } } },
    { when: { software: "spatial", leaper: true, sw: "leap" }, set: { dice: 2, ablate: { extra: 2 } } }
  ] },
  { id: "dataTunnelling", match: "data tunnelling", rules: [
    { when: { software: "tunnelling" }, set: { switch: { id: "tunnel", once: true, fight: true, card: true } } },
    { when: { software: "tunnelling", sw: "tunnel" }, set: { dice: 1, remind: [{ on: "damage", key: "dataTunnelling" }] } }
  ] },
  // The launcher holds 5 (Neon Hub writes that on the magazine) and takes an Action more to reload. Charged with the
  // chip running, the next shot is all 5 at once: no once-a-fight to it, the charge is the Action it costs.
  { id: "launchCapacity", match: "launch capacity override", rules: [
    { when: { ranged: true }, set: { reloadAdd: 1 } },
    { when: { software: "launch", ranged: true, explosive: true }, set: { switch: { id: "volley", once: true, needs: "loaded", rounds: 5, card: true } } },
    { when: { software: "launch", ranged: true, explosive: true, sw: "volley", mode: "single" }, set: { volley: { rounds: 5, size: 14, dodge: -2 } } },
    { when: { software: "launch", ranged: true, explosive: true, sw: "volley" }, set: { remind: [{ on: "damage", key: "launchVolley" }] } }
  ] },
  // In the eye, not in a weapon: it rides whatever the wielder attacks with (Attachments.actorUpgrades).
  { id: "vulnerabilityAnalytics", match: "vulnerability analytics", rules: [
    { when: { software: "vulnerability", explosive: false }, set: { switch: { id: "weakSpot", once: true, fight: true, card: true } } },
    { when: { software: "vulnerability", explosive: false, sw: "weakSpot", mode: ["single", "autofire"] }, set: { attackMod: -4, dice: 2, ablate: { extra: 2 }, remind: [{ on: "autofire", key: "weakSpotAutofire" }, { on: "crit", key: "weakSpotCrit" }] } }
  ] },
  // Chrome in the hands, for a Brawling or Martial Arts attack: −4, and damage by how far it beat the Evasion (Arsenal.furyDamage).
  { id: "blazingFury", match: "blazing fury cyberhands", rules: [
    { when: { weaponType: ["unarmed", "martialArts"] }, set: { switch: { id: "fury", once: true, card: true } } },
    { when: { weaponType: ["unarmed", "martialArts"], sw: "fury" }, set: { attackMod: -4, fury: true, remind: [{ on: "attack", key: "blazingFury" }] } }
  ] }
];

/** What the option words of the entries above are, for a copy renamed after its one option. */
export const VARIANT_WORDS = ["electric", "thermal", "toxic", "barbed", "guided", "serrated", "sharpened", "volatile", "fixed", "bimodal", "selective"];

/**
 * The choice stored on a piece that covers several options: this module's flag, else Neon Hub's
 * (its pickers write flags["cpr-neon-hub"].variant). Lowercase; null when none was made.
 */
export function variantFlag(item) {
  const v = item?.flags?.["cpr-neon-combat-manager"]?.variant ?? item?.flags?.["cpr-neon-hub"]?.variant ?? null;
  const text = String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return text || null;
}

/** An attachment's name as the table matches it: plain quotes, no quality in front, one space between words. */
export function attachmentName(name) {
  return String(name ?? "").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase().replace(/^(?:poor|standard|excellent)(?: quality)? /, "");
}

const compiled = new Map();
const matcher = (def) => {
  if (!compiled.has(def)) compiled.set(def, new RegExp(`^(?:${def.match})(?![a-z0-9])`, "i"));
  return compiled.get(def);
};

/** The table's entry for an attachment by its name, or null. */
export function attachmentDef(name, list = ATTACHMENTS) {
  const n = attachmentName(name);
  return n ? list.find((d) => matcher(d).test(n)) ?? null : null;
}

/**
 * The choice made on an attachment that covers several (Modified Plating, a Bladesmith's edge, Burst Mod
 * Internals): from its flag, or the one word its name keeps. A Weapon Tuning's is four words, a space between.
 */
export function variantOf(upgrade, words = VARIANT_WORDS) {
  const flag = String(upgrade?.variant ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (flag) return flag;
  const named = words.filter((w) => new RegExp(`\\b${w}\\b`, "i").test(String(upgrade?.name ?? "")));
  return named.length === 1 ? named[0] : null;
}

const asList = (v) => (Array.isArray(v) ? v : [v]);

/** Does a rule's `when` hold in this moment? A gate the moment has no answer for doesn't. */
export function gateHolds(when = {}, ctx = {}, upgrade = null) {
  for (const [k, want] of Object.entries(when ?? {})) {
    switch (k) {
      case "with":
      case "without": {
        const re = new RegExp(want, "i");
        const mine = attachmentName(upgrade?.name);
        const there = (ctx.names ?? []).some((n) => n !== mine && re.test(n));
        if (there !== (k === "with")) return false;
        break;
      }
      case "hostHas":
        if (!ctx.base?.[want]) return false;
        break;
      case "variant": {
        // A choice of several words (Weapon Tuning) holds for each of them.
        const mine = variantOf(upgrade);
        if (want === null ? mine !== null : !asList(want).some((w) => String(mine ?? "").split(" ").includes(w))) return false;
        break;
      }
      case "notWeaponType":
        if (ctx.weaponType === undefined || asList(want).includes(ctx.weaponType)) return false;
        break;
      case "hands":
        if (Number(ctx.hands) !== Number(want)) return false;
        break;
      case "sw":
        if (!asList(want).some((id) => (ctx.sw ?? []).includes(id))) return false;
        break;
      default:
        if (want === true) {
          if (ctx[k] !== true) return false;
        } else if (want === false) {
          // "Not one": the moment must know (an attack roll has no location yet, a damage roll does).
          if (ctx[k] !== false) return false;
        } else if (ctx[k] === undefined || ctx[k] === null || !asList(want).includes(ctx[k])) return false;
    }
  }
  return true;
}

/**
 * The rules the attachments fitted to a weapon give in this moment: [{ id, name, set }], and
 * whether any of them waits on the Two hands switch.
 * @param {object[]} upgrades - { name, variant? }, holders' contents included
 * @param {object} ctx - the moment (see `when` above), with `base`: the weapon's own rules
 */
export function attachmentRules(upgrades = [], ctx = {}, list = ATTACHMENTS) {
  const names = upgrades.map((u) => attachmentName(u?.name));
  const moment = { ...ctx, names };
  const rules = [];
  let twoHandSwitch = false;
  for (const u of upgrades) {
    const def = attachmentDef(u?.name, list);
    if (!def) continue;
    for (const r of def.rules) {
      const holds = gateHolds(r.when, moment, u);
      if (holds) rules.push({ id: def.id, name: u.name, set: r.set });
      // What waits on the grip: the switch is offered (and stays there to be let go of). A weapon that
      // needs both hands is gripped already.
      const strict = !!r.when?.twoHands;
      const grip = !!r.when?.gripped && Number(moment.hands) < 2;
      if ((strict || grip) && gateHolds(r.when, { ...moment, twoHands: true, gripped: true }, u)) twoHandSwitch = true;
      if (holds && [r.set?.band].flat().some((b) => b?.hands === 2) && Number(moment.hands) < 2) twoHandSwitch = true;
    }
  }
  return { rules, twoHandSwitch };
}

/**
 * A weapon's rules with its attachments' folded in: a new object (or null when there's nothing).
 * @param {object|null} base - parseSpecials of the weapon's card
 * @param {object[]} rules - attachmentRules(...).rules
 * @param {Function} text - (key, name) => a reminder's line
 */
export function mergeSpecials(base, rules = [], text = (key) => key, { twoHandSwitch = false } = {}) {
  if (!rules.length && !twoHandSwitch) return base ?? null;
  const out = { ...(base ?? {}) };
  if (base?.ablate) out.ablate = { ...base.ablate };
  if (base?.twoHanded) out.twoHanded = { ...base.twoHanded };
  if (base?.reload) out.reload = { ...base.reload };
  if (base?.bodyReq) out.bodyReq = { ...base.bodyReq };
  for (const k of ["recoil", "recoilAuto", "heldPenalty"]) if (base?.[k]) out[k] = { ...base[k] };
  out.remind = [...(base?.remind ?? [])];
  let aimedDice = 0;
  let burstFire = 0;
  const later = [];
  for (const { name, set } of rules) {
    for (const [k, v] of Object.entries(set ?? {})) {
      switch (k) {
        case "attackMod":
        case "aimedMod":
        case "autofireMod":
        case "critBonus":
        case "firstShot":
        case "aimedDodge":
        case "mixed":
        case "initiative":
        case "dice":
        case "capAdd":
        case "damageMod":
        case "firstAblate":
          out[k] = (Number(out[k]) || 0) + Number(v);
          break;
        case "burstFire":
          // Once, however it came about (Fixed, or the switch).
          burstFire = Math.max(burstFire, Number(v) || 0);
          break;
        case "reloadAdd":
          out.reload = { move: null, ...(out.reload ?? {}), actions: (out.reload?.actions ?? 1) + Number(v) };
          break;
        case "held":
          // The card's own penalty for holding it stands; where it has none, this is it.
          if (!out.heldPenalty) out.heldPenalty = { body: null, arms: 0, value: Number(v.value), stats: [...v.stats] };
          break;
        case "switch":
          out.switches ??= [];
          if (!out.switches.some((x) => x.id === v.id)) out.switches.push({ ...v, name });
          break;
        case "band":
          (out.bands ??= []).push({ ...v, name });
          break;
        case "bandModes":
          out.bandModes = [...new Set([...(out.bandModes ?? []), ...v])];
          break;
        case "relief":
          (out.relief ??= []).push({ ...v, name });
          break;
        case "retry":
          out.retry = { ...(out.retry ?? {}), ...v, name };
          break;
        case "ammoAs":
        case "coverBreach":
          out[k] = v;
          break;
        case "critSwap":
          out.critSwap = { ...v, name };
          break;
        case "volley":
          out.volley = { ...v, name };
          break;
        case "aimedDice":
          aimedDice = Math.max(aimedDice, Number(v) || 0);
          break;
        case "ablate":
          out.ablate ??= { extra: 0, charged: null };
          out.ablate.extra += Number(v.extra) || 0;
          if (out.ablate.charged !== null && out.ablate.charged !== undefined) out.ablate.charged += Number(v.extra) || 0;
          break;
        case "twoHanded":
          out.twoHanded ??= { attack: 0, aimed: 0, autofire: 0 };
          out.twoHanded.attack = Math.max(out.twoHanded.attack, Number(v.attack) || 0);
          out.twoHanded.aimed += Number(v.aimed) || 0;
          out.twoHanded.autofire += Number(v.autofire) || 0;
          break;
        case "autofireDie": {
          const had = /^(\d+)d(\d+)dl1$/.exec(String(out.autofireDrop ?? ""));
          out.autofireDrop = had ? `${Number(had[1]) + Number(v)}d${had[2]}dl1` : `${2 + Number(v)}d6dl1`;
          break;
        }
        case "chargeCost":
          if (out.chargeCost !== "free") out.chargeCost = v;
          break;
        case "reload":
          // What sits on top of a Move Action reload waits until every attachment has had its say.
          if (v.move) out.reload = { actions: out.reload?.actions ?? 1, ...(out.reload ?? {}), move: out.reload?.move ?? v.move };
          if (v.actionsAdd || v.half) later.push(v);
          break;
        case "throughCover":
        case "noAimed":
        case "ap":
        case "noPowerBonus":
        case "noLinkBonus":
        case "mounted":
        case "throughThick":
        case "lowDie":
        case "equalizer":
        case "autofireD10":
        case "halfSP":
        case "burstAp":
        case "burstEvery":
        case "noAutofire":
        case "fury":
          if (v) out[k] = true;
          break;
        case "bodyReqAdd":
          // Every BODY the card asks for: to fire it, to fire it unhurt, to hold it.
          if (out.bodyReq) {
            out.bodyReq.body += Number(v);
            if (out.bodyReq.proneBody) out.bodyReq.proneBody += Number(v);
          }
          for (const key of ["recoil", "recoilAuto", "heldPenalty"]) if (out[key]?.body) out[key].body += Number(v);
          break;
        case "check":
          if (!out.check && !out.effect?.dv) out.check = { dv: v.dv, skill: v.skill, text: text(v.key, name), fitted: true };
          else out.remind.push({ on: "damage", text: text(v.key, name), fitted: true });
          break;
        case "effect":
          if (!out.effect) out.effect = { ...v };
          break;
        case "remind":
          for (const r of v) out.remind.push({ on: r.on, text: text(r.key, name), fitted: true });
          break;
        default:
          break;
      }
    }
  }
  if (aimedDice) out.aimedDice = (Number(out.aimedDice) || 0) + aimedDice;
  // Burst Fire: two rounds on top of the shot, or of the burst the gun already fires.
  if (burstFire) out.burst = base?.burst ? { ...base.burst, rounds: base.burst.rounds + burstFire, fitted: true } : { rounds: 1 + burstFire, every: !!out.burstEvery, short: "empty", shortDamage: null, fitted: true };
  delete out.burstEvery;
  // A Move Action reload for half the MOVE, and a plain reload an Action longer: only where there is one.
  for (const v of later) {
    if (!out.reload?.move) continue;
    out.reload.actions = (out.reload.actions ?? 1) + (Number(v.actionsAdd) || 0);
    if (v.half) out.reload.half = true;
  }
  if (twoHandSwitch) out.twoHandSwitch = true;
  if (!out.remind.length) delete out.remind;
  for (const k of ["attackMod", "aimedMod", "autofireMod", "critBonus", "firstShot", "aimedDodge", "initiative", "dice", "capAdd", "damageMod", "firstAblate"]) if (!out[k]) delete out[k];
  return Object.keys(out).length ? out : null;
}

/* ---------------------------------------- */
/*  Switches, bands, relief: the sums       */
/* ---------------------------------------- */

/**
 * Is a switch on? `true` is; one flipped for a while ({ combat, round }: until the holder's next
 * Turn) is for the rest of that Round, and in the next until their Turn comes up.
 * @param {object} now - { combat, round, turn, myTurn }: the fight, its Round, whose Turn it is and the holder's place in the order
 */
export function switchLive(v, now = {}) {
  if (!v) return false;
  if (v === true) return true;
  if (!v.combat || v.combat !== now.combat) return false;
  if (now.round === v.round) return true;
  return now.round === v.round + 1 && Number.isFinite(now.myTurn) && Number(now.turn) < now.myTurn;
}

/** The ids of a weapon's switches that are on; for a damage roll, those that rode its attack too. */
export function liveSwitches(state = {}, now = {}, { damage = false } = {}) {
  const out = Object.entries(state?.sw ?? {}).filter(([, v]) => switchLive(v, now)).map(([id]) => id);
  if (damage) for (const [id, v] of Object.entries(state?.swFired ?? {})) if (v && !out.includes(id)) out.push(id);
  return out;
}

/**
 * A charged launcher's shot as one explosion (a Launch Capacity Override), pure.
 * @param {{ rounds, size, dodge }|null} rule - the weapon's `volley`
 * @param {object} shot - { area: what the shot covers, mode, before: the magazine before the shot (when known), left: the magazine as it reads now }
 * @returns {{ rounds, size, dodge }|{ short: true, had, rounds }|null} the explosion; short of a full load, an ordinary shot; null without the rule
 */
export function volleyPlan(rule, { area = null, mode = "single", before = null, left = 0 } = {}) {
  if (!rule || area?.shape !== "rect" || mode !== "single") return null;
  const had = Number.isFinite(before) ? Number(before) : Number(left) || 0;
  const rounds = Number(rule.rounds) || 1;
  if (had < rounds) return { short: true, had, rounds };
  return { rounds, size: Number(rule.size) || area.size, dodge: Number(rule.dodge) || 0 };
}

/** Did a weapon hit (roll damage) in the last `rounds` Rounds of this fight? Outside a fight nothing is counted: yes. */
export function recentHit(mem = {}, { combat = null, round = 0 } = {}, rounds = 2) {
  if (!combat) return true;
  const at = Number(mem?.damageRound);
  return mem?.combat === combat && Number.isFinite(at) && at <= round && round - at <= rounds;
}

/**
 * What a weapon's bands give an attack: { value, parts: [{ name, value }] }. Each band asks for a
 * distance (no target, no band), and may ask for a fire mode, both hands or a kind of ammo; of a
 * group, the one that gives most counts.
 * @param {object} shot - { distance, mode, gripped, ammoVariety, held, extraModes }
 */
export function bandMod(bands = [], { distance = null, mode = "single", gripped = false, ammoVariety = "", held = false, extraModes = [] } = {}) {
  const out = { value: 0, parts: [] };
  if (distance === null || distance === undefined || !Number.isFinite(Number(distance))) return out;
  const d = Math.max(0, Math.round(Number(distance)));
  const best = new Map();
  (bands ?? []).forEach((b, i) => {
    const modes = b.modes ? [...b.modes, ...(b.scope ? extraModes ?? [] : [])] : null;
    if (modes && !modes.includes(mode)) return;
    if (b.hands === 2 && !gripped) return;
    if (b.ammoVariety && b.ammoVariety !== ammoVariety) return;
    if (d < (b.min ?? 0) || d > (b.max ?? Infinity)) return;
    const value = Number(held && b.held ? b.held : b.value) || 0;
    const key = b.group ?? `#${i}`;
    const had = best.get(key);
    if (!had || Math.abs(value) > Math.abs(had.value)) best.set(key, { name: b.name ?? "", value });
  });
  for (const p of best.values()) {
    if (!p.value) continue;
    out.value += p.value;
    out.parts.push(p);
  }
  return out;
}

/**
 * How much of a roll's penalties a weapon's grips give back, never more than the penalties they
 * answer to, nor than the roll carries in all.
 * @param {object[]} mods - the roll's modifiers ({ value })
 * @param {object[]} reliefs - { value, aimed?, of, within? }
 * @param {object} shot - { aimed, distance, kindOf: mod -> "armor" | "wound" | "injury" | "other" }
 */
export function reliefOf(mods = [], reliefs = [], { aimed = false, distance = null, kindOf = () => "other" } = {}) {
  const neg = (mods ?? []).filter((m) => Number(m?.value) < 0);
  const all = neg.reduce((sum, m) => sum - Number(m.value), 0);
  let given = 0;
  for (const r of reliefs ?? []) {
    if (r.within !== undefined && r.within !== null && !(distance !== null && Number.isFinite(Number(distance)) && Math.round(Number(distance)) <= r.within)) continue;
    const pool = r.of === "all" ? all : neg.filter((m) => r.of.includes(kindOf(m))).reduce((sum, m) => sum - Number(m.value), 0);
    const want = Number(aimed && r.aimed ? r.aimed : r.value) || 0;
    given += Math.max(0, Math.min(want, pool, all - given));
  }
  return given;
}

/** A Precision Stock's low die: a 2 counts +1, a 1 counts +2. */
export const lowDieBonus = (die) => ({ 1: 2, 2: 1 }[Number(die)] ?? 0);

/** An Autofire damage formula with one d6 rolled as a d10 (which stands apart, so it can't make a Critical Injury): "2d6" -> "1d6 + 1d10". */
export function heavyFormula(formula) {
  const m = /^(\d+)d6(dl\d+)?$/.exec(String(formula ?? "").trim());
  if (!m) return formula;
  const n = Number(m[1]) - 1;
  return n > 0 ? `${n}d6${m[2] ?? ""} + 1d10` : "1d10";
}

/**
 * A Blazing Fury's damage, pure: the usual damage halved (round up), times how far the attack beat the
 * Evasion, the multiplier no more than half the Skill used (round up).
 * @param {number} rolled - the usual damage, as rolled (dice and what's added)
 * @param {number} margin - how much the attack beat the Evasion by
 * @param {number} level - the Brawling or Martial Arts level used
 * @returns {{ half: number, mult: number, cap: number, total: number }}
 */
export function furyDamage(rolled, margin, level) {
  const cap = Math.max(1, Math.ceil((Number(level) || 0) / 2));
  const mult = Math.max(1, Math.min(Math.floor(Number(margin) || 0), cap));
  const half = Math.ceil(Math.max(0, Number(rolled) || 0) / 2);
  return { half, mult, cap, total: half * mult };
}
