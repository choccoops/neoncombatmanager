import { Defence, FIRE } from "../neonfx/defence.js";
import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { CPR } from "../cpr.js";
import { Cards } from "../combat/cards.js";
import { Conditions } from "../conditions/engine.js";
import { Registry } from "../conditions/registry.js";
import { Core } from "../neonfx/core.js";
import { Sound } from "./sound.js";
import { flightFor, squaresBetween, BLOOM_LEAD } from "./timing.js";
import { Defense } from "./defense.js";
import { Cover } from "../cover/cover.js";
import { Dv } from "./dv.js";
import { templateData, tokenInside, centerOf, sideOf, blownBack, blowBackMetres, ammoEffect, scatter } from "./area.js";
import { L, esc } from "../util.js";

/** A Shotgun Shell (and a flamethrower's) is one attack against DV13 (2070 Core Rules Ch07). */
export const SHELL_DV = 13;

/** How long an unresolved area waits for its damage roll. */
const STALE_MS = 15 * 60 * 1000;

/**
 * The numbers an "Apply damage" button on Cyberpunk RED's damage card carries, pure: total,
 * bonus (a crit's), location, ablation, ammo variety, armor ignored, lethal.
 */
export function damageFromHtml(html) {
  const s = String(html ?? "");
  const btn = /<[^>]*data-action="applyDamage"[^>]*data-scope="global"[^>]*>/.exec(s)?.[0] ?? /<[^>]*data-action="applyDamage"[^>]*>/.exec(s)?.[0];
  if (!btn) return null;
  const attr = (n) => new RegExp(`data-${n}="([^"]*)"`).exec(btn)?.[1] ?? "";
  const num = (n) => Number(attr(n)) || 0;
  return {
    total: num("total-damage"),
    bonus: num("bonus-damage"),
    location: "body",
    ablation: num("ablation"),
    ammoVariety: attr("ammo-variety"),
    ignoreArmorPercent: num("ignore-armor-percent"),
    ignoreBelowSP: num("ignore-below-sp"),
    lethal: !/^false$/i.test(attr("damage-lethal"))
  };
}

/**
 * How much to scale a square template's diagonal so it draws the side wanted, pure: 1 when it
 * already does (or can't be measured).
 * @param {number} drawn - the side Foundry drew, in pixels
 * @param {number} wanted - the side it should be, in pixels
 */
export function squareFit(drawn, wanted) {
  if (!(drawn > 0) || !(wanted > 0) || Math.abs(drawn - wanted) <= 1) return 1;
  return wanted / drawn;
}

/** Has a blast gone off (so its template has done its job)? Pure: not a miss still to be moved, not smoke that stays. */
export function blastSpent(b, { persist = false } = {}) {
  return !!b && ["hit", "landed"].includes(b.state) && !persist;
}

/** The tokens of a scene inside a template (documents, no canvas needed); the attacker stays out of a cone. */
export function tokensIn(template, scene, { exclude = null } = {}) {
  const grid = { size: Number(scene?.grid?.size ?? scene?.dimensions?.size) || 100, distance: Number(scene?.grid?.distance ?? scene?.dimensions?.distance) || 2 };
  const t = { t: template.t, x: template.x, y: template.y, distance: template.distance, direction: template.direction, angle: template.angle, side: template.t === "rect" ? sideOf(template) : undefined };
  return [...(scene?.tokens ?? [])].filter((tok) => tok.id !== exclude && !tok.hidden && tokenInside(t, tok, grid));
}

/**
 * Area attacks. Before the dice, the attacker places the area (a 10×10m square for an explosive,
 * a 6m cone for a Shotgun Shell), centred where they aim, and everyone inside it is targeted. The
 * roll then says where it lands: a hit is where they put it, a miss is the GM's to move. The
 * damage roll lists everyone in it, and the GM applies it to all of them at once, the way the
 * area rules have it: one roll, body armor only, armor ablates; Blown back (HOUSE RULE) throws
 * whoever took damage away from the centre; the ammo's own effects (fire, gas, EMP) follow.
 */
