import { MODULE_ID, LANG, ROUND_SECONDS } from "./constants.js";

const K = (key) => `${LANG}.Settings.${key}`;

/** World settings grouped into submenus; everything else shows in Foundry's own list. */
export const MENUS = {
  combat: ["encounterMode", "roundSeconds", "turnSeconds", "combatSummary", "npcHealth", "enhanceTracker", "deathSaves", "hazardDamage", "trackMovement", "pickupCarried", "movementRuler", "movementLimit", "movementRun"],
  conditions: ["replaceStatuses", "conditionChat", "mirrorWounds", "mirrorCyberpsychosis", "mirrorCriticals", "critItems", "fireEscalates", "wakeOnDamage", "cltShim", "conditionSheetNotes"],
  comms: ["holocallSheetButton", "linkNeedsImplant", "linkImplants", "ncmSpam"],
  chat: ["chatFormatting", "chatMerge", "chatEditing", "adventureLog", "adventureLogName", "stageEnabled"],
  fx: ["neonTheme", "fxEnabled", "fxConditions", "fxChrome", "fxPause", "bloodFx", "bloodTrails", "bloodMax", "chromeCards", "interruptTurn", "chromeTokenHud", "fxTactile", "hackFx", "hackGhostFx", "fxMacros"],
  arsenal: ["arsenalAnimations", "arsenalAutoInstall", "arsenalSounds", "sightRange", "sightBase", "farLinks", "levels", "levelsView", "levelsFalls", "stairs", "stairsAsk", "stairsMarks", "climbing", "climbContests", "security", "securityLadder", "securityVoices", "securityTokens", "securityDivePass", "securityPilots", "holds", "scopeVision", "scopeAngle", "visionModes", "visionOutlines", "visionHeat", "cloakCheck", "torchAction", "torchAngle", "arsenalAreas", "arsenalAreaClear", "arsenalBlowBack", "arsenalRebuilds", "arsenalRebuildConditions", "arsenalShotFx", "arsenalXray", "arsenalThinDoors", "arsenalSmartPrompt", "arsenalRicochetDodge", "arsenalHitCheck", "arsenalHideDiwakoHit", "arsenalDefense", "arsenalDefenseMelee", "arsenalDefenseTies", "arsenalDefenseVisibility", "arsenalDvDisplay", "arsenalPoorCheck", "fumbleRecoveryFix", "arsenalPlayerFlashes", "blastLights", "blastGlow", "arsenalHitSoundsOn", "arsenalMissMark", "coverPlaceHidden", "coverOn", "coverDoors", "coverLabels", "coverPieceWalls"],
  rules: ["rollerHooks", "rideEdge", "chainReactions", "tarotCriticals", "flashOfLuck", "awarenessLadder", "combatRaisesAlert", "awarenessTokens", "alertTimer", "alertClears", "hackFlow", "hackRange", "chaseGrid", "chaseInitiative", "dashGauge", "occupantTokens", "occupantsShown"],
  hover: ["hoverEnabled", "hoverSkill", "hoverNever", "hoverNeverExact"],
  hub: ["hubPlayers", "hubDiscovery", "hubRevealDossier", "hubTravel", "hubSignal", "hubDeadZones", "hubSignalScenes", "hubGigs", "hubGigJournal"],
  environment: [
    "weatherSource", "weatherFx", "weatherEveryone", "sceneWeatherDefault", "shelterKeywords", "weatherOnByDefault", "weatherHazardCards", "visibilityEnabled",
    "lowLightAt", "darkAt", "sightKeys", "visibilityFrom", "envOutsideCombat",
    "gearBreathing", "gearRadiation", "gearRain", "gearCold", "gearHeat", "gearVision"
  ]
};

