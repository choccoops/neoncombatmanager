import { MODULE_ID, TEMPLATE_PATH, HOOKS, FLAGS, LANG } from "./constants.js";
import { Compat } from "./compat.js";
import { Settings } from "./settings.js";
import { Socket } from "./socket.js";
import { CPR } from "./cpr.js";
import { SettingsMenu } from "./apps/settings-menu.js";
import { Registry } from "./conditions/registry.js";
import { Conditions } from "./conditions/engine.js";
import { Triggers } from "./conditions/triggers.js";
import { CLT } from "./conditions/clt.js";
import { SheetNotes } from "./conditions/sheet.js";
import { Cards } from "./combat/cards.js";
import { CombatTime } from "./combat/time.js";
import { Turns } from "./combat/turns.js";
import { Carousel } from "./combat/carousel.js";
import { TrackerHooks } from "./combat/tracker.js";
import { Comms } from "./comms/comms.js";
import { Links } from "./comms/links.js";
import { Phone } from "./comms/phone.js";
import { NcmSpam, SceneSignal } from "./comms/ncm-world.js";
import { Mail } from "./comms/mail.js";
import { Gigs } from "./hub/gigs.js";
import { NoSignal } from "./comms/no-signal.js";
import { Hud } from "./hud/hud.js";
import { Chat } from "./chat/chat.js";
import { Commands } from "./chat/commands.js";
import { format } from "./chat/format.js";
import { Stage } from "./chat/stage.js";
import { AdventureLog } from "./chat/log.js";
import { Environment } from "./environment/environment.js";
import { Sources } from "./environment/sources.js";
import { WeatherFx, presetFor } from "./environment/weather-fx.js";
import { Stakes } from "./stakes/stakes.js";
import { Humanity } from "./humanity/humanity.js";
import { Scope } from "./arsenal/scope.js";
import { Senses } from "./senses/senses.js";
import { Cloak } from "./senses/cloak.js";
import { Sight } from "./senses/sight.js";
import { Far } from "./senses/far.js";
import { Levels } from "./senses/levels.js";
import { FloorView } from "./senses/floor-view.js";
import { Stairs } from "./senses/stairs.js";
import { Climb } from "./senses/climb.js";
import { Security } from "./security/security.js";
import { Pilot } from "./security/pilot.js";
import { Hold } from "./combat/hold.js";
import { Blood } from "./blood/blood.js";
import { Awareness } from "./awareness/awareness.js";
import { Hub } from "./hub/hub.js";
import { Chase } from "./chase/chase.js";
import { Rides } from "./chase/rides.js";
import { Gauge } from "./chase/gauge.js";
import { Occupants } from "./chase/occupants.js";
import { EffectsCheck } from "./conditions/effects-check.js";
import { ChaseMap, SPEEDS } from "./maps/chase-map.js";
import { Roller } from "./roller/roller.js";
import { EncounterMode } from "./combat/mode.js";
import { NeonFX } from "./neonfx/neonfx.js";
import { Landing } from "./neonfx/landing.js";
import { Arsenal } from "./arsenal/arsenal.js";
import { Hack } from "./hack/hack.js";
import { Alert } from "./stealth/alert.js";
import { HackFx } from "./hack/fx.js";
import { Cover } from "./cover/cover.js";
import { AA } from "./arsenal/aa.js";
import { Blast } from "./arsenal/blast.js";
import { Dv } from "./arsenal/dv.js";
import { DvDisplay, DV_HOOK } from "./arsenal/dv-display.js";
import { Hover, HOVER_HOOK } from "./hover/hover.js";
import { Flash } from "./arsenal/flash.js";
import { SquareTool } from "./arsenal/place.js";
import { Lights } from "./lights/lights.js";
import { SceneLights } from "./lights/scene-lights.js";
import { CreateCover } from "./cover/create.js";
import { HitSounds } from "./apps/hit-sounds.js";
import { RebuildRegistry } from "./arsenal/rebuilds.js";
import { NeonRuler } from "./ruler/ruler.js";
import { Uses } from "./neonfx/uses.js";
import { Gear } from "./neonfx/gear.js";
import { Defence } from "./neonfx/defence.js";
import { debounce, L } from "./util.js";