export const Blast = {
  init() {
    Socket.on("arsenalApply", (data) => this.applyAsGM(data));
    Socket.on("event:arsenalDetonate", (data) => this.local(data));
    // The attacker's targets follow the area as it moves (the GM moving a miss, or the attacker).
    Hooks.on("updateMeasuredTemplate", (doc, changes, options, userId) => {
      const b = doc.flags?.[MODULE_ID]?.blast;
      if (!b || !("x" in changes || "y" in changes || "direction" in changes)) return;
      if (b.userId === game.user.id) this.retarget(doc);
      // A miss the GM has moved lands there.
      if (b.state === "miss" && Compat.isActiveGM && userId === game.user.id) this.land(doc).catch((err) => console.error(`${MODULE_ID} | blast`, err));
    });
    // Once the blast has gone off, its template has done its job: it clears from the map (the
    // document stays for the GM's Apply button, which removes it).
    Hooks.on("refreshMeasuredTemplate", (template) => this.veil(template));
  },

  get on() {
    return !!Settings.get("arsenalAreas");
  },

  /** Template id -> when its blast is over on this client (ms). Unknown: it already is. */
  _boom: new Map(),

  /** Leave a spent blast's template undrawn here: the shape and the squares it lit. */
  veil(template) {
    const doc = template?.document;
    const b = doc?.flags?.[MODULE_ID]?.blast;
    if (!b || !Settings.get("arsenalAreaClear")) return false;
    const persist = !!ammoEffect({ kind: b.kind, ammoType: b.ammoType, ammoName: b.ammoName })?.persist;
    if (!blastSpent(b, { persist }) || Date.now() < (this._boom.get(doc.id) ?? 0)) return false;
    template.visible = false;
    const id = template.highlightId;
    const layer = canvas?.interface?.grid?.getHighlightLayer?.(id) ?? canvas?.grid?.getHighlightLayer?.(id);
    layer?.clear?.();
    return true;
  },

  grid(scene = canvas?.scene) {
    return { size: Number(scene?.grid?.size ?? canvas?.grid?.size) || 100, distance: Number(scene?.grid?.distance ?? canvas?.dimensions?.distance) || 2 };
  },

  /* ---------------------------------------- */
  /*  Placing                                 */
  /* ---------------------------------------- */

  /**
   * Let the attacker place an area for an attack. Resolves to the template, or null if they
   * cancel (right-click or Escape): the attack then goes ahead at its targets as usual.
   */
  async place({ area, actor, item, token, info, ammo = null, dodge = 0, volley = null }) {
    if (!canvas?.scene || !token || !area) return null;
    const grid = this.grid();
    const origin = token.center;
    const target = [...(game.user.targets ?? [])][0]?.center ?? null;
    // Foundry draws a square from its diagonal, and how long that diagonal must be depends on the
    // scene's rule for diagonals (equidistant: a 10 m square came out 14 m, 7 squares for 5). So
    // the preview is measured once it's drawn and the diagonal scaled until the square is right.
    let fit = 1;
    const at = (p) => {
      const { side, ...d } = area.shape === "cone" ? templateData(area, { origin, toward: p }, grid) : templateData(area, { center: Compat.snapCenter(p) }, grid);
      if (d.t === "rect") d.distance *= fit;
      return d;
    };
    const flags = {
      [MODULE_ID]: {
        blast: {
          actorId: actor.id, tokenId: token.id, itemId: item.id, userId: game.user.id, kind: info.kind, area,
          ammoType: info.ammoType, ammoVariety: info.ammoVariety, ammoName: ammo?.name ?? "", explosive: info.explosive,
          // The control group's shell attack: dodging it takes this (Neon Hub's Shotgun Automatic Control Group).
          ...(dodge ? { dodge } : {}),
          // A launcher's whole load at once (a Launch Capacity Override): how many, for the card.
          ...(volley ? { volley: { rounds: volley.rounds } } : {}),
          at: Date.now(), state: "placed"
        }
      }
    };
    const cls = CONFIG.MeasuredTemplate.documentClass;
    const doc = new cls({ ...at(target ?? { x: origin.x + grid.size * 3, y: origin.y }), user: game.user.id, fillColor: game.user.color?.css ?? game.user.color ?? "#ff2a6d", flags }, { parent: canvas.scene });
    const preview = new CONFIG.MeasuredTemplate.objectClass(doc);
    await preview.draw();
    const calibrate = () => {
      if (fit !== 1 || area.shape !== "rect") return;
      const f = squareFit(Number(preview.shape?.width), (area.size / grid.distance) * grid.size);
      if (f === 1) return;
      fit = f;
      doc.updateSource({ distance: doc.distance * fit });
    };
    calibrate();
    const layer = canvas.templates;
    const before = canvas.activeLayer;
    layer.activate?.();
    layer.preview?.addChild(preview);
    ui.notifications.info(L(`${LANG}.Arsenal.PlaceHint`, { size: area.size }));
    return new Promise((resolve) => {
      let done = false;
      const refresh = () => {
        if (typeof preview.refresh === "function") preview.refresh();
        else preview.renderFlags?.set?.({ refreshShape: true, refreshPosition: true });
      };
      const move = () => {
        const p = Compat.mousePosition;
        if (!p) return;
        calibrate();
        doc.updateSource(at(p));
        refresh();
      };
      const finish = async (ok) => {
        if (done) return;
        done = true;
        canvas.stage.off("pointermove", move);
        canvas.stage.off("pointerdown", down);
        document.removeEventListener("keydown", key, true);
        layer.preview?.removeChild(preview);
        preview.destroy?.({ children: true });
        before?.activate?.();
        if (!ok) return resolve(null);
        const [created] = await canvas.scene.createEmbeddedDocuments("MeasuredTemplate", [doc.toObject()]);
        if (created) this.retarget(created);
        resolve(created ?? null);
      };
      const down = (ev) => {
        const b = ev.button ?? ev.data?.button;
        if (b === 0) finish(true);
        else if (b === 2) finish(false);
      };
      const key = (ev) => {
        if (ev.key === "Escape") {
          ev.stopPropagation();
          finish(false);
        }
      };
      canvas.stage.on("pointermove", move);
      canvas.stage.on("pointerdown", down);
      document.addEventListener("keydown", key, true);
      refresh();
      calibrate();
      refresh();
    });
  },

  /** Target everyone in the area (the attacker's client). */
  retarget(doc) {
    const b = doc.flags?.[MODULE_ID]?.blast;
    const scene = doc.parent ?? canvas?.scene;
    if (!b || scene?.id !== canvas?.scene?.id) return;
    const ids = tokensIn(doc, scene, { exclude: b.area?.shape === "cone" ? b.tokenId : null }).map((t) => t.id);
    Compat.setTargets(ids);
  },

  /** The open area an attack placed (newest first), on the scene in view. */
  find(actorId, itemId, { states = ["placed", "hit", "miss", "landed"] } = {}) {
    const list = [...(canvas?.scene?.templates ?? [])]
      .filter((t) => {
        const b = t.flags?.[MODULE_ID]?.blast;
        return b && b.actorId === actorId && b.itemId === itemId && states.includes(b.state) && Date.now() - b.at < STALE_MS;
      })
      .sort((a, b) => b.flags[MODULE_ID].blast.at - a.flags[MODULE_ID].blast.at);
    return list[0] ?? null;
  },

  /* ---------------------------------------- */
  /*  The roll                                */
  /* ---------------------------------------- */

  /**
   * The attack card is posted (the attacker's client): does it land where they put it? Updates the
   * area, draws the shot and the blast, and posts the result.
   */
  async onAttack(r, doc) {
    const actor = game.actors.get(r.actorId);
    const item = actor?.items.get(r.itemId);
    const b = doc.flags[MODULE_ID].blast;
    const token = canvas.tokens?.get(b.tokenId);
    const grid = this.grid();
    const center = centerOf(doc, grid);
    let dv;
    if (b.area.shape === "cone") dv = SHELL_DV;
    else dv = await Dv.forWeapon(item, token ? Dv.distance(token, center) : 0);
    const total = Number(r.total) || 0;
    const known = Number.isFinite(dv) && dv !== null;
    const hit = known ? total > dv : true;
    const state = hit ? (b.area.shape === "cone" ? "hit" : "landed") : "miss";
    await doc.update({ [`flags.${MODULE_ID}.blast`]: { ...b, state, dv: known ? dv : null, total, attackId: r.messageId ?? null, aim: center } });
    if (hit) {
      this.detonate(doc, { launch: true });
      await Defense.promptArea(doc, total);
    }
    else if (b.explosive) this.launchOnly(doc);
    const effect = ammoEffect({ kind: b.kind, ammoType: b.ammoType, ammoName: b.ammoName });
    const inside = tokensIn(doc, doc.parent, { exclude: b.area.shape === "cone" ? b.tokenId : null });
    const result = known ? L(`${LANG}.Arsenal.${hit ? "Hit" : "Miss"}`, { total, dv }) : L(`${LANG}.Arsenal.NoDv`, { total });
    const body = [`<p>${result}</p>`];
    if (!hit && b.explosive) body.push(`<p>${L(`${LANG}.Arsenal.MissMoves`)}</p>`);
    if (hit || b.explosive) body.push(`<p>${L(`${LANG}.Arsenal.Inside`, { count: inside.length, names: esc(inside.map((t) => t.name).join(", ")) || "—" })}</p>`);
    if (b.dodge) body.push(`<p>${b.volley ? L(`${LANG}.Arsenal.Volley`, { rounds: b.volley.rounds, size: b.area.size, penalty: b.dodge }) : L(`${LANG}.Arsenal.ShellAutofire`, { penalty: b.dodge })}</p>`);
    body.push(`<p class="ncm-ref">${L(`${LANG}.Arsenal.AreaRules`)}</p>`);
    const buttons = [];
    if (!hit && b.explosive) buttons.push({ action: "arsenal-scatter", label: L(`${LANG}.Arsenal.Scatter`), icon: "fa-solid fa-shuffle", gm: true, data: { template: doc.uuid } });
    if (hit || b.explosive) buttons.push({ action: "arsenal-apply", label: L(`${LANG}.Arsenal.${effect.noDamage ? "ApplyEffects" : "ApplyArea"}`), icon: "fa-solid fa-burst", gm: true, data: { template: doc.uuid } });
    return Cards.post({
      actor,
      kicker: L(`${LANG}.Arsenal.Kicker`),
      title: L(`${LANG}.Arsenal.${b.explosive ? "BlastTitle" : "ConeTitle"}`, { name: esc(actor?.name ?? ""), weapon: esc(item?.name ?? "") }),
      img: item?.img ?? null,
      tone: hit ? "pink" : "cyan",
      body: body.join(""),
      buttons,
      flags: { arsenal: { blast: doc.uuid } }
    });
  },

  /**
   * The GM's Scatter button on a miss (HOUSE RULE): the template jumps to a random square in the
   * area around the aimed one, and the blast goes off there (moving it lands it, as a drag does).
   */
  async scatter(uuid, rand = Math.random) {
    const doc = await fromUuid(uuid);
    const b = doc?.flags?.[MODULE_ID]?.blast;
    if (!doc || !b) {
      ui.notifications.warn(L(`${LANG}.Arsenal.Gone`));
      return null;
    }
    if (b.state !== "miss") {
      ui.notifications.info(L(`${LANG}.Arsenal.Landed`));
      return null;
    }
    const grid = this.grid(doc.parent);
    const to = scatter(b.aim ?? centerOf(doc, grid), b.area.size, grid, rand);
    const t = templateData(b.area, { center: to }, grid);
    await doc.update({ x: t.x, y: t.y });
    const actor = game.actors.get(b.actorId);
    await Cards.post({ actor, kicker: L(`${LANG}.Arsenal.Kicker`), title: L(`${LANG}.Arsenal.Scattered`, { metres: to.metres }), tone: "cyan" });
    return to;
  },

  /** A moved miss comes down where the GM put it. */
  async land(doc) {
    await doc.update({ [`flags.${MODULE_ID}.blast.state`]: "landed" });
    this.detonate(doc, { launch: false });
    await Defense.promptArea(doc, doc.flags[MODULE_ID].blast.total);
  },

  /* ---------------------------------------- */
  /*  Looks and sounds                        */
  /* ---------------------------------------- */

  /** Every client draws and hears the blast (Sequencer effects are shared; sounds are each player's). */
  detonate(doc, { launch = true, noBlast = false } = {}) {
    const data = { template: doc.uuid, launch, noBlast };
    Socket.broadcast("arsenalDetonate", data);
    return this.local(data, doc);
  },

  launchOnly(doc) {
    return this.detonate(doc, { launch: true, noBlast: true });
  },

  /** The looks for an area: a projectile to it, then what the ammo does there. */
  lookFor(b) {
    const type = b.ammoType;
    if (b.kind === "flamethrower") return { bases: ["jb2a.breath_weapons02.burst.cone.fire", "jb2a.breath_weapons.fire.cone", "jb2a.burning_hands.01", "jb2a.burning_hands"], wanted: ["orange"], sound: null, cone: true };
    if (b.area?.shape === "cone") return null;
    if (type === "emp") return { bases: ["jb2a.static_electricity.03", "jb2a.static_electricity.01", "jb2a.static_electricity"], wanted: ["blue"], sound: "emp" };
    if (type === "smoke") return { bases: ["jb2a.fog_cloud.1", "jb2a.fog_cloud", "jb2a.smoke.puff.centered"], wanted: ["white", "grey"], sound: "smoke", duration: 8000 };
    if (["teargas", "poison", "biotoxin", "sleep"].includes(type)) return { bases: ["jb2a.toxic_cloud", "jb2a.fog_cloud.1", "jb2a.fog_cloud"], wanted: ["green", "white"], sound: "smoke", duration: 6000 };
    if (type === "flashbang") return { bases: ["jb2a.explosion.01", "jb2a.explosion"], wanted: ["yellowblue", "whiteblue", "blue"], sound: "grenadeBlast" };
    const rocket = b.kind === "rocketLauncher" || b.kind === "missileLauncher";
    return { bases: ["jb2a.explosion.01", "jb2a.explosion.02", "jb2a.explosion", "jb2a.fireball.explosion"], wanted: ["orange"], sound: rocket ? "rocketBlast" : "grenadeBlast" };
  },

  /** The clip that carries an explosive round to its area (a throw, a launcher's round), or null. */
  shotFor(b) {
    return Core.jb2a(b.kind === "thrownGrenade" ? ["jb2a.throwable.throw.grenade", "jb2a.throwable.throw", "jb2a.bullet.02"] : ["jb2a.throwable.launch.grenade", "jb2a.bullet.02", "jb2a.bullet.01", "jb2a.bullet"], ["green", "orange"]);
  },

  /**
   * When an area's round leaves the thrower and when it lands, by the clip that carries it and how
   * far it goes (ms from the start; zeros when nothing is thrown): the launch sound and the blast
   * are placed by these.
   */
  times(doc, { launch = true } = {}) {
    const b = doc?.flags?.[MODULE_ID]?.blast;
    const token = b ? canvas.tokens?.get(b.tokenId) : null;
    if (!launch || !b?.explosive || !token) return { launch: 0, arrive: 0, shot: null };
    const shot = Core.sequencer ? this.shotFor(b) : null;
    if (!shot) return { launch: 0, arrive: 0, shot: null };
    const squares = squaresBetween(token.center, centerOf(doc, this.grid(doc.parent)), canvas.grid.size);
    return { ...flightFor(shot, squares), shot };
  },

  async local({ template, launch = true, noBlast = false }, given = null) {
    const doc = given ?? (await fromUuid(template));
    const b = doc?.flags?.[MODULE_ID]?.blast;
    if (!doc || !b || doc.parent?.id !== canvas?.scene?.id) return false;
    const grid = this.grid(doc.parent);
    const center = centerOf(doc, grid);
    const token = canvas.tokens?.get(b.tokenId);
    const look = this.lookFor(b);
    const { arrive: travel, shot } = this.times(doc, { launch });
    // The template stays until the blast has been seen, then clears (veil).
    if (!noBlast) {
      const over = travel + 1200;
      this._boom.set(doc.id, Date.now() + over);
      setTimeout(() => {
        const t = doc.object;
        if (t && !t.destroyed) this.veil(t);
      }, over + 30);
    }
    if (look?.sound && !noBlast && Settings.get("arsenalSounds")) Sound.local({ key: look.sound, delay: travel });
    // Only the client that set it off starts the effects: Sequencer shows them to everyone.
    if (given === null || !Core.sequencer || !Settings.get("fxEnabled")) return true;
    try {
      const seq = new Sequence({ moduleName: MODULE_ID, softFail: true });
      // The round flies while everything else waits for the moment it lands (the same moment the
      // blast sounds on every client), rather than for its clip to end.
      if (shot) seq.effect().file(shot).atLocation(token).stretchTo(center);
      if (look && !noBlast) {
        const file = Core.jb2a(look.bases, look.wanted);
        if (file) {
          const fx = seq.effect().file(file).fadeOut(400).delay(Math.max(0, travel - (b.explosive ? BLOOM_LEAD : 0)));
          if (look.cone && token) fx.atLocation(token).stretchTo(center, { onlyX: false });
          else fx.atLocation(center).size(b.area.size / grid.distance * 1.15, { gridUnits: true });
          if (look.duration) fx.duration(look.duration);
        }
        if (Core.motion && b.explosive && !["smoke", "teargas", "poison", "biotoxin", "sleep"].includes(b.ammoType)) {
          seq.canvasPan().delay(travel).atLocation(center).shake({ duration: 350, strength: 4, rotation: false, fadeOutDuration: 200 });
        }
      }
      seq.play();
    } catch (err) {
      console.warn(`${MODULE_ID} | blast look`, err);
    }
    return true;
  },

  /* ---------------------------------------- */
  /*  Applying it (the GM)                    */
  /* ---------------------------------------- */

  /** The damage card that goes with an area: the newest after it was placed, for the same weapon. */
  damageFor(b) {
    const list = [...(game.messages ?? [])].filter((m) => {
      const a = m.flags?.[MODULE_ID]?.arsenal;
      return a?.kind === "damage" && a.actorId === b.actorId && a.itemId === b.itemId && (m.timestamp ?? 0) >= b.at - 1000;
    });
    const m = list.sort((x, y) => (y.timestamp ?? 0) - (x.timestamp ?? 0))[0];
    return m ? damageFromHtml(m.content) : null;
  },

  /** The GM's dialog: who is in it (untick anyone who dodged out or hid behind cover), Blown back. */
  async askAndApply(uuid, damage = null) {
    const doc = await fromUuid(uuid);
    const b = doc?.flags?.[MODULE_ID]?.blast;
    if (!doc || !b) return ui.notifications.warn(L(`${LANG}.Arsenal.Gone`));
    if (b.state === "resolved") return ui.notifications.info(L(`${LANG}.Arsenal.Done`));
    const effect = ammoEffect({ kind: b.kind, ammoType: b.ammoType, ammoName: b.ammoName });
    const dmg = damage ?? (effect.noDamage ? null : this.damageFor(b));
    if (!effect.noDamage && !dmg) return ui.notifications.warn(L(`${LANG}.Arsenal.RollDamageFirst`));
    const all = tokensIn(doc, doc.parent, { exclude: b.area.shape === "cone" ? b.tokenId : null }).filter((t) => t.actor);
    // Cover (2070 Ch07): pieces and rides in the area, and whatever stands between the blast (or the
    // shell's shooter) and each person, take the damage; whoever it still shields is left out.
    const covered = Cover.on && dmg;
    const inside = covered ? all.filter((t) => !Cover.isCover(t)) : all;
    const grid = this.grid(doc.parent);
    const shooter = doc.parent.tokens?.get(b.tokenId);
    const plan = covered
      ? Cover.areaPlan({
        scene: doc.parent, origin: b.area.shape === "cone" && shooter ? Cover.center(shooter, grid) : centerOf(doc, grid),
        people: inside.map((t) => ({ id: t.id, center: Cover.center(t, grid), ...Cover.riding(t, doc.parent) })), inside: all.filter((t) => Cover.isCover(t)).map((t) => t.id),
        damage: dmg.total, explosive: !!b.explosive, bunkerBuster: ["rocketLauncher", "missileLauncher"].includes(b.kind), exclude: [b.tokenId]
      })
      : { cover: [], hit: {} };
    const behind = (t) => plan.cover.find((c) => c.key === plan.hit[t.id]?.behind);
    const dodged = new Set(b.dodged ?? []);
    const rows = inside.map((t) => {
      const shield = behind(t);
      const out = dodged.has(t.id) || plan.hit[t.id]?.hit === false;
      const why = dodged.has(t.id) ? L(`${LANG}.Arsenal.Defense.DodgedOut`) : shield ? L(`${LANG}.Cover.${plan.hit[t.id].hit ? "Through" : "Shielded"}`, { cover: esc(Cover.label(shield.cover)) }) : "";
      return `<label class="ncm-check"><input type="checkbox" name="t-${t.id}"${out ? "" : " checked"}> ${esc(t.name)}${why ? ` <em>(${why})</em>` : ""}</label>`;
    }).join("") || `<p>${L(`${LANG}.Arsenal.Nobody`)}</p>`;
    const coverRows = plan.cover.map((c, i) => `<label class="ncm-check"><input type="checkbox" name="c-${i}" checked> ${esc(Cover.label(c.cover))} · ${L(`${LANG}.Cover.HpLine`, { before: c.result.before, after: c.result.after })}${c.result.destroyed ? ` · ${L(`${LANG}.Cover.Destroyed`)}` : ""}</label>`).join("");
    const blow = b.explosive && Settings.get("arsenalBlowBack");
    const content = `<div class="ncm-grid">${dmg ? `<p>${L(`${LANG}.Arsenal.Damage`, { total: dmg.total, ablation: dmg.ablation })}</p>` : ""}`
      + `<p class="ncm-ref">${L(`${LANG}.Arsenal.UntickHint`)}</p>${rows}`
      + (coverRows ? `<p class="ncm-ref">${L(`${LANG}.Cover.AreaHint`)}</p>${coverRows}` : "")
      + (blow ? `<label class="ncm-check"><input type="checkbox" name="blow" checked> ${L(`${LANG}.Arsenal.BlowBack`, { metres: blowBackMetres(b.kind) })}</label>` : "")
      + `<label class="ncm-check"><input type="checkbox" name="keep"${effect.persist ? " checked" : ""}> ${L(`${LANG}.Arsenal.KeepArea`)}</label></div>`;
    const picked = await Compat.DialogV2.prompt({
      window: { title: L(`${LANG}.Arsenal.ApplyTitle`) },
      classes: ["neon-combat", "ncm-dialog"],
      content,
      ok: {
        label: L(`${LANG}.Arsenal.Apply`),
        callback: (event, button) => {
          const f = button.form.elements;
          const cover = plan.cover.filter((c, i) => f[`c-${i}`]?.checked).map((c) => ({ kind: c.cover.kind, id: c.cover.id, section: c.cover.kind === "glass" ? c.cover.seat : c.section }));
          return { tokens: inside.filter((t) => f[`t-${t.id}`]?.checked).map((t) => t.id), cover, blow: !!f.blow?.checked, keep: !!f.keep?.checked };
        }
      },
      rejectClose: false
    });
    if (!picked) return null;
    return Socket.request("arsenalApply", { template: uuid, damage: dmg, ...picked });
  },

  /**
   * Apply an area (the active GM): Cyberpunk RED's own damage application for each one in it
   * (their armor, shields, damage reduction; its card), then fire, gas or EMP, then Blown back.
   */
  async applyAsGM({ template, damage, tokens = [], cover = [], blow = false, keep = false }) {
    const doc = await fromUuid(template);
    const b = doc?.flags?.[MODULE_ID]?.blast;
    if (!doc || !b || b.state === "resolved") return null;
    await doc.update({ [`flags.${MODULE_ID}.blast.state`]: "resolved" });
    const scene = doc.parent;
    const grid = this.grid(scene);
    const center = centerOf(doc, grid);
    const effect = ammoEffect({ kind: b.kind, ammoType: b.ammoType, ammoName: b.ammoName });
    const lines = [];
    const gas = ["teargas", "poison", "biotoxin", "sleep"].includes(String(b.ammoType ?? ""));
    // Whoever is hit is hit from where the attacker stands (a ProxiShield goes by that).
    // An area is thrown or fired: a ranged hit, and a fire when what it leaves is fire.
    Defence.setSource({ tokenId: b.tokenId, explosive: !!b.explosive, ranged: true, ammoType: b.ammoType, kind: b.kind });
    for (const id of tokens) {
      const tok = scene.tokens.get(id);
      const actor = tok?.actor;
      if (!actor) continue;
      const before = CPR.hp(actor).value;
      // A Sealed Environment with every window whole keeps gas outside.
      if (gas && Defence.sealedIn(tok, scene)) {
        lines.push(`<li><strong>${esc(tok.name)}</strong> · ${L(`${LANG}.Guard.Sealed`)}</li>`);
        continue;
      }
      if (!effect.noDamage && damage && typeof actor._applyDamage === "function") {
        await actor._applyDamage(damage.total, damage.bonus, "body", damage.ablation, damage.ammoVariety || b.ammoVariety, damage.ignoreArmorPercent, damage.ignoreBelowSP, damage.lethal,
          { damageReductionRole: true, damageReductionAE: true, useShield: true, brainDamageReduction: false });
      }
      const hurt = CPR.hp(actor).value < before;
      const notes = [];
      if (hurt && effect.onDamage?.length) {
        // Dragon Skin: fire catches only when the damage beat the SP by 4 or more.
        const catches = effect.onDamage.filter((c) => !FIRE.includes(c) || Defence.fireCatches(actor, damage?.total));
        if (catches.length) await Conditions.add(catches, actor);
        if (catches.length) notes.push(catches.map((c) => Registry.get(c)?.name ?? c).join(", "));
        if (catches.length < effect.onDamage.length) notes.push(L(`${LANG}.Guard.${Defence.fireStop(actor, damage?.total) === "thermaSkin" ? "ThermaSkinShort" : "DragonSkinShort"}`));
      }
      if (effect.conditions?.length && !effect.save) {
        await Conditions.add(effect.conditions, actor);
        notes.push(effect.conditions.map((c) => Registry.get(c)?.name ?? c).join(", "));
      }
      if (effect.douse) {
        await Conditions.remove(["onFireMild", "onFireStrong", "onFireDeadly"], actor);
        notes.push(L(`${LANG}.Arsenal.Doused`));
      }
      if (effect.save) await this.saveCard(actor, b, effect);
      if (blow && hurt && !Defence.rooted(actor)) {
        const where = this.blowTo(tok, center, blowBackMetres(b.kind), grid);
        if (where) {
          await tok.update({ x: where.x, y: where.y }, { [MODULE_ID]: { free: true } }); // thrown, not walked
          if (where.wall) {
            await Conditions.add("intoTheWall", actor);
            notes.push(Registry.get("intoTheWall")?.name ?? "Into the Wall");
          } else notes.push(L(`${LANG}.Arsenal.BlownBack`));
        }
      }
      lines.push(`<li><strong>${esc(tok.name)}</strong>${effect.noDamage ? "" : ` · ${L(`${LANG}.Arsenal.HpLine`, { before, after: CPR.hp(actor).value })}`}${notes.length ? ` · ${esc(notes.join(" · "))}` : ""}</li>`);
    }
    Defence.setSource(null);
    const bunkerBuster = ["rocketLauncher", "missileLauncher"].includes(b.kind);
    for (const c of cover) {
      const r = await Cover.damageAsGM({ scene: scene.id, ...c, amount: damage?.total ?? 0, explosive: !!b.explosive, bunkerBuster, quiet: true });
      if (r) lines.push(`<li><strong>${esc(r.label)}</strong> · ${L(`${LANG}.Cover.HpLine`, { before: r.before, after: r.after })}${r.destroyed ? ` · ${L(`${LANG}.Cover.Destroyed`)}` : ""}</li>`);
    }
    if (!keep && !effect.persist) await doc.delete();
    const actor = game.actors.get(b.actorId);
    await Cards.post({
      actor,
      kicker: L(`${LANG}.Arsenal.Kicker`),
      title: L(`${LANG}.Arsenal.Applied`, { count: lines.length }),
      tone: "pink",
      body: lines.length ? `<ul class="ncm-chain-pay">${lines.join("")}</ul>` : `<p>${L(`${LANG}.Arsenal.Nobody`)}</p>`
    });
    return lines.length;
  },

  /** Where a token thrown by the blast stops: its new corner, and whether a wall stopped it. */
  blowTo(tok, center, metres, grid) {
    const to = blownBack(tok, center, metres, grid, Math.random() * 360);
    const w = (Number(tok.width) || 1) * grid.size;
    const h = (Number(tok.height) || 1) * grid.size;
    const from = { x: tok.x + w / 2, y: tok.y + h / 2 };
    const stop = Compat.moveBlocked(from, { x: to.x + w / 2, y: to.y + h / 2 });
    if (!stop) return { ...to, wall: false };
    const snap = (v) => Math.round(v / grid.size) * grid.size;
    return { x: snap(stop.x - w / 2), y: snap(stop.y - h / 2), wall: true };
  },

  /** A save against the ammo, for the target's player (and the GM) to roll with CPR's own roll. */
  saveCard(actor, b, effect) {
    const adds = (effect.conditions ?? []).join(",");
    return Cards.post({
      actor,
      kicker: L(`${LANG}.Arsenal.Kicker`),
      title: L(`${LANG}.Arsenal.Save`, { name: esc(actor.name), skill: esc(effect.save.skill), dv: effect.save.dv }),
      tone: "cyan",
      body: `<p>${L(`${LANG}.Arsenal.SaveBody`, { ammo: esc(b.ammoName || b.ammoType) })}</p>`,
      buttons: [{ action: "arsenal-save", label: L(`${LANG}.Arsenal.RollSave`, { skill: esc(effect.save.skill) }), icon: "fa-solid fa-shield-virus", owner: true,
        data: { skill: effect.save.skill, dv: effect.save.dv, adds, direct: effect.direct ?? "" } }],
      whisper: Cards.owners(actor)
    });
  }
};
