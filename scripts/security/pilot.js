import { MODULE_ID, LANG, NEON_HOME_ID } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { CPR } from "../cpr.js";
import { Cards } from "../combat/cards.js";
import { Hack } from "../hack/hack.js";
import * as HackRules from "../hack/rules.js";
import { L, esc, debounce } from "../util.js";
import { Security } from "./security.js";
import { beats, runBy, nodeFloors, trimDive } from "./security-data.js";
import { NODE_FLAG, PILOT_FLAG, GRANT_FLAG, OWNER, UNIT_NODE_DV, cleanLink, cleanPilot, holders, sameNode, choosePilot, stillBarred, granted, priorLevels, restoreUpdate, stampOf, netActions, FIELD_NET_FLAG, fieldKey, fieldNet } from "./pilot-data.js";

const ART = `modules/${MODULE_ID}/assets/security`;
/** How near a deck has to be to a unit to take its node in the field, in m/yds (as for a device). */
const NET_REACH = 20;
/** How far a unit sees for its pilot when its token has no sight range of its own (a camera's reach). */
const EYE_RANGE = 20;
const MARK = { [MODULE_ID]: { pilot: true } };
const eyeId = (tokenId) => `${MODULE_ID}.pilot.${tokenId}`;
const clone = (v) => (v === null || v === undefined ? null : JSON.parse(JSON.stringify(v)));

/**
 * Piloted units (2070 Core Rules ch.10, Hacking Things): the GM ties a token (a drone, an android,
 * any NPC) to a Control Node, as a security device's Tile is. Whoever holds that node, taken in the
 * field with a deck or held from a Deep Dive, pilots it until they lose the node:
 *
 * - **The token is theirs**: the GM's client gives the runner's player Owner of that one token
 *   (an unlinked token's own ownership override, so the actor's other tokens stay the GM's; a
 *   linked token's actor), and takes it back when control ends, after a reload, on a scene change
 *   and with the setting off. Nothing else changes hands, and no token is hidden from anyone.
 * - **It costs NET Actions**: each roll from the Action HUD, and its moves once a Turn. From a Deep
 *   Dive they come off the dive's Turn, as its Operate does; in the field the card says so and the
 *   table counts. It keeps its own place in Initiative.
 * - **Its eyes are theirs**: the pilot's client sees what it sees, as through a camera.
 */
