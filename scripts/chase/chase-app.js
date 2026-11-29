import { MODULE_ID, TEMPLATE_PATH, LANG } from "../constants.js";
import { Chase } from "./chase.js";
import { L } from "../util.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * The Chase Grid window (2070 Core Rules ch.11): the line of squares with every vehicle on it,
 * and a row per vehicle with who's driving, how it positions, the quickhacks on it and the range
 * to the others. Whoever's at the wheel positions and takes Maneuvers from its row; the GM sets
 * the grid, drops obstacles in the road and ends the Round's positioning.
 */
export class ChaseApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static instance = null;

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-chase`,
    classes: ["neon-combat", "ncm-window", "ncm-chase"],
    window: { icon: "fa-solid fa-car-side", resizable: true },
    position: { width: 560, height: "auto" },
    actions: {
      startChase: ChaseApp.#gm(() => Chase.start()),
      endChase: ChaseApp.#gm(() => Chase.end()),
      addVehicles: ChaseApp.#gm(() => Chase.add()),
      endRound: ChaseApp.#gm(() => Chase.endRound(game.combat, { force: true })),
      obstacle: ChaseApp.#gm((app, t) => Chase.obstacle(Number(t.dataset.dv))),
      shift: ChaseApp.#gm((app, t) => Chase.shift(ChaseApp.#row(t), Number(t.dataset.by))),
      setOut: ChaseApp.#gm((app, t) => Chase.setOut(ChaseApp.#row(t), t.dataset.why || null)),
      refill: ChaseApp.#gm((app, t) => Chase.refill(ChaseApp.#row(t))),
      leap: async (event, t) => ChaseApp.#run(Chase.leap(await fromUuid(t.dataset.actor), ChaseApp.#row(t), t.dataset.to)),
      position: (event, t) => ChaseApp.#run(Chase.position(ChaseApp.#row(t), t.dataset.intent, { event })),
      maneuver: (event, t) => ChaseApp.#run(Chase.maneuver(ChaseApp.#row(t), t.dataset.key, t.dataset.target || null, { event })),
      help: async (event, t) => ChaseApp.#run(Chase.help(await fromUuid(t.dataset.actor), ChaseApp.#row(t), t.dataset.what, { event }))
    }
  };

  static PARTS = { body: { template: `${TEMPLATE_PATH}/chase.hbs` } };

  static open() {
    this.instance ??= new this();
    Chase.app = this.instance;
    this.instance.render(true);
    return this.instance;
  }

  static #row(target) {
    return target.closest("[data-vehicle]")?.dataset.vehicle ?? null;
  }

  static #run(promise) {
    return Promise.resolve(promise).catch((err) => {
      console.error(`${MODULE_ID} | chase`, err);
      ui.notifications?.error(err.message);
    });
  }

  static #gm(fn) {
    return function (event, target) {
      if (!game.user.isGM) return null;
      return ChaseApp.#run(fn(this, target));
    };
  }

  get title() {
    return L(`${LANG}.Chase.Title`);
  }

  _onClose(options) {
    super._onClose?.(options);
    ChaseApp.instance = null;
    Chase.app = null;
  }

  async _prepareContext() {
    return Chase.context();
  }
}