/** Every setting: [key, scope, type, default, extra]. Hidden ones carry config: false. */
const DEFS = [
  // Interface (client)
  ["carouselEnabled", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["carouselSize", "client", String, "medium", { config: true, choices: { small: K("Size.small"), medium: K("Size.medium"), large: K("Size.large") }, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["carouselPlacement", "client", String, "top", { config: true, choices: { top: K("Placement.top"), belowNav: K("Placement.belowNav") }, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["carouselCollapsed", "client", Boolean, false, { config: false }],
  ["actionHud", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["actionHudState", "client", Object, {}, { config: false }],
  // The NewDash gauge: this user's own switch, and whether it's folded to a strip
  ["dashGaugeShow", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["dashGaugeCollapsed", "client", Boolean, false, { config: false }],
  ["chatPortraits", "client", String, "token", { config: true, choices: { token: K("ChatPortraits.token"), actor: K("ChatPortraits.actor"), off: K("ChatPortraits.off") } }],
  ["chatPortraitSize", "client", Number, 36, { config: true, range: { min: 20, max: 64, step: 2 } }],
  ["chatPortraitShape", "client", String, "notch", { config: true, choices: { notch: K("PortraitShape.notch"), circle: K("PortraitShape.circle"), square: K("PortraitShape.square") } }],
  ["chatCommandMenu", "client", Boolean, true, { config: true }],
  ["chatSpeakAs", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.stageChanged`) }],
  ["stageShow", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.stageChanged`) }],

  // Chat
  ["chatFormatting", "world", Boolean, true, {}],
  ["chatMerge", "world", Boolean, true, {}],
  ["chatEditing", "world", Boolean, true, {}],
  ["adventureLog", "world", Boolean, true, {}],
  ["adventureLogName", "world", String, "", {}],
  ["stageEnabled", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.stageChanged`) }],
  ["stageCast", "world", Object, { cast: [], focus: true }, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.stageChanged`) }],

  ["noSignalFx", "client", Boolean, true, { config: true }],
  ["biomonAlerts", "client", String, "toast", { config: true, choices: { toast: K("BiomonAlerts.toast"), open: K("BiomonAlerts.open"), off: K("BiomonAlerts.off") } }],

  // Holocall: the sheet-header button (off: headers stay clear; the macro and the Actors menu remain)
  ["holocallSheetButton", "world", Boolean, false, {}],

  // Biomon Link
  ["linkNeedsImplant", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.linksChanged`) }],
  ["linkImplants", "world", String, "Neuroport, Biomonitor", { onChange: () => Hooks.callAll(`${MODULE_ID}.linksChanged`) }],
  ["ncmSpam", "world", String, "2070", { choices: { 2070: K("NcmSpam.2070"), mix: K("NcmSpam.mix"), off: K("NcmSpam.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.spamChanged`) }],
  ["vitalLinks", "world", Object, {}, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.linksChanged`) }],

  // City & NCART hub
  ["hubPlayers", "world", Boolean, true, {}],
  ["hubDiscovery", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.hubChanged`, null) }],
  ["hubRevealDossier", "world", Boolean, true, {}],
  ["hubTravel", "world", String, "always", { choices: { off: K("HubTravel.off"), session: K("HubTravel.session"), always: K("HubTravel.always") } }],
  ["hubSignal", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.signalChanged`) }],
  ["hubDeadZones", "world", String, "", { onChange: () => Hooks.callAll(`${MODULE_ID}.signalChanged`) }],
  ["hubSignalScenes", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.signalChanged`) }],
  ["hubGigs", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.gigsChanged`) }],
  ["hubGigJournal", "world", Boolean, true, {}],
  ["hubGigData", "world", Object, {}, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.gigsChanged`) }],
  // What the buttons under our Night City Messenger letters do: { [messageId]: { kind, to, ... } }
  ["ncmMail", "world", Object, {}, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.mailChanged`) }],
  ["cityHub", "world", Object, {}, { config: false, onChange: (v) => Hooks.callAll(`${MODULE_ID}.hubChanged`, v) }],

  // Combat & time
  ["encounterMode", "world", String, "combat", { choices: { combat: K("EncounterMode.combat"), stealth: K("EncounterMode.stealth") }, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["roundSeconds", "world", Number, ROUND_SECONDS, { range: { min: 0, max: 12, step: 1 }, onChange: () => Hooks.callAll(`${MODULE_ID}.timeConfig`) }],
  ["turnSeconds", "world", Number, 0, { range: { min: 0, max: 6, step: 1 }, onChange: () => Hooks.callAll(`${MODULE_ID}.timeConfig`) }],
  ["combatSummary", "world", Boolean, true, {}],
  ["npcHealth", "world", String, "wound", { choices: { hidden: K("NpcHealth.hidden"), wound: K("NpcHealth.wound"), bar: K("NpcHealth.bar") }, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["enhanceTracker", "world", Boolean, true, { onChange: () => ui.combat?.render() }],
  ["deathSaves", "world", Boolean, true, {}],
  ["hazardDamage", "world", String, "card", { choices: { card: K("HazardDamage.card"), auto: K("HazardDamage.auto"), off: K("HazardDamage.off") } }],
  ["trackMovement", "world", Boolean, true, {}],
  ["pickupCarried", "world", Boolean, true, {}],
  ["movementRuler", "world", String, "auto", { choices: { auto: K("MovementRuler.auto"), off: K("MovementRuler.off") }, requiresReload: true }],
  // In a fight, on their Turn: a token goes as far as its character can (Move Action plus a Run)
  // Past the Move Action takes a Run: the Action HUD's button
  ["movementRun", "world", Boolean, true, {}],
  ["movementLimit", "world", String, "block", { choices: { block: K("MovementLimit.block"), warn: K("MovementLimit.warn"), off: K("MovementLimit.off") } }],

  // Conditions
  ["replaceStatuses", "world", Boolean, true, { requiresReload: true }],
  ["conditionChat", "world", String, "gm", { choices: { off: K("ConditionChat.off"), gm: K("ConditionChat.gm"), all: K("ConditionChat.all") } }],
  ["mirrorWounds", "world", Boolean, true, {}],
  ["mirrorCyberpsychosis", "world", Boolean, true, {}],
  ["mirrorCriticals", "world", Boolean, true, {}],
  ["critItems", "world", Boolean, true, {}],
  ["conditionSheetNotes", "world", Boolean, true, {}],
  ["fireEscalates", "world", Boolean, true, {}],
  // Neon FX (Sequencer): condition visuals, Cyberpsychosis glitch, Sandevistan
  ["fxEnabled", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["fxConditions", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["fxMacros", "world", Boolean, true, {}],
  // The Awareness Ladder on the tokens, and the Alert: its countdown to the response, and whether it clears
  ["awarenessTokens", "world", String, "alert", { choices: { alert: K("AwarenessTokens.alert"), all: K("AwarenessTokens.all"), off: K("AwarenessTokens.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.awarenessChanged`) }],
  ["alertTimer", "world", Number, 20, { range: { min: 0, max: 60, step: 1 } }],
  ["alertClears", "world", Boolean, true, {}],
  ["alertBanner", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  // Speedware, Berserk and their Operating Systems light up while their "(active)" effect is on
  ["fxChrome", "world", Boolean, true, {}],
  ["interruptTurn", "world", Boolean, true, {}],
  // A card as chrome starts: Humanity Loss, the cooldown, a Solo's free Combat Awareness, a Turn's choice
  ["chromeCards", "world", Boolean, true, {}],
  ["chromeTokenHud", "world", Boolean, true, {}],
  ["fxScreen", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // The game paused: time stands still on every screen
  ["fxPause", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["fxTactile", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Quickhacking (2070 ch.10): the flow on the Action HUD, its animations, and who sees a Ghost's
  ["hackFlow", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["hackRange", "world", String, "enforce", { choices: { enforce: K("HackRange.enforce"), warn: K("HackRange.warn"), off: K("HackRange.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  // Hot Pursuit (2070 ch.11): chases played on the scene, and everyone aboard joining the Initiative order
  ["chaseGrid", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  // The NewDash gauge on screen, for whoever's linked to a vehicle (the GM's switch for the world)
  ["dashGauge", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  // Who's aboard a vehicle, as portraits on its token (to target someone with no token of their own), and how much players see of them
  ["occupantTokens", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["occupantsShown", "world", String, "shown", { choices: { shown: K("OccupantsShown.shown"), silhouettes: K("OccupantsShown.silhouettes"), gm: K("OccupantsShown.gm") }, onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["chaseInitiative", "world", Boolean, true, {}],
  ["hackFx", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["hackGhostFx", "world", String, "owners", { choices: { owners: K("HackGhostFx.owners"), all: K("HackGhostFx.all"), off: K("HackGhostFx.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["fxMacrosInstalled", "world", Boolean, false, { config: false }],
  ["fxMacrosKnown", "world", Array, [], { config: false }],
  ["fxVolume", "client", Number, 0.4, { config: true, range: { min: 0, max: 1, step: 0.05 }, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["fxChannel", "client", String, "interface", { config: true, choices: { interface: K("FxChannel.interface"), environment: K("FxChannel.environment"), music: K("FxChannel.music") } }],
  ["fxMotion", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Neon Arsenal: Automated Animations profile, weapon sounds, area attacks, weapon traits
  ["arsenalAnimations", "world", Boolean, true, {}],
  ["arsenalAutoInstall", "world", Boolean, true, {}],
  ["arsenalProfile", "world", String, "", { config: false }],
  ["arsenalSounds", "world", Boolean, true, {}],
  // Blood on the map: spatters, pools, trails
  ["bloodFx", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["bloodTrails", "world", Boolean, true, {}],
  ["bloodMax", "world", Number, 600, { range: { min: 100, max: 2000, step: 100 } }],
  ["bloodShow", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Low Light, Infrared, UV as actions; heat on what's seen; a torch
  ["visionModes", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["visionOutlines", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["cloakCheck", "world", String, "auto", { choices: { auto: K("CloakCheck.auto"), gm: K("CloakCheck.gm"), off: K("CloakCheck.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["visionHeat", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["torchAction", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["torchAngle", "world", Number, 60, { range: { min: 10, max: 360, step: 5 } }],
  // Sight range: who a character makes out with the naked eye, and the haze past it
  ["sightRange", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.sightChanged`) }],
  ["sightBase", "world", Number, 50, { range: { min: 10, max: 400, step: 10 }, onChange: () => Hooks.callAll(`${MODULE_ID}.sightChanged`) }],
  ["sightHaze", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Linked areas: places far apart on one scene, seen across through a scope, shot across at the linked distance
  ["farLinks", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Levels: Regions as floors with heights, and a token's elevation, count in the distance for a DV
  ["levels", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Who on the other floors of a building shows on the viewer's own
  ["levelsView", "world", String, "open", { choices: { open: K("LevelsView.open"), all: K("LevelsView.all"), near: K("LevelsView.near"), off: K("LevelsView.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Moving a token off a floor with a height (into an opening, onto lower ground) asks first, and falls
  ["levelsFalls", "world", Boolean, true, {}],
  // Stairs and ladders: two linked Tiles
  ["stairs", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Ask before a token takes stairs, a ladder or a door (off: it's taken on stepping on)
  ["stairsAsk", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // The GM's badges on linked tiles and climbable walls
  ["stairsMarks", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Climbing: ladders with a height and climbable walls cost movement and are climbed a stretch at a time
  ["climbing", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Chases on a ladder: throw the next climber off (Brawling), leap past the one in front (Athletics)
  ["climbContests", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  // Security systems: cameras, turrets and the floor, wall and room defenses as Tiles
  ["security", "world", Boolean, true, { onChange: () => {
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
    Hooks.callAll(`${MODULE_ID}.securityPilots`);
  } }],
  // A camera that sees someone raises the Awareness Ladder a step
  ["securityLadder", "world", Boolean, true, {}],
  // A turret says so before it fires
  ["securityVoices", "world", Boolean, true, {}],
  // Devices with HP get a token to target and attack
  ["securityDivePass", "world", Boolean, true, {}],
  ["securityTokens", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.securityTokens`) }],
  // Tokens tied to a Control Node are piloted by whoever holds it (off: every one handed back)
  ["securityPilots", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.securityPilots`) }],
  // The Neon look on Foundry's own windows and the Cyberpunk RED sheets (styles/neon-theme.css); off puts everything back at once
  ["neonTheme", "world", Boolean, true, { onChange: (on) => document.documentElement.classList.toggle("ncm-neon-theme", !!on) }],
  // Holds: Grab carries the held token along, a Human Shield takes the ranged attacks aimed at its holder
  ["holds", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  // Looking through a scope: the token sees as far as the scope does
  ["scopeVision", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["scopeAngle", "world", Number, 20, { range: { min: 0, max: 360, step: 5 } }],
  ["arsenalAreas", "world", Boolean, true, {}],
  // A blast's template clears from the map once the blast has gone off
  ["arsenalAreaClear", "world", Boolean, true, {}],
  ["arsenalBlowBack", "world", Boolean, true, {}],
  ["arsenalRebuilds", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["arsenalRebuildConditions", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.rebuildConditionsChanged`) }],
  ["arsenalShotFx", "world", Boolean, true, {}],
  ["arsenalXray", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.xrayChanged`) }],
  ["arsenalThinDoors", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.xrayChanged`) }],
  ["coverOn", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.coverChanged`) }],
  ["coverDoors", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.coverChanged`) }],
  ["coverLabels", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.coverChanged`) }],
  ["coverPieceWalls", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.coverChanged`) }],
  ["arsenalSmartPrompt", "world", Boolean, true, {}],
  ["arsenalRicochetDodge", "world", Boolean, true, {}],
  ["arsenalHitCheck", "world", Boolean, true, {}],
  ["arsenalHideDiwakoHit", "world", Boolean, true, {}],
  ["arsenalDefense", "world", Boolean, true, {}],
  ["arsenalDefenseMelee", "world", String, "auto", { choices: { auto: K("DefenseMelee.auto"), prompt: K("DefenseMelee.prompt") } }],
  ["arsenalDefenseTies", "world", Boolean, true, {}],
  ["arsenalDefenseVisibility", "world", String, "public", { choices: { public: K("DefenseVisibility.public"), gm: K("DefenseVisibility.gm") } }],
  ["arsenalDvDisplay", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.dvChanged`) }],
  // The DV display, each player's own
  ["dvShow", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.dvChanged`) }],
  ["dvOnlyInCombat", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.dvChanged`) }],
  // In the hover info's panel, as labels on the map, or both (scripts/hover/hover.js)
  ["dvWhere", "client", String, "panel", { config: true, choices: { panel: K("DvWhere.panel"), canvas: K("DvWhere.canvas"), both: K("DvWhere.both") }, onChange: () => Hooks.callAll(`${MODULE_ID}.dvChanged`) }],
  ["dvPosition", "client", String, "right", { config: true, choices: { right: K("DvPosition.right"), left: K("DvPosition.left") }, onChange: () => Hooks.callAll(`${MODULE_ID}.dvChanged`) }],
  ["dvWeaponNames", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.dvChanged`) }],
  // Tactical hover info: the table's, then each player's own
  ["hoverEnabled", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  ["hoverSkill", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  ["hoverNever", "world", String, "", { onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  ["hoverNeverExact", "world", String, "", { onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  ["hoverIntel", "client", String, "always", { config: true, choices: { always: K("HoverMode.always"), combat: K("HoverMode.combat"), off: K("HoverMode.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  ["hoverRange", "client", String, "always", { config: true, choices: { always: K("HoverMode.always"), combat: K("HoverMode.combat"), off: K("HoverMode.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  ["hoverLine", "client", String, "off", { config: true, choices: { always: K("HoverMode.always"), combat: K("HoverMode.combat"), off: K("HoverMode.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  ["hoverScale", "client", Number, 1, { config: true, range: { min: 0.5, max: 2, step: 0.1 }, onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  ["hoverDelay", "client", Number, 150, { config: true, range: { min: 0, max: 1000, step: 50 } }],
  ["hoverPalette", "client", String, "neon", { config: true, choices: { neon: K("HoverPalette.neon"), safe: K("HoverPalette.safe") }, onChange: () => Hooks.callAll(`${MODULE_ID}.hoverChanged`) }],
  // What came over from the other hover module, and whether the GM has been told of it
  ["hoverCarried", "world", Object, {}, { config: false }],
  ["hoverCarriedClient", "client", Boolean, false, { config: false }],
  ["arsenalPoorCheck", "world", Boolean, true, {}],
  // Works around Cyberpunk RED 0.93.2 (see scripts/arsenal/quality.js), until the system does it itself: off, its dice stand as they are
  ["fumbleRecoveryFix", "world", Boolean, true, {}],
  ["arsenalPlayerFlashes", "world", Boolean, true, {}],
  // Neon Lights: blasts, and each player's own limit on flashing light
  ["blastLights", "world", Boolean, true, {}],
  ["blastGlow", "world", Boolean, true, {}],
  ["lightsMode", "client", String, "full", { config: true, choices: { full: K("LightsMode.full"), reduced: K("LightsMode.reduced"), off: K("LightsMode.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.lightsChanged`) }],
  // The GM's own animations for placed lights (the light editor keeps them: scripts/lights/light-editor.js)
  ["lightPresets", "world", Array, [], { config: false }],
  // The table's own hit sounds (their list has a window: scripts/apps/hit-sounds.js), and MISS on the map
  ["arsenalHitSoundsOn", "world", Boolean, true, {}],
  ["arsenalHitSounds", "world", Array, [], { config: false }],
  ["arsenalMissMark", "world", Boolean, false, {}],
  ["coverPlaceHidden", "world", Boolean, false, {}],
  // Settings of Diwako's module carried over already
  ["diwakoCarried", "world", Boolean, false, { config: false }],
  ["diwakoCarriedClient", "client", Boolean, false, { config: false }],
  // The 2070 roller and table rules
  ["rollerHooks", "world", Boolean, true, { requiresReload: true }],
  ["rideEdge", "world", Boolean, true, {}],
  ["chainReactions", "world", Boolean, true, {}],
  ["tarotCriticals", "world", Boolean, true, {}],
  ["tarotDeck", "world", Object, {}, { config: false }],
  ["flashOfLuck", "world", Boolean, true, {}],
  ["flashBeat", "world", Number, 0, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.stakesChanged`) }],
  ["flashMission", "world", Number, 0, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.stakesChanged`) }],
  ["awarenessLadder", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.refreshUI`) }],
  ["combatRaisesAlert", "world", Boolean, true, {}],
  ["wakeOnDamage", "world", Boolean, true, {}],
  ["cltShim", "world", Boolean, true, { requiresReload: true }],
  ["conditionOverrides", "world", Object, {}, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.conditionsChanged`) }],
  ["customConditions", "world", Array, [], { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.conditionsChanged`) }],
  ["triggers", "world", Array, [], { config: false }],

  // Weather & visibility
  ["weatherSource", "world", String, "neonhub", { choices: { neonhub: K("WeatherSource.neonhub"), manual: K("WeatherSource.manual"), off: K("WeatherSource.off") }, onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["weatherCalendar", "world", String, "", { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["manualWeather", "world", Object, { cond: "clear", band: "warm", strange: "" }, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["weatherFx", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["weatherEveryone", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["weatherAmbience", "client", Boolean, true, { config: true, onChange: () => Hooks.callAll(`${MODULE_ID}.fxChanged`) }],
  ["sceneWeatherDefault", "world", String, "outdoor", { choices: { outdoor: K("SceneWeather.outdoor"), indoor: K("SceneWeather.indoor") }, onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["shelterKeywords", "world", String, "indoor, inside, interior, shelter, roof", { onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["weatherOnByDefault", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["weatherHazardCards", "world", Boolean, true, {}],
  ["visibilityEnabled", "world", Boolean, true, { onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["lowLightAt", "world", Number, 0.3, { range: { min: 0, max: 1, step: 0.05 }, onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["darkAt", "world", Number, 0.7, { range: { min: 0, max: 1, step: 0.05 }, onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["sightKeys", "world", String, "perceptionSight, ranged, melee", { onChange: () => Hooks.callAll(`${MODULE_ID}.conditionsChanged`) }],
  ["visibilityFrom", "world", String, "target", { choices: { target: K("VisibilityFrom.target"), self: K("VisibilityFrom.self") }, onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["envOutsideCombat", "world", Boolean, false, { onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],
  ["gearBreathing", "world", String, "Nasal Filters, Anti-Smog Breathing Mask, Anti-Smog Mask, Cyber-Mask", {}],
  ["gearRadiation", "world", String, "Radiation Suit", {}],
  ["gearRain", "world", String, "Umbrella, Tactical Umbrella, Waterproof Jacket Lining", {}],
  ["gearCold", "world", String, "Cold-Weather Jacket Lining", {}],
  ["gearHeat", "world", String, "Hot-Weather Jacket Lining", {}],
  ["gearVision", "world", String, "Low Light / Infrared / UV, Low Light/Infrared/UV", { onChange: () => Hooks.callAll(`${MODULE_ID}.environmentConfig`) }],

  // Bookkeeping
  ["migratedClt", "world", Boolean, false, { config: false }],
  // The Plot Die: bumped by "New session" so Double Down and Force Fate come back.
  ["stakesSession", "world", Number, 0, { config: false, onChange: () => Hooks.callAll(`${MODULE_ID}.stakesChanged`) }]
];

const IN_MENU = new Set(Object.values(MENUS).flat());

export const Settings = {
  register(menuClass = null) {
    for (const [key, scope, type, def, extra] of DEFS) {
      const config = extra.config ?? !IN_MENU.has(key);
      const data = { name: K(`${key}.name`), hint: K(`${key}.hint`), scope, config, type, default: def, ...extra, config };
      if (extra.choices) data.choices = extra.choices;
      game.settings.register(MODULE_ID, key, data);
    }
    if (menuClass) {
      for (const [id, keys] of Object.entries(MENUS)) {
        game.settings.registerMenu(MODULE_ID, `menu-${id}`, {
          name: K(`Menu.${id}.name`),
          label: K(`Menu.${id}.label`),
          hint: K(`Menu.${id}.hint`),
          icon: { hover: "fa-solid fa-crosshairs", fx: "fa-solid fa-bolt", arsenal: "fa-solid fa-gun", combat: "fa-solid fa-hourglass-half", conditions: "fa-solid fa-heart-pulse", rules: "fa-solid fa-dice-d10", comms: "fa-solid fa-heart-pulse", chat: "fa-solid fa-comments", hub: "fa-solid fa-map-location-dot", environment: "fa-solid fa-cloud-moon-rain" }[id],
          type: menuClass.for(id, keys),
          restricted: true
        });
      }
    }
  },

  get(key) {
    try {
      return game.settings.get(MODULE_ID, key);
    } catch {
      return DEFS.find((d) => d[0] === key)?.[3];
    }
  },

  set(key, value) {
    return game.settings.set(MODULE_ID, key, value);
  },

  /** A comma-separated setting as a trimmed list. */
  list(key) {
    return String(this.get(key) ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  },

  /** The definition of a setting (for the submenu form). */
  def(key) {
    return game.settings.settings.get(`${MODULE_ID}.${key}`);
  }
};