/** Neon Combat Manager's public API: game.modules.get("cpr-neon-combat-manager").api */
const api = {
  /** Neon Conditions (also at game.neonConditions). See docs/API.md. */
  conditions: {
    list: () => Registry.all(),
    get: (idOrName) => Registry.get(idOrName),
    has: (idOrName, entity) => Conditions.has(idOrName, entity),
    active: (entity) => Conditions.active(entity),
    effects: (entity, idOrName = null) => Conditions.actorsOf(entity).flatMap((a) => Conditions.effects(a, idOrName)),
    add: (ids, entities, options) => Conditions.add(ids, entities, options),
    remove: (ids, entities, options) => Conditions.remove(ids, entities, options),
    toggle: (idOrName, entities, options) => Conditions.toggle(idOrName, entities, options),
    removeAll: (entities, options) => Conditions.removeAll(entities, options),
    /** Register a condition from another module (during init/setup or the registerConditions hook). */
    register: (def) => Registry.register(def),
    /** What a condition's Active Effect says it does (HTML), as it would be placed now. */
    describe: (idOrName) => {
      const c = Registry.get(idOrName);
      return c ? Registry.effectData(c).description : "";
    },
    /** Bring the effects already placed up to date after a condition changed (GM). */
    resync: (idOrName) => Conditions.resync(idOrName),
    openLab: async () => (await import("./conditions/lab-app.js")).ConditionLab.open()
  },
  /** Neon FX (needs Sequencer): condition visuals, and the Cyberpsychosis and Sandevistan switches. */
  fx: {
    /** Flip the Cyberpsychosis glitch on tokens (default: selected); on: true/false forces it. */
    psycho: (tokens, on = null) => NeonFX.toggle("psycho", tokens, on),
    /** Flip the Sandevistan (afterimage trail while the token moves) on tokens (default: selected). */
    sandevistan: (tokens, on = null) => NeonFX.toggle("sandevistan", tokens, on),
    /** Flip Berserk's red rage, or a Kerenzikov's blue edge, on tokens (default: selected). Chrome with an "(active)" effect flips them by itself. */
    /** Switch a Sandevistan or Berserk on or off as the rules run it (default: selected tokens): the Chrome running condition, its "(active)" effect, the look and Initiative together. */
    activate: (kind, tokens, on = null) => NeonFX.activate(kind, tokens, on),
    berserk: (tokens, on = null) => NeonFX.toggle("berserk", tokens, on),
    kerenzikov: (tokens, on = null) => NeonFX.toggle("kerenzikov", tokens, on),
    /** Switch both off on tokens (default: selected). Conditions stay. */
    clear: (tokens) => NeonFX.clear(tokens),
    /** Redraw every token on the scene. */
    refresh: () => NeonFX.refreshScene(),
    /** Put an AV landing zone down: at { x, y } (else pick it), size { w, h } grid squares (else fit the selected token). */
    landingZone: (options) => Landing.placeZone(options),
    /** Land an AV (default: selected) on a zone: options.zone (id), else the nearest, else pick a spot; keepZone leaves it lit. */
    land: (tokens, options) => Landing.land(tokens, options),
    /** The AV landing zones on a scene (default: the viewed one). */
    landingZones: (sceneId) => Landing.zones(sceneId),
    /** Take AV landing zones away: one by id, else all on the viewed scene. */
    clearLandingZones: (id = null) => (id ? Landing.endZone(id) : Landing.clearZones()),
    /** GM: put the Neon FX macros in a "Neon FX" macro folder. */
    installMacros: () => NeonFX.installMacros(),
    /** Which JB2A files (or fallbacks) the looks use here. */
    report: () => NeonFX.report()
  },
  /** Neon Arsenal: Automated Animations for 2070 weapons, their sounds, area attacks and weapon traits. */
  /** Cover (2070 Ch07): walls tagged with a material and thickness, and cover pieces, with HP per 2×2m section. */
  cover: {
    /** The first intact cover between two tokens (a ref: { kind, id, section, label, hp, max }), or null. */
    between: (from, to, opts) => Cover.between(from, to, opts),
    /** Put damage on a piece of cover (a ref from between): { before, after, destroyed }. */
    damage: (ref, amount, opts) => Cover.damage(ref, amount, opts),
    /** GM: back to full, destroyed sections closed again. */
    repair: (scene) => Cover.repair(scene),
    /** GM: tag walls (material "" untags): { ids, scope: "selected"|"untagged"|"all", material, thickness }. */
    tag: (opts) => Socket.request("coverTag", { scene: canvas?.scene?.id, ...opts }),
    /** Everything on a scene that's cover: { walls, pieces }. */
    scan: (scene) => Cover.scan(scene),
    /** GM: the Create Cover window; or make a piece outright: { name, material, thickness, hp?, width, height, sight, hidden, at? }. */
    create: (piece = null) => (piece ? CreateCover.create(piece) : CreateCover.open())
  },
  arsenal: {
    /** GM: put the profile into Automated Animations' menus (or bring it up to date). */
    install: () => AA.install(),
    /** GM: take the profile out of Automated Animations' menus. */
    uninstall: () => AA.uninstall(),
    /** Download the profile as Automated Animations' menu JSON (for a world without this module). */
    exportProfile: () => AA.exportJson(),
    /** What Neon Arsenal reads off a weapon: its kind, flavor, ammo, area, traits and AA entry. */
    explain: (item) => AA.explain(item),
    /** A weapon's traits (flavor and Rebuilds). */
    traits: (item) => Arsenal.traitsFor(item),
    /** Register a Rebuild that is an item (see scripts/arsenal/rebuilds.js), during init/setup or the registerRebuilds hook. */
    registerRebuild: (def) => RebuildRegistry.register(def),
    rebuilds: () => RebuildRegistry.all(),
    /** Flip a Power gun's ricochet or a Tech gun's charge for a character. */
    ricochet: (actor, item) => Arsenal.toggle(actor, item, "ricochet"),
    charge: (actor, item) => Arsenal.toggle(actor, item, "charge"),
    /** The Weapon Rebuilds window: the switches for a character's weapons. */
    menu: (actor) => Arsenal.menu(actor),
    /** The DV a weapon faces at a distance in m/yds (the 2070 range tables). */
    dv: (item, distance, options) => Dv.forWeapon(item, distance, options),
    /** Why the DV display shows what it does for the token under the pointer (one of yours selected). */
    dvWhy: (token) => Dv.why(token),
    /** GM: apply an area (a template Neon Arsenal placed) to everyone in it. */
    applyArea: (templateUuid) => Blast.askAndApply(templateUuid),
    /** Put a square template on the map with the pointer, `size` m/yds a side (asked for without it). */
    square: (size) => SquareTool.place(size)
  },
  /** The DV service: what someone's ranged weapons need to hit a token, and who this player is looking at. */
  dv: {
    /** The hook called as this player looks at a token, or away: (token, report|null, { hovered, targeted }). */
    hook: DV_HOOK,
    /** What each ranged weapon needs to hit `to` (a token): distance, height, and each weapon's DV; from: default the selected token. */
    report: (to, options) => Dv.report(to, options),
    /** The same as the display's own text ({ text, lines, right }), by this player's settings; null when it shows nothing. */
    text: (report) => Dv.textOf(report),
    /** Metres between two tokens (linked areas, chase bands, floors and heights counted), { distance, by, up, across }. */
    measure: (from, to) => Dv.measure(from, to),
    /** A range table's DV at a distance, or null. */
    at: (table, distance) => Dv.hitAt(table, distance),
    /** Show the DVs some other way: the built-in labels stay away until the function returned is called. */
    claim: (id) => DvDisplay.claim(id),
    release: (id) => DvDisplay.release(id)
  },
  /** Tactical hover info: what a player is told of a token they point at. */
  hover: {
    /** The hook called before it's drawn: (token, snapshot, { user, tier }); add lines to snapshot.extra. */
    hook: HOVER_HOOK,
    /** { on, reason: null | "off" | "thirdParty" | "system", features: { intel, range, line, dv } } */
    get active() {
      return Hover.active;
    },
    /** What a user would be told, as plain data, or null; from: default the token this player has selected. */
    snapshot: (token, options) => Hover.snapshot(token, options),
    /** Keep a token's info up for this player, or (null) let it go. */
    pin: (token) => Hover.pin(token),
    /** Each part, shown or not and why, for the console. */
    why: (token) => Hover.why(token)
  },
  /** Neon Lights: short lights drawn on every client and never saved, and (placed) animations kept on a scene's own lights. */
  lights: {
    /** A muzzle flash: { token, target, item } (with ammo, upgrades), or { token, target, weapon: "smg", mode, rounds, ammoType, flavor, silenced }. */
    flash: (options, more) => Flash.api(options, more),
    /** Play a profile (an id, or a profile) at a token or point: { at, toward, rotation, life, delay, onlyHere }. Returns its id. */
    play: (profile, options) => Lights.play(profile, options),
    stop: (id) => Lights.stop(id),
    /** End every light: for everyone when the GM calls it, else here. */
    stopAll: () => Lights.stopAll(),
    registerProfile: (id, profile) => Lights.registerProfile(id, profile),
    profiles: () => Lights.profiles(),
    /** GM: pick a profile and see it at the selected token. */
    test: () => Lights.test(),
    /** Animations on placed lights. `light`: a light, its document, id or uuid, or a list; default the selected ones. */
    placed: {
      /** A light's animation, or null. */
      get: (light) => SceneLights.of(SceneLights.docs(light)[0]),
      /** GM: put an animation (or a preset's id) on lights; { stagger } ms between them. Returns how many. */
      set: (light, animation, options) => SceneLights.set(light, animation, options),
      /** GM: take it off; the light is its saved self again. */
      clear: (light) => SceneLights.clear(light),
      /** Every preset: [{ id, label, mine }]; preset(id, light): one as a timeline, for that light's size. */
      presets: () => SceneLights.presets(),
      preset: (id, light) => SceneLights.preset(id, SceneLights.docs(light)[0]),
      savePreset: (label, animation) => SceneLights.savePreset(label, animation),
      /** GM: the editor, and copy and paste between lights (each asks which light without one). */
      edit: (light) => SceneLights.edit(light),
      copy: (light) => SceneLights.copy(light),
      paste: (light, options) => SceneLights.paste(light, options)
    }
  },
  /** The Alert that follows the Awareness Ladder (2070 ch.06): its countdown to the security response. */
  alert: {
    /** The Alert on a combat (default: the one being viewed): { id, at, total, endsAt, endRound, called, dismissed }, or null. */
    state: (combat = game.combat) => Alert.of(combat),
    /** Seconds left before the response is called. */
    remaining: (combat = game.combat) => (Alert.context(combat)?.left ?? 0),
    /** GM: wave the countdown away (the Alert stays). */
    dismiss: (combat) => Alert.dismiss(combat),
    /** GM: start the countdown again from now, for `rounds` Rounds (default: the setting). */
    restart: (combat, rounds) => Alert.restart(combat, rounds),
    /** GM: call the response now. */
    call: (combat = game.combat) => Alert.call(combat),
    /** GM: bring the enemies' Awareness conditions in step with the Ladder. */
    sync: (combat = game.combat) => Alert.syncConditions(combat)
  },
  /** Hot Pursuit (2070 ch.11): a chase between vehicle tokens, played on the scene. */
  chase: {
    /** GM: the chase menu (start, add, obstacle, position now, take out, end). */
    menu: () => Chase.menu(),
    /** Whose Turn it is when they're aboard a vehicle in the chase: { actor, info, seat, role, label }, or null. */
    turn: (combat) => Chase.turn(combat),
    /** Fire a gun mounted on your seat: mode "attack", "autofire", "suppressive" or "damage". */
    fire: (actor, tokenId, itemId, mode, options) => Chase.fire(actor, tokenId, itemId, mode, options),
    /** Change seats in your vehicle (a Move Action). */
    changeSeat: (actor, tokenId, seatId, options) => Chase.changeSeat(actor, tokenId, seatId, options),
    /** The chase on a combat (default: the one being viewed): { id, round, vehicles: { <token id>: { square, out, pos, pit, close, wild, nos, help } }, obstacle, ended }, or null. */
    state: (combat = game.combat) => Chase.of(combat),
    /** GM: start one between vehicle tokens (default: the selected ones, else every vehicle on the scene); options.squares: { <token id>: square }. */
    start: (tokens, options) => Chase.start(tokens, options),
    /** GM: add vehicle tokens to it. */
    add: (tokens, combat) => Chase.add(tokens, combat),
    /** GM: end it. */
    end: (combat) => Chase.end(combat),
    /** GM: move a vehicle by hand (by: squares, forward is positive). */
    shift: (tokenId, by, combat) => Chase.shift(tokenId, by, combat),
    /** GM: a vehicle leaves ("stopped", "crash", "lost") or comes back (null). */
    setOut: (tokenId, why, combat) => Chase.setOut(tokenId, why, combat),
    /** GM: something in the road; every driver Maneuvers against the DV (13 or 17). */
    obstacle: (dv, combat) => Chase.obstacle(dv, combat),
    /** GM: position everyone now (options.force: don't wait for drivers who haven't chosen). */
    endRound: (combat, options) => Chase.endRound(combat, options),
    /** GM: put everyone aboard into the Initiative order and roll for those who haven't. */
    muster: (combat) => Chase.muster(combat),
    /** The driver's Positioning: "up" (rolls), "keep" or "slow". */
    position: (tokenId, intent, options) => Chase.position(tokenId, intent, options),
    /** The driver's Maneuver: "close", "nos", "pit", "ahead", "ram" (the last three at a target token id) or "obstacle". */
    maneuver: (tokenId, key, targetTokenId, options) => Chase.maneuver(tokenId, key, targetTokenId, options),
    /** A passenger's Complementary Check for the driver: "position" (Local Expert) or "maneuver" (Perception). */
    help: (actor, tokenId, what, options) => Chase.help(actor, tokenId, what, options),
    /** The vehicles someone aboard can leap to now: [{ from, to, distance, reach }]. */
    leaps: (actor, combat) => Chase.leaps(actor, Chase.of(combat ?? game.combat)),
    /** Leap from one vehicle to another (a Move Action; it has to be within the leaper's MOVE). */
    leap: (actor, fromTokenId, toTokenId, options) => Chase.leap(actor, fromTokenId, toTokenId, options),
    /** GM: a vehicle's NOS tanks are full again. */
    refill: (tokenId, combat) => Chase.refill(tokenId, combat),
    /** A vehicle in the chase as it stands (driver, MOVE, quickhacks, how it positions). */
    info: (tokenId, combat) => Chase.info(tokenId, Chase.of(combat ?? game.combat))
  },
  /** Aboard a vehicle, and its NewDash (2070 ch.11). */
  rides: {
    /** Does a vehicle (its actor, token or item) have a NewDash? Every one does unless a flag or its entry's text says "No NewDash". */
    hasNewDash: (vehicle) => Rides.hasNewDash(vehicle),
    /** Is this ride a powered suit? setSuit(vehicle, true|false|null) is the GM's override (null: work it out again). */
    isSuit: (vehicle) => Rides.isSuit(vehicle),
    setSuit: (vehicle, value = true) => Rides.setSuit(vehicle, value),
    /** Can a character drive by Personal Link: a Neuroport (or a Neural Link) installed? */
    hasNeuroport: (actor) => Rides.hasNeuroport(actor),
    /** Is a character driving through their Personal Link? */
    linked: (actor) => Rides.linked(actor),
    /** The driver switches driving by Personal Link on or off (tokenId: the vehicle's token). */
    link: (actor, tokenId) => Rides.link(actor, tokenId),
    /** What a vehicle token's NewDash reads out: { sdp, sp, spMax, move, chase, weapons, built, nos, strips, intruders, driver, linked, suit }, or null without one. */
    dash: (token) => Rides.dash(token),
    /** The NewDash gauge on this screen: whose dash this user reads ({ token, vehicle, actor, gm } or null), and a redraw. */
    gauge: { target: () => Gauge.target(), render: () => Gauge.render() },
    /** The vehicles on the scene someone is aboard: [{ token, vehicle, seat, driving }]. */
    aboard: (actor) => Rides.aboard(actor),
    /** GM: bring the drivers' conditions (driving by Personal Link, no NewDash) in step with the seats. */
    sync: (options) => Rides.sync(options),
    /** Everyone aboard a vehicle (its actor), the first seat first: [{ actor, uuid, seat, seatId, driver }]. */
    occupants: (vehicle) => Occupants.people(vehicle?.actor ?? vehicle),
    /** This user's occupant target (someone aboard a vehicle with no token of their own): { vehicleTokenId, actorUuid, token, actor, seat, name }, or null. */
    occupantTarget: () => Occupants.target(),
    /** Target someone aboard a vehicle's token: their own token if they have one on the scene, else an occupant target (options.add: keep the user's other targets). */
    targetOccupant: (vehicleToken, actor, options) => Occupants.pick(vehicleToken, actor, options),
    /** Let go of this user's occupant target (and of the vehicle's token it had targeted). */
    clearOccupantTarget: () => Occupants.clear({ release: true }),
    /** The actor this user means: a token they target, else the occupant they picked, else whoever their Action HUD is for. { actor, token, name, key, occupant } or null. */
    meant: () => Occupants.meant({ fallback: () => Hud.target() }),
    /** GM: conceal a vehicle's occupants from those with no stake in it (true), show them (false), or go by the world's setting (null). */
    concealOccupants: (vehicle, value = true) => Occupants.setConcealed(vehicle, value),
    /** Redraw the portraits of who's aboard. */
    refreshOccupants: () => Occupants.render()
  },
  /** Quickhacking in the field (2070 ch.10): the steps the Action HUD runs, for macros. */
  hack: {
    /** Jack In to the token the user targets, or the occupant they picked on a vehicle's token (options.ghost: a Ghost Jack In; options.target: a token; options.occupant: with target a vehicle's token, an actor aboard it). */
    jackIn: (actor, options) => Hack.jackIn(actor, options),
    /** Breach a Passwall on a Neuroport the character is in (targetTokenId: which, when in several). */
    breach: (actor, targetTokenId, options) => Hack.breach(actor, targetTokenId, options),
    /** Run a slotted quickhack (its item id). */
    quickhack: (actor, itemId, targetTokenId, options) => Hack.quickhack(actor, itemId, targetTokenId, options),
    /** Jack Out of one Neuroport, or all of them. */
    jackOut: (actor, targetTokenId, options) => Hack.jackOut(actor, targetTokenId, options),
    /** The target tries to kick a Netrunner (by token id; else the first they know of) out. */
    eject: (target, runnerTokenId, options) => Hack.eject(target, runnerTokenId, options),
    /** { links, cooldowns, lockouts } as a character holds them. */
    state: (actor) => Hack.state(actor),
    /** GM: forget a character's Cooldowns and lockouts (a quickhack that failed for want of what it Needs has no Cooldown). */
    reset: (actor) => actor.update({ [`flags.${MODULE_ID}.hack.-=cooldowns`]: null, [`flags.${MODULE_ID}.hack.-=lockouts`]: null }),
    /** Play a beat by hand: jackIn | jackOut | eject | breach | upload | detect, with { runner, target (token ids), ...}. */
    fx: (beat, ctx) => HackFx.send(beat, ctx),
    /** Which JB2A files the quickhack looks use here. */
    report: () => HackFx.report()
  },
  /** The movement ruler: how far a token's character gets this Turn, and what it walked. */
  ruler: {
    reach: (token) => NeonRuler.reachFor(token),
    history: (token) => NeonRuler.historyFor(token)
  },
  /** Combat time: a Round is 3 seconds by default. */
  time: {
    get roundSeconds() {
      return CombatTime.roundSeconds;
    },
    elapsed: (combat = game.combat) => CombatTime.elapsed(combat),
    toRounds: (seconds) => CombatTime.toRounds(seconds),
    toSeconds: (rounds) => CombatTime.toSeconds(rounds),
    clock: () => CombatTime.clock()
  },
  /** Stealth segments: a combat run Turn by Turn before anyone's spotted, and full combat. */
  encounter: {
    /** "stealth" or "combat". */
    mode: (combat = game.combat) => EncounterMode.get(combat),
    isStealth: (combat = game.combat) => EncounterMode.isStealth(combat),
    /** GM: switch mid-encounter (Initiative order kept); before it begins, the mode it begins in. */
    setMode: (mode, combat = game.combat) => EncounterMode.set(combat, mode),
    toggle: (combat = game.combat) => EncounterMode.toggle(combat),
    /** GM: begin the combat as a stealth segment or a fight. */
    begin: (mode, combat = game.combat) => EncounterMode.begin(combat, mode)
  },
  /** Weather and visibility. */
  environment: {
    weather: () => Sources.weather(),
    get state() {
      return Environment.state;
    },
    refresh: () => Environment.refresh(),
    /** GM: put the right Night City weather on the scenes in use now. */
    syncWeather: () => WeatherFx.syncAll(),
    /** The Night City weather preset (ncmAcidRain...) for weather keys, default: the weather now. */
    weatherPreset: (keys = Sources.weather().keys) => presetFor(keys),
    lightAt: (token) => Sources.lightAt(token?.document ?? token),
    gear: (actor) => Sources.gear(actor),
    open: async () => (await import("./environment/environment-app.js")).EnvironmentApp.open()
  },
  ui: {
    renderCarousel: () => Carousel.render()
  },
  /** Neon Chat: formatting, commands, the adventure log and the stage. */
  chat: {
    /** Discord-style formatting, as HTML. */
    format: (text) => format(text),
    /** Register a chat command (Chat Commander's shape; with Chat Commander running, it goes there). */
    register: (data, override) => Commands.register(data, override),
    unregister: (name) => Commands.unregister(name),
    commands: () => [...Commands.list.values()],
    log: (text, options) => AdventureLog.event(text, options),
    quote: (source, text, options) => AdventureLog.quote(source, text, options),
    narrate: (text) => Chat.narrate(text),
    stage: {
      get cast() {
        return Stage.cast;
      },
      add: (actors) => Stage.add(actors),
      remove: (actorId) => Stage.remove(actorId),
      mood: (mood, actorId) => Stage.mood(mood, actorId),
      speakAs: (actorId) => Stage.speakAs(actorId),
      clear: () => Stage.clear(),
      /** GM: stage mode (the table dims, other interface steps out) on, off or toggled. */
      focus: (value) => Stage.setFocus(value),
      director: () => Stage.openDirector(),
      editMoods: (actor) => Stage.editMoods(actor)
    }
  },
  /** The Action HUD: the controlled token's actions, laid out by each player. */
  hud: {
    render: () => Hud.render(),
    /** The layout a character gets for this user (theirs, else the user's, else the template). */
    layoutFor: (actor) => Hud.layoutFor(actor),
    saveLayout: (layout, actor) => Hud.saveLayout(layout, actor),
    clearLayout: (actor) => Hud.clearLayout(actor),
    customize: async (actor) => (await import("./hud/hud-editor.js")).HudEditor.open(actor),
    resetPosition: () => Hud.resetPosition()
  },
  /** Biomon Link: linked characters' vitals. */
  biomon: {
    open: () => Comms.openBiomon(),
    links: () => Links.all(),
    linkOf: (actor) => Links.of(actor),
    vitals: (actor) => Links.vitals(actor),
    create: (name, actor) => Links.create(name, actor),
    join: (linkId, actor) => Links.join(linkId, actor),
    leave: (actor) => Links.leave(actor)
  },
  /** Holocalls, through Night City Messenger's phone. */
  holocall: {
    get available() {
      return Phone.on;
    },
    /** Call a character: as { as: actor } (one you own), else your selected token or character. */
    call: (actor, options) => Phone.call(actor, options),
    /** Open a character's phone (NCM's Agent, at its Calls tab). */
    open: (actor) => Phone.open(actor),
    numberOf: (actor) => Phone.numberOf(actor),
    /** Why a character can't call out (Comms Jam, dead ground on the map), or "". */
    blocked: (actor) => Phone.blocked(actor),
    /** Play the "No signal" screen (players see it on entering a dead zone). */
    noSignal: () => NoSignal.play()
  },
  /** The chase map: an endless stretch of highway, run past the tokens by Tile Scroll. */
  chaseMap: {
    /** GM: create the scene. options: { name, speed }. */
    create: (options) => ChaseMap.create(options),
    /** GM: how fast the road runs on a chase scene: a number, or "stopped", "cruising", "chase", "flatOut". */
    speed: (speed, scene) => ChaseMap.speed(speed, scene),
    /** GM: ask for the speed in a dialog. */
    pickSpeed: (scene) => ChaseMap.pickSpeed(scene),
    speeds: SPEEDS
  },
  /** The City & NCART hub: Night City 2070. */
  hub: {
    open: (options) => Hub.open(options),
    close: () => Hub.app?.close(),
    get state() {
      return Hub.state;
    },
    setCrew: (point, label) => Hub.setCrew(point, label),
    setPin: (actor, point) => Hub.setPin(actor, point),
    places: () => Hub.places(),
    visiblePlaces: (user) => Hub.visiblePlaces(user),
    reveal: (keys, options) => Hub.setSeen(keys, true, options),
    hide: (keys) => Hub.setSeen(keys, false),
    addPlace: (data, options) => Hub.addPlace(data, options),
    updatePlace: (key, data) => Hub.updatePlace(key, data),
    resetPlace: (key) => Hub.resetPlace(key),
    removePlace: (key) => Hub.removePlace(key),
    /** A place's doorway ({ scene, tile, tag, open }), and walking through it as a character you own. */
    doorOf: (key) => Hub.doorOf(key),
    setDoor: (key, door) => Hub.setNote(key, door),
    go: (key, actorId) => Hub.go(key, actorId),
    travel: (from, to, mode, options) => Hub.travel(from, to, mode, options),
    noSignal: (actor) => Hub.noSignal(actor),
    whereIs: (actor) => Hub.whereIs(actor)
  },
  /** Blood on the map: spatters, pools and trails. */
  blood: {
    open: () => Blood.open(),
    /** GM: add marks, [{ x, y, t }] with t one of faint, trail, drag, splat, pool. */
    add: (marks) => Blood.add(marks),
    /** GM: paint a tier with the mouse until right-click or Escape. */
    paint: (tier) => Blood.paint(tier),
    /** GM: wipe the scene's blood (or, with { near: [points] }, within three squares of each). */
    clear: (options) => Blood.clear(options)
  },
  /** Levels: Regions as floors, with heights, so distance counts the height between people. */
  levels: {
    open: () => Levels.open(),
    /** The scene's floors: [{ region, stack, height }]. */
    list: () => Levels.floors(),
    /** GM: make a Region a floor of a building (stack) at a height (m/yds). */
    add: (floor) => Levels.add(floor),
    remove: (region) => Levels.remove(region),
    /** GM: mark a Region as an opening between floors (a stairwell, an atrium), or take the mark off. */
    opening: (region, on = true) => Levels.opening(region, on),
    openings: () => Levels.openingIds(),
    /** The real distance between two tokens, or null where the map's own is right. */
    distance: (a, b) => Levels.distance(a, b)
  },
  /** Stairs and ladders: two linked Tiles; a token stepping onto one is put on the other. */
  stairs: {
    /** GM: link two tiles; kind is "stairs", "ladder" or "door". */
    link: (a, b, kind, options) => Stairs.link(a, b, kind, options),
    /** Take the way a token stands on. */
    take: (token) => Stairs.take(token),
    unlink: (tile) => Stairs.unlink(tile),
    list: () => Stairs.tiles(),
    /** Why the stairs would or wouldn't take a token (the selected one when none is given). */
    why: (token) => Stairs.why(token)
  },
  /** Security systems: cameras, turrets and the floor, wall and room defenses on Tiles. */
  security: {
    /** GM: put a device on the map ("camera", "turret", "tipFloor"...), at { x, y } or the middle of the view. */
    place: (kind, options) => Security.place(kind, options),
    /** GM: the Security window, for the selected Tile or a new device. */
    open: () => Security.open(),
    devices: (scene) => Security.devices(scene),
    /** Look through a camera this player has a pass to or runs (the first one, with no id). */
    view: (id) => Security.view(id),
    stopView: () => Security.stopView(),
    /** The cameras a character can look through, on every scene: [{ scene, sceneName, tile, name }]. */
    feeds: (actor) => Security.feeds(actor),
    /** Look through a camera on any scene: this client goes there, and comes back on leaving the feed. */
    watch: (sceneId, tileId) => Security.watch(sceneId, tileId),
    /**
     * The devices a Control Node floor ("a5") of a NET Architecture runs: [{ scene, sceneName, tile, name, kind, kindLabel, img, working, held, camera }].
     * Then the tokens it runs, in the same shape (kind "unit", tile and token the token's id, held: this runner pilots it).
     */
    devicesOn: (archUuid, floor, actor = null) => Security.devicesOn(archUuid, floor, actor),
    /** Work a device a character has a pass to or runs, from anywhere: "toggle" switches it, "turn" reprograms it (its node's holder only). */
    operate: (actor, sceneId, tileId, what = "toggle") => Security.operate(actor, sceneId, tileId, what),
    /** GM: tie a token to a Control Node ({ arch, archFloor, node }) or untie it (null); takeBack: its pilot lets go. */
    tieToken: (token, to, options = {}) => Pilot.setLink(token, to, options),
    /** Who pilots a token from its Control Node: { actor, users, route } or null. */
    pilotOf: (token) => Pilot.of(token)
  },
  /** Climbing: ladders with a height and walls marked climbable. */
  climb: {
    /** Climb a stretch: { dir: "up"|"down", line: by a grapple line }. */
    go: (token, options) => Climb.go(token, options),
    state: (token) => Climb.state(token),
    /** A chase on a ladder: kind "throw" (with the target token's id) or "leap". */
    contest: (token, kind, target) => Climb.contest(token, kind, target),
    /** GM: make walls climbable ({ height, over }), or plain again with height 0. */
    setWalls: (walls, options) => Climb.setWalls(walls, options)
  },
  /** Holds: a Grapple the map knows about. Tokens or token documents. */
  hold: {
    grab: (holder, target) => Hold.grab(holder, target),
    shield: (holder, on) => Hold.shield(holder, on),
    release: (token) => Hold.release(token),
    held: (holder) => Hold.held(holder),
    heldBy: (token) => Hold.heldBy(token)
  },
  /** Linked areas: places far apart, drawn on one scene. */
  far: {
    open: () => Far.open(),
    /** The scene's links: [{ id, a, b, distance, both }] (a, b: Region ids). */
    list: () => Far.links(),
    /** GM: link two Regions with the distance between them (m/yds). */
    add: (link) => Far.add(link),
    remove: (id) => Far.remove(id),
    /** The linked distance between two tokens, or null. */
    distance: (a, b) => Far.distance(a, b)
  },
  /** A character's Active Effects: what state each is in, and clearing the ones whose cause is gone. */
  effects: {
    /** Every effect on an actor (its own and its items'): [{ id, name, source, state: "ok"|"orphan"|"expired"|"item", reason, disabled }]. */
    report: (actor) => EffectsCheck.report(actor),
    /** GM: remove the ones that no longer apply (left behind, or run out). Returns their names. */
    purge: (actor, options) => EffectsCheck.purge(actor, options),
    /** GM: delete one of the actor's own effects by id. */
    remove: (actor, effectId) => EffectsCheck.remove(actor, effectId),
    /** GM: open the Check effects window for an actor. */
    open: (actor) => EffectsCheck.open(actor)
  },
  /** Sight range: the naked-eye range and the haze past it. */
  sight: {
    /** Why the haze is or isn't showing for the token you have selected: { on, haze, viewer, range, lightPerception, set, drawn, ... }. */
    status: () => Sight.status(),
    /** GM: set every character token on this scene to the naked-eye range now (it happens by itself as a scene opens). */
    sweep: (scene) => Sight.sweep(scene),
    /** Draw the haze again on this client. */
    redraw: () => Sight.drawHaze()
  },
  /** Cloaks against enhanced sight: the GM's secret DV17 Perception. */
  cloak: {
    /** GM: every watcher with a line to this cloaked token (or everyone, with none given) tries again now, in secret. */
    check: (token) => Cloak.ask(token ?? null),
    seen: (cloakedToken, watcherToken) => Cloak.seen(cloakedToken, watcherToken)
  },
  /** Humanity Loss the GM calls for: what happened, how much, who rolls. */
  humanity: {
    open: () => Humanity.open(),
    /** GM: a card for each character with the button their player rolls from. */
    call: (actors, formula, text) => Humanity.call(actors, formula, text),
    /** Roll and take Humanity Loss for a character now. */
    take: (actor, formula, options) => Humanity.take(actor, formula, options)
  },
  /** Raising the Stakes: the Plot Die (2070 Core Rules). */
  stakes: {
    open: (actor) => Stakes.open(actor),
    /** GM: Raise the Stakes on a character's Check (posts the card their player rolls from). */
    raise: (actor, options) => Stakes.raise(actor, options),
    /** Roll the Plot Die for a character now and post the result. */
    roll: (actor, options) => Stakes.roll(actor, options),
    ask: (actor, reason) => Stakes.ask(actor, reason),
    luck: (actor) => Stakes.luck(actor),
    options: (actor) => Stakes.options(actor),
    newSession: () => Stakes.newSession()
  },
  /** Combat Awareness: a Solo's points. */
  awareness: {
    open: (actor) => Awareness.open(actor),
    isSolo: (actor) => Awareness.isSolo(actor),
    rank: (actor) => Awareness.rank(actor),
    current: (actor) => Awareness.current(actor),
    /** Assign points ({ precisionAttack: 3, ... }); in a started combat it's the Solo's Action on their Turn. */
    assign: (actor, alloc) => Awareness.assign(actor, alloc),
    mode: (actor) => Awareness.mode(actor)
  },
  /** Gear that works so many times a fight or a day, or cools down: what's left, and making it ready again. */
  uses: {
    /** { left, max, ready, until } for a thing on a character; rule: { per: "fight" | "day" | "cooldown", max, cooldown }. */
    plan: (actor, key, rule) => Uses.plan(actor, key, rule),
    /** What's kept on a character: { <key>: { n, at, combat } }. */
    state: (actor) => actor?.flags?.[MODULE_ID]?.uses ?? {},
    /** GM: one thing (by key: "titaniumBones", "crumpleShell", "scarCoalescer", "secondHeart", "detox", "rocket", "knife", "shockTip", "synaptic", "kairos", "scarab", "trauma"), or everything, is ready again. */
    reset: (actor, key = null) => Uses.reset(actor, key),
    /** GM: a Second Heart that's been used is mended. */
    repairHeart: (actor) => Gear.repairHeart(actor),
    /** GM: fresh Reactive Armor Panels on a character's armor. */
    restorePanels: (actor) => Defence.restorePanels(actor),
    /** Set the choice on an upgrade that covers several ("padded", "multilayered", "insulated"; "racing", "offroad"), or the piece an Axolotl or Newton Module is set on. */
    setVariant: (item, variant) => item?.update({ [`flags.${MODULE_ID}.variant`]: variant }),
    setTarget: (item, name) => item?.update({ [`flags.${MODULE_ID}.target`]: name })
  },
  cpr: CPR,
  hooks: HOOKS
};

