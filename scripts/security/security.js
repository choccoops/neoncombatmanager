import { MODULE_ID, LANG, HOOKS, NEON_HOME_ID } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { Rights } from "../rights.js";
import { CPR } from "../cpr.js";
import { Conditions } from "../conditions/engine.js";
import { Cards } from "../combat/cards.js";
import { Core } from "../neonfx/core.js";
import { Dv } from "../arsenal/dv.js";
import { Hack } from "../hack/hack.js";
import * as HackRules from "../hack/rules.js";
import { Ladder } from "../roller/ladder.js";
import { Stairs } from "../senses/stairs.js";
import { Climb } from "../senses/climb.js";
import { Mail } from "../comms/mail.js";
import { NCM_ID } from "../comms/phone.js";
import { L, esc, debounce } from "../util.js";
import { Pilot } from "./pilot.js";
import { hasEyes, SECURITY_FLAG, KINDS, KIND_IDS, WEAPONS, COMBAT_NUMBER, cleanDevice, working, friendly, hasAccess, inCone, conePoints, centreOf, notices, beats, effectOf, weaponOf, label, bearing, swing, signed, runBy, heldFloors, nodeFloors, floorKey, persistentHolds, trimDive } from "./security-data.js";

const ART = `modules/${MODULE_ID}/assets/security`;
const SOURCE_ID = `${MODULE_ID}.camera`;
const SLOW_FLAG = "securitySlow";
/** The combatant the site's turrets and blades take their Turn as. */
const SEAT_FLAG = "securitySeat";
/** On a device's token: its Tile's id. On the actor every such token is made from: true. */
const DEVICE_FLAG = "securityDevice";
/** On an item: the pass tag it carries. */
export const PASS_FLAG = "securityPass";
/** How near a character has to be to work on a device by hand, and to reach its node with a deck, in m/yds. */
const REACH = 3;
const NET_REACH = 20;
const SEARCH_REACH = 12;
const COLORS = { camera: 0x05d9e8, turret: 0xff4d4d, melee: 0xff4d4d, seen: 0xf3e600, mine: 0x39ff88, off: 0x6c6f85 };

/**
 * Security systems on the map (corebook pg. 213-215; 2070 Compendium, Security Systems): cameras,
 * turrets and the floor, wall and room defenses, each a Tile the GM places.
 *
 * - **Cameras, turrets and automated blades** watch a field of view from their Tile, turned with
 *   the Tile and stopped by walls. It's drawn for the GM, and for players once they can see the
 *   device. A camera that sees someone without a pass reports it; a turret or a blade attacks
 *   with its Combat Number. In an encounter the turrets and blades that have someone in view
 *   share one Turn at the top of the Initiative order, and each attacks once in it. One with
 *   nobody to attack then holds its Action for the first to come into its view that Round.
 * - **The rest** go off when someone without a pass steps on (or near) their Tile. A Check the
 *   book gives them is a button on a chat card for their player; what follows is applied to the
 *   character.
 * - **Hidden** devices are hidden Tiles: a Perception search finds the ones a character beats, and
 *   one that goes off or attacks shows itself. A camera that only sees someone stays hidden.
 * - **By hand**, next to one: Electronics/Security Tech against its DV puts it out of action.
 *   **With a deck**, within reach of its Control Node: Interface against the node's DV takes it.
 *   Whoever holds a pass or the node can switch it and, for a camera, look through it.
 *
 * - **A device with HP has a token** standing on its Tile: something to target and attack like
 *   anyone else. The token's HP is the device's; at 0 it stops working.
 *
 * The GM's client does everything that changes a Tile or a character.
 */
