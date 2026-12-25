import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { placePreview, rectData } from "../arsenal/place.js";
import { MATERIALS, THICKNESS, coverHp } from "./data.js";
import { L, esc } from "../util.js";

const PACK = `${MODULE_ID}.cover`;
const T = (k, d) => L(`${LANG}.Cover.${k}`, d);

/** Things people hide behind, by what they're made of and whether they're too tall to see over (2070 Core Rules Ch07's cover, and Diwako's Create Cover list). */
export const PRESETS = [
  ["Bank Vault Door", "steel", "thick", true], ["Bank Window Glass", "glass", "thick"], ["Bar", "wood", "thick"], ["Boulder", "stone", "thick"],
  ["Bulletproof Windshield", "glass", "thin"], ["Car Door", "steel", "thin"], ["Data Term", "concrete", "thick"], ["Engine Block", "steel", "thick"],
  ["Hydrant", "steel", "thick"], ["Log Cabin Wall", "wood", "thick", true], ["Metal Door", "steel", "thin", true], ["Office Cubicle", "plaster", "thin"],
  ["Office Wall", "plaster", "thick", true], ["Overturned Table", "wood", "thin"], ["Prison Visitation Glass", "glass", "thin"], ["Refrigerator", "steel", "thin"],
  ["Shipping Container", "steel", "thin", true], ["Sofa", "plaster", "thin"], ["Statue", "stone", "thin"], ["Tree", "wood", "thick"],
  ["Utility Pole", "concrete", "thick"], ["Wardrobe", "wood", "thin"], ["Windshield", "plaster", "thin"], ["Wooden Door", "wood", "thin", true]
].map(([name, material, thickness, sight = false]) => ({ name, material, thickness, sight }));

/** What was asked for, made whole, pure: { name, material, thickness, hp, width, height, sight, hidden }. HP 0 (Plaster, Thin) is no cover: null. */
export function pieceSpec({ name = "", material = "", thickness = "thick", hp = null, width = 1, height = 1, sight = false, hidden = false } = {}) {
  const book = coverHp(material, thickness);
  if (book === null) return null;
  const own = hp === null || hp === "" ? book : Math.floor(Number(hp));
  if (!(own > 0)) return null;
  const side = (v) => Math.min(20, Math.max(0.5, Number(v) || 1));
  return { name: String(name).trim(), material, thickness: thickness === "thin" ? "thin" : "thick", hp: own, width: side(width), height: side(height), sight: !!sight && material !== "glass", hidden: !!hidden };
}

/** The cover piece whose art stands for a spec: the one of its name, else one of its material and thickness, else of its material. */
export function pieceFor(spec, pieces) {
  const named = (p) => spec.name && String(p.name ?? "").toLowerCase().startsWith(spec.name.toLowerCase());
  const made = (p) => p.material === spec.material;
  return pieces.find((p) => made(p) && named(p)) ?? pieces.find((p) => made(p) && p.thickness === spec.thickness) ?? pieces.find(made) ?? null;
}

/**
 * The GM's Create Cover: pick what it is (or its material, thickness, size and HP), and put it on
 * the map. It's a Neon Cover piece like those dragged from the compendium, with HP of its own.
 */