Hooks.once("init", () => {
  Settings.register(SettingsMenu);
  game.settings.registerMenu(MODULE_ID, "hitSounds", {
    name: `${LANG}.Settings.Menu.hitSounds.name`, label: `${LANG}.Settings.Menu.hitSounds.label`, hint: `${LANG}.Settings.Menu.hitSounds.hint`,
    icon: "fa-solid fa-volume-high", type: HitSounds, restricted: true
  });
  Compat.loadTemplates([
    `${TEMPLATE_PATH}/carousel.hbs`,
    `${TEMPLATE_PATH}/dash-gauge.hbs`,
    `${TEMPLATE_PATH}/action-hud.hbs`,
    `${TEMPLATE_PATH}/action-hud-editor.hbs`,
    `${TEMPLATE_PATH}/stage-director.hbs`,
    `${TEMPLATE_PATH}/biomon.hbs`,
    `${TEMPLATE_PATH}/chat-card.hbs`,
    `${TEMPLATE_PATH}/lab.hbs`,
    `${TEMPLATE_PATH}/lab-edit.hbs`,
    `${TEMPLATE_PATH}/triggers.hbs`,
    `${TEMPLATE_PATH}/environment.hbs`,
    `${TEMPLATE_PATH}/settings-menu.hbs`,
    `${TEMPLATE_PATH}/stakes.hbs`,
    `${TEMPLATE_PATH}/awareness.hbs`,
    `${TEMPLATE_PATH}/light-editor.hbs`,
    `${TEMPLATE_PATH}/hub.hbs`,
    `${TEMPLATE_PATH}/hub-panel.hbs`,
    `${TEMPLATE_PATH}/hub-route.hbs`,
    `${TEMPLATE_PATH}/hub-dossier.hbs`
  ]);

  // Conditions: the same handling whether placed through the API, the token HUD or a macro.
  Hooks.on("preCreateActiveEffect", (effect, data, options, userId) => Conditions.onPreCreate(effect, data, options, userId)); // may cancel: someone immune
  Hooks.on("createActiveEffect", (effect, options, userId) => Conditions.onCreate(effect, options, userId));
  Hooks.on("deleteActiveEffect", (effect, options, userId) => Conditions.onDelete(effect, options, userId));
  Hooks.on("preUpdateActiveEffect", (effect, changes, options, userId) => { Conditions.onPreUpdate(effect, changes, options, userId); });
  Hooks.on("createItem", (item, options, userId) => Conditions.onCreateItem(item, options, userId));
  Hooks.on("deleteItem", (item, options, userId) => Conditions.onDeleteItem(item, options, userId));
  Hooks.on(`${MODULE_ID}.conditionsChanged`, () => Registry.refresh());

  // Triggers and Wound States follow the actor's data (active GM). A hit (HP going down) wakes
  // the unconscious: the HP before the change rides along in the update's options.
  Hooks.on("preUpdateActor", (actor, changes, options) => {
    const hp = foundry.utils.getProperty(changes, "system.derivedStats.hp.value");
    if (hp !== undefined) options[`${MODULE_ID}HpBefore`] = Number(actor.system?.derivedStats?.hp?.value);
  });
  Hooks.on("updateActor", (actor, changes, options) => {
    const before = options?.[`${MODULE_ID}HpBefore`];
    const after = Number(actor.system?.derivedStats?.hp?.value);
    if (Compat.isActiveGM && Number.isFinite(before) && after < before) {
      Conditions.onDamaged(actor).catch((err) => console.error(`${MODULE_ID} | waking ${actor.name}`, err));
    }
  });
  const pending = new Map();
  Hooks.on("updateActor", (actor, changes) => {
    if (!Compat.isActiveGM || !Triggers.watched(changes)) return;
    clearTimeout(pending.get(actor.uuid));
    pending.set(actor.uuid, setTimeout(() => {
      pending.delete(actor.uuid);
      Triggers.evaluate(actor).catch((err) => console.error(`${MODULE_ID} | triggers for ${actor.name}`, err));
    }, 100));
  });

  // Timed conditions end as world time passes (combat Rounds, SmallTime, Neon Hub skips).
  const expire = debounce(() => Conditions.expire().catch((err) => console.error(`${MODULE_ID} | expiring conditions`, err)), 200);
  Hooks.on("updateWorldTime", () => expire());

  // Combat bookkeeping.
  Hooks.on("updateCombat", (combat, changed) => {
    if ("round" in changed && combat.started) CombatTime.stampStart(combat);
  });
  Hooks.on("deleteCombat", (combat) => CombatTime.summary(combat));

  Hooks.on(Compat.chatRenderHook, (message, html) => Cards.activate(message, html));

  CombatTime.init();
  Turns.init();
  Environment.init();
  WeatherFx.registerPresets();
  WeatherFx.init();
  Carousel.init();
  Hud.init();
  Chat.init();
  Comms.init();
  SheetNotes.init();
  SceneSignal.init();
  Mail.init();
  Gigs.init();
  NoSignal.init();
  Hooks.on(`${MODULE_ID}.spamChanged`, () => NcmSpam.apply());
  Stakes.init();
  Awareness.init();
  Humanity.init();
  Hub.init();
  Roller.init();
  EncounterMode.init();
  TrackerHooks.init();
  NeonFX.init();
  Lights.init();
  SceneLights.init();
  Arsenal.init();
  Hack.init();
  Alert.init();
  Chase.init();
  Rides.init();
  Gauge.init();
  Occupants.init();
  Cover.init();
  NeonRuler.init();
  Scope.init();
  Senses.init();
  Cloak.init();
  Sight.init();
  EffectsCheck.init();
  Far.init();
  Levels.init();
  FloorView.init();
  Stairs.init();
  Climb.init();
  Security.init();
  Hold.init();
  Blood.init();
  // After the cloaks: they have the last word on who's drawn, and this asks.
  Hover.init();
  Roller.isArea = (r) => Arsenal.isArea(r);

  game.modules.get(MODULE_ID).api = api;
});

