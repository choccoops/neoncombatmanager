import { LANG } from "../constants.js";
import { L, esc } from "../util.js";
import { MAX_DV, MAX_WEAPONS, DV_STEPS, capped } from "./hover-data.js";

/** The hover info as HTML, from a snapshot alone: nothing here looks anything up, so nothing here can tell what the snapshot doesn't. */

const T = (k, d) => L(`${LANG}.HoverInfo.${k}`, d);
const TAG_ICON = { hidden: "fa-eye-slash", secret: "fa-user-secret", cloaked: "fa-ghost" };
const KIND_ICON = { ranged: ["fa-gun"], melee: ["fa-hand-fist"], both: ["fa-gun", "fa-hand-fist"] };
const TONE = { lightlyWounded: "wound-light", seriouslyWounded: "wound-serious", mortallyWounded: "wound-mortal", marked: "wound-light", damaged: "wound-serious", failing: "wound-mortal", gone: "wound-mortal" };
const icon = (name) => `<i class="fa-solid ${name}" aria-hidden="true"></i>`;

/** A Wound State, or a machine's condition, in words. */
export const stateLabel = (state) => (/ounded$/.test(state ?? "") ? L(`${LANG}.Wound.${state}`) : state ? T(`Condition.${state}`) : "");

/** Health in one phrase (also what a screen reader is told). */
export function healthText(h, sdp = false) {
  if (!h) return "";
  if (h.kind === "numbers") return T(sdp ? "Sdp" : "Hp", { value: h.value, max: h.max });
  return stateLabel(h.wound);
}

function health(h, sdp) {
  if (!h) return "";
  const text = healthText(h, sdp);
  if (h.kind === "wound") return `<p class="ncm-hv-state ${TONE[h.wound] ?? ""}">${esc(text)}</p>`;
  return `<div class="ncm-hv-health ${TONE[h.wound] ?? ""}"><div class="ncm-hp" style="--pct:${Number(h.pct) || 0}%"><span class="ncm-hp-fill"></span></div><span>${esc(text)}</span></div>`;
}

const armorLine = (a) => {
  const bits = [a.condition ? T(`Condition.${a.condition}`) : "", a.chrome ? T("WithChrome") : ""].filter(Boolean).map((b) => `<em>${esc(b)}</em>`).join("");
  const nums = a.sp !== undefined ? T("Sp", { sp: a.sp, max: a.spMax }) : a.hp !== undefined ? T("Hp", { value: a.hp, max: a.hpMax }) : "";
  return `<li>${icon("fa-shield-halved")}<span><b>${esc(a.label)}</b><small>${esc(T(`Where.${a.where}`))}</small>${bits}</span>${nums ? `<strong>${esc(nums)}</strong>` : ""}</li>`;
};

const weaponLine = (w) => {
  const kind = T(`Kind.${w.kind}`);
  const ammo = w.ammo ? `<strong>${esc(T("Ammo", { value: w.ammo.value, max: w.ammo.max }))}</strong>` : "";
  return `<li><span class="ncm-hv-kind" role="img" aria-label="${esc(kind)}">${KIND_ICON[w.kind].map(icon).join("")}</span>`
    + `<span><b>${esc(w.count > 1 ? T("Times", { name: w.label, count: w.count }) : w.label)}</b>${w.ammo?.type ? `<em>${esc(w.ammo.type)}</em>` : ""}</span>${ammo}</li>`;
};

const more = (n) => (n ? `<li class="ncm-hv-more">${esc(T("More", { count: n }))}</li>` : "");
const closeButton = () => `<button type="button" class="ncm-mini ncm-hv-close" data-hover="close" aria-label="${esc(T("Unpin"))}">${icon("fa-xmark")}</button>`;

/** What it is. "" with nothing to say. */
export function intelHtml(s, { pinned = false } = {}) {
  if (!s?.intel) return "";
  const { list, more: rest } = capped(s.weapons, MAX_WEAPONS);
  const tags = s.tags.map((t) => `<span class="ncm-hv-tag">${icon(TAG_ICON[t])}${esc(T(`Tag.${t}`))}</span>`).join("");
  const lines = [...s.armor.map(armorLine), ...list.map(weaponLine), more(rest)].join("");
  const extra = s.extra.map((x) => `<li>${/^fa-[\w -]+$/.test(x.icon ?? "") ? icon(x.icon) : "<i></i>"}<span>${esc(x.label)}</span><strong>${esc(x.value ?? "")}</strong></li>`).join("");
  const conditions = s.conditions.map((c) => `<li>${c.img ? `<img src="${esc(c.img)}" alt="">` : ""}${esc(c.label)}</li>`).join("");
  const body = health(s.health, s.kind === "vehicle") + (lines ? `<ul class="ncm-hv-lines">${lines}</ul>` : "") + (extra ? `<ul class="ncm-hv-lines">${extra}</ul>` : "") + (conditions ? `<ul class="ncm-hv-conditions">${conditions}</ul>` : "");
  if (!s.name && !tags && !body) return "";
  return `<header><h3>${esc(s.name ?? (s.kind === "cover" ? L(`${LANG}.Cover.Kicker`) : L(`${LANG}.Carousel.Unknown`)))}</h3>${tags}${pinned ? closeButton() : ""}</header>${body}`;
}

/** The DV panel. "" with no rows. `from`: whose DVs, when several tokens are selected; `close`: the close button goes here. */
export function dvHtml(s, { pinned = false, from = "", close = false } = {}) {
  if (!s?.dv.length) return "";
  const { list, more: rest } = capped(s.dv, MAX_DV);
  const steps = DV_STEPS.map(([, k]) => k);
  const rows = list.map((r) => {
    const n = steps.indexOf(r.step) + 1;
    const word = r.step ? T(`Step.${r.step}`) : T("OutOfRange");
    const bars = r.step ? `<span class="ncm-hv-bars" aria-hidden="true">${steps.map((_, i) => `<i${i < n ? ' class="on"' : ""}></i>`).join("")}</span>` : "";
    return `<li class="${r.step ? `step-${r.step}` : "is-out"}"><strong>${r.dv === null ? "–" : esc(r.dv)}</strong><span><b>${esc(r.mode === "autofire" ? T("Autofire", { name: r.label }) : r.label)}</b>`
      + `<small>${bars}${esc(word)}</small>${r.empty ? `<em class="ncm-hv-empty">${esc(T("Empty"))}</em>` : ""}</span></li>`;
  }).join("");
  const note = pinned ? `<span class="ncm-hv-note" data-tooltip="${esc(T("TableOnly"))}" role="img" aria-label="${esc(T("TableOnly"))}">${icon("fa-circle-info")}</span>` : "";
  return `<header><h3>${esc(from ? T("DvFrom", { name: from }) : T("Dv"))}</h3>${note}${close ? closeButton() : ""}</header><ul class="ncm-hv-dvs">${rows}${more(rest)}</ul>`;
}

/** The range chip. */
export function rangeHtml(s) {
  const r = s?.range;
  if (!r) return "";
  const tags = [];
  if (r.rise) tags.push(T(r.rise > 0 ? "Higher" : "Lower", { value: Math.abs(r.rise), units: r.units }));
  if (r.by === "link") tags.push(T("Linked"));
  if (r.by === "band") tags.push(T("Band"));
  const c = r.cover;
  if (c) tags.push(c.hp === undefined ? c.label : T("Cover", { cover: c.label, hp: c.hp, max: c.max }));
  return `<strong>${esc(T("Range", { value: r.value, units: r.units }))}</strong>${tags.map((t) => `<span>${esc(t)}</span>`).join("")}`;
}
