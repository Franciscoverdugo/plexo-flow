// @ts-nocheck
/*
 * Swimlane flow editor engine (framework-free, ported from the SIPOC/Swimlane HTML tool).
 * React mounts it with <FlowEditor>; the engine owns its DOM inside `root`.
 *
 * Map JSON: { lanes:[{id,name,rows}], nodes:[{id,type,lane,row,col,text,time,vt,manual,bottleneck,comment,kz,kzText,subprocess}],
 *             links:[{id,from,to,label,route,type}] }
 */
import "./editor.css";

export const CW = 168, CH = 112, LW = 46;
export const VTS = ["VA", "NVA", "NNVA"];
export const VTN = { VA: "Agrega valor", NVA: "No agrega valor (desperdicio)", NNVA: "No agrega valor pero es necesario" };
export const UNIT_S = { min: "min", h: "h", days: "d" };
const UNIT_L = { min: "minutos", h: "horas", days: "días" };
export const SH = {
  process: { n: "Proceso", w: 128, h: 64, num: true, d: "Nuevo proceso" },
  decision: { n: "Decisión", w: 116, h: 66, num: true, d: "¿Decisión?" },
  start: { n: "Inicio", w: 86, h: 32, d: "Inicio" },
  end: { n: "Fin", w: 86, h: 32, d: "Fin" },
  inventory: { n: "Inventario / espera", w: 74, h: 62, num: true, d: "Espera", vt: "NVA" },
  transport: { n: "Transporte / envío", w: 104, h: 54, num: true, d: "Envío", vt: "NVA" },
  inspect: { n: "Inspección", w: 112, h: 54, num: true, d: "Inspección", vt: "NNVA" },
  data: { n: "Documento / sistema", w: 112, h: 54, d: "Sistema / registro" },
  kaizen: { n: "Explosión Kaizen", w: 112, h: 76, d: "Mejora" },
  note: { n: "Nota", w: 124, h: 46, d: "Nota" },
};
export const CN = {
  flow: { n: "Flujo del proceso" }, push: { n: "Empujar (push)" }, pull: { n: "Jalar (pull)" },
  info: { n: "Información manual" }, elec: { n: "Información electrónica" }, rework: { n: "Retrabajo / regreso" },
};
const ICON = {
  tl: '<svg width="12" height="22" viewBox="0 0 12 22"><rect x="1" y="1" width="10" height="20" rx="2" fill="#333"/><circle cx="6" cy="6" r="2.5" fill="#e53935"/><circle cx="6" cy="11" r="2.5" fill="#fdd835"/><circle cx="6" cy="16" r="2.5" fill="#43a047"/></svg>',
  hand: '<svg width="17" height="20" viewBox="0 0 17 20"><g fill="#f57c00"><rect x="2.6" y="3.4" width="2.6" height="9" rx="1.3"/><rect x="5.8" y="1" width="2.6" height="10" rx="1.3"/><rect x="9" y="1.4" width="2.6" height="10" rx="1.3"/><rect x="12.2" y="3.4" width="2.6" height="9" rx="1.3"/><path d="M2.6 9.5h12.2v3.6c0 3.6-2.6 6.2-6 6.2-2.8 0-4.4-1.6-5.6-3.8L.4 11.6c-.5-1 .8-1.9 1.6-1.1l.6.7z"/></g></svg>',
  warn: '<svg width="20" height="18" viewBox="0 0 20 18" style="flex:none"><path d="M10 1.5L19 16.5H1z" fill="#fff" stroke="#d32f2f" stroke-width="2" stroke-linejoin="round"/><path d="M10 6.5v4.5" stroke="#d32f2f" stroke-width="2"/><circle cx="10" cy="13.6" r="1.1" fill="#d32f2f"/></svg>',
  drill: '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 3l3 3 3-3" fill="none" stroke="#1F4E79" stroke-width="1.8"/></svg>',
};
export function shapeSVG(t, w, h) {
  switch (t) {
    case "decision": return `<polygon points="${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}" fill="#FFC000" stroke="#c79100" stroke-width="1.2"/>`;
    case "inventory": return `<polygon points="${w / 2},2 ${w - 2},${h - 2} 2,${h - 2}" fill="#fff" stroke="#111" stroke-width="1.6"/><text x="${w / 2}" y="${h * 0.62}" text-anchor="middle" font-size="${Math.max(10, h * 0.3)}" font-weight="700" fill="#111">I</text>`;
    case "transport": { const b = h * 0.72; return `<rect x="1" y="2" width="${w * 0.62}" height="${b - 2}" fill="#fff" stroke="#111" stroke-width="1.4"/><path d="M${w * 0.62 + 1} ${h * 0.25}h${w * 0.2}l${w * 0.16} ${h * 0.2}v${b - h * 0.45}h-${w * 0.36}z" fill="#fff" stroke="#111" stroke-width="1.4"/><circle cx="${w * 0.2}" cy="${b + h * 0.12}" r="${h * 0.11}" fill="#fff" stroke="#111" stroke-width="1.4"/><circle cx="${w * 0.8}" cy="${b + h * 0.12}" r="${h * 0.11}" fill="#fff" stroke="#111" stroke-width="1.4"/>`; }
    case "data": return `<path d="M1 1H${w - 1}V${h - 9}C${w * 0.75} ${h - 18} ${w * 0.25} ${h + 4} 1 ${h - 6}Z" fill="#eef4fb" stroke="#1F4E79" stroke-width="1.4"/>`;
    case "kaizen": { let p = ""; const n = 12, cx = w / 2, cy = h / 2; for (let i = 0; i < n * 2; i++) { const a = Math.PI * i / n, r = i % 2 ? 0.72 : 1; p += (cx + Math.cos(a) * (w / 2 - 1) * r).toFixed(1) + "," + (cy + Math.sin(a) * (h / 2 - 1) * r).toFixed(1) + " "; } return `<polygon points="${p}" fill="#FFE082" stroke="#d32f2f" stroke-width="1.6"/>`; }
    case "process": return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="#1F4E79"/><rect x="1" y="${h * 0.68}" width="${w - 2}" height="${h * 0.32 - 1}" fill="#fff" stroke="#1F4E79"/>`;
    case "start": case "end": return `<rect x="1" y="${h * 0.2}" width="${w - 2}" height="${h * 0.6}" rx="${h * 0.3}" fill="#fff" stroke="#222" stroke-width="1.4"/>`;
    case "inspect": return `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="#fff" stroke="#1F4E79" stroke-width="2"/><path d="M${w * 0.38} ${h * 0.5}l${w * 0.08} ${h * 0.18} ${w * 0.16}-${h * 0.36}" fill="none" stroke="#2e7d32" stroke-width="2.4"/>`;
    case "note": return `<rect x="1" y="${h * 0.15}" width="${w - 2}" height="${h * 0.7}" rx="3" fill="#fff3c4" stroke="#d8a800"/><path d="M${w * 0.2} ${h * 0.28}l${w * 0.1} ${h * 0.44}h-${w * 0.2}z" fill="#fff" stroke="#d32f2f" stroke-width="1.4"/>`;
  }
  return "";
}
export function markerDefs() {
  const col = { flow: "#111", push: "#111", pull: "#2e7d32", info: "#444", elec: "#1565c0", rework: "#c62828" };
  return "<defs>" + Object.keys(col).map((k) => `<marker id="ah-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="${k === "push" ? 2.4 : 7}" markerHeight="${k === "push" ? 2.4 : 7}" markerUnits="${k === "push" ? "strokeWidth" : "userSpaceOnUse"}" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${col[k]}"/></marker>`).join("") + '<marker id="ah-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#e65100"/></marker></defs>';
}
function connSVG(c) { return `<svg viewBox="0 0 38 12"><path class="ln c-${c}" d="M1 6H30" marker-end="url(#ah-${c})"/>${markerDefs()}</svg>`; }
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const clone = (o) => JSON.parse(JSON.stringify(o));
export const fmt = (x) => (Math.round(x * 10) / 10).toLocaleString("en-US");

export function layout(v) {
  let y = 0; const L = {};
  const lanes = (v.lanes || []).map((l) => { const used = v.nodes.filter((n) => n.lane === l.id).reduce((m, n) => Math.max(m, n.row + 1), 0); const rows = Math.max(l.rows || 1, used, 1); const o = { l, rows, top: y }; L[l.id] = o; y += rows * CH; return o; });
  const cols = Math.max(10, v.nodes.reduce((m, n) => Math.max(m, n.col + 1), 0) + 2);
  return { lanes, L, h: Math.max(y, CH), cols, w: LW + cols * CW };
}
function geo(n, lay) { const s = SH[n.type] || SH.process, o = lay.L[n.lane]; if (!o) return null; return { cx: LW + n.col * CW + CW / 2, cy: o.top + n.row * CH + CH / 2, w: s.w, h: s.h }; }
export function numbering(v, lay) { const m = {}; v.nodes.filter((n) => SH[n.type]?.num && lay.L[n.lane]).map((n) => ({ n, g: geo(n, lay) })).sort((a, b) => a.g.cx - b.g.cx || a.g.cy - b.g.cy).forEach((x, i) => (m[x.n.id] = i + 1)); return m; }
export function steps(v) { const lay = layout(v), num = numbering(v, lay); return v.nodes.filter((n) => num[n.id]).sort((a, b) => num[a.id] - num[b.id]).map((n) => ({ n, num: num[n.id] })); }
export function metrics(v) {
  const st = steps(v), r = { pasos: st.length, total: 0, VA: 0, NVA: 0, NNVA: 0, sin: 0, dec: 0, cb: 0, man: 0, hand: 0, pva: 0 };
  st.forEach(({ n }) => { const t = +n.time || 0; r.total += t; if (n.vt) r[n.vt] += t; else r.sin += t; if (n.type === "decision") r.dec++; });
  v.nodes.forEach((n) => { if (n.bottleneck) r.cb++; if (n.manual) r.man++; });
  const by = {}; v.nodes.forEach((n) => (by[n.id] = n)); v.links.forEach((k) => { const a = by[k.from], b = by[k.to]; if (a && b && a.lane !== b.lane) r.hand++; });
  r.pva = r.total ? (r.VA / r.total) * 100 : 0; return r;
}
function pts(a, b, mode) {
  const dx = b.cx - a.cx, dy = b.cy - a.cy, ax = Math.abs(dx) < 2, ay = Math.abs(dy) < 2;
  const R = (g) => [g.cx + g.w / 2, g.cy], Lf = (g) => [g.cx - g.w / 2, g.cy], T = (g) => [g.cx, g.cy - g.h / 2], B = (g) => [g.cx, g.cy + g.h / 2];
  const H = () => (dx >= 0 ? [R(a), Lf(b)] : [Lf(a), R(b)]), Vv = () => (dy >= 0 ? [B(a), T(b)] : [T(a), B(b)]);
  if (mode === "up") { const s = T(a), e = T(b), y = Math.min(s[1], e[1]) - 20; return [s, [s[0], y], [e[0], y], e]; }
  if (mode === "down") { const s = B(a), e = B(b), y = Math.max(s[1], e[1]) + 20; return [s, [s[0], y], [e[0], y], e]; }
  if (ay) return H(); if (ax) return Vv();
  if (!mode || mode === "auto") mode = dy > 0 ? "vh" : dx > 0 ? "hv" : "vh";
  if (mode === "vh") { const s = dy >= 0 ? B(a) : T(a), e = dx > 0 ? Lf(b) : R(b); return [s, [s[0], e[1]], e]; }
  const s = dx >= 0 ? R(a) : Lf(a), e = dy > 0 ? T(b) : B(b); return [s, [e[0], s[1]], e];
}
function pickHTML(cur, attr) { return `<div class="pick">${Object.keys(SH).map((k) => { const s = SH[k]; return `<button type="button" ${attr}="${k}" class="${cur === k ? "on" : ""}" title="${s.n}"><svg viewBox="-2 -2 ${s.w + 4} ${s.h + 4}" preserveAspectRatio="xMidYMid meet">${shapeSVG(k, s.w, s.h)}</svg>${s.n}</button>`; }).join("")}</div>`; }
function cpickHTML(cur, attr) { return `<div class="cpick">${Object.keys(CN).map((k) => `<button type="button" ${attr}="${k}" class="${cur === k ? "on" : ""}">${connSVG(k)}${CN[k].n}</button>`).join("")}</div>`; }

/** Read-only static HTML of a map (used by print view and revision compare). */
export function staticDiagramHTML(map, opts = {}) {
  const e = new FlowEngine(null, { readOnly: true, unit: opts.unit || "days", badges: opts.badges || {}, highlight: opts.highlight || {} });
  e.map = clone(map);
  return e.diagramHTML(true);
}

export class FlowEngine {
  constructor(root, opts) {
    this.root = root; this.o = { unit: "days", processes: [], badges: {}, highlight: {}, ...opts };
    this.map = { lanes: [], nodes: [], links: [] };
    this.sel = null; this.connectFrom = null; this.menu = null; this.zoom = 1; this.defConn = "flow"; this.hist = []; this.dragId = null;
    if (root) this.bind();
  }
  // ---------- public API ----------
  setMap(map) { this.map = clone(map || { lanes: [], nodes: [], links: [] }); this.map.nodes ||= []; this.map.links ||= []; this.map.lanes ||= []; this.hist = []; this.render(); }
  setOptions(o) { Object.assign(this.o, o); this.render(); }
  getMap() { return clone(this.map); }
  destroy() { if (this.root) { this.root.innerHTML = ""; this.root.replaceWith(this.root.cloneNode(false)); } }
  select(nodeId) { this.sel = nodeId ? { kind: "node", id: nodeId } : null; this.render(); this.emitSelect(); }
  // ---------- helpers ----------
  get ro() { return !!this.o.readOnly; }
  U() { return UNIT_S[this.o.unit] || ""; }
  changed() { this.o.onChange && this.o.onChange(clone(this.map)); }
  snap() { const j = JSON.stringify(this.map); if (this.hist[this.hist.length - 1] !== j) { this.hist.push(j); if (this.hist.length > 80) this.hist.shift(); } }
  undo() { if (!this.hist.length || this.ro) return; let j = this.hist.pop(); if (j === JSON.stringify(this.map) && this.hist.length) j = this.hist.pop(); this.map = JSON.parse(j); this.sel = null; this.render(); this.changed(); this.emitSelect(); }
  emitSelect() { const n = this.sel && this.sel.kind === "node" ? this.map.nodes.find((x) => x.id === this.sel.id) : null; this.o.onSelect && this.o.onSelect(n ? clone(n) : null); }
  nodeAt(lane, row, col, except) { return this.map.nodes.find((n) => n.lane === lane && n.row === row && n.col === col && n.id !== except); }
  newNode(type, lane, row, col) { const s = SH[type]; return { id: uid(), type, lane, row, col, text: s.d, time: null, vt: s.vt || "", manual: false, bottleneck: false, comment: "" }; }
  addLink(from, to, label, type) { if (from === to || this.map.links.some((k) => k.from === from && k.to === to)) return; this.map.links.push({ id: uid(), from, to, label: label || "", route: "auto", type: type || this.defConn }); }
  freeCell(lane, row, col, dir) { const l = this.map.lanes.find((x) => x.id === lane); for (let i = 0; i < 40; i++) { if (!this.nodeAt(lane, row, col)) break; if (dir === "down") row++; else col++; } if (dir === "down" && l) l.rows = Math.max(l.rows || 1, row + 1); return { row, col }; }
  fixOverlaps() { const seen = {}; this.map.nodes.forEach((n) => { const key = n.lane + "|" + n.row + "|" + n.col; if (!seen[key]) { seen[key] = n; return; } let c = n.col; while (seen[n.lane + "|" + n.row + "|" + c]) c++; n.col = c; seen[n.lane + "|" + n.row + "|" + c] = n; }); }
  quickAdd(fromId, dir, type, label) {
    this.snap(); const f = this.map.nodes.find((n) => n.id === fromId); if (!f) return;
    const p = this.freeCell(f.lane, dir === "down" ? f.row + 1 : f.row, dir === "down" ? f.col : f.col + 1, dir);
    const n = this.newNode(type, f.lane, p.row, p.col); this.map.nodes.push(n);
    this.addLink(f.id, n.id, label, type === "data" || type === "note" ? "info" : undefined);
    this.sel = { kind: "node", id: n.id }; this.render(true); this.changed(); this.emitSelect();
  }
  delSel() {
    if (!this.sel || this.ro) return; this.snap(); const v = this.map;
    if (this.sel.kind === "node") { v.nodes = v.nodes.filter((n) => n.id !== this.sel.id); v.links = v.links.filter((k) => k.from !== this.sel.id && k.to !== this.sel.id); }
    else if (this.sel.kind === "link") v.links = v.links.filter((k) => k.id !== this.sel.id);
    else if (this.sel.kind === "lane") { if (v.lanes.length < 2) return; const ids = v.nodes.filter((n) => n.lane === this.sel.id).map((n) => n.id); v.nodes = v.nodes.filter((n) => n.lane !== this.sel.id); v.links = v.links.filter((k) => !ids.includes(k.from) && !ids.includes(k.to)); v.lanes = v.lanes.filter((l) => l.id !== this.sel.id); }
    this.sel = null; this.render(); this.changed(); this.emitSelect();
  }
  // ---------- drawing ----------
  nodeHTML(n, g, num, ro) {
    const s = SH[n.type] || SH.process, st = `left:${g.cx - g.w / 2}px;top:${g.cy - g.h / 2}px;width:${g.w}px;height:${g.h}px`;
    const hl = this.o.highlight[n.id];
    const on = !ro && this.sel && this.sel.kind === "node" && this.sel.id === n.id;
    const cls = `nd ${n.type}${on ? " on" : ""}${!ro && this.connectFrom === n.id ? " from" : ""}`;
    const at = ro ? "" : `data-node="${n.id}" ${this.ro ? "" : 'draggable="true"'}`;
    const outline = hl ? `;outline:3px solid ${hl};outline-offset:4px` : "";
    const title = n.comment ? ` title="${esc(n.comment)}"` : "";
    const nn = num[n.id] ? String(num[n.id]).padStart(2, "0") : ""; const has = n.time !== null && n.time !== "" && n.time !== undefined;
    const tm = has ? `${fmt(+n.time)} ${this.U()}` : "—"; const vt = n.vt ? `<span class="v-${n.vt}">${n.vt}</span>` : "<span>—</span>";
    const b = this.o.badges[n.id] || {};
    let bd = (n.bottleneck ? ICON.tl : "") + (n.manual ? ICON.hand : "");
    if (b.failures) bd += `<span class="cnt" title="${b.failures} falla(s) registrada(s)">${b.failures}</span>`;
    if (b.proposals) bd += `<span class="cnt p" title="${b.proposals} propuesta(s) de mejora">${b.proposals}</span>`;
    if (b.docs) bd += `<span class="cnt sop" title="${b.docs} SOP / documento(s)">SOP</span>`;
    let badges = bd ? `<span class="bd">${bd}</span>` : "";
    const kl = b.kaizens || [];
    if ((n.kz || kl.length) && n.type !== "kaizen" && n.type !== "note") badges += `<div class="kb" title="${esc(n.kzText || kl.join(" "))}"><svg viewBox="0 0 54 38">${shapeSVG("kaizen", 54, 38)}</svg><span>${esc(n.kzText || kl.join(" ") || "Kaizen")}</span></div>`;
    if (n.subprocess) badges += `<span class="drill" title="Tiene un subproceso (doble clic para abrirlo)">${ICON.drill}</span>`;
    const tag = nn ? `<span class="tag">${nn}${n.vt ? ' · <span class="v-' + n.vt + '">' + n.vt + "</span>" : ""}${has ? " · " + tm : ""}</span>` : "";
    const T = esc;
    switch (n.type) {
      case "process": return `<div class="${cls}" style="${st}${outline}" ${at}${title}>${nn ? `<span class="num">${nn}</span>` : ""}<div class="pt">${T(n.text)}</div><div class="ps">${vt}<span>${tm}</span></div>${badges}</div>`;
      case "start": case "end": return `<div class="${cls}" style="${st}${outline}" ${at}${title}>${T(n.text || s.d)}${badges}</div>`;
      case "note": return `<div class="${cls}" style="${st}${outline}" ${at}>${ICON.warn}<div>${T(n.text)}</div></div>`;
      case "inspect": return `<div class="${cls}" style="${st}${outline}" ${at}${title}>${nn ? `<span class="num">${nn}</span>` : ""}<div class="tx" style="inset:4px 6px 16px">${T(n.text)}</div><div class="ps" style="position:absolute;left:0;right:0;bottom:0">${vt}<span>${tm}</span></div>${badges}</div>`;
    }
    const ins = { decision: "12px 22px", inventory: `${g.h * 0.42}px 10px 2px`, transport: `4px ${g.w * 0.4}px ${g.h * 0.3}px 4px`, data: "4px 6px 12px", kaizen: "16px 18px" }[n.type] || "6px";
    const txt = n.type === "inventory" ? `<div class="tx" style="left:-30px;right:-30px;top:${g.h + 2}px;height:24px;font-size:9.5px;color:#111;align-items:flex-start">${T(n.text)}</div>` : `<div class="tx" style="inset:${ins};color:${n.type === "kaizen" ? "#7a1010" : "#111"};font-weight:${n.type === "kaizen" ? 700 : 400}">${T(n.text)}</div>`;
    return `<div class="${cls}" style="${st}${outline}" ${at}${title}><svg class="sh" viewBox="0 0 ${g.w} ${g.h}">${shapeSVG(n.type, g.w, g.h)}</svg>${txt}${tag}${badges}</div>`;
  }
  diagramHTML(ro) {
    const v = this.map, lay = layout(v), num = numbering(v, lay), by = {}; v.nodes.forEach((n) => (by[n.id] = n));
    let h = `<div class="dg" style="width:${lay.w}px;height:${lay.h}px;background-size:${CW}px 100%">`;
    lay.lanes.forEach((o) => {
      const on = !ro && this.sel && this.sel.kind === "lane" && this.sel.id === o.l.id;
      h += `<div class="lane" style="top:${o.top}px;height:${o.rows * CH}px;width:${lay.w}px"><div class="lh${on ? " on" : ""}" ${ro ? "" : `data-lane="${o.l.id}"`}><span>${esc(o.l.name)}</span></div></div>`;
      if (!ro && !this.ro) for (let r = 0; r < o.rows; r++) for (let c = 0; c < lay.cols; c++) h += `<div class="cell" data-lane="${o.l.id}" data-row="${r}" data-col="${c}" style="left:${LW + c * CW}px;top:${o.top + r * CH}px;width:${CW}px;height:${CH}px"></div>`;
    });
    let svg = `<svg class="lk" width="${lay.w}" height="${lay.h}">${markerDefs()}`;
    v.links.forEach((k) => {
      const a = by[k.from], b = by[k.to]; if (!a || !b) return; const ga = geo(a, lay), gb = geo(b, lay); if (!ga || !gb) return;
      const P = pts(ga, gb, k.route); const d = "M" + P.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L");
      const on = !ro && this.sel && this.sel.kind === "link" && this.sel.id === k.id, t = k.type || "flow";
      svg += `<path d="${d}" class="ln c-${t}${on ? " on" : ""}" marker-end="url(#ah-${on ? "sel" : t})"/>`;
      if (!ro) svg += `<path d="${d}" class="hit" data-link="${k.id}"/>`;
      if (k.label) { const [p0, p1] = P, vert = Math.abs(p1[0] - p0[0]) < 1; const x = vert ? p0[0] + 6 : p0[0] + (p1[0] > p0[0] ? 6 : -6), y = vert ? p0[1] + (p1[1] > p0[1] ? 13 : -6) : p0[1] - 5; svg += `<text class="lbl" x="${x}" y="${y}" text-anchor="${vert || p1[0] > p0[0] ? "start" : "end"}">${esc(k.label)}</text>`; }
    });
    h += svg + "</svg>";
    v.nodes.forEach((n) => { const g = geo(n, lay); if (g) h += this.nodeHTML(n, g, num, ro); });
    if (!ro && this.menu) h += this.menuHTML();
    return h + "</div>";
  }
  menuHTML() {
    const m = this.menu, from = m.from && this.map.nodes.find((n) => n.id === m.from), lay = layout(this.map);
    const x = Math.min(LW + m.col * CW + 10, lay.w - 240), y = lay.L[m.lane].top + m.row * CH + 10;
    return `<div class="menu" style="left:${x}px;top:${y}px"><div class="muted">Agregar figura aquí</div>${pickHTML("", "data-add")}
    ${from ? `<label class="chk" style="margin-top:6px;font-size:12px"><input type="checkbox" data-mconn checked> Conectar desde "${esc(from.text.slice(0, 28))}"</label>` : ""}
    <div style="text-align:right;margin-top:6px"><button type="button" data-close="1">Cancelar</button></div></div>`;
  }
  render(focusText) {
    if (!this.root) return;
    this.fixOverlaps();
    const cv = this.root.querySelector(".cv"); const sl = cv ? cv.scrollLeft : 0, st = cv ? cv.scrollTop : 0;
    const ro = this.ro;
    this.root.innerHTML = `<div class="fe${ro ? " ro" : ""}" tabindex="-1"><div class="main">
      <div class="tool">${ro ? '<span class="muted">Solo lectura. Haz clic en una figura para ver su detalle.</span>' : `<button data-addlane>+ Carril</button><button data-undo title="Ctrl+Z">Deshacer</button><span class="muted">Conector nuevo:</span><select data-defconn>${Object.keys(CN).map((k) => `<option value="${k}" ${this.defConn === k ? "selected" : ""}>${CN[k].n}</option>`).join("")}</select>`}
      <span class="muted">Zoom:</span><select data-zoom>${[0.5, 0.6, 0.75, 0.9, 1, 1.15].map((z) => `<option value="${z}" ${this.zoom == z ? "selected" : ""}>${Math.round(z * 100)}%</option>`).join("")}</select>
      ${this.connectFrom ? '<b style="color:var(--sel)">Modo conectar: haz clic en la figura destino (Esc para cancelar)</b>' : ro ? "" : '<span class="muted">Clic en una celda vacía para agregar · arrastra para mover · clic en una figura o flecha para editar</span>'}</div>
      <div class="cv"><div style="zoom:${this.zoom}">${this.diagramHTML(false)}</div></div>
      <h3>Tiempo por paso</h3><div class="steps-wrap">${this.stepsHTML()}</div><div class="stats">${this.statsHTML()}</div>
      </div><aside class="side">${this.sideHTML()}</aside></div>`;
    const cv2 = this.root.querySelector(".cv"); if (cv2) { cv2.scrollLeft = sl; cv2.scrollTop = st; }
    if (focusText) { const t = this.root.querySelector("[data-p=text]"); if (t) { t.focus(); t.select(); } }
  }
  refreshCanvas() { const cv = this.root.querySelector(".cv"); if (!cv) return this.render(); const sl = cv.scrollLeft, st = cv.scrollTop; cv.innerHTML = `<div style="zoom:${this.zoom}">${this.diagramHTML(false)}</div>`; cv.scrollLeft = sl; cv.scrollTop = st; const s = this.root.querySelector(".stats"); if (s) s.innerHTML = this.statsHTML(); }
  stepsHTML() {
    const st = steps(this.map), m = metrics(this.map); if (!st.length) return '<p class="muted">Agrega procesos o decisiones para ver la tabla de tiempos.</p>';
    const dis = this.ro ? "disabled" : "";
    return `<div class="scroll"><table class="steps"><tr><th>Paso #</th>${st.map((s) => `<td class="h" data-pick="${s.n.id}" title="${esc(s.n.text)}">${s.num}</td>`).join("")}<td class="tot">Total</td></tr>
    <tr><th>Tiempo promedio (${esc(UNIT_L[this.o.unit] || this.o.unit)})</th>${st.map((s) => `<td><input type="number" min="0" step="any" data-st="${s.n.id}" value="${s.n.time ?? ""}" ${dis}></td>`).join("")}<td class="tot" data-tot>${fmt(m.total)}</td></tr>
    <tr><th>VA / NVA / NNVA</th>${st.map((s) => `<td><select data-sv="${s.n.id}" class="v-${s.n.vt}" ${dis}><option value=""></option>${VTS.map((x) => `<option ${s.n.vt === x ? "selected" : ""}>${x}</option>`).join("")}</select></td>`).join("")}<td class="tot" data-pva>${fmt(m.pva)}% VA</td></tr></table></div>`;
  }
  statsHTML() {
    const m = metrics(this.map), T = m.total || 1, u = UNIT_L[this.o.unit] || this.o.unit;
    return `<div class="kpis"><div class="kpi"><b>${fmt(m.total)} ${esc(u)}</b><span>Lead time total</span></div><div class="kpi"><b class="v-VA">${fmt(m.pva)}%</b><span>Eficiencia (tiempo VA / total)</span></div><div class="kpi"><b>${m.pasos}</b><span>Pasos (incl. ${m.dec} decisiones)</span></div><div class="kpi"><b>${m.cb}</b><span>Cuellos de botella</span></div><div class="kpi"><b>${m.man}</b><span>Actividades manuales</span></div><div class="kpi"><b>${m.hand}</b><span>Traspasos entre carriles</span></div></div>
    <div class="stack">${[["VA", "var(--va)"], ["NNVA", "var(--nnva)"], ["NVA", "var(--nva)"], ["sin", "#b0bec5"]].map(([k, c]) => (m[k] ? `<div style="width:${(m[k] / T) * 100}%;background:${c}" title="${k}: ${fmt(m[k])}"></div>` : "")).join("")}</div>
    <div class="leg"><span><i style="background:var(--va)"></i>VA ${fmt(m.VA)}</span><span><i style="background:var(--nnva)"></i>NNVA ${fmt(m.NNVA)}</span><span><i style="background:var(--nva)"></i>NVA ${fmt(m.NVA)}</span>${m.sin ? `<span><i style="background:#b0bec5"></i>Sin clasificar ${fmt(m.sin)}</span>` : ""}</div>`;
  }
  sideHTML() {
    const v = this.map, ro = this.ro, dis = ro ? "disabled" : "";
    if (this.sel && this.sel.kind === "node") {
      const n = v.nodes.find((x) => x.id === this.sel.id); if (!n) { this.sel = null; return this.sideHTML(); }
      const num = numbering(v, layout(v))[n.id], timed = SH[n.type].num, by = {}; v.nodes.forEach((x) => (by[x.id] = x));
      const out = v.links.filter((k) => k.from === n.id);
      const procs = this.o.processes || [];
      const sub = n.subprocess ? procs.find((p) => p.id === n.subprocess) : null;
      return `<h2>${SH[n.type].n}${num ? " · paso " + num : ""}</h2>
      ${this.connectFrom ? '<div class="hint">Haz clic en la figura destino para conectar. <button data-cancel>Cancelar</button></div>' : ""}
      <div class="f"><label>Texto</label><textarea data-p="text" rows="3" ${dis}>${esc(n.text)}</textarea></div>
      ${ro ? "" : `<div class="f"><label>Figura</label>${pickHTML(n.type, "data-shape")}</div>`}
      <div class="grid2">${timed ? `<div class="f"><label>Tiempo (${esc(UNIT_L[this.o.unit] || this.o.unit)})</label><input type="number" min="0" step="any" data-p="time" value="${n.time ?? ""}" ${dis}></div><div class="f"><label>Tipo de valor</label><select data-p="vt" ${dis}><option value="">—</option>${VTS.map((x) => `<option value="${x}" ${n.vt === x ? "selected" : ""} title="${VTN[x]}">${x}</option>`).join("")}</select></div>` : ""}
      <div class="f"><label>Carril</label><select data-p="lane" ${dis}>${v.lanes.map((l) => `<option value="${l.id}" ${l.id === n.lane ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></div></div>
      ${timed ? `<label class="chk"><input type="checkbox" data-p="manual" ${n.manual ? "checked" : ""} ${dis}> ${ICON.hand} Actividad manual</label><label class="chk" style="margin:4px 0 8px"><input type="checkbox" data-p="bottleneck" ${n.bottleneck ? "checked" : ""} ${dis}> ${ICON.tl} Cuello de botella</label>` : ""}
      ${n.type !== "note" && n.type !== "kaizen" ? `<label class="chk" style="margin:0 0 4px"><input type="checkbox" data-p="kz" ${n.kz ? "checked" : ""} ${dis}> <svg width="22" height="16" viewBox="0 0 54 38">${shapeSVG("kaizen", 54, 38)}</svg> Explosión Kaizen</label>${n.kz ? `<div class="f"><input data-p="kzText" value="${esc(n.kzText || "")}" placeholder="Texto corto de la explosión" ${dis}></div>` : ""}` : ""}
      <div class="f"><label>Subproceso (ver detalle)</label>${ro ? `<div>${sub ? esc(sub.code + " " + sub.name) : '<span class="muted">Ninguno</span>'}</div>` : `<select data-p="subprocess"><option value="">Ninguno</option>${procs.filter((p) => p.id !== this.o.processId).map((p) => `<option value="${p.id}" ${n.subprocess === p.id ? "selected" : ""}>${esc(p.code + " " + p.name)}</option>`).join("")}</select>`}
      ${sub ? `<button data-drill="${sub.id}" style="margin-top:6px;width:100%">Abrir subproceso ${esc(sub.code)} ↘</button>` : ""}</div>
      ${n.type !== "note" ? `<div class="f"><label>Comentario del paso</label><textarea data-p="comment" rows="2" ${dis}>${esc(n.comment || "")}</textarea></div>` : ""}
      ${ro ? "" : `<h3>Agregar siguiente</h3><div class="btns">
      ${n.type === "decision" ? '<button data-q="right" data-qt="process" data-ql="Sí">Sí → proceso</button><button data-q="down" data-qt="process" data-ql="No">No ↓ proceso</button><button data-q="right" data-qt="decision" data-ql="Sí">Sí → decisión</button><button data-q="down" data-qt="decision" data-ql="No">No ↓ decisión</button><button data-q="right" data-qt="end" data-ql="Sí">Sí → Fin</button><button data-q="down" data-qt="end" data-ql="No">No ↓ Fin</button>'
        : '<button data-q="right" data-qt="process">Proceso →</button><button data-q="right" data-qt="decision">Decisión →</button><button data-q="down" data-qt="process">Proceso ↓</button><button data-q="right" data-qt="inventory">Espera →</button><button data-q="right" data-qt="end">Fin →</button><button data-q="down" data-qt="data">Documento ↓</button>'}
      <button data-conn style="grid-column:1/-1">Conectar con otra figura…</button></div>
      <h3>Conexiones de salida</h3>${out.length ? out.map((k) => `<div class="lnk"><span title="${esc(by[k.to]?.text)}">→ ${esc((by[k.to]?.text || "").slice(0, 26))}</span><select data-lt="${k.id}">${Object.keys(CN).map((c) => `<option value="${c}" ${k.type === c ? "selected" : ""}>${CN[c].n}</option>`).join("")}</select><button data-lsel="${k.id}" title="Editar flecha">✎</button></div>`).join("") : '<p class="muted">Sin conexiones.</p>'}
      <div class="row" style="margin-top:12px"><button class="dan" data-del>Eliminar figura</button></div>`}`;
    }
    if (this.sel && this.sel.kind === "link" && !ro) {
      const k = v.links.find((x) => x.id === this.sel.id); if (!k) { this.sel = null; return this.sideHTML(); }
      const by = {}; v.nodes.forEach((x) => (by[x.id] = x));
      return `<h2>Conector</h2><p class="muted">${esc(by[k.from]?.text)} → ${esc(by[k.to]?.text)}</p>
      <div class="f"><label>Tipo de conector</label>${cpickHTML(k.type || "flow", "data-ctype")}</div>
      <div class="f"><label>Etiqueta</label><div class="row" style="flex-wrap:nowrap"><button data-lab="Sí">Sí</button><button data-lab="No">No</button><button data-lab="">Ninguna</button><input data-k="label" value="${esc(k.label)}" placeholder="Texto"></div></div>
      <div class="f"><label>Ruta de la flecha</label><select data-k="route">${[["auto", "Automática"], ["vh", "Primero vertical, luego horizontal"], ["hv", "Primero horizontal, luego vertical"], ["up", "Por arriba (regreso)"], ["down", "Por abajo (regreso)"]].map(([a, b]) => `<option value="${a}" ${k.route === a ? "selected" : ""}>${b}</option>`).join("")}</select></div>
      <div class="row"><button data-rev>Invertir dirección</button><button class="dan" data-del>Eliminar conector</button></div>`;
    }
    if (this.sel && this.sel.kind === "lane" && !ro) {
      const l = v.lanes.find((x) => x.id === this.sel.id); if (!l) { this.sel = null; return this.sideHTML(); }
      const lay = layout(v);
      return `<h2>Carril</h2><div class="f"><label>Rol / área</label><input data-lane-name value="${esc(l.name)}"></div>
      <div class="f"><label>Filas en este carril</label><div class="row"><button data-lr="-1">−</button><b>${lay.L[l.id].rows}</b><button data-lr="1">+</button></div></div>
      <div class="row"><button data-lm="-1">Subir</button><button data-lm="1">Bajar</button><button class="dan" data-del>Eliminar carril</button></div>
      <p class="muted" style="margin-top:10px">Al eliminar un carril también se eliminan sus figuras (Ctrl+Z para deshacer).</p>`;
    }
    return `<h2>${ro ? "Simbología" : "Cómo se usa"}</h2>${ro ? "" : `<ol class="muted" style="padding-left:18px;margin-top:0"><li>Ponle nombre a los carriles (clic en la barra azul de cada carril).</li><li>Haz clic en una celda vacía y elige una figura.</li><li>Selecciona una figura y usa "Agregar siguiente": en una decisión, "No ↓" baja y crea el siguiente proceso ya conectado.</li><li>Liga un paso a un subproceso para ver su detalle.</li><li>Arrastra las figuras para moverlas. Supr elimina, Ctrl+Z deshace.</li></ol>`}
    <h3>Figuras</h3><div class="lgd">${Object.keys(SH).map((k) => `<svg viewBox="-2 -2 ${SH[k].w + 4} ${SH[k].h + 4}">${shapeSVG(k, SH[k].w, SH[k].h)}</svg><span>${SH[k].n}</span>`).join("")}<span style="text-align:center">${ICON.tl}</span><span>Cuello de botella</span><span style="text-align:center">${ICON.hand}</span><span>Actividad manual</span></div>
    <h3>Conectores</h3><div class="lgd">${Object.keys(CN).map((k) => `${connSVG(k)}<span>${CN[k].n}</span>`).join("")}</div>
    <h3>Indicadores</h3><p class="muted"><span class="cnt" style="display:inline-flex">2</span> fallas registradas · <span class="cnt p" style="display:inline-flex">1</span> propuestas · <span class="cnt sop" style="display:inline-flex">SOP</span> documentos controlados · ↘ subproceso</p>
    <h3>Tipo de valor</h3><p class="muted"><b class="v-VA">VA</b> ${VTN.VA}. <b class="v-NNVA">NNVA</b> ${VTN.NNVA}. <b class="v-NVA">NVA</b> ${VTN.NVA}.</p>`;
  }
  // ---------- events ----------
  bind() {
    const r = this.root;
    r.addEventListener("focusin", (e) => { if (e.target.matches("input,textarea,select")) this.snap(); });
    r.addEventListener("click", (e) => this.onClick(e));
    r.addEventListener("dblclick", (e) => { const x = e.target.closest(".nd[data-node]"); if (!x) return; const n = this.map.nodes.find((q) => q.id === x.dataset.node); if (n && n.subprocess && this.o.onDrill) this.o.onDrill(n.subprocess); });
    r.addEventListener("input", (e) => this.onInput(e));
    r.addEventListener("dragstart", (e) => { const n = e.target.closest && e.target.closest(".nd[data-node]"); if (!n || this.ro) return; this.dragId = n.dataset.node; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", this.dragId); } catch (_) {} });
    r.addEventListener("dragover", (e) => { if (!this.dragId) return; const c = e.target.closest(".cell"); if (c) { e.preventDefault(); r.querySelectorAll(".cell.over").forEach((x) => x !== c && x.classList.remove("over")); c.classList.add("over"); } });
    r.addEventListener("drop", (e) => { if (!this.dragId) return; const c = e.target.closest(".cell"); if (!c) return; e.preventDefault(); const n = this.map.nodes.find((q) => q.id === this.dragId); if (!n) return; this.snap(); const lane = c.dataset.lane, row = +c.dataset.row, col = +c.dataset.col, o = this.nodeAt(lane, row, col, n.id); if (o) { o.lane = n.lane; o.row = n.row; o.col = n.col; } n.lane = lane; n.row = row; n.col = col; this.sel = { kind: "node", id: n.id }; this.dragId = null; this.render(); this.changed(); });
    r.addEventListener("dragend", () => { this.dragId = null; r.querySelectorAll(".cell.over").forEach((x) => x.classList.remove("over")); });
    r.addEventListener("keydown", (e) => {
      const inField = e.target.matches("input,textarea,select");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inField) { e.preventDefault(); this.undo(); return; }
      if (e.key === "Escape") { this.connectFrom = null; this.menu = null; this.render(); return; }
      if ((e.key === "Delete" || e.key === "Backspace") && !inField && this.sel && !this.ro) { e.preventDefault(); this.delSel(); }
    });
  }
  onClick(e) {
    const t = e.target, c = (s) => t.closest(s); let x; const v = this.map;
    if (c("[data-drill]")) { this.o.onDrill && this.o.onDrill(+c("[data-drill]").dataset.drill); return; }
    if ((x = c("[data-pick]"))) { this.sel = { kind: "node", id: x.dataset.pick }; this.menu = null; this.render(); this.emitSelect(); return; }
    if ((x = c(".hit"))) { if (this.ro) return; this.sel = { kind: "link", id: x.dataset.link }; this.menu = null; this.connectFrom = null; this.render(); this.emitSelect(); return; }
    if (!this.ro) {
      if (c("[data-undo]")) return this.undo();
      if (c("[data-addlane]")) { this.snap(); const l = { id: uid(), name: "Nuevo rol", rows: 1 }; v.lanes.push(l); this.sel = { kind: "lane", id: l.id }; this.render(); this.changed(); return; }
      if (c("[data-close]")) { this.menu = null; this.refreshCanvas(); return; }
      if ((x = c("[data-add]"))) {
        this.snap(); const m = this.menu; const occ = this.nodeAt(m.lane, m.row, m.col);
        if (occ && x.dataset.add === "kaizen") { occ.kz = true; this.menu = null; this.sel = { kind: "node", id: occ.id }; this.render(); this.changed(); return; }
        const fc = occ ? this.freeCell(m.lane, m.row, m.col, "right") : m; const n = this.newNode(x.dataset.add, m.lane, fc.row, fc.col); v.nodes.push(n);
        const mc = this.root.querySelector("[data-mconn]");
        if (m.from && mc && mc.checked) { const f = v.nodes.find((q) => q.id === m.from); this.addLink(m.from, n.id, f && f.type === "decision" ? (n.row > f.row || n.lane !== f.lane ? "No" : "Sí") : ""); }
        this.menu = null; this.sel = { kind: "node", id: n.id }; this.render(true); this.changed(); this.emitSelect(); return;
      }
      if (c(".menu")) return;
      if ((x = c("[data-shape]"))) { this.snap(); const n = v.nodes.find((q) => q.id === this.sel.id); n.type = x.dataset.shape; const D = Object.values(SH).map((s) => s.d); if (D.includes(n.text)) n.text = SH[n.type].d; if (!n.vt && SH[n.type].vt) n.vt = SH[n.type].vt; this.render(); this.changed(); return; }
      if ((x = c("[data-ctype]"))) { this.snap(); const k = v.links.find((q) => q.id === this.sel.id); k.type = x.dataset.ctype; this.defConn = k.type; this.render(); this.changed(); return; }
      if ((x = c("[data-lab]"))) { this.snap(); const k = v.links.find((q) => q.id === this.sel.id); k.label = x.dataset.lab; this.render(); this.changed(); return; }
      if (c("[data-rev]")) { this.snap(); const k = v.links.find((q) => q.id === this.sel.id); [k.from, k.to] = [k.to, k.from]; this.render(); this.changed(); return; }
      if ((x = c("[data-lsel]"))) { this.sel = { kind: "link", id: x.dataset.lsel }; this.render(); return; }
      if ((x = c("[data-q]"))) { this.quickAdd(this.sel.id, x.dataset.q, x.dataset.qt, x.dataset.ql); return; }
      if (c("[data-conn]")) { this.connectFrom = this.sel.id; this.render(); return; }
      if (c("[data-cancel]")) { this.connectFrom = null; this.render(); return; }
      if (c("[data-del]")) return this.delSel();
      if ((x = c("[data-lr]"))) { this.snap(); const l = v.lanes.find((q) => q.id === this.sel.id), lay = layout(v), used = v.nodes.filter((n) => n.lane === l.id).reduce((m, n) => Math.max(m, n.row + 1), 1); l.rows = Math.max(used, lay.L[l.id].rows + +x.dataset.lr, 1); this.render(); this.changed(); return; }
      if ((x = c("[data-lm]"))) { this.snap(); const i = v.lanes.findIndex((q) => q.id === this.sel.id), j = i + +x.dataset.lm; if (j >= 0 && j < v.lanes.length) [v.lanes[i], v.lanes[j]] = [v.lanes[j], v.lanes[i]]; this.render(); this.changed(); return; }
    }
    if ((x = c(".nd[data-node]"))) {
      const id = x.dataset.node;
      if (this.connectFrom && this.connectFrom !== id && !this.ro) { this.snap(); const f = v.nodes.find((q) => q.id === this.connectFrom), n = v.nodes.find((q) => q.id === id); this.addLink(this.connectFrom, id, f.type === "decision" ? (n.row > f.row || n.lane !== f.lane ? "No" : "Sí") : ""); this.connectFrom = null; this.sel = { kind: "node", id }; this.render(); this.changed(); this.emitSelect(); return; }
      this.connectFrom = null; this.menu = null; this.sel = { kind: "node", id }; this.render(); this.emitSelect(); return;
    }
    if (this.ro) return;
    if ((x = c(".lh[data-lane]"))) { this.sel = { kind: "lane", id: x.dataset.lane }; this.menu = null; this.render(); this.emitSelect(); return; }
    if ((x = c(".cell"))) {
      if (this.connectFrom) { this.connectFrom = null; this.render(); return; }
      const occ = this.nodeAt(x.dataset.lane, +x.dataset.row, +x.dataset.col);
      if (occ) { this.sel = { kind: "node", id: occ.id }; this.menu = null; this.render(); this.emitSelect(); return; }
      const from = this.sel && this.sel.kind === "node" ? this.sel.id : null;
      this.menu = { lane: x.dataset.lane, row: +x.dataset.row, col: +x.dataset.col, from }; this.sel = null; this.render(); this.emitSelect(); return;
    }
  }
  onInput(e) {
    const t = e.target, v = this.map;
    if (t.matches("[data-zoom]")) { this.zoom = +t.value; this.refreshCanvas(); return; }
    if (this.ro) return;
    if (t.matches("[data-defconn]")) { this.defConn = t.value; return; }
    if (t.dataset.st) { const n = v.nodes.find((q) => q.id === t.dataset.st); n.time = t.value === "" ? null : +t.value; this.refreshCanvas(); this.updTotals(); this.changed(); return; }
    if (t.dataset.sv) { const n = v.nodes.find((q) => q.id === t.dataset.sv); n.vt = t.value; t.className = "v-" + t.value; this.refreshCanvas(); this.updTotals(); this.changed(); return; }
    if (t.dataset.lt) { const k = v.links.find((q) => q.id === t.dataset.lt); k.type = t.value; this.refreshCanvas(); this.changed(); return; }
    if (t.matches("[data-lane-name]")) { v.lanes.find((q) => q.id === this.sel.id).name = t.value; this.refreshCanvas(); this.changed(); return; }
    if (t.dataset.k && this.sel?.kind === "link") { const k = v.links.find((q) => q.id === this.sel.id); k[t.dataset.k] = t.value; this.refreshCanvas(); this.changed(); return; }
    if (t.dataset.p && this.sel?.kind === "node") {
      const n = v.nodes.find((q) => q.id === this.sel.id); if (!n) return; const p = t.dataset.p;
      if (p === "time") n.time = t.value === "" ? null : +t.value;
      else if (p === "manual" || p === "bottleneck") n[p] = t.checked;
      else if (p === "kz") { n.kz = t.checked; this.render(); this.changed(); return; }
      else if (p === "subprocess") { n.subprocess = t.value ? +t.value : null; this.render(); this.changed(); return; }
      else if (p === "lane") { const fc = this.freeCell(t.value, n.row, n.col, "right"); n.lane = t.value; n.row = fc.row; n.col = fc.col; }
      else n[p] = t.value;
      this.refreshCanvas(); const sw = this.root.querySelector(".steps-wrap"); if (sw) sw.innerHTML = this.stepsHTML(); this.changed(); this.emitSelect();
    }
  }
  updTotals() { const m = metrics(this.map); const a = this.root.querySelector("[data-tot]"), b = this.root.querySelector("[data-pva]"); if (a) a.textContent = fmt(m.total); if (b) b.textContent = fmt(m.pva) + "% VA"; }
}