export const Pilot = {
  /** This client's views through its units' eyes: token id -> vision source. */
  eyes: new Map(),
  syncing: false,
  again: false,

  get on() {
    return Security.on && Settings.get("securityPilots") !== false;
  },

  init() {
    for (const [action, fn] of Object.entries({ secPilotTake: "_take", secPilotLet: "_let", secPilotSpend: "_spend" })) Socket.on(action, (data, userId) => this[fn](data, userId));
    // Everything handed out is checked again on load, on every scene, and whenever the setting moves.
    Hooks.once("ready", () => this.later());
    for (const h of ["canvasReady", `${MODULE_ID}.securityPilots`]) Hooks.on(h, () => { this.later(); });
    Hooks.on("updateScene", (doc, changed) => {
      if ("active" in (changed ?? {})) this.later();
    });
    // A unit's HP: at 0 it's destroyed and its pilot lets go; brought back up, its node's holder has it again.
    Hooks.on("updateActor", (actor, changed, options) => {
      if (!Compat.isActiveGM || options?.[MODULE_ID]?.pilot || changed?.system?.derivedStats?.hp?.value === undefined) return;
      if (this.touches(actor)) this.later();
    });
    Hooks.on("deleteToken", (doc) => {
      if (Compat.isActiveGM) Security.queue(() => this.gone(doc));
    });
    Hooks.on("updateToken", (doc, changed, options, userId) => {
      if (!Compat.isActiveGM || !("x" in (changed ?? {}) || "y" in (changed ?? {}))) return;
      if (this.of(doc)) Security.queue(() => this.moved(doc, userId));
    });
    // A dive with no NET Actions left this Turn can't start the unit's move (as Neon At Home refuses the Action).
    Compat.onPreMove((doc, changes) => this.mayMove(doc, changes)); // may cancel
    // The pilot's own client: its eyes, following it.
    const look = debounce(() => this.see(), 60);
    Hooks.on("updateToken", (doc, changed) => {
      const f = changed?.flags?.[MODULE_ID];
      if (this.eyes.has(doc.id) || (f && (PILOT_FLAG in f || `-=${PILOT_FLAG}` in f)) || ("x" in (changed ?? {}) || "y" in (changed ?? {}) || "rotation" in (changed ?? {})) && this.mine(doc)) look();
    });
    Hooks.on("canvasReady", () => { look(); });
    Hooks.on(`${MODULE_ID}.securityPilots`, () => look());
    Hooks.on("canvasTearDown", () => this.blind());
    Hooks.on("renderTokenHUD", (hud, html) => this.hud(hud, html));
  },

  /** Check every unit again, after whatever is under way (GM's client). */
  later() {
    if (Compat.isActiveGM) Security.queue(() => this.sync());
  },

  /* ---------------------------------------- */
  /*  Reading                                 */
  /* ---------------------------------------- */

  doc: (token) => token?.document ?? token ?? null,

  /** A token's link to a Control Node, or null. */
  link(token) {
    return cleanLink(this.doc(token)?.flags?.[MODULE_ID]?.[NODE_FLAG]);
  },

  /** Who pilots a token now, or null. */
  of(token) {
    return cleanPilot(this.doc(token)?.flags?.[MODULE_ID]?.[PILOT_FLAG]);
  },

  /** Does this player pilot the token? */
  mine(token) {
    return !!this.of(token)?.users.includes(game.user?.id);
  },

  /** Is a token whole: no HP to lose, or some left. */
  alive(doc) {
    const hp = CPR.hp(doc?.actor);
    return !(hp.max > 0 && hp.value <= 0);
  },

  /** The scene the players are on (where units are handed out). */
  activeScene() {
    return game.scenes?.active ?? (game.scenes?.[Symbol.iterator] ? [...game.scenes] : []).find((s) => s.active) ?? null;
  },

  /** Every token tied to a node or piloted, on every scene: [{ scene, doc }]. */
  units() {
    const out = [];
    const scenes = game.scenes?.[Symbol.iterator] ? [...game.scenes] : [];
    for (const scene of scenes) {
      for (const doc of scene.tokens ?? []) {
        const f = doc.flags?.[MODULE_ID];
        if (f?.[NODE_FLAG] || f?.[PILOT_FLAG]) out.push({ scene, doc });
      }
    }
    return out;
  },

  /** Is this actor (or its token) a unit someone pilots? */
  touches(actor) {
    if (this.of(actor?.token)) return true;
    return this.units().some(({ doc }) => doc.actorLink && (doc.actorId ?? doc.actor?.id) === actor?.id);
  },

  /** The players a runner's units go to: everyone but the GMs who owns the runner. */
  usersOf(actor) {
    return (game.users ?? []).filter((u) => !u.isGM && actor?.testUserPermission?.(u, "OWNER")).map((u) => u.id);
  },

  /**
   * What decides who holds a node: the devices everywhere, the dives under way (less the floors
   * Neon At Home's record gives someone else), and that record: who still holds a node after their dive.
   */
  world() {
    const devices = Security.everywhere().map((dev) => dev.d);
    const held = Security.homeHolds();
    const dives = [...(game.actors ?? [])].filter((a) => a.flags?.[NEON_HOME_ID]?.dive).map((a) => ({ actor: a.id, dive: trimDive(a.flags[NEON_HOME_ID].dive, a.id, held) }));
    const links = this.units().map(({ doc }) => this.link(doc)).filter(Boolean);
    return { devices, dives, links, held };
  },

  /** The architecture's name and floor a link answers to, for the GM. */
  where(link) {
    if (!link) return "";
    const arch = Security.archs().find((i) => i.uuid === link.arch);
    const floor = link.archFloor ? nodeFloors(arch).find((f) => f.key === link.archFloor) : null;
    return L(`${LANG}.Security.Pilot.Where`, { arch: arch?.name ?? "?", floor: floor ? `${floor.depth}${floor.branch.toUpperCase()}` : link.archFloor || L(`${LANG}.Security.Pilot.AnyNode`) });
  },

  /** The tokens a Control Node floor of an architecture runs, on every scene. */
  unitsAt(archUuid, floor) {
    return this.units().filter(({ doc }) => {
      const link = this.link(doc);
      return link && (floor ? runBy(link, archUuid, floor) : link.arch === archUuid);
    });
  },

  /**
   * For the Deep Dive screen, in the shape of a device (see Security.devicesOn): the units a Control
   * Node floor runs. "Look" looks through its eyes; the switch takes the controls (the view moves
   * to it and it's selected). There's nothing to reprogram.
   */
  unitsOn(archUuid, floor, actor = null) {
    if (!this.on) return [];
    return this.unitsAt(archUuid, floor).map(({ scene, doc }) => {
      const p = this.of(doc);
      const alive = this.alive(doc);
      return {
        scene: scene.id ?? "", sceneName: scene.name ?? "", tile: doc.id, token: doc.id, unit: true, name: doc.name ?? "", kind: "unit",
        kindLabel: L(`${LANG}.Security.Pilot.Kind`), img: doc.texture?.src || `${ART}/turret.svg`, working: alive, on: alive,
        held: !!actor && p?.actor === actor.id, camera: true, turned: false, canTurn: false
      };
    });
  },

  /* ---------------------------------------- */
  /*  Handing over (GM's client)              */
  /* ---------------------------------------- */

  /**
   * GM's client: bring every unit in line. Whoever holds its node pilots it (the one who has it
   * keeps it); nobody does with the setting off, off the scene the players are on, or once it's
   * destroyed. What was given for a unit that's gone is taken back too.
   * @returns {Promise<{ token: string, from: string|null, to: string|null }[]>}
   */
  async sync() {
    if (!Compat.isActiveGM) return [];
    if (this.syncing) {
      this.again = true;
      return [];
    }
    this.syncing = true;
    const out = [];
    try {
      do {
        this.again = false;
        out.push(...(await this._sync()));
      } while (this.again);
    } finally {
      this.syncing = false;
    }
    if (out.length) Hooks.callAll(`${MODULE_ID}.fxChanged`);
    return out;
  },

  async _sync() {
    const out = [];
    const on = this.on;
    const active = this.activeScene();
    const world = on ? this.world() : { devices: [], dives: [], links: [], held: [] };
    for (const { scene, doc } of this.units()) {
      let link = this.link(doc);
      const cur = this.of(doc);
      // Made to let go: free to take it again once they've lost the node.
      if (link?.barred.length) {
        const keep = stillBarred(link, holders({ ...link, barred: [] }, world).map((h) => h.actor));
        if (keep.length !== link.barred.length) {
          await doc.update({ [`flags.${MODULE_ID}.${NODE_FLAG}.barred`]: keep }, MARK);
          link = { ...link, barred: keep };
        }
      }
      const want = choosePilot(cur, holders(link, world), { enabled: on && !!link && !!active && scene.id === active.id, alive: this.alive(doc) });
      if (cur && want?.actor !== cur.actor) {
        await this.revoke(doc, cur);
        out.push({ token: doc.id, from: cur.actor, to: null });
      }
      if (want && want.actor !== cur?.actor) {
        if (await this.grant(doc, want)) out.push({ token: doc.id, from: null, to: want.actor });
      } else if (want && cur && want.route !== cur.route) await doc.update({ [`flags.${MODULE_ID}.${PILOT_FLAG}.route`]: want.route, [`flags.${MODULE_ID}.${PILOT_FLAG}.stamp`]: "" }, MARK);
    }
    await this.orphans();
    return out;
  },

  /** GM's client: a unit becomes a runner's. Their players get Owner of this token; a card tells them and the GM. */
  async grant(doc, want) {
    const runner = game.actors?.get?.(want.actor);
    if (!runner) return false;
    const users = this.usersOf(runner);
    const linked = !!doc.actorLink;
    const u = {};
    let prior = null;
    if (linked) {
      // A named android: one actor, one body. Its actor is theirs for as long.
      const actor = doc.actor ?? game.actors?.get?.(doc.actorId);
      const raise = users.filter((id) => !(Number(actor?.ownership?.[id]) >= OWNER));
      prior = priorLevels(actor?.ownership, raise);
      if (actor && raise.length) {
        await actor.update(Object.fromEntries(raise.map((id) => [`ownership.${id}`, OWNER])), MARK);
        await actor.setFlag(MODULE_ID, GRANT_FLAG, { scene: doc.parent?.id ?? "", token: doc.id, prior });
      }
    } else {
      // An unlinked token: its own ownership override (its ActorDelta's), so the actor's other tokens stay as they were.
      const own = doc.delta?._source?.ownership ?? doc.delta?.ownership ?? null;
      prior = clone(own);
      const base = own ?? game.actors?.get?.(doc.actorId)?.ownership ?? { default: 0 };
      if (users.length) u["delta.ownership"] = granted(base, users);
    }
    u[`flags.${MODULE_ID}.${PILOT_FLAG}`] = { actor: runner.id, users, route: want.route, prior, linked, stamp: "" };
    await doc.update(u, MARK);
    await this.line(runner, doc, "Start");
    return true;
  },

  /** GM's client: a unit goes back to the GM. Exactly what was given is taken back. */
  async revoke(doc, cur, { gone = false } = {}) {
    if (cur.linked) await this.restoreActor(doc.actor ?? game.actors?.get?.(doc.actorId), cur.prior);
    if (!gone) {
      const u = { [`flags.${MODULE_ID}.-=${PILOT_FLAG}`]: null };
      if (!cur.linked && cur.users.length) Object.assign(u, cur.prior === null ? { "delta.ownership": null } : restoreUpdate("delta.ownership", priorLevels(cur.prior, cur.users)));
      await doc.update(u, MARK);
    }
    const runner = game.actors?.get?.(cur.actor);
    if (runner) await this.line(runner, doc, gone ? "Lost" : "End");
  },

  /** A linked actor's ownership put back as it was before its pilot had it. */
  async restoreActor(actor, prior) {
    if (!actor) return;
    const u = restoreUpdate("ownership", prior);
    if (Object.keys(u).length) await actor.update(u, MARK);
    if (actor.flags?.[MODULE_ID]?.[GRANT_FLAG]) await actor.unsetFlag(MODULE_ID, GRANT_FLAG);
  },

  /** GM's client: an actor still given to a pilot whose token is gone or no longer piloted (a reload, a deleted scene). */
  async orphans() {
    for (const actor of [...(game.actors ?? [])]) {
      const g = actor.flags?.[MODULE_ID]?.[GRANT_FLAG];
      if (!g) continue;
      const doc = game.scenes?.get?.(g.scene)?.tokens?.get?.(g.token);
      const p = doc ? this.of(doc) : null;
      if (!p?.linked) await this.restoreActor(actor, g.prior);
    }
  },

  /** GM's client: a piloted token deleted. Its actor's ownership (if linked) back; the runner and the GM told. */
  async gone(doc) {
    const cur = this.of(doc);
    if (cur) await this.revoke(doc, cur, { gone: true });
  },

  /** One line for the runner's players and the GM. */
  async line(runner, doc, what, data = {}) {
    return Cards.post({
      actor: runner, title: L(`${LANG}.Security.Pilot.${what}`, { name: esc(runner.name), token: esc(doc.name ?? ""), ...data }),
      kicker: L(`${LANG}.Security.Pilot.Kicker`), img: doc.texture?.src || `${ART}/turret.svg`, tone: what === "Start" ? "cyan" : ["Cost", "Spent", "NoneLeft", "FieldSpent", "FieldNone"].includes(what) ? "yellow" : "pink",
      whisper: Cards.owners(runner)
    });
  },

  /* ---------------------------------------- */
  /*  The GM's link                           */
  /* ---------------------------------------- */

  /**
   * GM: tie a token to a Control Node ({ arch, archFloor, node }), or untie it (null). takeBack:
   * whoever pilots it lets go, and doesn't have it again until they've lost and retaken the node.
   */
  async setLink(token, to, { takeBack = false } = {}) {
    const doc = this.doc(token);
    if (!game.user?.isGM || !doc || Security.isDevice(doc)) return null;
    const was = this.link(doc);
    const cur = this.of(doc);
    if (!to?.arch) {
      if (was) await doc.unsetFlag(MODULE_ID, NODE_FLAG);
    } else {
      const next = cleanLink({ ...to, node: to.node ?? was?.node ?? UNIT_NODE_DV });
      const same = was && was.arch === next.arch && was.archFloor === next.archFloor;
      const barred = new Set(same ? was.barred : []);
      let controllers = same ? was.controllers : [];
      if (takeBack && cur) {
        barred.add(cur.actor);
        controllers = controllers.filter((id) => id !== cur.actor);
      }
      await doc.setFlag(MODULE_ID, NODE_FLAG, { ...next, controllers, barred: [...barred] });
    }
    await this.sync();
    return this.link(doc);
  },

  /** GM: the window for tying the selected tokens (or one from its HUD) to a Control Node. */
  async linkDialog(tokens) {
    const docs = (tokens ?? []).map((t) => this.doc(t)).filter((d) => d && !Security.isDevice(d));
    if (!game.user?.isGM || !docs.length) return null;
    const first = this.link(docs[0]);
    const d = { arch: first?.arch ?? "", archFloor: first?.archFloor ?? "" };
    const piloted = docs.map((doc) => this.of(doc)).filter(Boolean);
    const sel = `<select name="archAt">${Security.archChoices(d).map(([v, text]) => `<option value="${esc(v)}"${v === `${d.arch}|${d.archFloor}` ? " selected" : ""}>${esc(text)}</option>`).join("")}</select>`;
    const runs = first ? this.runsList(first, docs.map((x) => x.id)) : "";
    const content = `<div class="ncm-levels ncm-security-form">
      <p class="hint">${L(`${LANG}.Security.Pilot.FormIntro`, { names: esc(docs.map((x) => x.name).join(", ")) })}</p>
      <div class="form-group"><label>${L(`${LANG}.Security.Form.Arch`)}</label><div class="form-fields">${sel}</div><p class="hint">${L(`${LANG}.Security.Pilot.FormArchHint`)}</p></div>
      <div class="form-group"><label>${L(`${LANG}.Security.Form.Node`)}</label><div class="form-fields"><input type="number" name="node" value="${first?.node ?? ""}" min="1" step="1" placeholder="${UNIT_NODE_DV}"></div><p class="hint">${L(`${LANG}.Security.Pilot.FormNodeHint`)}</p></div>
      ${runs ? `<p class="hint">${runs}</p>` : ""}
      ${piloted.length ? `<p><label class="checkbox"><input type="checkbox" name="takeBack"> ${L(`${LANG}.Security.Pilot.FormTakeBack`, { names: esc(piloted.map((p) => game.actors?.get?.(p.actor)?.name ?? "?").join(", ")) })}</label></p>` : ""}
    </div>`;
    const got = await Compat.DialogV2.prompt({
      window: { title: L(`${LANG}.Security.Pilot.FormTitle`) },
      position: { width: 480 },
      content,
      ok: {
        label: L(`${LANG}.Levels.Save`),
        callback: (event, button) => {
          const f = button.form.elements;
          const [arch, archFloor = ""] = String(f.archAt.value).split("|");
          return { arch, archFloor, node: f.node.value === "" ? undefined : Number(f.node.value), takeBack: !!f.takeBack?.checked };
        }
      },
      rejectClose: false
    });
    if (!got) return null;
    for (const doc of docs) await this.setLink(doc, got.arch ? { arch: got.arch, archFloor: got.archFloor, node: got.node } : null, { takeBack: got.takeBack });
    Hooks.callAll(`${MODULE_ID}.fxChanged`);
    return got;
  },

  /** For the GM: what else a node runs (the tokens and devices), and who pilots each token. */
  runsList(link, except = []) {
    const units = this.unitsAt(link.arch, link.archFloor).filter(({ doc }) => !except.includes(doc.id));
    const devs = Security.everywhere().filter((dev) => dev.d.arch === link.arch && (!link.archFloor || !dev.d.archFloor || runBy(dev.d, link.arch, link.archFloor)));
    const names = [
      ...units.map(({ scene, doc }) => {
        const p = this.of(doc);
        const who = p ? game.actors?.get?.(p.actor)?.name : "";
        return `<b>${esc(doc.name ?? "")}</b> (${esc(scene.name ?? "")}${who ? `, ${L(`${LANG}.Security.Pilot.PilotedBy`, { name: esc(who) })}` : ""})`;
      }),
      ...devs.map((dev) => `${esc(dev.name)} (${L(`${LANG}.Security.Kind.${dev.d.kind}`)})`)
    ];
    return names.length ? L(`${LANG}.Security.Pilot.Runs`, { list: names.join(", ") }) : "";
  },

  /** For the Security window's device form: the tokens the same node runs. */
  unitsHint(d) {
    if (!d?.arch) return "";
    const units = this.unitsAt(d.arch, d.archFloor);
    return units.length ? L(`${LANG}.Security.Pilot.FormUnits`, { names: units.map(({ doc }) => esc(doc.name ?? "")).join(", ") }) : "";
  },

  /** The GM's Token HUD: a button to tie the token to a Control Node (lit while it's tied). */
  hud(hud, html) {
    const root = Compat.element(html);
    const doc = hud?.object?.document;
    if (!root || !game.user?.isGM || !this.on || !doc || Security.isDevice(doc) || root.querySelector(".ncm-pilot-hud")) return;
    const link = this.link(doc);
    const p = this.of(doc);
    const col = root.querySelector(".col.left") ?? root.querySelector(".left") ?? root;
    const btn = document.createElement("div");
    btn.className = `control-icon ncm-pilot-hud${link ? " active" : ""}`;
    btn.dataset.tooltip = link ? `${this.where(link)}${p ? ` · ${L(`${LANG}.Security.Pilot.PilotedBy`, { name: game.actors?.get?.(p.actor)?.name ?? "?" })}` : ""}` : L(`${LANG}.Security.Pilot.HudTitle`);
    btn.innerHTML = `<i class="fa-solid fa-network-wired"></i>`;
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.linkDialog([doc]).catch((err) => console.error(`${MODULE_ID} | security: tying a token to a node`, err));
    });
    col.append(btn);
  },

  /** On the GM's map (and the pilot's): under each unit, its node and who has it. */
  labels(layer) {
    if (!this.on || typeof PIXI === "undefined") return 0;
    const gm = !!game.user?.isGM;
    let n = 0;
    for (const t of canvas?.tokens?.placeables ?? []) {
      const link = this.link(t.document);
      const p = this.of(t.document);
      if (!link && !p) continue;
      const mine = p?.users.includes(game.user?.id);
      if (!gm && !mine) continue;
      const who = p ? game.actors?.get?.(p.actor)?.name ?? "" : "";
      const words = gm ? ["⛓", this.where(link), who ? L(`${LANG}.Security.Pilot.PilotedBy`, { name: who }) : ""].filter(Boolean).join(" · ") : L(`${LANG}.Security.Pilot.YouPilot`);
      const text = new PIXI.Text(words, { fontFamily: globalThis.CONFIG?.canvasTextStyle?.fontFamily ?? "Signika", fontSize: 12, fontWeight: "bold", fill: p ? 0x39ff88 : 0x05d9e8, stroke: 0x000000, strokeThickness: 4, align: "center" });
      text.anchor.set(0.5, 0);
      text.position.set(t.document.x + (t.w ?? 100) / 2, t.document.y + (t.h ?? 100) + 2);
      layer.addChild(text);
      n += 1;
    }
    return n;
  },

  /* ---------------------------------------- */
  /*  Taking the node in the field            */
  /* ---------------------------------------- */

  /** The Action HUD, for a netrunner with a deck: the units in reach whose node they could take, or let go of. */
  entries(token) {
    const doc = this.doc(token);
    if (!this.on || !doc?.actor || !doc.parent) return [];
    let rig = null;
    let world = null;
    const unit = Security.unit(doc.parent);
    const out = [];
    for (const t of doc.parent.tokens ?? []) {
      const link = this.link(t);
      if (!link || t.id === doc.id) continue;
      rig ??= Hack.rig(doc.actor);
      world ??= this.world();
      const p = this.of(t);
      const dist = Compat.measure(Security.mid(doc), Security.mid(t));
      const held = holders(link, world).some((h) => h.actor === doc.actor.id);
      const buttons = [];
      if (p?.actor === doc.actor.id) buttons.push({ key: `sec:unpilot:${t.id}`, label: L(`${LANG}.Security.Pilot.LetGo`), icon: "fa-solid fa-link-slash" });
      else if (!held && rig.deck && dist <= NET_REACH && this.alive(t)) buttons.push({ key: `sec:pilot:${t.id}`, label: L(`${LANG}.Security.Hud.control`, { dv: link.node }), icon: "fa-solid fa-network-wired" });
      if (!buttons.length) continue;
      out.push({ key: `sec:unit:${t.id}`, label: t.name ?? "", img: t.texture?.src || `${ART}/turret.svg`, sub: `${L(`${LANG}.Security.Pilot.Kind`)} · ${Math.round(dist)} ${unit}`, buttons, dist });
    }
    return out.sort((a, b) => a.dist - b.dist).slice(0, 4).map(({ dist, ...e }) => e);
  },

  /** An Action HUD key from Security.act: "pilot:<token>" takes its node (Interface), "unpilot:<token>" lets it go. */
  async act(doc, what, id, event = null) {
    const unit = doc.parent?.tokens?.get?.(id);
    const link = this.link(unit);
    if (!unit || !link) return null;
    const ids = { scene: doc.parent.id, token: doc.id, unit: id };
    if (!Socket.ready()) return null;
    if (what === "unpilot") return Socket.request("secPilotLet", ids);
    const mods = HackRules.suiteMods(HackRules.suiteOf(doc.actor.items), { step: "control", target: "device" });
    const total = await Hack.interfaceCheck(doc.actor, Hack.rig(doc.actor), { title: L(`${LANG}.Security.Hud.ControlTitle`, { device: unit.name }), ability: "control", event, mods });
    return total === null || total === undefined ? null : Socket.request("secPilotTake", { ...ids, total });
  },

  /** GM's client: Interface against the unit's Control Node DV, within reach. Beaten, the node is theirs. */
  async _take(data, userId) {
    const { sc, doc } = Security.who({ scene: data.scene, token: data.token }, userId);
    const unit = sc?.tokens?.get?.(data.unit);
    const link = this.link(unit);
    if (!doc?.actor || !unit || !link || doc.remote || Compat.measure(Security.mid(doc), Security.mid(unit)) > NET_REACH) return null;
    const ok = beats(data.total, link.node);
    // It's the node they took: every token it runs.
    if (ok) {
      for (const { doc: t } of this.units()) {
        const l = this.link(t);
        if (l && (t === unit || sameNode(link, l))) await t.setFlag(MODULE_ID, NODE_FLAG, { ...l, controllers: [...new Set([...l.controllers, doc.actor.id])], barred: l.barred.filter((id) => id !== doc.actor.id) });
      }
    }
    if (ok) Security.fx({ kind: "hacked", tile: null, token: unit.id, sound: "secHacked" });
    await Cards.post({ actor: doc.actor, title: L(`${LANG}.Security.Card.${ok ? "Controlled" : "ControlFail"}`, { name: esc(doc.name ?? ""), device: esc(unit.name ?? "") }), kicker: L(`${LANG}.Security.Pilot.Kind`), img: unit.texture?.src || `${ART}/turret.svg`, tone: ok ? "cyan" : "pink", body: `<p>${L(`${LANG}.Security.Card.ControlText`, { total: data.total, dv: link.node })}</p>`, whisper: ok ? Cards.owners(doc.actor) : null });
    if (ok) await this.sync();
    return { ok };
  },

  /** GM's client: a pilot lets their unit go. They don't have it again until they've lost the node and retaken it. */
  async _let(data, userId) {
    const { sc, doc } = Security.who({ scene: data.scene, token: data.token, actor: data.actor }, userId);
    const unit = (sc ?? game.scenes?.get?.(data.scene))?.tokens?.get?.(data.unit);
    const link = this.link(unit);
    const p = this.of(unit);
    if (!doc?.actor || !link || p?.actor !== doc.actor.id) return null;
    await unit.setFlag(MODULE_ID, NODE_FLAG, { ...link, controllers: link.controllers.filter((id) => id !== doc.actor.id), barred: [...new Set([...link.barred, doc.actor.id])] });
    await this.sync();
    return { ok: true };
  },

  /* ---------------------------------------- */
  /*  What it costs                           */
  /* ---------------------------------------- */

  /** The runner's dive and what a unit's next move is counted against. */
  stamp(cur) {
    const runner = game.actors?.get?.(cur.actor);
    const dive = runner?.flags?.[NEON_HOME_ID]?.dive ?? null;
    return { runner, dive, stamp: stampOf({ route: cur.route, combat: Security.combat, dive }) };
  },

  /**
   * The NET Actions a unit's pilot has to work it with: a dive's, this Turn; in the field in an
   * encounter, their Interface's a Round, less what they've spent on units (null outside one: not counted).
   */
  net(cur) {
    const { runner, dive } = this.stamp(cur);
    if (cur.route === "dive") return dive ? netActions(dive) : null;
    const key = fieldKey(Security.combat);
    if (!key || !runner) return null;
    return fieldNet(runner.flags?.[MODULE_ID]?.[FIELD_NET_FLAG], key, HackRules.netActions(Hack.rig(runner).rank));
  },

  /** On the moving player's client: a dive with no NET Action left this Turn can't start the unit's move. */
  mayMove(doc, changed) {
    if (game.user?.isGM || !("x" in (changed ?? {}) || "y" in (changed ?? {}))) return true;
    const cur = this.of(doc);
    if (!cur || !cur.users.includes(game.user?.id)) return true;
    const { stamp } = this.stamp(cur);
    const n = this.net(cur);
    if (!stamp || stamp === cur.stamp || !n || n.left > 0) return true;
    ui.notifications?.warn(L(`${LANG}.Security.Pilot.${cur.route === "dive" ? "NoActions" : "NoFieldActions"}`));
    return false;
  },

  /** On the rolling player's client, before an Action HUD roll for a unit: refused from a dive with no NET Action left. */
  mayRoll(token) {
    const cur = this.of(token);
    if (game.user?.isGM || !cur || !cur.users.includes(game.user?.id)) return true;
    const n = this.net(cur);
    if (!n || n.left > 0) return true;
    ui.notifications?.warn(L(`${LANG}.Security.Pilot.${cur.route === "dive" ? "NoActions" : "NoFieldActions"}`));
    return false;
  },

  /** On the rolling player's client, after an Action HUD roll for a unit they pilot: the GM's client counts it. */
  async rolled(token) {
    const doc = this.doc(token);
    if (!this.mine(doc)) return null;
    return Socket.request("secPilotSpend", { scene: doc.parent?.id ?? "", token: doc.id }).catch((err) => console.warn(`${MODULE_ID} | security: a unit's NET Action`, err));
  },

  /** GM's client: a unit's pilot rolled for it. */
  async _spend(data, userId) {
    const doc = game.scenes?.get?.(data.scene)?.tokens?.get?.(data.token);
    const cur = this.of(doc);
    if (!cur || !cur.users.includes(userId)) return null;
    return this.spend(doc, cur);
  },

  /** GM's client: a pilot moved their unit. Its first move in a Turn is a NET Action. */
  async moved(doc, userId) {
    const cur = this.of(doc);
    if (!cur || !cur.users.includes(userId)) return null;
    const { stamp } = this.stamp(cur);
    if (!stamp || stamp === cur.stamp) return null;
    return this.spend(doc, cur, stamp);
  },

  /**
   * GM's client: one of the runner's NET Actions, for working a unit. From a Deep Dive it comes off
   * the dive's Turn and goes in its log, as Neon At Home's Operate does; in the field, in an
   * encounter, off the runner's NET Actions for the Round; outside one the card only says so.
   */
  async spend(doc, cur, stamp = null) {
    const { runner, dive } = this.stamp(cur);
    if (!runner) return null;
    let what = "Cost";
    let data = {};
    let spent = false;
    if (cur.route === "dive" && dive) {
      const n = netActions(dive);
      if (n.left <= 0) what = "NoneLeft";
      else {
        const text = L(`${LANG}.Security.Pilot.Log`, { token: doc.name ?? "" });
        await runner.update({
          [`flags.${NEON_HOME_ID}.dive.turn.used`]: n.used + 1,
          [`flags.${NEON_HOME_ID}.dive.log`]: [...(Array.isArray(dive.log) ? dive.log : []), { t: Number(game.time?.worldTime) || 0, text }].slice(-40)
        }, MARK);
        what = "Spent";
        data = { left: n.left - 1, total: n.total };
        spent = true;
      }
    }
    // In the field, in an encounter: off the runner's NET Actions for the Round (their Interface's).
    const key = cur.route === "dive" ? "" : fieldKey(Security.combat);
    if (key) {
      const n = this.net(cur);
      if (n.left <= 0) what = "FieldNone";
      else {
        await runner.update({ [`flags.${MODULE_ID}.${FIELD_NET_FLAG}`]: { key, used: n.used + 1 } }, MARK);
        what = "FieldSpent";
        data = { left: n.left - 1, total: n.total };
        spent = true;
      }
    }
    if (stamp) await doc.update({ [`flags.${MODULE_ID}.${PILOT_FLAG}.stamp`]: stamp }, MARK);
    await this.line(runner, doc, what, data);
    return { route: cur.route, spent, what };
  },

  /* ---------------------------------------- */
  /*  Its eyes (the pilot's client)           */
  /* ---------------------------------------- */

  /** What a unit sees: its token's own sight range and angle, or a camera's reach all round. */
  eyeData(doc) {
    const g = Security.grid(doc.parent);
    const at = Security.mid(doc);
    const range = doc.sight?.enabled && Number(doc.sight?.range) > 0 ? Number(doc.sight.range) : EYE_RANGE;
    return { x: at.x, y: at.y, elevation: Number(doc.elevation) || 0, radius: (range / g.distance) * g.size, externalRadius: 0, angle: Number(doc.sight?.angle) || 360, rotation: Number(doc.rotation) || 0, visionMode: "basic", blinded: false, disabled: false };
  },

  /** Every unit this player pilots on the scene: seen through, as a camera is. The rest let go. */
  see() {
    if (!canvas?.ready) return 0;
    const want = new Map();
    if (this.on) for (const t of canvas.tokens?.placeables ?? []) if (this.mine(t.document)) want.set(t.id, t);
    for (const [id, src] of [...this.eyes]) {
      Security.dropEye(src, eyeId(id), { refresh: false });
      this.eyes.delete(id);
    }
    for (const [id, t] of want) {
      const src = Security.eye(eyeId(id), t, this.eyeData(t.document), { refresh: false });
      if (src) this.eyes.set(id, src);
    }
    canvas.perception?.update?.({ initializeVisionModes: true, refreshVision: true, refreshLighting: true });
    return this.eyes.size;
  },

  blind() {
    for (const [id, src] of this.eyes) Security.dropEye(src, eyeId(id), { refresh: false });
    this.eyes.clear();
  },

  /** Look through a unit's eyes (the Deep Dive's Look, or the switch): the view goes to it and it's selected. */
  look(token) {
    const t = token?.object ?? token;
    if (!t || !this.mine(t.document ?? t)) return false;
    t.control?.({ releaseOthers: true });
    const at = Security.mid(t.document ?? t);
    canvas.animatePan?.({ x: at.x, y: at.y, duration: 450 });
    this.see();
    return true;
  },

  /** From the Deep Dive screen: take the controls of a unit on any scene. */
  async wheel(actor, sceneId, tokenId) {
    const doc = game.scenes?.get?.(sceneId)?.tokens?.get?.(tokenId);
    const p = this.of(doc);
    if (!doc || !p || p.actor !== actor?.id || !this.mine(doc)) {
      ui.notifications?.warn(L(`${LANG}.Security.Error.NotYours`));
      return null;
    }
    return Security.watch(sceneId, tokenId);
  }
};