export const CreateCover = {
  init() {
    Hooks.on("getSceneControlButtons", (controls) => Compat.addSceneTools(controls, [
      { name: "ncm-cover-create", title: `${LANG}.Cover.Create.Tool`, icon: "fa-solid fa-cubes-stacked", visible: !!game.user?.isGM, onClick: () => this.open() }
    ]));
  },

  async open() {
    if (!game.user?.isGM) {
      ui.notifications.warn(T("Create.GmOnly"));
      return null;
    }
    if (!canvas?.scene) return null;
    const named = PRESETS.map((p, i) => `<option value="${i}">${esc(p.name)} · ${esc(T(`Material.${p.material}`))} (${esc(T(`Thickness.${p.thickness}`))})</option>`).join("");
    const list = (keys, group, chosen) => keys.map((k) => `<option value="${k}"${k === chosen ? " selected" : ""}>${esc(T(`${group}.${k}`))}</option>`).join("");
    const given = await Compat.DialogV2.prompt({
      window: { title: T("Create.Tool") },
      classes: ["neon-combat", "ncm-dialog"],
      content: `<div class="ncm-grid"><p class="ncm-hint">${T("Create.Hint")}</p>`
        + `<label>${T("Create.Preset")}<select name="preset"><option value="">${T("Create.Custom")}</option>${named}</select></label>`
        + `<label>${T("Create.Name")}<input type="text" name="name"></label>`
        + `<label>${T("Create.Material")}<select name="material">${list(MATERIALS, "Material", "steel")}</select></label>`
        + `<label>${T("Create.Thickness")}<select name="thickness">${list(THICKNESS, "Thickness", "thick")}</select></label>`
        + `<label>${T("Create.Hp")}<input type="number" name="hp" min="1" step="1" placeholder="${T("Create.HpBook")}"></label>`
        + `<label>${T("Create.Width")}<input type="number" name="width" min="0.5" max="20" step="0.5" value="1"></label>`
        + `<label>${T("Create.Height")}<input type="number" name="height" min="0.5" max="20" step="0.5" value="1"></label>`
        + `<label class="ncm-check"><input type="checkbox" name="sight"> ${T("Create.Sight")}</label>`
        + `<label class="ncm-check"><input type="checkbox" name="hidden"${Settings.get("coverPlaceHidden") ? " checked" : ""}> ${T("Create.Hidden")}</label></div>`,
      ok: {
        label: T("Create.Place"),
        callback: (event, button) => {
          const f = button.form.elements;
          return { preset: f.preset.value, name: f.name.value, material: f.material.value, thickness: f.thickness.value, hp: f.hp.value, width: f.width.value, height: f.height.value, sight: f.sight.checked, hidden: f.hidden.checked };
        }
      },
      rejectClose: false
    });
    if (!given) return null;
    const preset = given.preset === "" ? null : PRESETS[Number(given.preset)];
    return this.create({ ...given, ...(preset ? { material: preset.material, thickness: preset.thickness, sight: preset.sight || given.sight, name: given.name || preset.name } : {}) });
  },

  /**
   * Make a piece and put it on the map: at `at` (its top left), or where the GM clicks.
   * @param {object} o - see pieceSpec; HP left out is the book's
   */
  async create({ at = null, ...given } = {}) {
    if (!game.user?.isGM || !canvas?.scene) return null;
    const spec = pieceSpec(given);
    if (!spec) {
      ui.notifications.warn(T("Create.NoHp"));
      return null;
    }
    const spot = at ?? (await this.pick(spec));
    if (!spot) return null;
    const actor = await this.actorFor(spec);
    if (!actor) return null;
    const label = spec.name || `${T(`Material.${spec.material}`)} (${T(`Thickness.${spec.thickness}`)})`;
    const token = await actor.getTokenDocument({
      name: label, x: spot.x, y: spot.y, width: spec.width, height: spec.height, hidden: spec.hidden, actorLink: false,
      delta: { name: label, system: { derivedStats: { hp: { value: spec.hp, max: spec.hp } } }, flags: { [MODULE_ID]: { cover: { material: spec.material, thickness: spec.thickness, sight: spec.sight } } } }
    });
    const [made] = await canvas.scene.createEmbeddedDocuments("Token", [token.toObject()]);
    return made ?? null;
  },

  async pick(spec) {
    const size = Number(canvas.scene.grid?.size) || 100;
    const grid = { size, distance: Number(canvas.scene.grid?.distance) || 2 };
    const [w, h] = [spec.width * size, spec.height * size];
    // On the grid: the middle of a piece an odd number of squares wide is a square's, an even one's a corner.
    const corner = (p) => ({ x: Math.round((p.x - w / 2) / size) * size, y: Math.round((p.y - h / 2) / size) * size });
    const doc = await placePreview({ at: (p) => rectData(corner(p), w, h, grid), start: Compat.mousePosition ?? { x: 0, y: 0 }, width: w, hint: T("Create.PlaceHint") });
    return doc ? { x: doc.x, y: doc.y } : null;
  },

  /** The world's actor for a piece: the one brought in for it before, else from the Neon Cover compendium. */
  async actorFor(spec) {
    const pack = game.packs?.get(PACK);
    const docs = (await pack?.getDocuments()) ?? [];
    const pieces = docs.map((doc) => ({ doc, name: doc.name, ...(doc.flags?.[MODULE_ID]?.cover ?? {}) }));
    const piece = pieceFor(spec, pieces);
    if (!piece) {
      ui.notifications.warn(T("Create.NoPack"));
      return null;
    }
    const ours = game.actors.find((a) => a.flags?.[MODULE_ID]?.coverPiece === piece.doc.id);
    if (ours) return ours;
    const data = game.actors.fromCompendium(piece.doc);
    foundry.utils.setProperty(data, `flags.${MODULE_ID}.coverPiece`, piece.doc.id);
    return Actor.create(data);
  }
};