export const Security = {
  layer: null,
  /** "<tile id>:<token id>" for everyone a device has in view or on it now (GM's client). */
  inside: new Set(),
  /** "<tile id>" -> the Round (or, outside an encounter, the moment) a turret or blade last attacked. */
  fired: new Map(),
  polys: new Map(),
  feed: null,

  get on() {
    return Settings.get("security") !== false;
  },

  init() {
    const soon = debounce(() => this.draw(), 120, { max: 1000 });
    Hooks.on("getSceneControlButtons", (controls) => Compat.addSceneTools(controls, [
      { name: "ncm-security", title: `${LANG}.Security.Tool`, icon: "fa-solid fa-video", order: 125, visible: !!game.user?.isGM, onClick: () => this.open() }
    ], "tiles"));
    for (const [action, fn] of Object.entries({ secStep: "_step", secSearch: "_search", secCounter: "_counter", secControl: "_control", secToggle: "_toggle", secTurn: "_turn", secPass: "_pass", secClaim: "_claim", secFeed: "_feed" })) Socket.on(action, (data, userId) => this[fn](data, userId));
    Socket.on("event:secFx", (data) => this.fxLocal(data));
    Mail.register("pass", (entry, message, context) => this.passButtons(entry, message, context));
    for (const h of ["canvasReady", "createTile", "updateTile", "deleteTile", "updateToken", "deleteToken", "controlToken", "sightRefresh", `${MODULE_ID}.fxChanged`]) Hooks.on(h, () => { soon(); });
    for (const h of ["createWall", "updateWall", "deleteWall", "canvasReady"]) Hooks.on(h, () => { this.polys.clear(); });
    // Brought to a camera's scene to look through it: open the feed once the scene has settled.
    Hooks.on("canvasReady", () => {
      if (this.pending) setTimeout(() => this.arrived(), 250);
    });
    Hooks.once("canvasReady", () => { this.queue(() => this.syncDives()); });
    Hooks.on("canvasTearDown", () => {
      this.clear();
      // The scene is going anyway (the GM moved them, or they left): no trip back for a feed watched from afar.
      this.home = null;
      this.stopView();
      this.inside.clear();
    });
    Hooks.on("updateToken", (doc, changed) => {
      if (!Compat.isActiveGM || !("x" in (changed ?? {}) || "y" in (changed ?? {}))) return;
      Stairs.walked(doc).then(() => this.sweep(doc, { moved: true })).catch((err) => console.error(`${MODULE_ID} | security`, err));
    });
    // The GM turns a turret that's following someone: that's where it rests now, and it looks again.
    Hooks.on("updateTile", (doc, changed, options) => {
      if (!Compat.isActiveGM || !("rotation" in (changed ?? {})) || options?.[MODULE_ID]?.track) return;
      const d = cleanDevice(doc.flags?.[MODULE_ID]?.[SECURITY_FLAG]);
      if (d && (d.home !== null || d.lock)) doc.setFlag(MODULE_ID, SECURITY_FLAG, { ...d, home: null, lock: "" }).catch(() => null);
    });
    // A device's token is kept in step with its Tile; damage to the token is damage to the device.
    for (const h of ["canvasReady", `${MODULE_ID}.securityTokens`]) Hooks.on(h, () => {
      if (Compat.isActiveGM && canvas?.scene) this.queue(() => this.embodyAll());
    });
    for (const h of ["createTile", "updateTile"]) Hooks.on(h, (doc, changed, options) => {
      if (Compat.isActiveGM && !options?.[MODULE_ID]?.body) this.queue(() => this.embodyTile(doc));
    });
    Hooks.on("deleteTile", (doc) => {
      if (Compat.isActiveGM) this.queue(() => this.disembody(doc.parent, doc.id));
    });
    // A Deep Dive (Neon At Home) moved: a Control Node taken, or the runner Jacked Out.
    Hooks.on("updateActor", (actor, changed) => {
      const f = changed?.flags?.[NEON_HOME_ID];
      if (Compat.isActiveGM && f && ("dive" in f || "-=dive" in f)) this.queue(() => this.dived(actor));
    });
    // Neon At Home's record of Control Nodes held after a dive changed (kept by a Virus, taken over, taken back).
    Hooks.on(`${NEON_HOME_ID}.heldChanged`, () => {
      if (Compat.isActiveGM) this.queue(() => this.syncDives());
    });
    Hooks.on("updateActor", (actor, changed, options) => {
      if (!Compat.isActiveGM || options?.[MODULE_ID]?.body || changed?.system?.derivedStats?.hp?.value === undefined) return;
      const tok = actor.token;
      if (tok?.flags?.[MODULE_ID]?.[DEVICE_FLAG]) this.queue(() => this.struck(tok));
    });
    Hooks.on("deleteToken", (doc) => {
      if (Compat.isActiveGM) this.gone(doc).catch(() => null);
    });
    // Every Turn someone starts on a live floor, it goes again. The site's own Turn: its turrets and blades attack.
    Hooks.on(HOOKS.turnStart, (combat, combatant) => {
      if (Compat.isActiveGM && this.isSeat(combatant)) this.volley(combat).catch((err) => console.error(`${MODULE_ID} | security`, err));
      else if (Compat.isActiveGM && combatant?.token) this.sweep(combatant.token, { turn: true }).catch((err) => console.error(`${MODULE_ID} | security`, err));
    });
    // Someone rolls higher than the site: it still goes first.
    for (const h of ["createCombatant", "updateCombatant"]) Hooks.on(h, (cb) => {
      if (Compat.isActiveGM && !this.isSeat(cb) && cb?.parent?.started) this.top(cb.parent).catch(() => null);
    });
    // A sealed room's gas acts at the top of the Round.
    Hooks.on("updateCombat", (combat, changed) => {
      if (Compat.isActiveGM && "round" in (changed ?? {})) this.round(combat).catch((err) => console.error(`${MODULE_ID} | security`, err));
    });
    // Tokens tied to a Control Node: piloted by whoever holds it.
    Pilot.init();
  },

  /* ---------------------------------------- */
  /*  The devices                             */
  /* ---------------------------------------- */

  grid: (scene = canvas?.scene) => ({ size: Number(scene?.grid?.size ?? canvas?.dimensions?.size) || 100, distance: Number(scene?.grid?.distance ?? canvas?.dimensions?.distance) || 2 }),
  unit: (scene = canvas?.scene) => scene?.grid?.units || "m",

  /** Every device on a scene: [{ id, doc, tile: { x, y, width, height, rotation, hidden }, d, name }]. */
  devices(scene = canvas?.scene) {
    const out = [];
    const count = {};
    for (const doc of scene?.tiles ?? []) {
      const d = cleanDevice(doc.flags?.[MODULE_ID]?.[SECURITY_FLAG]);
      if (!d) continue;
      count[d.kind] = (count[d.kind] ?? 0) + 1;
      out.push({ id: doc.id, doc, tile: { x: doc.x, y: doc.y, width: doc.width, height: doc.height, rotation: doc.rotation ?? 0, hidden: !!doc.hidden }, d, name: label(d, count[d.kind] - 1) || L(`${LANG}.Security.Kind.${d.kind}`) });
    }
    return out;
  },

  device(scene, id) {
    return this.devices(scene).find((x) => x.id === id) ?? null;
  },

  async save(doc, d) {
    await doc.setFlag(MODULE_ID, SECURITY_FLAG, d);
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
  },

  /** The middle of a token, in px. */
  mid: (doc) => Stairs.centre(doc),

  /**
   * A field of view that walls stop: Foundry's own sight polygon from the device, kept until a
   * wall or the device changes. Without one (no canvas), the plain cone.
   */
  poly(dev) {
    const g = this.grid(dev.doc?.parent);
    const origin = centreOf(dev.tile);
    const radius = (dev.d.range / g.distance) * g.size;
    const key = `${dev.id}:${origin.x}:${origin.y}:${dev.tile.rotation}:${dev.d.angle}:${radius}`;
    if (this.polys.has(key)) return this.polys.get(key);
    if (this.polys.size > 300) this.polys.clear();
    let poly = null;
    try {
      const backend = CONFIG?.Canvas?.polygonBackends?.sight;
      if (backend && canvas?.ready && dev.doc?.parent === canvas.scene) poly = backend.create(origin, { type: "sight", radius, angle: dev.d.angle, rotation: dev.tile.rotation, density: 24 });
    } catch (err) {
      console.warn(`${MODULE_ID} | security: no field of view`, err);
    }
    this.polys.set(key, poly);
    return poly;
  },

  /** Does a device have a point in view? */
  sees(dev, p) {
    const g = this.grid(dev.doc?.parent);
    const origin = centreOf(dev.tile);
    const radius = (dev.d.range / g.distance) * g.size;
    if (!inCone(origin, dev.tile.rotation, dev.d.angle, radius, p)) return false;
    const poly = this.poly(dev);
    return poly ? !!poly.contains(p.x, p.y) : true;
  },

  /** Does a device notice whoever stands where this token does? */
  noticed(dev, doc) {
    return notices(dev.tile, dev.d, this.mid(doc), this.grid(doc.parent), () => this.sees(dev, this.mid(doc)));
  },

  /** Is this someone a device goes for: a living character with no pass and no hold on its node? */
  fair(d, doc) {
    if (!doc?.actor || doc.actor.flags?.[MODULE_ID]?.cover || this.isDevice(doc) || !(CPR.hp(doc.actor).value > 0)) return false;
    // Reprogrammed: whoever runs it and the players' characters are let be; everyone else, pass or no pass, is fair.
    if (d.turned) return !d.controllers.includes(doc.actor.id) && !doc.actor.hasPlayerOwner;
    return !this.cleared(d, doc.actor);
  },

  /** Would a device have this token in view if it pointed along a rotation? */
  noticedAt(dev, doc, rotation) {
    return this.noticed({ ...dev, tile: { ...dev.tile, rotation } }, doc);
  },

  /**
   * GM's client: a device on a swivel mount turns. It picks up the nearest stranger in its view
   * and follows them as far as its traverse lets it, for as long as it can still see them; with
   * nobody left to follow it swings back to where it rests. The device given is brought up to date.
   * @returns {Promise<boolean>} whether it turned or changed who it follows
   */
  async track(dev) {
    const d = dev.d;
    if (!d.traverse || KINDS[d.kind].watch !== "cone") return false;
    const scene = dev.doc?.parent;
    const home = d.home ?? dev.tile.rotation;
    const origin = centreOf(dev.tile);
    const aim = (doc) => swing(home, bearing(origin, this.mid(doc)), d.traverse);
    const fair = (doc) => this.fair(d, doc);
    let target = null;
    if (working(d)) {
      const held = d.lock ? scene?.tokens?.get?.(d.lock) : null;
      if (fair(held) && this.noticedAt(dev, held, aim(held))) target = held;
      // Nobody held: whoever is nearest in what it sees now, else in what it sees at rest.
      for (const rotation of target ? [] : [...new Set([dev.tile.rotation, home])]) {
        const seen = [...(scene?.tokens ?? [])].filter((t) => fair(t) && this.noticedAt(dev, t, rotation) && this.noticedAt(dev, t, aim(t)));
        seen.sort((a, b) => this.distance(dev, a) - this.distance(dev, b));
        if (seen[0]) {
          target = seen[0];
          break;
        }
      }
    }
    const rotation = target ? aim(target) : home;
    const turned = Math.abs(signed(rotation - dev.tile.rotation)) > 0.5;
    const next = { ...d, home: target ? home : null, lock: target?.id ?? "" };
    if (!turned && next.home === d.home && next.lock === d.lock) return false;
    await dev.doc.update({ ...(turned ? { rotation } : {}), [`flags.${MODULE_ID}.${SECURITY_FLAG}`]: next }, { [MODULE_ID]: { track: true } });
    if (turned) dev.tile.rotation = rotation;
    dev.d = next;
    // Its servo is heard when it follows or swings back; a new target hears it from the attack.
    if (turned && next.lock === d.lock || turned && !next.lock) this.fx({ kind: "turn", tile: dev.id, sound: "secTurretLock" });
    return true;
  },

  /* ---------------------------------------- */
  /*  A device's token                        */
  /* ---------------------------------------- */

  /** One thing at a time: tokens made and HP carried across in the order they were asked for. */
  chain: Promise.resolve(),
  queue(fn) {
    this.chain = this.chain.then(fn).catch((err) => console.warn(`${MODULE_ID} | security: a device's token`, err));
    return this.chain;
  },

  get bodies() {
    return this.on && Settings.get("securityTokens") !== false;
  },

  /** Is this token a device's (not a person)? */
  isDevice(tok) {
    const doc = tok?.document ?? tok;
    return !!(doc?.flags?.[MODULE_ID]?.[DEVICE_FLAG] || doc?.actor?.flags?.[MODULE_ID]?.[DEVICE_FLAG]);
  },

  /** The token standing for a device, if it has one. */
  body(scene, tileId) {
    return [...(scene?.tokens ?? [])].find((t) => t.flags?.[MODULE_ID]?.[DEVICE_FLAG] === tileId) ?? null;
  },

  /** GM: the one actor every device's token is made from (each token keeps its own name, art and HP). */
  async base() {
    const have = [...(game.actors ?? [])].find((a) => a.flags?.[MODULE_ID]?.[DEVICE_FLAG]);
    if (have) return have;
    const cls = globalThis.Actor?.implementation ?? globalThis.Actor;
    if (typeof cls?.create !== "function") return null;
    const img = `${ART}/turret.svg`;
    return cls.create({
      name: L(`${LANG}.Security.Body.Actor`), type: "mook", img,
      system: { derivedStats: { hp: { value: 25, max: 25 } }, information: { description: `<p>${L(`${LANG}.Security.Body.About`)}</p>`, notes: "", alias: "", history: "" } },
      prototypeToken: { name: L(`${LANG}.Security.Body.Actor`), texture: { src: img }, actorLink: false, disposition: -1, displayName: 30, displayBars: 20, bar1: { attribute: "derivedStats.hp" }, bar2: { attribute: null }, sight: { enabled: false }, lockRotation: true },
      flags: { [MODULE_ID]: { [DEVICE_FLAG]: true } },
      ownership: { default: 0 }
    });
  },

  /** What a device's token should be: where it stands (the middle of the Tile, one square), how it looks, its HP. */
  bodyData(dev) {
    const g = this.grid(dev.doc?.parent);
    const at = centreOf(dev.tile);
    return {
      name: dev.name, x: Math.round(at.x - g.size / 2), y: Math.round(at.y - g.size / 2), rotation: dev.tile.rotation, hidden: dev.tile.hidden,
      img: dev.doc?.texture?.src || `${ART}/${dev.d.kind}.svg`, hp: dev.d.hp, max: dev.d.hpMax
    };
  },

  /**
   * GM's client: a device's token made, moved, renamed, turned, hidden and healed to match its
   * Tile; taken away when the device has no HP to lose, is no device any more, or tokens are off.
   */
  async embody(dev) {
    const scene = dev?.doc?.parent;
    if (!scene) return null;
    const tok = this.body(scene, dev.id);
    if (!this.bodies || !(dev.d.hpMax > 0)) {
      if (tok) await scene.deleteEmbeddedDocuments("Token", [tok.id]);
      return null;
    }
    const w = this.bodyData(dev);
    const mark = { [MODULE_ID]: { body: true } };
    if (!tok) {
      const actor = await this.base();
      if (!actor) return null;
      const [made] = await scene.createEmbeddedDocuments("Token", [{
        name: w.name, actorId: actor.id, actorLink: false, x: w.x, y: w.y, width: 1, height: 1, rotation: w.rotation, lockRotation: true, hidden: w.hidden,
        disposition: -1, displayName: 30, displayBars: 20, bar1: { attribute: "derivedStats.hp" }, bar2: { attribute: null }, sight: { enabled: false },
        texture: { src: w.img }, flags: { [MODULE_ID]: { [DEVICE_FLAG]: dev.id } },
        delta: { name: w.name, img: w.img, system: { derivedStats: { hp: { value: w.hp, max: w.max } } } }
      }], mark);
      return made ?? null;
    }
    const u = {};
    for (const k of ["name", "x", "y", "rotation", "hidden"]) if (tok[k] !== w[k]) u[k] = w[k];
    if (tok.texture?.src !== w.img) u["texture.src"] = w.img;
    if (Object.keys(u).length) await tok.update(u, { ...mark, animate: false });
    const hp = tok.actor?.system?.derivedStats?.hp;
    if (hp && (Number(hp.value) !== w.hp || Number(hp.max) !== w.max)) await tok.actor.update({ "system.derivedStats.hp.value": w.hp, "system.derivedStats.hp.max": w.max }, mark);
    return tok;
  },

  async embodyTile(doc) {
    const dev = this.device(doc?.parent, doc?.id);
    return dev ? this.embody(dev) : this.disembody(doc?.parent, doc?.id);
  },

  async embodyAll(scene = canvas?.scene) {
    for (const dev of this.devices(scene)) await this.embody(dev);
    // A token left behind by a Tile that's gone.
    for (const tok of [...(scene?.tokens ?? [])]) {
      const id = tok.flags?.[MODULE_ID]?.[DEVICE_FLAG];
      if (id && !scene.tiles?.get?.(id)) await scene.deleteEmbeddedDocuments("Token", [tok.id]);
    }
  },

  async disembody(scene, tileId) {
    const tok = this.body(scene, tileId);
    if (tok) await scene.deleteEmbeddedDocuments("Token", [tok.id]);
    return null;
  },

  /** GM's client: a device's token has lost or gained HP. The device has what the token has; at 0 it's done. */
  async struck(tok) {
    const scene = tok?.parent;
    const dev = this.device(scene, tok?.flags?.[MODULE_ID]?.[DEVICE_FLAG]);
    if (!dev) return null;
    const hp = Math.min(dev.d.hpMax, Math.max(0, Math.round(Number(tok.actor?.system?.derivedStats?.hp?.value) || 0)));
    if (hp === dev.d.hp) return null;
    const dead = hp <= 0 && dev.d.hp > 0;
    await this.save(dev.doc, { ...dev.d, hp });
    if (dead) {
      this.fx({ kind: "off", tile: dev.id, sound: "secOff" });
      await Cards.post({ actor: null, title: L(`${LANG}.Security.Card.Wrecked`, { device: esc(dev.name) }), kicker: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, tone: "cyan", body: `<p>${L(`${LANG}.Security.Card.WreckedText`)}</p>` });
    }
    return { hp, dead };
  },

  /* ---------------------------------------- */
  /*  Setting off                             */
  /* ---------------------------------------- */

  /**
   * GM's client: a token has moved (or starts its Turn). Every working device that notices it and
   * isn't its friend goes off: on the way in, again where its kind repeats (a live floor or a gun
   * each Turn, a laser grid or a slick floor on every move inside it).
   */
  async sweep(token, { moved = false, turn = false } = {}) {
    const doc = token?.document ?? token;
    if (!this.on || !doc?.parent || !doc.actor || doc.actor.flags?.[MODULE_ID]?.cover || this.isDevice(doc)) return [];
    const went = [];
    let turned = false;
    for (const dev of this.devices(doc.parent)) {
      turned = (await this.track(dev).catch((err) => (console.warn(`${MODULE_ID} | security: tracking`, err), false))) || turned;
      const key = `${dev.id}:${doc.id}`;
      const was = this.inside.has(key);
      const now = working(dev.d) && !this.cleared(dev.d, doc.actor) && this.noticed(dev, doc);
      if (!now) {
        if (was) {
          this.inside.delete(key);
          await this.left(dev, doc);
        }
        continue;
      }
      this.inside.add(key);
      const k = KINDS[dev.d.kind];
      // In an encounter a turret or a blade attacks on the site's Turn, at the top of the order.
      // One that had nobody to attack then holds its Action: whoever comes into its view gets it, now.
      if ((k.act === "shoot" || k.act === "slash") && this.combat) {
        await this.join(this.combat);
        if (this.fired.get(dev.id) !== this.stamp() && this.fair(dev.d, doc) && (await this.attack(dev, doc)) !== null) went.push(dev.id);
        continue;
      }
      const again = (turn && k.repeats && k.act !== "gas") || (moved && was && (k.act === "laser" || k.act === "slip"));
      if (was && !again) continue;
      went.push(dev.id);
      await this.trigger(dev, doc);
    }
    if (went.length || turned) Hooks.callAll(`${MODULE_ID}.fxChanged`);
    return went;
  },

  /** A token is gone from the scene: forgotten by every device, and free of what held it. */
  async gone(doc) {
    for (const key of [...this.inside]) if (key.endsWith(`:${doc.id}`)) this.inside.delete(key);
    for (const dev of this.devices(doc.parent)) if (dev.d.lock === doc.id) await this.track(dev);
  },

  /** Off the carpet: whatever it slowed them by comes off. */
  async left(dev, doc) {
    const fx = [...(doc.actor?.effects ?? [])].filter((e) => e.flags?.[MODULE_ID]?.[SLOW_FLAG] === dev.id);
    if (fx.length) await Conditions.deleteEffects(doc.actor, fx.map((e) => e.id));
  },

  /** The top of a Round: a gas room's Check for everyone still in it. */
  async round(combat) {
    for (const dev of this.devices(combat?.scene ?? canvas?.scene)) {
      if (KINDS[dev.d.kind].act !== "gas" || !working(dev.d)) continue;
      for (const doc of dev.doc.parent?.tokens ?? []) if (this.inside.has(`${dev.id}:${doc.id}`)) await this.hazard(dev, doc);
    }
  },

  async trigger(dev, doc) {
    const act = KINDS[dev.d.kind].act;
    if (act === "report") return this.report(dev, doc);
    if (act === "shoot" || act === "slash") return this.attack(dev, doc);
    return this.hazard(dev, doc);
  },

  /** Who hears about a device: the GMs, and the players of whoever has a pass to it or runs its node. */
  watchers(dev) {
    const actors = [...dev.d.passes, ...dev.d.controllers].map((id) => game.actors?.get?.(id)).filter(Boolean);
    if (dev.d.key) actors.push(...(game.actors ?? []).filter((a) => a.hasPlayerOwner && this.keysOf(a).includes(dev.d.key)));
    return [...new Set([...Cards.gms(), ...actors.flatMap((a) => Cards.owners(a))])];
  },

  /** A camera sees someone: it tells whoever watches it, and (in an encounter) the Ladder climbs a step. */
  async report(dev, doc) {
    this.fx({ kind: "spot", tile: dev.id, token: doc.id, sound: "secCamAlert" });
    const combat = game.combat?.started ? game.combat : null;
    let climbed = "";
    try {
      if (combat && Settings.get("awarenessLadder") && Settings.get("securityLadder") !== false && !dev.d.controllers.length) {
        const before = Ladder.level(combat);
        await Ladder.step(combat, 1);
        const after = Ladder.level(combat);
        if (after !== before) climbed = `<p>${L(`${LANG}.Security.Card.Ladder`, { level: L(`${LANG}.Ladder.${after}`) })}</p>`;
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | security: the Ladder`, err);
    }
    return Cards.post({ actor: null, title: L(`${LANG}.Security.Card.Spotted`, { device: esc(dev.name), name: esc(doc.name ?? "") }), kicker: L(`${LANG}.Security.Kind.camera`), img: `${ART}/camera.svg`, tone: "yellow", body: `<p>${L(`${LANG}.Security.Card.SpottedText`)}</p>${climbed}`, whisper: this.watchers(dev) });
  },

  /** The encounter under way, if there is one. */
  get combat() {
    return game.combat?.started ? game.combat : null;
  },

  stamp() {
    const c = this.combat;
    return c ? `${c.id}:r${c.round}` : `t${Math.floor(Date.now() / 3000)}`;
  },

  isSeat: (combatant) => !!combatant?.flags?.[MODULE_ID]?.[SEAT_FLAG],
  seat(combat) {
    return [...(combat?.combatants ?? [])].find((c) => this.isSeat(c)) ?? null;
  },

  /** One more than the best Initiative anyone else has. */
  above(combat) {
    const all = [...(combat?.combatants ?? [])].filter((c) => !this.isSeat(c)).map((c) => Number(c.initiative)).filter(Number.isFinite);
    return (all.length ? Math.max(...all) : 0) + 1;
  },

  /** GM's client: the site takes its place in an encounter, at the top of the Initiative order. Once. */
  async join(combat) {
    if (!combat || this.seat(combat) || this.joining) return this.seat(combat);
    this.joining = true;
    try {
      await combat.createEmbeddedDocuments("Combatant", [{ name: L(`${LANG}.Security.Seat`), img: `${ART}/turret.svg`, initiative: this.above(combat), flags: { [MODULE_ID]: { [SEAT_FLAG]: true } } }]);
    } finally {
      this.joining = false;
    }
    return this.seat(combat);
  },

  /** GM's client: keep the site first when someone's Initiative passes it. */
  async top(combat) {
    const seat = this.seat(combat);
    const want = this.above(combat);
    if (seat && !(Number(seat.initiative) >= want)) await seat.update({ initiative: want });
  },

  /** Who a turret or a blade goes for now: the one it follows, else the nearest stranger in its view. */
  target(dev) {
    const tokens = [...(dev.doc?.parent?.tokens ?? [])].filter((t) => this.fair(dev.d, t) && this.noticed(dev, t));
    tokens.sort((a, b) => this.distance(dev, a) - this.distance(dev, b));
    return tokens.find((t) => t.id === dev.d.lock) ?? tokens[0] ?? null;
  },

  /**
   * GM's client: the site's Turn. Every working turret and blade turns to whoever it has and
   * attacks once. With nobody in anyone's view, the Turn is passed.
   * @returns {Promise<string[]>} the devices that attacked
   */
  async volley(combat) {
    if (!this.on) return [];
    const went = [];
    for (const dev of this.devices(combat?.scene ?? canvas?.scene)) {
      const act = KINDS[dev.d.kind].act;
      if ((act !== "shoot" && act !== "slash") || !working(dev.d)) continue;
      await this.track(dev).catch(() => false);
      const doc = this.target(dev);
      if (doc && (await this.attack(dev, doc)) !== null) went.push(dev.id);
    }
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
    if (!went.length && this.isSeat(combat?.combatant) && typeof combat.nextTurn === "function") await combat.nextTurn();
    return went;
  },

  /** GM's client: a hidden device is hidden no more, for everyone (its token follows its Tile). */
  async reveal(dev) {
    if (!dev.tile.hidden) return;
    await dev.doc.update({ hidden: false });
    dev.tile.hidden = false;
  },

  /** A turret or a blade attacks: its Combat Number + 1d10 against the range's DV, or the target's Evasion if they can and will. Once a Round each. */
  async attack(dev, doc) {
    const key = dev.id;
    const stamp = this.stamp();
    if (this.fired.get(key) === stamp) return null;
    this.fired.set(key, stamp);
    const melee = KINDS[dev.d.kind].act === "slash";
    const dist = Compat.measure(centreOf(dev.tile), this.mid(doc));
    const gun = weaponOf(dev.d);
    const dv = melee ? null : await Dv.at(gun.table, dist);
    if (!melee && (dv === null || dv < 0)) {
      this.fired.delete(key);
      return null;
    }
    await this.reveal(dev);
    const die = (await Conditions.roll("1d10", doc.actor)).total;
    const total = COMBAT_NUMBER + die;
    this.fx({ kind: melee ? "slash" : dev.d.weapon === "flamethrower" ? "flame" : "shot", tile: dev.id, token: doc.id, sound: melee ? "secBlade" : gun.sound, voice: "secTurretLock" });
    const name = esc(doc.name ?? "");
    const line = L(`${LANG}.Security.Card.${melee ? "Slash" : "Shot"}`, { device: esc(dev.name), name, number: COMBAT_NUMBER, die, total, weapon: L(`${LANG}.Security.Weapon.${melee ? "blade" : dev.d.weapon}`), dv: dv ?? "" });
    const data = { scene: doc.parent.id, tile: dev.id, token: doc.id, attack: total, dv: dv ?? "" };
    const dodges = melee || CPR.stat(doc.actor, "ref") >= 8;
    if (!dodges) return this.resolve(dev, doc, { attack: total, dv, lead: `<p>${line}</p>` });
    const buttons = [{ action: "sec-evade", label: L(`${LANG}.Security.Roll.Evade`), icon: "fa-solid fa-person-running", owner: true, data }];
    if (!melee) buttons.push({ action: "sec-tank", label: L(`${LANG}.Security.Roll.Tank`, { dv }), icon: "fa-solid fa-shield", owner: true, data });
    return Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.AttackTitle`, { device: esc(dev.name) }), kicker: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, tone: "pink", body: `<p>${line}</p><p>${L(`${LANG}.Security.Card.${melee ? "EvadeMelee" : "EvadeOrTank"}`, { name })}</p>`, buttons });
  },

  /** The attack against what stood in its way: a miss, or the gun's damage applied (armor soaking it) and what its ammunition adds. */
  async resolve(dev, doc, { attack, dv = null, evasion = null, lead = "" }) {
    const name = esc(doc.name ?? "");
    const against = evasion ?? dv;
    const hit = beats(attack, against);
    const how = L(`${LANG}.Security.Card.${evasion === null ? "VsDv" : "VsEvasion"}`, { attack, against });
    const melee = KINDS[dev.d.kind].act === "slash";
    const post = (body, tone, buttons = []) => Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${hit ? "Hit" : "Miss"}`, { device: esc(dev.name), name }), kicker: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, tone, body, buttons });
    if (!hit) {
      await post(`${lead}<p>${how}</p>`, "cyan");
      return { hit: false };
    }
    const gun = melee ? { damage: "4d6" } : weaponOf(dev.d);
    let body = `${lead}<p>${how}</p>`;
    let took = 0;
    if (gun.damage) {
      const roll = await Conditions.roll(gun.damage, doc.actor);
      took = await this.hurt(doc.actor, roll.total, { armor: true, ablation: gun.ap ? 2 : 1 });
      body += `<p>${L(`${LANG}.Security.Card.Damage`, { dice: Conditions.shown(gun.damage, roll), total: roll.total, took, name })}</p>`;
    }
    if (gun.fire) {
      await Conditions.add("onFireMild", doc.actor);
      body += `<p>${L(`${LANG}.Security.Card.Fire`, { name })}</p>`;
    }
    const buttons = gun.poison ? [{ action: "sec-poison", label: L(`${LANG}.Security.Roll.Resist`, { dv: 13 }), icon: "fa-solid fa-dice-d10", owner: true, data: { scene: doc.parent.id, tile: dev.id, token: doc.id } }] : [];
    if (gun.poison) body += `<p>${L(`${LANG}.Security.Card.Poison`, { name })}</p>`;
    await post(body, "pink", buttons);
    return { hit: true, took };
  },

  /** A floor, wall or room defense goes off under someone: a card with their Check if the book gives one, else what it does, now. */
  async hazard(dev, doc) {
    const d = dev.d;
    const actor = doc.actor;
    const e = effectOf(d, { grapple: Climb.hasLine(actor), meat: CPR.isMeat(actor) });
    await this.reveal(dev);
    this.fx({ kind: d.kind, tile: dev.id, token: doc.id, sound: `sec${d.kind[0].toUpperCase()}${d.kind.slice(1)}` });
    const name = esc(doc.name ?? "");
    const title = L(`${LANG}.Security.Card.Tripped`, { device: esc(dev.name), name });
    const base = { actor, title, kicker: L(`${LANG}.Security.Kind.${d.kind}`), img: `${ART}/${d.kind}.svg` };
    const what = `<p>${L(`${LANG}.Security.What.${d.kind}`, { name })}</p>`;
    if (KINDS[d.kind].once && !d.spent) await this.save(dev.doc, { ...d, spent: true });
    if (e.saved) return Cards.post({ ...base, tone: "cyan", body: `${what}<p>${L(`${LANG}.Security.Card.Saved.${e.saved}`, { name })}</p>` });
    if (e.check) {
      return Cards.post({ ...base, tone: "pink", body: `${what}<p>${L(`${LANG}.Security.Card.CheckAsk`, { name, skill: esc(e.check.skill), dv: e.check.dv })}</p>`, buttons: [{ action: "sec-check", label: L(`${LANG}.Security.Roll.Check`, { skill: esc(e.check.skill), dv: e.check.dv }), icon: "fa-solid fa-dice-d10", owner: true, data: { scene: doc.parent.id, tile: dev.id, token: doc.id } }] });
    }
    const did = await this.apply(dev, doc, e);
    return Cards.post({ ...base, tone: "pink", body: `${what}${did}` });
  },

  /** What a device does to a character, done: damage, a slowed MOVE, conditions, a drop. The lines for the card. */
  async apply(dev, doc, e) {
    const actor = doc.actor;
    const name = esc(doc.name ?? "");
    let out = "";
    if (e.damage) {
      const roll = await Conditions.roll(e.damage, actor);
      const took = e.direct ? await this.hurt(actor, roll.total) : await this.hurt(actor, roll.total, { armor: true, ablation: e.ablate ? 1 : 0 });
      out += `<p>${L(`${LANG}.Security.Card.${e.direct ? "Direct" : e.ablate ? "Damage" : "DamageKept"}`, { dice: Conditions.shown(e.damage, roll), total: roll.total, took, name })}</p>`;
    }
    if (e.slow) {
      const roll = await Conditions.roll(e.slow, actor);
      await this.left(dev, doc);
      await actor.createEmbeddedDocuments("ActiveEffect", [{
        name: L(`${LANG}.Security.Slowed`, { device: dev.name }), img: `${ART}/${dev.d.kind}.svg`,
        changes: [{ key: "system.stats.move.value", mode: 2, value: String(-roll.total) }],
        flags: { [MODULE_ID]: { [SLOW_FLAG]: dev.id }, "cyberpunk-red-core": { changes: { cats: { 0: "stat" }, situational: { 0: { isSituational: false, onByDefault: true } } } } }
      }]);
      out += `<p>${L(`${LANG}.Security.Card.Slow`, { dice: Conditions.shown(e.slow, roll), total: roll.total, name })}</p>`;
    }
    for (const c of e.conditions ?? []) await Conditions.add(c, actor);
    if (e.conditions?.length) out += `<p>${L(`${LANG}.Security.Card.Conditions.${dev.d.kind}`, { name })}</p>`;
    if (e.fall >= 10) await Climb.land(doc, { total: e.fall, base: Number(doc.elevation) || 0 });
    return out;
  },

  /**
   * Damage, applied now. With armor: through Cyberpunk RED's own damage, body armor soaking it and
   * worn away by `ablation` when any gets through. Without: straight to HP. What got through.
   */
  async hurt(actor, amount, { armor = false, ablation = 1 } = {}) {
    const n = Math.max(0, Math.round(Number(amount) || 0));
    if (!n || !actor) return 0;
    const before = CPR.hp(actor).value;
    if (armor && typeof actor._applyDamage === "function") {
      await actor._applyDamage(n, 0, "body", ablation, "", 0, 0, true, { damageReductionRole: false, damageReductionAE: false, useShield: false, brainDamageReduction: false });
    } else if (armor) {
      const through = Math.max(0, n - CPR.armor(actor).body);
      await CPR.damageHP(actor, through, { reason: L(`${LANG}.Security.Title`) });
      if (through > 0 && ablation > 0) await CPR.ablate(actor, "body", ablation);
    } else await CPR.damageHP(actor, n, { reason: L(`${LANG}.Security.Title`) });
    return Math.max(0, before - CPR.hp(actor).value);
  },

  /* ---------------------------------------- */
  /*  The cards' buttons                      */
  /* ---------------------------------------- */

  /** A button on one of the security cards: the character it calls on rolls, and the GM's client carries on. */
  async click(message, btn, event, actor) {
    if (!actor?.isOwner) return ui.notifications?.warn(L(`${LANG}.Error.NotOwner`));
    const d = { ...btn.dataset };
    const dev = this.device(game.scenes?.get?.(d.scene) ?? canvas?.scene, d.tile);
    if (d.ncmAction === "sec-pass") return dev ? this.cutPass(actor, d.tile, dev.doc.parent) : null;
    if (d.ncmAction === "sec-view") return dev ? this.watch(dev.doc.parent.id, d.tile) : null;
    if (d.ncmAction === "sec-toggle" || d.ncmAction === "sec-turn") return dev ? this.operate(actor, dev.doc.parent.id, d.tile, d.ncmAction === "sec-turn" ? "turn" : "toggle") : null;
    let skill = null;
    if (d.ncmAction === "sec-evade") skill = "Evasion";
    else if (d.ncmAction === "sec-poison") skill = "Resist Torture/Drugs";
    else if (d.ncmAction === "sec-check" && dev) skill = effectOf(dev.d).check?.skill ?? null;
    if (!Socket.ready()) return null;
    btn.disabled = true;
    let total = null;
    if (skill) {
      const mine = await Climb.rollFor(actor, skill, event);
      if (!mine) {
        btn.disabled = false;
        return null;
      }
      total = mine.total;
    }
    return Socket.request("secStep", { ...d, action: d.ncmAction, total, message: message?.id ?? null });
  },

  /** GM's client: a card's Check has been rolled (or the DV taken). Each card is answered once. */
  async _step(data, userId) {
    const sc = game.scenes?.get?.(data.scene) ?? canvas?.scene;
    const doc = sc?.tokens?.get(data.token);
    const dev = this.device(sc, data.tile);
    if (!doc?.actor || !dev) return null;
    if (!Rights.may(userId, doc)) Rights.deny(userId, "secStep", doc.name);
    // The attack and the DV are the card's, not the click's: a player brings only their own roll.
    if (!Rights.user(userId).isGM) {
      const card = Rights.offered(userId, data.message, data.action, { token: data.token, tile: data.tile });
      if (!card) Rights.deny(userId, "secStep", `${data.action}: no such card`);
      data = { ...data, ...card, total: data.total };
    }
    const msg = data.message ? game.messages?.get?.(data.message) : null;
    if (msg?.getFlag?.(MODULE_ID, "done")) return null;
    if (msg?.setFlag) await msg.setFlag(MODULE_ID, "done", true);
    const total = Number(data.total) || 0;
    const name = esc(doc.name ?? "");
    switch (data.action) {
      case "sec-evade":
        return this.resolve(dev, doc, { attack: Number(data.attack), evasion: total });
      case "sec-tank":
        return this.resolve(dev, doc, { attack: Number(data.attack), dv: Number(data.dv) });
      case "sec-poison": {
        const ok = beats(total, 13);
        let body = `<p>${L(`${LANG}.Security.Card.Rolled`, { name, skill: "Resist Torture/Drugs", dv: 13, total })}</p>`;
        if (!ok) {
          const roll = await Conditions.roll("2d6", doc.actor);
          const took = await this.hurt(doc.actor, roll.total);
          body += `<p>${L(`${LANG}.Security.Card.Direct`, { dice: Conditions.shown("2d6", roll), total: roll.total, took, name })}</p>`;
        }
        await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${ok ? "Resisted" : "Poisoned"}`, { name }), kicker: L(`${LANG}.Security.Kind.turret`), img: `${ART}/turret.svg`, tone: ok ? "cyan" : "pink", body });
        return { ok };
      }
      case "sec-check": {
        const e = effectOf(dev.d, { grapple: Climb.hasLine(doc.actor), meat: CPR.isMeat(doc.actor) });
        if (!e.check) return null;
        const ok = beats(total, e.check.dv);
        let body = `<p>${L(`${LANG}.Security.Card.Rolled`, { name, skill: esc(e.check.skill), dv: e.check.dv, total })}</p>`;
        if (!ok) body += await this.apply(dev, doc, e);
        await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${ok ? "Passed" : "Failed"}.${dev.d.kind}`, { name }), kicker: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, tone: ok ? "cyan" : "pink", body });
        return { ok };
      }
      default:
        return null;
    }
  },

  /* ---------------------------------------- */
  /*  Finding, disabling, taking              */
  /* ---------------------------------------- */

  /** How far a token is from a device, in m/yds. */
  distance(dev, doc) {
    return Compat.measure(centreOf(dev.tile), this.mid(doc));
  },

  /** Is there a wall between a token and a device? */
  blocked(dev, doc) {
    try {
      return !!CONFIG?.Canvas?.polygonBackends?.sight?.testCollision?.(this.mid(doc), centreOf(dev.tile), { type: "sight", mode: "any" });
    } catch {
      return false;
    }
  },

  /** The devices a character can do something about: the ones they can see, with what's on offer. */
  options(token) {
    const doc = token?.document ?? token;
    if (!this.on || !doc?.actor || !doc.parent) return [];
    const rig = Hack.rig(doc.actor);
    const out = [];
    for (const dev of this.devices(doc.parent)) {
      if (dev.tile.hidden && !game.user?.isGM) continue;
      const dist = this.distance(dev, doc);
      const access = this.cleared(dev.d, doc.actor);
      const alive = !(dev.d.hpMax > 0 && dev.d.hp <= 0);
      const can = [];
      if (access && hasEyes(dev.d) && working(dev.d)) can.push("view");
      if (access && alive) can.push("toggle");
      // Whoever runs its node can reprogram what fires or springs: it turns on its owners.
      if (alive && dev.d.kind !== "camera" && dev.d.controllers.includes(doc.actor.id)) can.push("turn");
      if (!access && alive && dist <= REACH) can.push("counter");
      if (!access && alive && rig.deck && dist <= NET_REACH) can.push("control");
      if (alive && dev.d.controllers.includes(doc.actor.id)) can.push("pass");
      if (can.length) out.push({ dev, dist, can });
    }
    return out.sort((a, b) => a.dist - b.dist);
  },

  /** The Action HUD: a search for hidden security, and each device in reach with its buttons. */
  entries(actor, token) {
    const tok = token?.object ?? token ?? actor?.getActiveTokens?.()[0] ?? null;
    if (!this.on || !tok) return [];
    const icons = { view: "fa-solid fa-eye", toggle: "fa-solid fa-power-off", turn: "fa-solid fa-rotate", counter: "fa-solid fa-screwdriver-wrench", control: "fa-solid fa-network-wired", pass: "fa-solid fa-id-card-clip" };
    const unit = this.unit(tok.document?.parent);
    const out = [{ key: "sec:search", label: L(`${LANG}.Security.Hud.Search`), sub: L(`${LANG}.Security.Hud.SearchSub`), icon: "fa-solid fa-magnifying-glass" }];
    for (const o of this.options(tok).slice(0, 6)) {
      out.push({
        key: `sec:device:${o.dev.id}`, label: o.dev.name, img: `${ART}/${o.dev.d.kind}.svg`, sub: `${L(`${LANG}.Security.Kind.${o.dev.d.kind}`)} · ${Math.round(o.dist)} ${unit}${working(o.dev.d) ? "" : ` · ${L(`${LANG}.Security.Off`)}`}`,
        buttons: o.can.map((c) => ({ key: `sec:${c}:${o.dev.id}`, label: L(`${LANG}.Security.Hud.${c}`, { dv: c === "counter" ? KINDS[o.dev.d.kind].counter.dv : o.dev.d.node, min: KINDS[o.dev.d.kind].counter.min, state: L(`${LANG}.Security.${o.dev.d.on ? "SwitchOff" : "SwitchOn"}`) }) , icon: icons[c], on: c === "turn" && o.dev.d.turned })).map((b) => (b.key.startsWith("sec:turn:") ? { ...b, label: L(`${LANG}.Security.Hud.${o.dev.d.turned ? "unturn" : "turn"}`) } : b))
      });
    }
    // Drones and other units tied to a node, for a netrunner with a deck in reach.
    out.push(...Pilot.entries(tok));
    return out;
  },

  /** An Action HUD key: "search", "view:<tile>", "toggle:<tile>", "counter:<tile>", "control:<tile>". */
  async act(token, key, event = null) {
    const doc = token?.document ?? token;
    const [, what, id] = String(key).split(":");
    if (!doc?.actor || !doc.parent) return null;
    const ids = { scene: doc.parent.id, token: doc.id, tile: id };
    if (what === "search") {
      if (!Socket.ready()) return null;
      const r = await CPR.skillCheck(doc.actor, "Perception", { event, stat: "int" });
      return r ? Socket.request("secSearch", { ...ids, total: r.total }) : null;
    }
    if (what === "view") return this.view(id);
    if (!Socket.ready()) return null;
    if (what === "toggle") return Socket.request("secToggle", ids);
    if (what === "turn") return Socket.request("secTurn", ids);
    if (what === "pass") return this.cutPass(doc, id);
    if (what === "pilot" || what === "unpilot") return Pilot.act(doc, what, id, event);
    if (what === "counter") {
      const r = await CPR.skillCheck(doc.actor, "Electronics/Security Tech", { event, stat: "tech" });
      return r ? Socket.request("secCounter", { ...ids, total: r.total }) : null;
    }
    if (what === "control") {
      const dev = this.device(doc.parent, id);
      // A Kang Tao Circuit Breaker is built for machines.
      const mods = HackRules.suiteMods(HackRules.suiteOf(doc.actor.items), { step: "control", target: "device" });
      const total = dev ? await Hack.interfaceCheck(doc.actor, Hack.rig(doc.actor), { title: L(`${LANG}.Security.Hud.ControlTitle`, { device: dev.name }), ability: "control", event, mods }) : null;
      return total === null || total === undefined ? null : Socket.request("secControl", { ...ids, total });
    }
    return null;
  },

  who(data, userId) {
    const sc = game.scenes?.get?.(data.scene) ?? canvas?.scene;
    const doc = sc?.tokens?.get(data.token);
    const ok = !!doc?.actor && Rights.may(userId, doc);
    const dev = data.tile ? this.device(sc, data.tile) : null;
    if (ok) return { sc, doc, dev };
    // From somewhere else (a Deep Dive, a card): the character itself, with no token on that scene.
    const actor = !doc && data.actor ? game.actors?.get?.(String(data.actor).split(".").pop()) : null;
    const asker = game.users?.get?.(userId) ?? null;
    const theirs = !!actor && !!asker && (asker.isGM || actor.testUserPermission?.(asker, "OWNER"));
    return { sc, doc: theirs ? { id: null, name: actor.name, actor, remote: true } : null, dev };
  },

  /** GM's client: a Perception search. Hidden devices in reach, with nothing in the way, whose DV it beats are found. */
  async _search(data, userId) {
    const { sc, doc } = this.who(data, userId);
    if (!doc) return null;
    const found = [];
    for (const dev of this.devices(sc)) {
      if (!dev.tile.hidden || this.distance(dev, doc) > SEARCH_REACH || this.blocked(dev, doc)) continue;
      if (!beats(data.total, KINDS[dev.d.kind].spot)) continue;
      await this.reveal(dev);
      found.push(dev);
    }
    const name = esc(doc.name ?? "");
    await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${found.length ? "Found" : "FoundNone"}`, { name }), kicker: L(`${LANG}.Security.Title`), tone: found.length ? "yellow" : "cyan", body: found.length ? `<p>${found.map((f) => `<b>${esc(f.name)}</b> (${L(`${LANG}.Security.Kind.${f.d.kind}`)})`).join(", ")}</p>` : "", whisper: Cards.owners(doc.actor) });
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
    return { found: found.map((f) => f.id) };
  },

  /** GM's client: Electronics/Security Tech against the device's DV. Beaten, it's out of action. */
  async _counter(data, userId) {
    const { doc, dev } = this.who(data, userId);
    if (!doc || !dev || this.distance(dev, doc) > REACH) return null;
    const k = KINDS[dev.d.kind].counter;
    const ok = beats(data.total, k.dv);
    if (ok) await this.save(dev.doc, { ...dev.d, on: false });
    if (ok) this.fx({ kind: "off", tile: dev.id, sound: "secOff" });
    await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${ok ? "Countered" : "CounterFail"}`, { name: esc(doc.name ?? ""), device: esc(dev.name) }), kicker: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, tone: ok ? "cyan" : "pink", body: `<p>${L(`${LANG}.Security.Card.CounterText`, { total: data.total, dv: k.dv, min: k.min })}</p>` });
    return { ok };
  },

  /** GM's client: Interface against the Control Node's DV. Beaten, the device is theirs till they give it up. */
  async _control(data, userId) {
    const { doc, dev } = this.who(data, userId);
    if (!doc || !dev || this.distance(dev, doc) > NET_REACH) return null;
    const ok = beats(data.total, dev.d.node);
    if (ok) await this.save(dev.doc, { ...dev.d, controllers: [...new Set([...dev.d.controllers, doc.actor.id])] });
    if (ok) this.fx({ kind: "hacked", tile: dev.id, sound: "secHacked" });
    await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${ok ? "Controlled" : "ControlFail"}`, { name: esc(doc.name ?? ""), device: esc(dev.name) }), kicker: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, tone: ok ? "cyan" : "pink", body: `<p>${L(`${LANG}.Security.Card.ControlText`, { total: data.total, dv: dev.d.node })}</p>`, whisper: ok ? Cards.owners(doc.actor) : null });
    // The node that runs this device may run a drone too.
    if (ok && dev.d.arch) await Pilot.sync();
    return { ok };
  },

  /* ---------------------------------------- */
  /*  Pass shards                             */
  /* ---------------------------------------- */

  /** The pass tags a character carries: our pass shards, and Night City Messenger's key items. */
  keysOf(actor) {
    const out = new Set();
    for (const item of actor?.items ?? []) {
      const ours = item.flags?.[MODULE_ID]?.[PASS_FLAG];
      const theirs = item.flags?.[NCM_ID]?.keyTag;
      if (ours) out.add(String(ours));
      if (theirs) out.add(String(theirs));
    }
    return [...out];
  },

  /** Is this character let be by a device: on its Pass list, running its node, or carrying its pass? */
  cleared(d, actor) {
    return friendly(d, actor?.id, d?.key ? this.keysOf(actor) : []);
  },

  /** The tag a device's passes carry. Without one of its own: one for the whole scene. */
  keyFor(dev) {
    return dev.d.key || (dev.d.arch ? `arch:${dev.d.arch.split(".").pop()}` : `site:${dev.doc.parent?.id ?? "x"}`);
  },

  /* ---------------------------------------- */
  /*  NET Architectures (a Deep Dive)         */
  /* ---------------------------------------- */

  /** The NET Architectures a device can hang off: the world's netarch items. */
  archs() {
    return (game.items ?? []).filter((i) => i.type === "netarch").sort((a, b) => String(a.name).localeCompare(String(b.name)));
  },

  /** What a device can hang off, for the Security window: each architecture (any of its Control Nodes), then each node. */
  archChoices(d) {
    const out = [["|", "—"]];
    for (const item of this.archs()) {
      out.push([`${item.uuid}|`, L(`${LANG}.Security.Form.ArchAny`, { arch: item.name })]);
      for (const f of nodeFloors(item)) out.push([`${item.uuid}|${f.key}`, L(`${LANG}.Security.Form.ArchNode`, { arch: item.name, floor: `${f.depth}${f.branch.toUpperCase()}`, label: f.label ? ` (${f.label})` : "" })]);
    }
    // What it's set to now, even if that architecture or floor is gone.
    const now = `${d.arch}|${d.archFloor}`;
    if (d.arch && !out.some(([v]) => v === now)) out.push([now, L(`${LANG}.Security.Form.ArchGone`, { floor: d.archFloor || "?" })]);
    return out;
  },

  /**
   * The devices a Control Node floor of an architecture runs, for the Deep Dive screen: what they
   * are, where, and whether this runner holds them. Then the tokens it runs (Pilot.unitsOn), in the
   * same shape: held is whether this runner pilots it.
   */
  devicesOn(archUuid, floor, actor = null) {
    if (!this.on) return [];
    return [...this.everywhere().filter((dev) => runBy(dev.d, archUuid, floor)).map((dev) => ({
      scene: dev.doc.parent?.id ?? "", sceneName: dev.doc.parent?.name ?? "", tile: dev.id, name: dev.name, kind: dev.d.kind,
      kindLabel: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, working: working(dev.d), on: dev.d.on,
      held: !!actor && dev.d.controllers.includes(actor.id), camera: hasEyes(dev.d), turned: dev.d.turned, canTurn: dev.d.kind !== "camera"
    })), ...Pilot.unitsOn(archUuid, floor, actor)];
  },

  /**
   * GM's client: bring every device in line with the dives under way (at start-up, and when a
   * device is hung off an architecture someone is already inside).
   */
  async syncDives() {
    if (!Compat.isActiveGM) return;
    const ids = new Set(this.everywhere().flatMap((dev) => dev.d.divers));
    for (const a of game.actors ?? []) if (a.flags?.[NEON_HOME_ID]?.dive) ids.add(a.id);
    for (const h of this.homeHolds()) ids.add(h.actor);
    for (const id of ids) {
      const actor = game.actors?.get?.(id);
      if (actor) await this.dived(actor);
    }
  },

  /** Every device, on every scene. */
  everywhere() {
    return [...(game.scenes ?? [])].flatMap((scene) => this.devices(scene));
  },

  /**
   * The Control Nodes Neon At Home's record says are still held after a dive (a Virus left in a
   * root node keeps them): [{ actor, arch, floor }]. Without Neon At Home, before its 1.30, or if
   * its API throws: none, and everything works as before.
   */
  homeHolds() {
    const mod = game.modules?.get?.(NEON_HOME_ID);
    if (!mod?.active || typeof mod.api?.heldNodes !== "function") return [];
    try {
      return persistentHolds(mod.api.heldNodes());
    } catch (err) {
      console.warn(`${MODULE_ID} | security: couldn't read the Control Nodes held after a dive`, err);
      return [];
    }
  },

  /**
   * GM's client: a character's Deep Dive changed (or Neon At Home's record of nodes held after one).
   * The devices run by a Control Node they hold, in a dive or still on the record after it, are
   * theirs (and, without a Pass tag of their own, take the architecture's); the ones they no longer
   * hold are let go. A floor the record gives someone else isn't theirs from a live dive. A card
   * tells them of what's new, with a button to cut a pass.
   */
  async dived(actor) {
    const holds = this.homeHolds();
    const dive = trimDive(actor?.flags?.[NEON_HOME_ID]?.dive ?? null, actor?.id, holds);
    const held = heldFloors(dive);
    const kept = holds.filter((h) => h.actor === actor?.id);
    const taken = [];
    for (const dev of this.everywhere()) {
      const theirs = (!!dive && held.some((key) => runBy(dev.d, dive.arch, key))) || kept.some((h) => runBy(dev.d, h.arch, h.floor));
      const has = dev.d.divers.includes(actor.id);
      if (theirs && !has) {
        await this.save(dev.doc, { ...dev.d, key: this.keyFor(dev), controllers: [...new Set([...dev.d.controllers, actor.id])], divers: [...dev.d.divers, actor.id] });
        taken.push(this.device(dev.doc.parent, dev.id) ?? dev);
      } else if (!theirs && has) {
        await this.save(dev.doc, { ...dev.d, controllers: dev.d.controllers.filter((id) => id !== actor.id), divers: dev.d.divers.filter((id) => id !== actor.id) });
      }
    }
    // The tokens the same nodes run: piloted from the chair, or let go.
    await Pilot.sync();
    if (!taken.length) return taken;
    const first = taken[0];
    // The pass comes with the node: a shard for each tag they don't carry yet, good after they Jack Out.
    const cut = [];
    if (Settings.get("securityDivePass") !== false) {
      for (const dev of taken) {
        if (cut.includes(dev.d.key) || this.keysOf(actor).includes(dev.d.key)) continue;
        if (await this.makePass(dev.d.key, { actor, scene: dev.doc.parent, by: actor.name })) cut.push(dev.d.key);
      }
    }
    await Cards.post({
      actor, title: L(`${LANG}.Security.Card.Dived`, { name: esc(actor.name), arch: esc(dive?.name || this.archs().find((i) => i.uuid === first.d.arch)?.name || "") }), kicker: L(`${LANG}.Security.Title`), img: `${ART}/pass.svg`, tone: "cyan",
      body: `<p>${L(`${LANG}.Security.Card.${cut.length ? "DivedShard" : "DivedText"}`)}</p><p>${taken.map((dev) => `<b>${esc(dev.name)}</b> (${L(`${LANG}.Security.Kind.${dev.d.kind}`)}${dev.doc.parent?.name ? `, ${esc(dev.doc.parent.name)}` : ""})`).join(", ")}</p>`,
      buttons: [
        { action: "sec-pass", label: L(`${LANG}.Security.Hud.pass`), icon: "fa-solid fa-id-card-clip", data: { scene: first.doc.parent?.id ?? "", tile: first.id, owner: true } },
        ...this.deviceButtons(taken)
      ],
      whisper: Cards.owners(actor)
    });
    return taken;
  },

  /**
   * What a card offers for devices just taken: look through the cameras and turrets, reprogram the
   * turrets, blades and traps, and switch each off. The first few; the rest are on the Action HUD
   * and the Deep Dive screen.
   */
  deviceButtons(devs, max = 4) {
    const out = [];
    for (const dev of devs.slice(0, max)) {
      const data = { scene: dev.doc.parent?.id ?? "", tile: dev.id, owner: true };
      const names = { device: dev.name };
      if (hasEyes(dev.d) && working(dev.d)) out.push({ action: "sec-view", label: L(`${LANG}.Security.Hud.viewNamed`, names), icon: "fa-solid fa-eye", data });
      if (dev.d.kind !== "camera") out.push({ action: "sec-turn", label: L(`${LANG}.Security.Hud.turnNamed`, names), icon: "fa-solid fa-rotate", data });
      out.push({ action: "sec-toggle", label: L(`${LANG}.Security.Hud.toggleNamed`, names), icon: "fa-solid fa-power-off", data });
    }
    return out;
  },

  /** The devices a pass tag opens, on a scene. */
  opens(scene, key) {
    return key && scene ? this.devices(scene).filter((dev) => dev.d.key === key) : [];
  },

  /**
   * GM: make a pass shard, in a character's gear or (with no one) the Items sidebar. With Night
   * City Messenger on, it is one of its key items too, and a data shard with the pass written on it.
   */
  async makePass(key, { actor = null, scene = null, by = "" } = {}) {
    if (!game.user?.isGM || !key) return null;
    const site = scene?.name ?? "";
    const names = this.opens(scene, key).map((dev) => dev.name);
    const text = `<p>${L(`${LANG}.Security.Pass.About`, { site: esc(site) })}</p>${names.length ? `<p>${names.map(esc).join(", ")}</p>` : ""}`;
    const data = {
      name: L(`${LANG}.Security.Pass.Name`, { site }).trim(), type: "gear", img: `${ART}/pass.svg`,
      system: { description: { value: text } },
      flags: { [MODULE_ID]: { [PASS_FLAG]: key } }
    };
    const Cls = globalThis.Item ?? CONFIG?.Item?.documentClass;
    const item = actor ? (await actor.createEmbeddedDocuments("Item", [data]))?.[0] : await Cls?.create?.(data);
    if (!item) return null;
    const ncm = Mail.api;
    try {
      if (typeof ncm?.items?.setKeyTag === "function") await ncm.items.setKeyTag(item.uuid, key);
      const convert = game.nightcity?.messenger?.convertToDataShard;
      if (typeof convert === "function" && typeof ncm?.shards?.addEntry === "function") {
        const made = await convert(item, {});
        if (made?.success !== false) await ncm.shards.addEntry(item.uuid, { from: by || site, subject: data.name, body: text });
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | security: the pass is made, but Night City Messenger didn't take it as a shard`, err);
    }
    return item;
  },

  /** The crew a pass can be sent to: the player characters, but for the one cutting it. */
  crew(not = null) {
    return (game.actors ?? []).filter((a) => a.type === "character" && a.hasPlayerOwner && a.id !== not?.id);
  },

  /** A netrunner on a device's node: ask who gets a pass, then have the GM's client make them. */
  async cutPass(who, tileId, scene = null) {
    // A token on the scene, or (from a Deep Dive, wherever the runner sits) a character.
    const doc = who?.actor ? who : null;
    const actor = doc?.actor ?? who;
    const sc = scene ?? doc?.parent;
    const dev = this.device(sc, tileId);
    if (!dev || !actor || !Socket.ready()) return null;
    const crew = this.crew(actor);
    const content = `<div class="ncm-levels ncm-security-form">
      <p class="hint">${L(`${LANG}.Security.Pass.CutHint`, { device: esc(dev.name) })}</p>
      <p><label class="checkbox"><input type="checkbox" name="self" checked> ${L(`${LANG}.Security.Pass.Self`)}</label></p>
      ${Mail.on && crew.length ? `<fieldset><legend>${L(`${LANG}.Security.Pass.Send`)}</legend><p class="hint">${L(`${LANG}.Security.Pass.SendHint`)}</p>
        ${crew.map((a) => `<label class="checkbox"><input type="checkbox" name="to" value="${a.id}"> ${esc(a.name)}</label>`).join(" ")}</fieldset>` : `<p class="hint">${L(`${LANG}.Security.Pass.NoMail`)}</p>`}
    </div>`;
    const got = await Compat.DialogV2.prompt({
      window: { title: L(`${LANG}.Security.Pass.CutTitle`) },
      content,
      ok: { label: L(`${LANG}.Security.Pass.Cut`), callback: (event, button) => ({ self: !!button.form.elements.self?.checked, to: [...button.form.querySelectorAll("input[name=to]:checked")].map((i) => i.value) }) },
      rejectClose: false
    });
    if (!got || (!got.self && !got.to.length)) return null;
    return Socket.request("secPass", { scene: sc.id, token: doc?.id ?? null, actor: actor.id, tile: tileId, ...got });
  },

  /** GM's client: whoever runs a device's node cuts passes to it. One for themself, and letters to the crew. */
  async _pass(data, userId) {
    let { sc, doc, dev } = this.who(data, userId);
    if (!doc && !data.token && data.actor) {
      // No token there: a runner in a Deep Dive, asking as their character.
      const actor = game.actors?.get?.(data.actor);
      const user = game.users?.get?.(userId) ?? null;
      if (actor && user && (user.isGM || actor.testUserPermission?.(user, "OWNER"))) doc = { actor, name: actor.name };
    }
    if (!doc || !dev || !dev.d.controllers.includes(doc.actor.id)) return null;
    const key = this.keyFor(dev);
    if (dev.d.key !== key) await this.save(dev.doc, { ...dev.d, key });
    const name = esc(doc.name ?? "");
    const made = data.self ? await this.makePass(key, { actor: doc.actor, scene: sc, by: doc.actor.name }) : null;
    const sent = [];
    const failed = [];
    const crew = new Map(this.crew(doc.actor).map((a) => [a.id, a]));
    for (const id of new Set(data.to ?? [])) {
      const to = crew.get(id);
      if (!to) continue;
      const res = await Mail.send({
        from: { actorId: doc.actor.id }, to: to.id,
        subject: L(`${LANG}.Security.Pass.MailSubject`, { site: sc?.name ?? "" }),
        body: `<p>${L(`${LANG}.Security.Pass.MailBody`, { name, site: esc(sc?.name ?? ""), device: esc(dev.name) })}</p>${Mail.buttons ? "" : `<p>${L(`${LANG}.Security.Pass.MailNoButtons`)}</p>`}`,
        action: { kind: "pass", key, scene: sc?.id ?? "", by: doc.actor.name }
      });
      (res.ok ? sent : failed).push(to.name);
      // No buttons to press on an older Messenger: the pass is theirs as the letter lands.
      if (res.ok && !(Mail.buttons && res.messageId)) await this.makePass(key, { actor: to, scene: sc, by: doc.actor.name });
    }
    const lines = [
      made ? L(`${LANG}.Security.Pass.CardSelf`) : "",
      sent.length ? L(`${LANG}.Security.Pass.CardSent`, { names: esc(sent.join(", ")) }) : "",
      failed.length ? L(`${LANG}.Security.Pass.CardFailed`, { names: esc(failed.join(", ")) }) : ""
    ].filter(Boolean);
    await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Pass.CardTitle`, { name, device: esc(dev.name) }), kicker: L(`${LANG}.Security.Title`), img: `${ART}/pass.svg`, tone: "cyan", body: lines.map((l) => `<p>${l}</p>`).join(""), whisper: this.watchers(dev) });
    return { made: !!made, sent, failed };
  },

  /** Under a pass letter: load it onto a shard, once. */
  passButtons(entry, message, context) {
    if (entry.claimed) return { note: L(`${LANG}.Security.Pass.Loaded`), actions: [] };
    return [{
      label: L(`${LANG}.Security.Pass.Load`), icon: "fa-solid fa-id-card-clip", primary: true,
      run: async () => {
        const res = await Socket.ask("secClaim", { message: message.id });
        if (!res?.ok) ui.notifications.warn(L(`${LANG}.Security.Pass.LoadFailed`));
      }
    }];
  },

  /** GM's client: the pass in a letter goes onto a shard in its reader's gear, once. */
  async _claim(data, userId) {
    const entry = Mail.entry(data?.message);
    const actor = game.actors?.get?.(entry?.to);
    const user = game.users?.get?.(userId) ?? null;
    if (!entry || entry.kind !== "pass" || entry.claimed || !actor) return { ok: false };
    if (!user || !(user.isGM || actor.testUserPermission?.(user, "OWNER"))) return { ok: false };
    await Mail.note(data.message, { claimed: true });
    const item = await this.makePass(entry.key, { actor, scene: game.scenes?.get?.(entry.scene) ?? null, by: entry.by });
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
    return { ok: !!item };
  },

  /**
   * Work a device from anywhere (a card's button, the Deep Dive screen): switch it, or reprogram it.
   * @param {"toggle"|"turn"} what
   */
  async operate(actor, sceneId, tileId, what = "toggle") {
    if (!actor?.isOwner) return ui.notifications?.warn(L(`${LANG}.Error.NotOwner`));
    // A piloted token (a drone on the node): its switch takes the controls; there's nothing to reprogram.
    if (!this.device(game.scenes?.get?.(sceneId), tileId) && game.scenes?.get?.(sceneId)?.tokens?.get?.(tileId)) return what === "turn" ? ui.notifications?.warn(L(`${LANG}.Security.Error.NotYours`)) : Pilot.wheel(actor, sceneId, tileId);
    if (!Socket.ready()) return null;
    const res = await Socket.request(what === "turn" ? "secTurn" : "secToggle", { scene: sceneId, tile: tileId, token: actor.getActiveTokens?.().find((t) => t.document?.parent?.id === sceneId)?.id ?? null, actor: actor.id });
    if (!res) ui.notifications?.warn(L(`${LANG}.Security.Error.NotYours`));
    return res;
  },

  /**
   * GM's client: whoever runs a device's node reprograms it (or sets it back). Reprogrammed, a
   * turret, blade or trap goes for everyone but them and the players' characters.
   */
  async _turn(data, userId) {
    const { doc, dev } = this.who(data, userId);
    if (!doc || !dev || dev.d.kind === "camera" || !dev.d.controllers.includes(doc.actor.id)) return null;
    const turned = !dev.d.turned;
    await this.save(dev.doc, { ...dev.d, turned, lock: "" });
    this.fx({ kind: "hacked", tile: dev.id, sound: "secHacked" });
    await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${turned ? "Turned" : "Unturned"}`, { name: esc(doc.name ?? ""), device: esc(dev.name) }), kicker: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, tone: "cyan", body: `<p>${L(`${LANG}.Security.Card.${turned ? "TurnedText" : "UnturnedText"}`)}</p>`, whisper: this.watchers(dev) });
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
    return { turned };
  },

  /** GM's client: whoever holds a pass or the node switches a device on or off. */
  async _toggle(data, userId) {
    const { doc, dev } = this.who(data, userId);
    if (!doc || !dev || !this.cleared(dev.d, doc.actor)) return null;
    await this.save(dev.doc, { ...dev.d, on: !dev.d.on });
    this.fx({ kind: "off", tile: dev.id, sound: dev.d.on ? "secOff" : "secOn" });
    // Worked from a card or the Deep Dive: say so, to whoever watches it.
    if (doc.remote) await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${dev.d.on ? "SwitchedOff" : "SwitchedOn"}`, { name: esc(doc.name ?? ""), device: esc(dev.name) }), kicker: L(`${LANG}.Security.Kind.${dev.d.kind}`), img: `${ART}/${dev.d.kind}.svg`, tone: "cyan", whisper: this.watchers(dev) });
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
    return { on: !dev.d.on };
  },

  /* ---------------------------------------- */
  /*  Looking through a camera                */
  /* ---------------------------------------- */

  /** The cameras this player may look through: the GM all of them, a player the ones a character of theirs has a pass to or runs. */
  cameras(scene = canvas?.scene) {
    const mine = (game.actors ?? []).filter((a) => a.isOwner);
    return this.devices(scene).filter((dev) => hasEyes(dev.d) && working(dev.d) && (game.user?.isGM || mine.some((a) => this.cleared(dev.d, a))));
  },

  /** Look through a camera: its field of view lit up as this player's own, the view moved to it, a frame over the screen. */
  view(id = null) {
    // A token this player pilots: its own eyes.
    const unit = id ? canvas?.tokens?.get?.(id) : null;
    if (unit && Pilot.mine(unit.document)) return Pilot.look(unit);
    const cams = this.cameras();
    const dev = cams.find((c) => c.id === id) ?? cams[0];
    if (!dev) return false;
    this.dropSource();
    const g = this.grid();
    const origin = centreOf(dev.tile);
    const back = this.feed?.back ?? { ...(canvas.scene?._viewPosition ?? {}) };
    // Whose eyes: a token of theirs here, or (watching from somewhere else) the camera's own token, or the camera itself.
    const viewer = canvas.tokens?.controlled?.[0] ?? canvas.tokens?.placeables?.find((t) => t.isOwner) ?? this.body(canvas.scene, dev.id)?.object ?? (canvas.tiles?.get?.(dev.id) ? this.onlooker(dev) : null);
    if (viewer) this._source = this.eye(SOURCE_ID, viewer, { x: origin.x, y: origin.y, elevation: viewer.document?.elevation ?? 0, radius: (dev.d.range / g.distance) * g.size, externalRadius: 0, angle: dev.d.angle, rotation: dev.tile.rotation, visionMode: "basic", blinded: false, disabled: false });
    this.feed = { id: dev.id, back };
    canvas.animatePan?.({ x: origin.x, y: origin.y, duration: 450 });
    Core.sound("secCamOn");
    this.frame(dev, cams);
    this.draw();
    return true;
  },

  /**
   * A camera as something that sees, for one with no token standing in for it: Foundry asks whose
   * eyes a point of view is for how they see (a Tile can't answer, and sight on the scene would stop).
   */
  onlooker(dev) {
    const g = this.grid();
    const doc = {
      id: dev.id, name: dev.name, flags: {}, actor: null, elevation: Number(dev.tile?.elevation) || 0, hasStatusEffect: () => false,
      detectionModes: [{ id: "basicSight", enabled: true, range: dev.d.range }, { id: "lightPerception", enabled: true, range: Infinity }]
    };
    return { id: dev.id, document: doc, isPreview: false, getLightRadius: (units) => (units === Infinity ? Infinity : (units / g.distance) * g.size) };
  },

  /**
   * A field of view lit up as this player's own: a vision source of Foundry's, by an id, on a
   * placeable (a camera's, or a piloted token's). Null when there's no canvas to see on.
   */
  eye(sourceId, viewer, data, { refresh = true } = {}) {
    const Cls = foundry?.canvas?.sources?.PointVisionSource ?? CONFIG?.Canvas?.visionSourceClass;
    if (!viewer || !Cls) return null;
    try {
      const src = new Cls({ sourceId, object: viewer });
      src.initialize(data);
      if (typeof src.add === "function") src.add();
      else canvas.effects?.visionSources?.set?.(sourceId, src);
      if (refresh) canvas.perception?.update?.({ initializeVisionModes: true, refreshVision: true, refreshLighting: true });
      return src;
    } catch (err) {
      console.warn(`${MODULE_ID} | security: no view through it`, err);
      return null;
    }
  },

  dropEye(src, sourceId, { refresh = true } = {}) {
    if (!src) return;
    try {
      // destroy: taking it off the canvas alone would leave what it draws with in memory.
      (src.destroy ?? src.remove)?.call(src);
      canvas?.effects?.visionSources?.delete?.(sourceId);
      if (refresh) canvas?.perception?.update?.({ initializeVisionModes: true, refreshVision: true, refreshLighting: true });
    } catch {
      /* gone with the canvas */
    }
  },

  dropSource() {
    const s = this._source;
    this._source = null;
    this.dropEye(s, SOURCE_ID);
  },

  stopView() {
    const feed = this.feed;
    this.feed = null;
    // Watched from another scene: go back to it.
    const home = this.home;
    this.home = null;
    if (feed && home && home !== canvas?.scene?.id) this.goTo(home).catch(() => null);
    this.dropSource();
    globalThis.document?.getElementById?.("ncm-cam")?.remove();
    if (feed?.back && Number.isFinite(feed.back.x)) canvas?.animatePan?.({ x: feed.back.x, y: feed.back.y, scale: feed.back.scale, duration: 350 });
    if (feed) this.draw();
  },

  /* ---------------------------------------- */
  /*  Feeds from anywhere                     */
  /* ---------------------------------------- */

  /** The cameras a character can look through, on every scene: [{ scene, sceneName, tile, name }]. */
  feeds(actor) {
    if (!this.on || !actor) return [];
    return this.everywhere()
      .filter((dev) => hasEyes(dev.d) && working(dev.d) && this.cleared(dev.d, actor))
      .map((dev) => ({ scene: dev.doc.parent?.id ?? "", sceneName: dev.doc.parent?.name ?? "", tile: dev.id, name: dev.name }));
  },

  /** Put this client on a scene: the GM by viewing it, a player by asking the GM to bring them. */
  async goTo(sceneId, tileId = null) {
    const scene = game.scenes?.get?.(sceneId);
    if (!scene) return false;
    if (game.user?.isGM) return !!(await scene.view());
    const res = await Socket.ask("secFeed", { scene: sceneId, tile: tileId });
    return !!res?.ok;
  },

  /**
   * Look through a camera on any scene (a netrunner in a Deep Dive, a guard at a desk): this
   * client is taken to the camera's scene, the feed opens there, and leaving it brings them back.
   */
  async watch(sceneId, tileId) {
    if (canvas?.scene?.id === sceneId) return this.view(tileId);
    this.pending = { scene: sceneId, tile: tileId, home: canvas?.scene?.id ?? null };
    const ok = await this.goTo(sceneId, tileId);
    if (!ok) {
      this.pending = null;
      ui.notifications?.warn(L(`${LANG}.Security.Cam.NoFeed`));
    }
    return ok;
  },

  /** The scene is up: open the feed that brought this client here. */
  arrived() {
    const p = this.pending;
    if (!p || p.scene !== canvas?.scene?.id) return false;
    this.pending = null;
    if (!this.view(p.tile)) return false;
    this.home = p.home;
    return true;
  },

  /**
   * GM's client: bring a player to a scene. To a camera's: one a character of theirs can look
   * through. With no camera: back to the active scene, or one a token of theirs stands on.
   */
  async _feed(data, userId) {
    const user = game.users?.get?.(userId) ?? null;
    const scene = game.scenes?.get?.(data?.scene);
    if (!user || !scene) return { ok: false };
    const mine = (game.actors ?? []).filter((a) => a.testUserPermission?.(user, "OWNER"));
    const dev = data.tile ? this.device(scene, data.tile) : null;
    const may = dev
      ? hasEyes(dev.d) && working(dev.d) && mine.some((a) => this.cleared(dev.d, a))
      // (a unit they pilot is theirs while they do: a token of their own like any other)
      : !!scene.active || [...(scene.tokens ?? [])].some((t) => mine.some((a) => a.id === (t.actorId ?? t.actor?.id)) || Rights.may(userId, t));
    if (!user.isGM && !may) return { ok: false };
    game.socket?.emit?.("pullToScene", scene.id, user.id);
    return { ok: true };
  },

  /** The frame over the screen while looking through a camera: its name, a REC light, and the way to the next one or out. */
  frame(dev, cams) {
    const root = globalThis.document;
    if (!root?.body) return;
    root.getElementById("ncm-cam")?.remove();
    const el = root.createElement("div");
    el.id = "ncm-cam";
    const i = cams.findIndex((c) => c.id === dev.id);
    el.innerHTML = `<div class="ncm-cam-scan"></div><div class="ncm-cam-top"><span class="ncm-cam-rec"></span> REC <b>${esc(dev.name)}</b><small>${i + 1}/${cams.length}</small></div>
      <div class="ncm-cam-bar"><button type="button" data-cam="prev"><i class="fa-solid fa-chevron-left"></i></button><button type="button" data-cam="exit"><i class="fa-solid fa-xmark"></i> ${L(`${LANG}.Security.Cam.Exit`)}</button><button type="button" data-cam="next"><i class="fa-solid fa-chevron-right"></i></button></div>`;
    el.addEventListener("click", (ev) => {
      const what = ev.target?.closest?.("[data-cam]")?.dataset?.cam;
      if (what === "exit") this.stopView();
      else if (what) this.view(cams[(i + (what === "next" ? 1 : cams.length - 1)) % cams.length]?.id);
    });
    root.body.appendChild(el);
  },

  /* ---------------------------------------- */
  /*  Effects                                 */
  /* ---------------------------------------- */

  /** Play a device's effect on every client. */
  fx(data) {
    const full = { ...data, scene: canvas?.scene?.id };
    Socket.broadcast("secFx", full);
    this.fxLocal(full);
  },

  /** JB2A pieces by what happened; each falls back to nothing when it isn't installed. */
  fxLocal({ kind, tile, token, sound, voice, scene }) {
    try {
      if (!this.on || (scene && scene !== canvas?.scene?.id)) return;
      if (voice && Settings.get("securityVoices") !== false) Core.sound(voice);
      if (sound) setTimeout(() => Core.sound(sound), voice ? 500 : 0);
      if (!Core.on || !Core.sequencer) return;
      const dev = this.device(canvas.scene, tile);
      const tok = token ? canvas.tokens?.get?.(token) : null;
      if (!dev || (dev.tile.hidden && !game.user?.isGM && kind === "spot")) return;
      const at = centreOf(dev.tile);
      const pick = (bases, wanted = []) => Core.jb2a(bases, wanted);
      const seq = new Sequence({ moduleName: MODULE_ID, softFail: true });
      const beam = (file, o = {}) => file && tok && seq.effect().file(file).atLocation(at).stretchTo(tok).delay(o.delay ?? 0).repeats(o.repeats ?? 1, o.gap ?? 120);
      const burst = (file, where, scale = 1, o = {}) => file && seq.effect().file(file).atLocation(where).scaleToObject?.(scale).opacity(o.opacity ?? 1).belowTokens(!!o.below).delay(o.delay ?? 0);
      const on = tok ?? at;
      switch (kind) {
        case "spot":
          burst(pick(["jb2a.ui.indicator", "jb2a.markers.02", "jb2a.impact.004"], ["yellow", "bluewhite", "blue"]), on, 1.5);
          break;
        case "shot":
          beam(pick(["jb2a.bullet.01", "jb2a.bullet.Snipe", "jb2a.lasershot"], ["orange", "blue", "green"]), { delay: 500, repeats: 3 });
          break;
        case "flame":
          beam(pick(["jb2a.breath_weapons.fire.line", "jb2a.burning_hands.01", "jb2a.fire_bolt"], ["orange"]), { delay: 400 });
          break;
        case "slash":
          burst(pick(["jb2a.melee_generic.slashing.one_handed", "jb2a.melee_generic.slash", "jb2a.sword.melee.01"], ["white", "blue"]), on, 2, { delay: 300 });
          break;
        case "electric":
          burst(pick(["jb2a.static_electricity.03", "jb2a.static_electricity.01", "jb2a.chain_lightning.secondary"], ["blue"]), on, 1.6);
          break;
        case "laser":
          burst(pick(["jb2a.impact.011", "jb2a.impact.004"], ["red", "orange"]), on, 1.4);
          break;
        case "punchers":
          burst(pick(["jb2a.impact.ground_crack", "jb2a.impact.008", "jb2a.impact.004"], ["orange", "white", "blue"]), on, 2);
          break;
        case "tipFloor":
          burst(pick(["jb2a.impact.ground_crack.still_frame", "jb2a.impact.ground_crack", "jb2a.smoke.puff.centered"], ["grey", "orange"]), at, 1.2, { below: true });
          break;
        case "stunPanel":
          burst(pick(["jb2a.impact.003", "jb2a.explosion.01", "jb2a.impact.004"], ["blue", "bluewhite", "orange"]), at, 5);
          break;
        case "sleepGas":
        case "bloodSwarm":
          burst(pick(["jb2a.fog_cloud.01", "jb2a.fog_cloud.1", "jb2a.smoke.puff.centered"], kind === "bloodSwarm" ? ["red", "white"] : ["green", "white"]), at, 1, { opacity: 0.75 });
          break;
        case "goop":
        case "tanglefoot":
        case "slipFloor":
          burst(pick(["jb2a.liquid.splash", "jb2a.grease", "jb2a.smoke.puff.centered"], ["green", "blue", "grey"]), on, 1.5, { below: true });
          break;
        case "hacked":
          burst(pick(["jb2a.static_electricity.02", "jb2a.token_border.circle.static", "jb2a.impact.004"], ["blue", "green"]), at, 1.5);
          break;
        case "off":
          burst(pick(["jb2a.smoke.puff.centered", "jb2a.static_electricity.01"], ["grey", "blue"]), at, 1.2);
          break;
        default:
      }
      seq.play();
    } catch (err) {
      console.warn(`${MODULE_ID} | security effect ${kind}`, err);
    }
  },

  /* ---------------------------------------- */
  /*  Drawn on the map                        */
  /* ---------------------------------------- */

  clear() {
    const l = this.layer;
    this.layer = null;
    try {
      l?.parent?.removeChild(l);
      l?.destroy({ children: true });
    } catch {
      /* gone with the canvas */
    }
  },

  /** Each device this player can see: its field of view (who's in it turns it yellow), and for the GM its name and state. */
  draw() {
    this.clear();
    if (!this.on || !canvas?.ready || typeof PIXI === "undefined") return 0;
    const gm = !!game.user?.isGM;
    const mine = (game.actors ?? []).filter((a) => a.isOwner);
    const layer = new PIXI.Container();
    layer.eventMode = "none";
    let n = 0;
    const g = this.grid();
    for (const dev of this.devices()) {
      if (dev.tile.hidden && !gm) continue;
      const k = KINDS[dev.d.kind];
      const at = centreOf(dev.tile);
      const live = working(dev.d);
      const own = mine.some((a) => this.cleared(dev.d, a));
      if (k.watch === "cone" && live) {
        const seen = (canvas.tokens?.placeables ?? []).some((t) => t.actor && t.visible !== false && !this.isDevice(t) && !this.cleared(dev.d, t.actor) && this.noticed(dev, t.document));
        const color = seen ? COLORS.seen : own ? COLORS.mine : COLORS[dev.d.kind] ?? COLORS.camera;
        const poly = this.poly(dev);
        const pts = poly?.points?.length ? poly.points : conePoints(at, dev.tile.rotation, dev.d.angle, (dev.d.range / g.distance) * g.size);
        const cone = new PIXI.Graphics();
        const watching = this.feed?.id === dev.id;
        cone.beginFill(color, watching ? 0.05 : seen ? 0.2 : 0.11).lineStyle(2, color, 0.55).drawPolygon(pts).endFill();
        layer.addChild(cone);
        // The GM also sees everything a swivel mount can reach.
        if (gm && dev.d.traverse > 0) {
          const reach = new PIXI.Graphics();
          reach.lineStyle(1, color, 0.3).drawPolygon(conePoints(at, dev.d.home ?? dev.tile.rotation, Math.min(360, dev.d.traverse + dev.d.angle), (dev.d.range / g.distance) * g.size, 48));
          layer.addChild(reach);
        }
        n += 1;
      }
      if (gm || own) {
        const state = !dev.d.on ? L(`${LANG}.Security.Off`) : dev.d.hpMax > 0 && dev.d.hp <= 0 ? L(`${LANG}.Security.Destroyed`) : dev.d.spent ? L(`${LANG}.Security.Spent`) : "";
        const words = [dev.name, gm && dev.d.hpMax > 0 ? `${dev.d.hp}/${dev.d.hpMax}` : "", state, gm && dev.tile.hidden ? L(`${LANG}.Security.Hidden`) : "", dev.d.controllers.length ? "⛓" : ""].filter(Boolean).join(" · ");
        const text = new PIXI.Text(words, { fontFamily: globalThis.CONFIG?.canvasTextStyle?.fontFamily ?? "Signika", fontSize: 13, fontWeight: "bold", fill: live ? (own && !gm ? COLORS.mine : COLORS.camera) : COLORS.off, stroke: 0x000000, strokeThickness: 4, align: "center" });
        text.anchor.set(0.5, 0);
        text.position.set(at.x, dev.tile.y + dev.tile.height + 2);
        layer.addChild(text);
        n += 1;
      }
    }
    n += Pilot.labels(layer);
    if (!n) {
      layer.destroy();
      return 0;
    }
    (canvas.interface ?? canvas.stage).addChild(layer);
    this.layer = layer;
    return n;
  },

  /* ---------------------------------------- */
  /*  The GM's tools                          */
  /* ---------------------------------------- */

  /** GM: put a new device on the map (in the middle of the view), on a Tile with its own art. */
  async place(kind, { x = null, y = null, hidden = null } = {}) {
    if (!game.user?.isGM || !canvas?.scene || !KINDS[kind]) return null;
    const k = KINDS[kind];
    const g = this.grid();
    const squares = k.watch === "cone" || kind === "stunPanel" ? 1 : 2;
    const size = g.size * squares;
    const mid = { x: x ?? canvas.stage?.pivot?.x ?? canvas.dimensions.width / 2, y: y ?? canvas.stage?.pivot?.y ?? canvas.dimensions.height / 2 };
    const snap = (v) => Math.round((v - size / 2) / g.size) * g.size;
    const [doc] = await canvas.scene.createEmbeddedDocuments("Tile", [{
      x: snap(mid.x), y: snap(mid.y), width: size, height: size, rotation: 0, hidden: hidden ?? k.spot > 0,
      texture: { src: `${ART}/${kind}.svg` },
      flags: { [MODULE_ID]: { [SECURITY_FLAG]: cleanDevice({ kind }) } }
    }]);
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
    return doc ?? null;
  },

  /**
   * GM: the Security window. With a device's Tile selected: its settings. Otherwise: pick a kind
   * and it's put on the map; a plain Tile selected becomes that device and keeps its own art.
   */
  async open() {
    if (!game.user?.isGM || !canvas?.scene) return null;
    const picked = canvas.tiles?.controlled?.[0]?.document ?? null;
    // Tokens selected and no Tile: tie them to a Control Node, or put a device down after all.
    const units = picked || !Pilot.on ? [] : (canvas.tokens?.controlled ?? []).filter((t) => !this.isDevice(t));
    if (units.length) {
      const pick = await Compat.DialogV2.wait({
        window: { title: L(`${LANG}.Security.Tool`) },
        content: `<p>${L(`${LANG}.Security.Pilot.Choose`, { count: units.length })}</p>`,
        buttons: [
          { action: "units", label: L(`${LANG}.Security.Pilot.ChooseUnits`), icon: "fa-solid fa-network-wired", default: true },
          { action: "device", label: L(`${LANG}.Security.Pilot.ChooseDevice`), icon: "fa-solid fa-video" }
        ],
        rejectClose: false
      });
      if (pick === "units") return Pilot.linkDialog(units);
      if (pick !== "device") return null;
    }
    const now = picked ? cleanDevice(picked.flags?.[MODULE_ID]?.[SECURITY_FLAG]) : null;
    const d = now ?? cleanDevice({ kind: "camera" });
    const unit = this.unit();
    const sel = (name, options, value) => `<select name="${name}">${options.map(([v, text]) => `<option value="${v}"${v === value ? " selected" : ""}>${esc(text)}</option>`).join("")}</select>`;
    const row = (key, input, hint = "") => `<div class="form-group"><label>${L(`${LANG}.Security.Form.${key}`, { unit })}</label><div class="form-fields">${input}</div>${hint ? `<p class="hint">${hint}</p>` : ""}</div>`;
    const content = `<div class="ncm-levels ncm-security-form">
      <p class="hint">${L(`${LANG}.Security.Form.${now ? "IntroEdit" : picked ? "IntroTile" : "IntroNew"}`)}</p>
      ${row("Kind", sel("kind", KIND_IDS.map((k) => [k, `${L(`${LANG}.Security.Kind.${k}`)} (${L(`${LANG}.Security.Group.${KINDS[k].group}`)})`]), d.kind))}
      ${row("Name", `<input type="text" name="name" value="${esc(d.name)}" placeholder="CAM 01">`)}
      ${row("On", `<input type="checkbox" name="on"${d.on ? " checked" : ""}>`)}
      ${row("Hp", `<input type="number" name="hp" value="${now ? d.hp : ""}" min="0" step="1" placeholder="${L(`${LANG}.Security.Form.ByKind`)}">`, L(`${LANG}.Security.Form.HpHint`))}
      ${row("Range", `<input type="number" name="range" value="${now ? d.range : ""}" min="0" step="1" placeholder="${L(`${LANG}.Security.Form.ByKind`)}">`, L(`${LANG}.Security.Form.RangeHint`))}
      ${row("Angle", `<input type="number" name="angle" value="${now ? d.angle : ""}" min="5" max="360" step="5" placeholder="${L(`${LANG}.Security.Form.ByKind`)}">`, L(`${LANG}.Security.Form.AngleHint`))}
      ${row("Traverse", `<input type="number" name="traverse" value="${now ? d.traverse : ""}" min="0" max="360" step="5" placeholder="${L(`${LANG}.Security.Form.ByKind`)}">`, L(`${LANG}.Security.Form.TraverseHint`))}
      ${row("Node", `<input type="number" name="node" value="${now ? d.node : ""}" min="1" step="1" placeholder="${L(`${LANG}.Security.Form.ByKind`)}">`, L(`${LANG}.Security.Form.NodeHint`))}
      ${row("Weapon", sel("weapon", Object.keys(WEAPONS).map((w) => [w, L(`${LANG}.Security.Weapon.${w}`)]), d.weapon || "assaultRifle"), L(`${LANG}.Security.Form.WeaponHint`))}
      ${row("Depth", `<input type="number" name="depth" value="${now ? d.depth : ""}" min="0" step="1" placeholder="6"> <label class="checkbox"><input type="checkbox" name="spikes"${d.spikes ? " checked" : ""}> ${L(`${LANG}.Security.Form.Spikes`)}</label>`, L(`${LANG}.Security.Form.DepthHint`))}
      ${row("Key", `<input type="text" name="key" value="${esc(d.key)}" maxlength="80" placeholder="arasaka:lobby"> <label class="checkbox"><input type="checkbox" name="keyAll"> ${L(`${LANG}.Security.Form.KeyAll`)}</label> <label class="checkbox"><input type="checkbox" name="keyShard"> ${L(`${LANG}.Security.Form.KeyShard`)}</label>`, L(`${LANG}.Security.Form.KeyHint`))}
${row("Arch", sel("archAt", this.archChoices(d), `${d.arch}|${d.archFloor}`), [L(`${LANG}.Security.Form.ArchHint`), Pilot.unitsHint(d)].filter(Boolean).join(" "))}
      ${d.passes.length ? `<p><label class="checkbox"><input type="checkbox" name="clearPasses"> ${L(`${LANG}.Security.Form.ClearPasses`, { names: esc(d.passes.map((id) => game.actors?.get?.(id)?.name).filter(Boolean).join(", ")) })}</label></p>` : ""}
      ${now ? `<p><label class="checkbox"><input type="checkbox" name="rearm"> ${L(`${LANG}.Security.Form.Rearm`)}</label> <label class="checkbox"><input type="checkbox" name="remove"> ${L(`${LANG}.Security.Form.Remove`)}</label></p>` : ""}
    </div>`;
    const got = await Compat.DialogV2.prompt({
      window: { title: L(`${LANG}.Security.Tool`) },
      position: { width: 520 },
      content,
      ok: {
        label: L(`${LANG}.Levels.Save`),
        callback: (event, button) => {
          const f = button.form.elements;
          const opt = (name) => (f[name].value === "" ? undefined : Number(f[name].value));
          return { kind: f.kind.value, name: f.name.value, on: f.on.checked, hp: opt("hp"), range: opt("range"), angle: opt("angle"), traverse: opt("traverse"), node: opt("node"), weapon: f.weapon.value, depth: opt("depth"), spikes: f.spikes.checked, ...(f.clearPasses?.checked ? { passes: [] } : {}), arch: f.archAt.value.split("|")[0], archFloor: f.archAt.value.split("|")[1] ?? "", key: f.key.value.trim(), keyAll: f.keyAll.checked, keyShard: f.keyShard.checked, rearm: !!f.rearm?.checked, remove: !!f.remove?.checked };
        }
      },
      rejectClose: false
    });
    if (!got) return null;
    if (now && got.remove) {
      await picked.unsetFlag(MODULE_ID, SECURITY_FLAG);
      Hooks.callAll(`${MODULE_ID}.fxChanged`);
      return null;
    }
    const sameKind = now && now.kind === got.kind;
    const given = Object.fromEntries(Object.entries(got).filter(([k, v]) => v !== undefined && !["rearm", "remove", "keyAll", "keyShard"].includes(k)));
    // HP typed above what it had: that's its new full HP. Rearmed: full again, nobody on its node, ready to fire.
    const full = Math.max(sameKind ? now.hpMax : KINDS[got.kind].hp, got.hp ?? 0);
    const next = cleanDevice({ ...(sameKind ? now : {}), ...given, hpMax: full, lock: "", ...(got.rearm ? { hp: got.hp ?? full, controllers: [], spent: false } : {}) });
    const doc = picked ?? (await this.place(got.kind));
    if (!doc) return null;
    await this.save(doc, next);
    // One tag for the whole site, and a shard of it to hand out.
    if (got.keyAll && next.key) for (const dev of this.devices(doc.parent)) if (dev.id !== doc.id && dev.d.key !== next.key) await this.save(dev.doc, { ...dev.d, key: next.key });
    if (got.keyShard) {
      const key = next.key || this.keyFor({ d: next, doc });
      if (!next.key) await this.save(doc, { ...next, key });
      const item = await this.makePass(key, { scene: doc.parent });
      if (item) ui.notifications.info(L(`${LANG}.Security.Pass.Made`, { name: item.name }));
    }
    // Hung off an architecture someone is already inside: theirs now, if they hold its node.
    await this.syncDives();
    // Rearmed or moved to another node: the drones on it follow.
    await Pilot.sync();
    return doc;
  }
};