Hooks.once("setup", () => {
  // The Neon look for Foundry and the system's sheets: one class on the page, so switching the setting off undoes all of it.
  try {
    document.documentElement.classList.toggle("ncm-neon-theme", !!Settings.get("neonTheme"));
  } catch (err) {
    console.warn(`${MODULE_ID} | neon theme`, err);
  }
  // Other modules add their conditions now (or call api.conditions.register during init).
  Hooks.callAll(HOOKS.registerConditions, api.conditions);
  Registry.refresh();
  CLT.install();
  game.neonConditions = api.conditions;
  Socket.init();
  Conditions.registerSocket();
  Cards.registerSocket();
  Links.registerSocket();
  Stakes.registerSocket();
  Hub.registerSocket();
  Chat.registerSocket();
  Arsenal.setup(api.arsenal);
});

Hooks.once("ready", async () => {
  CombatTime.apply();
  Carousel.render();
  Hud.render();
  Gauge.soon();
  Occupants.soon();
  Chat.ready();
  if (Compat.isActiveGM) {
    try {
      // Wound States for everyone who might be on screen.
      const players = game.actors.filter((a) => a.type === "character" && a.hasPlayerOwner);
      const actors = new Set([...players, ...(game.combat?.combatants ?? []).map((c) => c.actor).filter(Boolean)]);
      for (const actor of actors) {
        await Conditions.queued(actor, async () => {
          await Triggers.syncWound(actor);
          await Triggers.syncPsychosis(actor);
        });
      }
      await Conditions.tidy();
      for (const combat of game.combats ?? []) await CombatTime.stampStart(combat);
      await Conditions.expire();
      await Hub.migratePins();
      if (CLT.pending && !CLT.active) ui.notifications.info(L(`${LANG}.Notify.CltFound`), { permanent: true });
    } catch (err) {
      console.error(`${MODULE_ID} | ready`, err);
    }
  }
  Comms.ready();
  Sight.ready();
  EffectsCheck.ready().catch((err) => console.error(`${MODULE_ID} | effects check`, err));
  // Night City Messenger in the 2070s: its spam, and the map's dead ground as its dead zones.
  NcmSpam.apply().catch((err) => console.error(`${MODULE_ID} | spam`, err));
  Mail.ready().catch((err) => console.error(`${MODULE_ID} | mail`, err));
  SceneSignal.sync().catch((err) => console.error(`${MODULE_ID} | dead zones`, err));
  await Roller.ready().catch((err) => console.error(`${MODULE_ID} | roller`, err));
  Alert.ready();
  Chase.ready();
  Rides.sync({ prune: false }).catch((err) => console.error(`${MODULE_ID} | NewDash`, err));
  await NeonFX.ready().catch((err) => console.error(`${MODULE_ID} | Neon FX`, err));
  await Arsenal.ready().catch((err) => console.error(`${MODULE_ID} | Neon Arsenal`, err));
  // After Diwako's settings (Arsenal.ready): what came from there counts as chosen.
  await Hover.ready().catch((err) => console.error(`${MODULE_ID} | hover info`, err));
  WeatherFx.syncAll().catch((err) => console.error(`${MODULE_ID} | scene weather`, err));
  WeatherFx.ambience();
  Hooks.callAll(HOOKS.ready, api);
});

export { api, FLAGS };
