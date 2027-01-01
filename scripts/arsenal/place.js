import { LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { L } from "../util.js";
import { templateData } from "./area.js";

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

/** A rectangle of w × h pixels with its top left at (x, y), as a template: along its diagonal, in the scene's units. */
export function rectData({ x, y }, w, h, grid) {
  return { t: "rect", x, y, distance: (Math.hypot(w, h) / grid.size) * grid.distance, direction: (Math.atan2(h, w) * 180) / Math.PI };
}

/**
 * Let this user put a template down with the pointer: it follows the mouse; a click puts it there,
 * a right-click or Escape gives up. Nothing is made: resolves to the template's document as placed
 * (unsaved), or null.
 * @param {object} o - at(point): its data there; start: where it's drawn first; width: the side it
 *   should have (pixels, a rectangle); data: what else goes on the document; hint: said as it starts
 */
export async function placePreview({ at, start, width = 0, data = {}, hint = "" }) {
  // Foundry draws a square from its diagonal, and how long that diagonal must be depends on the
  // scene's rule for diagonals (equidistant: a 10 m square came out 14 m, 7 squares for 5). So
  // the preview is measured once it's drawn and the diagonal scaled until the square is right.
  let fit = 1;
  const here = (p) => {
    const { side, ...d } = at(p);
    if (d.t === "rect") d.distance *= fit;
    return d;
  };
  const cls = CONFIG.MeasuredTemplate.documentClass;
  const doc = new cls({ ...here(start), author: game.user.id, fillColor: game.user.color?.css ?? game.user.color ?? "#ff2a6d", ...data }, { parent: canvas.scene });
  const preview = new CONFIG.MeasuredTemplate.objectClass(doc);
  await preview.draw();
  const calibrate = () => {
    if (fit !== 1 || !width) return;
    const f = squareFit(Number(preview.shape?.width), width);
    if (f === 1) return;
    fit = f;
    doc.updateSource({ distance: doc.distance * fit });
  };
  calibrate();
  const layer = canvas.templates;
  const before = canvas.activeLayer;
  layer.activate?.();
  layer.preview?.addChild(preview);
  if (hint) ui.notifications.info(hint);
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
      doc.updateSource(here(p));
      refresh();
    };
    const finish = (ok) => {
      if (done) return;
      done = true;
      canvas.stage.off("pointermove", move);
      canvas.stage.off("pointerdown", down);
      document.removeEventListener("keydown", key, true);
      layer.preview?.removeChild(preview);
      preview.destroy?.({ children: true });
      before?.activate?.();
      resolve(ok ? doc : null);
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
}

const gridOf = (scene = canvas?.scene) => ({ size: Number(scene?.grid?.size) || 100, distance: Number(scene?.grid?.distance) || 2 });

/** The square area tool: a square of any size, put on the map with the pointer, for whatever isn't an attack. */
export const SquareTool = {
  size: 10,

  init() {
    Hooks.on("getSceneControlButtons", (controls) => Compat.addSceneTools(controls, [
      { name: "ncm-square", title: `${LANG}.Square.Tool`, icon: "fa-regular fa-square", visible: !!game.user?.can?.("TEMPLATE_CREATE"), onClick: () => this.place() }
    ], "templates"));
  },

  async ask() {
    const size = await Compat.DialogV2.prompt({
      window: { title: L(`${LANG}.Square.Tool`) },
      classes: ["neon-combat", "ncm-dialog"],
      content: `<div class="ncm-grid"><label>${L(`${LANG}.Square.Size`)}<input type="number" name="size" min="1" max="100" step="1" value="${this.size}" autofocus></label></div>`,
      ok: { label: L(`${LANG}.Square.Place`), callback: (event, button) => Number(button.form.elements.size.value) },
      rejectClose: false
    });
    return Number(size) > 0 ? Math.min(100, Number(size)) : null;
  },

  /** Place a square `size` m/yds a side (asked for when it isn't given). Resolves to the template, or null. */
  async place(size = null) {
    if (!canvas?.scene) return null;
    const side = Number(size) > 0 ? Number(size) : await this.ask();
    if (!side) return null;
    this.size = side;
    const grid = gridOf();
    const doc = await placePreview({
      at: (p) => templateData({ shape: "rect", size: side }, { center: Compat.snapCenter(p) }, grid),
      start: Compat.mousePosition ?? { x: 0, y: 0 }, width: (side / grid.distance) * grid.size, hint: L(`${LANG}.Arsenal.PlaceHint`, { size: side })
    });
    if (!doc) return null;
    const [made] = await canvas.scene.createEmbeddedDocuments("MeasuredTemplate", [doc.toObject()]);
    return made ?? null;
  }
};
