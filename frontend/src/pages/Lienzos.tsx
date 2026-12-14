import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, LayoutGrid, LayoutTemplate, List, Map as MapIcon, Plus, Search, Settings2, SlidersHorizontal, User, Users } from "lucide-react";
import { del, get, patch, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime } from "../lib/format";
import { ErrorText, Field, Loading, Modal } from "../components/ui";
import { useI18n } from "../lib/i18n";

/**
 * Flujos de la empresa, ordenados como en una empresa grande: por departamento (con sus editores), por categoría del mapa
 * de procesos (estratégicos, clave, soporte), por proyecto y por estado (borrador, en revisión, oficial, vencido).
 */

const NOTAS = new Set(["problema", "documento", "nota", "kaizen"]);
type Dep = { id: number; nombre: string; codigo: string; color: string; orden: number; responsable: number | null; editores: number[]; abreviatura: string; flujos: number | null };
type Miembro = { user_id: number; name: string; role: string };

export const CATEGORIAS: { id: string; nombre: string; corto: string; desc: string }[] = [
  { id: "estrategico", nombre: "Estratégicos", corto: "Estratégico", desc: "Dirección: planeación, revisión por la dirección, objetivos" },
  { id: "clave", nombre: "Clave (operación)", corto: "Clave", desc: "Lo que crea valor para el cliente: del pedido a la entrega" },
  { id: "soporte", nombre: "Soporte", corto: "Soporte", desc: "Hacen posible la operación: compras, mantenimiento, personal" },
];
const CAT_EN: Record<string, { nombre: string; corto: string; desc: string }> = {
  estrategico: { nombre: "Strategic", corto: "Strategic", desc: "Leadership: planning, management review, objectives" },
  clave: { nombre: "Core (operations)", corto: "Core", desc: "What creates value for the customer: order to delivery" },
  soporte: { nombre: "Support", corto: "Support", desc: "Make operations possible: purchasing, maintenance, people" },
};
function useCategorias() {
  const { idioma } = useI18n();
  return idioma === "en" ? CATEGORIAS.map((c) => ({ ...c, ...CAT_EN[c.id] })) : CATEGORIAS;
}
const ESTADOS_EN: Record<string, string> = { borrador: "Draft", en_revision: "In review", oficial: "Official", vencido: "Review overdue" };
const ESTADOS: Record<string, { nombre: string; tono: string }> = {
  borrador: { nombre: "Borrador", tono: "border-slate-400 bg-white text-slate-600" },
  en_revision: { nombre: "En revisión", tono: "border-amber-500 bg-amber-50 text-amber-800" },
  oficial: { nombre: "Oficial", tono: "border-emerald-600 bg-emerald-50 text-emerald-800" },
  vencido: { nombre: "Revisión vencida", tono: "border-red-600 bg-white text-red-700" },
};
const COLORES = ["#1a365d", "#0f766e", "#b45309", "#7c3aed", "#be123c", "#0369a1", "#4d7c0f", "#475569"];

function Estado({ f }: { f: any }) {
  const { idioma, t } = useI18n();
  const nom = (k: string) => (idioma === "en" ? ESTADOS_EN[k] : ESTADOS[k]?.nombre);
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold ${ESTADOS[f.estado]?.tono}`}>{nom(f.estado)}{f.estado === "oficial" && f.revision_vigente ? ` · Rev. ${String(f.revision_vigente.numero).padStart(2, "0")}` : ""}</span>
      {f.vencido && <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold ${ESTADOS.vencido.tono}`}>{t("Vencida", "Overdue")}</span>}
    </span>
  );
}

function Punto({ color }: { color?: string }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color || "#cbd5e1" }} />;
}

/** Miniatura SVG del flujo (bandas, flechas y piezas) a partir de los datos mínimos del servidor. */
export function Miniatura({ m }: { m: { n: [number, number, string][]; c: [number, number][]; b: [number, number][] } }) {
  if (!m?.n?.length) return <div className="flex h-full items-center justify-center text-[12px] text-slate-400">—</div>;
  const xs = m.n.map((n) => n[0]), ys = m.n.map((n) => n[1]).concat(m.b.flatMap(([y, h]) => [y, y + h]));
  const x0 = Math.min(...xs) - 60, x1 = Math.max(...xs) + 260, y0 = Math.min(...ys) - 40, y1 = Math.max(...ys) + 120;
  const color = (t: string) => (t === "problema" ? "#ef4444" : t === "documento" ? "#38bdf8" : t === "nota" ? "#facc15" : t === "inicio" ? "#059669" : "#1a365d");
  return (
    <svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden>
      {m.b.map(([y, h], i) => <rect key={i} x={x0} y={y} width={x1 - x0} height={h} fill={i % 2 ? "#ffffff" : "#f1f5f9"} />)}
      {m.c.map(([a, b], i) => <line key={i} x1={m.n[a][0] + 100} y1={m.n[a][1] + 25} x2={m.n[b][0] + 100} y2={m.n[b][1] + 25} stroke="#94a3b8" strokeWidth={6} />)}
      {m.n.map(([x, y, t], i) => (
        <rect key={i} x={x} y={y} width={NOTAS.has(t) ? 180 : t === "decision" ? 110 : 200} height={NOTAS.has(t) ? 60 : t === "decision" ? 110 : 56} rx={t === "inicio" || t === "fin" ? 28 : 8}
          fill={NOTAS.has(t) ? color(t) : "#fff"} stroke={color(t)} strokeWidth={8} opacity={NOTAS.has(t) ? 0.7 : 1} />
      ))}
    </svg>
  );
}

/** Ficha corta de un flujo: código, nombre, departamento, estado y responsable. */
function Tarjeta({ f, onOrganizar }: { f: any; onOrganizar?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="card group relative overflow-hidden transition hover:border-navy hover:shadow-md">
      <Link to={`/flujo/${f.id}`} className="block">
        <div className="h-32 border-b border-slate-100 bg-slate-50 p-2"><Miniatura m={f.miniatura} /></div>
        <div className="space-y-1.5 p-3">
          <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500">
            <Punto color={f.departamento_info?.color} /><span className="font-mono font-semibold text-slate-700">{f.codigo_efectivo}</span>
            <span className="truncate">· {f.departamento_info?.nombre || t("Sin departamento", "No department")}</span>
          </div>
          <div className="flex items-start justify-between gap-2">
            <div className="brand text-[15px] font-bold leading-tight text-navy group-hover:underline">{f.nombre}</div>
            {f.problemas_abiertos > 0 && <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700" title={t("Findings abiertos", "Open findings")}><AlertTriangle size={11} />{f.problemas_abiertos}</span>}
          </div>
          <Estado f={f} />
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-slate-500">
            <span className="truncate">{f.responsable_nombre ? <><User size={11} className="mr-0.5 inline" />{f.responsable_nombre}</> : `${f.pasos} ${t("pasos", "steps")}`}{f.proyecto ? ` · ${f.proyecto}` : ""}</span>
            <span className="shrink-0">{dateTime(f.updated_at)}</span>
          </div>
        </div>
      </Link>
      {onOrganizar && (
        <button type="button" onClick={onOrganizar} title={t("Departamento, categoría, proyecto y responsable", "Department, category, project and owner")}
          className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-sm hover:text-navy lg:h-9 lg:w-9 lg:opacity-0 lg:group-hover:opacity-100">
          <SlidersHorizontal size={16} /></button>
      )}
    </div>
  );
}

/** Mapa de procesos clásico: estratégicos arriba, clave en medio (flecha de izquierda a derecha), soporte abajo. */
function MapaProcesos({ flujos }: { flujos: any[] }) {
  const { t } = useI18n();
  const CATS = useCategorias();
  const sin = flujos.filter((f) => !f.categoria);
  const banda = (c: (typeof CATEGORIAS)[number], estilo: string) => {
    const fs = flujos.filter((f) => f.categoria === c.id);
    return (
      <section className={`rounded-xl border-2 p-3 ${estilo}`}>
        <div className="mb-2 flex flex-wrap items-baseline gap-x-2"><h3 className="brand text-[15px] font-bold text-navy">{c.nombre}</h3><span className="text-[12px] text-slate-500">{c.desc}</span></div>
        {fs.length ? (
          <div className="flex flex-wrap gap-2">
            {fs.map((f) => (
              <Link key={f.id} to={`/flujo/${f.id}`} className="min-w-[150px] max-w-[240px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 shadow-sm hover:border-navy" style={{ borderLeft: `5px solid ${f.departamento_info?.color || "#cbd5e1"}` }}>
                <div className="font-mono text-[11px] text-slate-500">{f.codigo_efectivo}</div>
                <div className="text-[13.5px] font-semibold leading-tight text-navy">{f.nombre}</div>
                <div className="mt-1"><Estado f={f} /></div>
              </Link>
            ))}
          </div>
        ) : <p className="text-[12.5px] text-slate-400">{t("Ningún flujo en esta categoría. Ábrelo con", "No flows in this category. Open one with")} <SlidersHorizontal size={12} className="inline" /> {t("y elige la categoría.", "and choose the category.")}</p>}
      </section>
    );
  };
  return (
    <div className="space-y-3">
      {banda(CATS[0], "border-navy/30 bg-navy-50/40")}
      <div className="relative">
        {banda(CATS[1], "border-gold bg-amber-50/40 sm:mr-6")}
        <div className="pointer-events-none absolute -right-0 top-1/2 hidden h-0 w-0 -translate-y-1/2 border-y-[28px] border-l-[24px] border-y-transparent border-l-gold sm:block" aria-hidden />
      </div>
      {banda(CATS[2], "border-slate-300 bg-slate-50")}
      {!!sin.length && (
        <p className="text-[12.5px] text-slate-500">{sin.length} {t("flujo(s) sin categoría", "flow(s) without category")}: {sin.slice(0, 6).map((f) => f.nombre).join(", ")}{sin.length > 6 ? "…" : ""}</p>
      )}
    </div>
  );
}

function Tabla({ flujos, onOrganizar }: { flujos: any[]; onOrganizar: (f: any) => void }) {
  const nav = useNavigate();
  const { t } = useI18n();
  const CATS = useCategorias();
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[760px] border-collapse text-[13px]">
        <thead><tr className="bg-slate-50 text-left text-[12px] text-slate-600">
          {[t("Código", "Code"), t("Flujo", "Flow"), t("Departamento", "Department"), t("Categoría", "Category"), t("Estado", "Status"), t("Responsable", "Owner"), "Findings", t("Actualizado", "Updated"), ""].map((h) => <th key={h} className="border-b border-slate-200 px-3 py-2 font-semibold">{h}</th>)}
        </tr></thead>
        <tbody>
          {flujos.map((f) => (
            <tr key={f.id} className="cursor-pointer border-b border-slate-100 hover:bg-navy-50" onClick={() => nav(`/flujo/${f.id}`)}>
              <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold">{f.codigo_efectivo}</td>
              <td className="min-w-[220px] px-3 py-2"><div className="font-semibold text-navy">{f.nombre}</div>{f.proyecto && <div className="text-[11.5px] text-slate-500">{f.proyecto}</div>}</td>
              <td className="whitespace-nowrap px-3 py-2"><span className="inline-flex items-center gap-1.5"><Punto color={f.departamento_info?.color} />{f.departamento_info?.nombre || "—"}</span></td>
              <td className="px-3 py-2">{CATS.find((c) => c.id === f.categoria)?.corto || "—"}</td>
              <td className="px-3 py-2"><Estado f={f} /></td>
              <td className="px-3 py-2">{f.responsable_nombre || "—"}</td>
              <td className="px-3 py-2">{f.problemas_abiertos ? <span className="font-semibold text-red-700">{f.problemas_abiertos}</span> : "—"}</td>
              <td className="whitespace-nowrap px-3 py-2 text-slate-500">{dateTime(f.updated_at)}</td>
              <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                {f.puede_editar && <button type="button" className="btn btn-sm" onClick={() => onOrganizar(f)} title={t("Organizar", "Organize")}><SlidersHorizontal size={14} /></button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Departamento, categoría, proyecto y responsable de un flujo. */
function Organizar({ f, deps, miembros, proyectos, onClose }: { f: any; deps: Dep[]; miembros: Miembro[]; proyectos: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { t } = useI18n();
  const CATS = useCategorias();
  const [v, setV] = useState({ departamento: f.departamento ?? "", categoria: f.categoria || "", proyecto: f.proyecto || "", responsable: f.responsable ?? "" });
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const guardar = async () => {
    setBusy(true); setErr(null);
    try {
      await patch(`/flujos/${f.id}/`, { departamento: v.departamento || null, categoria: v.categoria, proyecto: v.proyecto.trim(), responsable: v.responsable || null });
      await qc.invalidateQueries({ queryKey: ["flujos"] }); await qc.invalidateQueries({ queryKey: ["departamentos"] });
      onClose();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal title={`${t("Organizar", "Organize")} · ${f.nombre}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{t("Cancelar", "Cancel")}</button><button className="btn btn-primary" disabled={busy} onClick={guardar}>{t("Guardar", "Save")}</button></>}>
      <div className="space-y-3">
        <ErrorText error={err} />
        <Field label={t("Departamento", "Department")} hint={t("Define dónde vive el flujo, quién lo edita y su código (PRO-PRD-001). Los subprocesos se van con él.", "Sets where the flow lives, who edits it and its code (PRO-PRD-001). Subprocesses move with it.")}>
          <select className="input" value={v.departamento} onChange={(e) => setV({ ...v, departamento: e.target.value ? Number(e.target.value) : "" })}>
            <option value="">{t("Sin departamento", "No department")}</option>{deps.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
          </select>
        </Field>
        <Field label={t("Categoría en el mapa de procesos", "Category in the process map")}>
          <div className="grid gap-2 sm:grid-cols-3">
            {CATS.map((c) => (
              <button key={c.id} type="button" onClick={() => setV({ ...v, categoria: v.categoria === c.id ? "" : c.id })}
                className={`min-h-[44px] rounded-lg border-2 px-3 py-2 text-left text-[13px] ${v.categoria === c.id ? "border-navy bg-navy-50 font-semibold text-navy" : "border-slate-200"}`}>
                {c.corto}<div className="text-[11px] font-normal text-slate-500">{c.desc}</div></button>
            ))}
          </div>
        </Field>
        <Field label={t("Proyecto o macroproceso", "Project or macroprocess")} hint={t("Opcional. Agrupa flujos de varios departamentos, p. ej. «Lanzamiento línea 2».", "Optional. Groups flows across departments, e.g. \"Line 2 launch\".")}>
          <input className="input" list="proyectos" value={v.proyecto} maxLength={80} onChange={(e) => setV({ ...v, proyecto: e.target.value })} />
          <datalist id="proyectos">{proyectos.map((p) => <option key={p} value={p} />)}</datalist>
        </Field>
        <Field label={t("Responsable", "Owner")} hint={t("La persona que responde por el flujo. El puesto va en la ficha («dueño del proceso»).", "The person accountable for the flow. The job title goes in the process sheet (\"process owner\").")}>
          <select className="input" value={v.responsable} onChange={(e) => setV({ ...v, responsable: e.target.value ? Number(e.target.value) : "" })}>
            <option value="">{t("Sin responsable", "No owner")}</option>{miembros.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

/** Alta y cambios de un departamento: nombre, abreviatura, color, responsable y quién edita sus flujos. */
function EditarDepartamento({ dep, miembros, onClose }: { dep: Partial<Dep> | null; miembros: Miembro[]; onClose: () => void }) {
  const qc = useQueryClient();
  const { t } = useI18n();
  const nuevo = !dep?.id;
  const [v, setV] = useState({ nombre: dep?.nombre || "", codigo: dep?.codigo || "", color: dep?.color || COLORES[0], responsable: dep?.responsable ?? "", editores: dep?.editores || [] as number[] });
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const editoresPosibles = miembros.filter((m) => ["editor", "owner", "admin"].includes(m.role));
  const listo = async (fn: () => Promise<any>) => {
    setBusy(true); setErr(null);
    try { await fn(); await qc.invalidateQueries({ queryKey: ["departamentos"] }); await qc.invalidateQueries({ queryKey: ["flujos"] }); onClose(); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const datos = { ...v, nombre: v.nombre.trim(), responsable: v.responsable || null };
  return (
    <Modal title={nuevo ? t("Nuevo departamento", "New department") : `${t("Departamento", "Department")} · ${dep?.nombre}`} onClose={onClose}
      footer={<>
        {!nuevo && <button className="btn mr-auto text-red-700" disabled={busy} onClick={() => confirm(t(`¿Borrar el departamento ${dep?.nombre}? Solo se puede si no tiene flujos.`, `Delete the ${dep?.nombre} department? Only possible if it has no flows.`)) && listo(() => del(`/departamentos/${dep!.id}/`))}>{t("Borrar", "Delete")}</button>}
        <button className="btn" onClick={onClose}>{t("Cancelar", "Cancel")}</button>
        <button className="btn btn-primary" disabled={busy || !v.nombre.trim()} onClick={() => listo(() => nuevo ? post("/departamentos/", datos) : patch(`/departamentos/${dep!.id}/`, datos))}>{t("Guardar", "Save")}</button>
      </>}>
      <div className="space-y-3">
        <ErrorText error={err} />
        <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
          <Field label={t("Nombre", "Name")}><input className="input" autoFocus value={v.nombre} maxLength={80} onChange={(e) => setV({ ...v, nombre: e.target.value })} placeholder={t("Producción", "Production")} /></Field>
          <Field label={t("Abreviatura", "Short code")} hint={t("Para los códigos", "Used in document codes")}><input className="input font-mono uppercase" value={v.codigo} maxLength={6} onChange={(e) => setV({ ...v, codigo: e.target.value.toUpperCase() })} placeholder="PRD" /></Field>
        </div>
        <Field label={t("Color", "Color")}>
          <div className="flex flex-wrap gap-2">{COLORES.map((c) => (
            <button key={c} type="button" aria-label={`Color ${c}`} onClick={() => setV({ ...v, color: c })}
              className={`h-10 w-10 rounded-full border-4 ${v.color === c ? "border-gold" : "border-white"} shadow`} style={{ background: c }} />
          ))}</div>
        </Field>
        <Field label={t("Responsable del departamento", "Department head")}>
          <select className="input" value={v.responsable} onChange={(e) => setV({ ...v, responsable: e.target.value ? Number(e.target.value) : "" })}>
            <option value="">{t("Sin responsable", "No owner")}</option>{miembros.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label={t("Quién edita sus flujos", "Who edits its flows")} hint={t("Si no eliges a nadie, cualquier editor de la empresa puede editarlos. Dueños y administradores siempre pueden. Calidad registra findings y pasos de trabajo en todos.", "If you pick no one, any editor in the company can edit them. Owners and administrators always can. Quality records findings and work steps everywhere.")}>
          {editoresPosibles.length ? (
            <div className="max-h-56 space-y-1 overflow-y-auto rounded border border-slate-200 p-2">
              {editoresPosibles.map((m) => (
                <label key={m.user_id} className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded px-2 hover:bg-slate-50">
                  <input type="checkbox" className="h-4 w-4" checked={v.editores.includes(m.user_id)}
                    onChange={(e) => setV({ ...v, editores: e.target.checked ? [...v.editores, m.user_id] : v.editores.filter((x) => x !== m.user_id) })} />
                  <span className="text-[13.5px]">{m.name}</span><span className="text-[11.5px] text-slate-500">{m.role}</span>
                </label>
              ))}
            </div>
          ) : <p className="text-[12.5px] text-slate-500">{t("Todavía no hay editores en la empresa. Invítalos desde Equipo.", "No editors in the company yet. Invite them from Team.")}</p>}
        </Field>
      </div>
    </Modal>
  );
}

export default function Lienzos() {
  const { me, can } = useAuth();
  const { t } = useI18n();
  const CATS = useCategorias();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const q = useQuery({ queryKey: ["flujos", me.organization?.id], queryFn: () => get<any[]>("/flujos/") });
  const dq = useQuery({ queryKey: ["departamentos", me.organization?.id], queryFn: () => get<Dep[]>("/departamentos/") });
  const eq = useQuery({ queryKey: ["empresa-actual", me.organization?.id], queryFn: () => get<any>("/orgs/current/") });
  const tpl = useQuery({ queryKey: ["plantillas"], queryFn: () => get<any[]>("/flujos/plantillas/"), enabled: can("editor") });
  const deps = dq.data || [];
  const miembros: Miembro[] = eq.data?.members || [];
  const todos = q.data || [];

  // filtros en la dirección (se pueden compartir y sobreviven a «atrás»)
  const ver = sp.get("ver") || "todos"; // todos | mios | sin | <id de departamento>
  const estado = sp.get("estado") || "";
  const cat = sp.get("cat") || "";
  const proy = sp.get("proy") || "";
  const vista = sp.get("vista") || "tarjetas";
  const [buscar, setBuscar] = useState("");
  const poner = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };

  const [nombre, setNombre] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<any>(null);
  const [organizar, setOrganizar] = useState<any>(null);
  const [editDep, setEditDep] = useState<Partial<Dep> | null | undefined>(undefined);
  const [plantillas, setPlantillas] = useState(false);

  const esMio = (f: any) => f.responsable === me.id || f.creado_por_id === me.id;
  const depActual = deps.find((d) => String(d.id) === ver) || null;
  const enAlcance = todos.filter((f) => ver === "todos" || (ver === "mios" ? esMio(f) : ver === "sin" ? !f.departamento : String(f.departamento) === ver));
  const lista = enAlcance.filter((f) =>
    (!estado || (estado === "vencido" ? f.vencido : f.estado === estado)) &&
    (!cat || (cat === "sin" ? !f.categoria : f.categoria === cat)) &&
    (!proy || f.proyecto === proy) &&
    (!buscar || `${f.nombre} ${f.descripcion} ${f.codigo_efectivo} ${f.proyecto} ${f.responsable_nombre}`.toLowerCase().includes(buscar.toLowerCase())));
  const proyectos = useMemo(() => Array.from(new Set(todos.map((f) => f.proyecto).filter(Boolean))).sort() as string[], [todos]);
  const conteo = (fn: (f: any) => boolean) => todos.filter(fn).length;
  const porEstado = (k: string) => enAlcance.filter((f) => (k === "vencido" ? f.vencido : f.estado === k)).length;
  const puedeCrearAqui = can("editor") && (!depActual || !depActual.editores.length || depActual.editores.includes(me.id!) || can("owner"));

  const crear = async (clave?: string) => {
    setErr(null); setBusy(clave || "vacio");
    try {
      const f = clave ? await post<any>("/flujos/plantillas/", { clave }) : await post<any>("/flujos/", { nombre: nombre.trim() || "Flujo sin nombre", ...(depActual ? { departamento: depActual.id } : {}) });
      if (clave && depActual) await patch(`/flujos/${f.id}/`, { departamento: depActual.id });
      nav(`/flujo/${f.id}`);
    } catch (e) { setErr(e); } finally { setBusy(null); }
  };

  const Opcion = ({ id, children, n, color }: { id: string; children: React.ReactNode; n: number; color?: string }) => (
    <button type="button" onClick={() => poner("ver", id === "todos" ? "" : id)}
      className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] ${ver === id ? "bg-navy font-semibold text-white" : "text-slate-700 hover:bg-slate-100"}`}>
      {color !== undefined && <Punto color={color} />}<span className="min-w-0 flex-1 truncate">{children}</span>
      <span className={`text-[11.5px] ${ver === id ? "text-white/80" : "text-slate-400"}`}>{n}</span>
    </button>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-6">
      {/* Encabezado */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="brand text-[22px] font-bold text-navy sm:text-[24px]">{t("Flujos de", "Flows of")} {me.organization?.name || t("tu empresa", "your company")}</h1>
          <p className="text-[13px] text-slate-500">{t("Ordenados por departamento, categoría y estado. Cada flujo genera su procedimiento, hoja de proceso e instrucciones de trabajo.", "Organized by department, category and status. Each flow generates its procedure, process sheet and work instructions.")}</p>
        </div>
        {puedeCrearAqui && (
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <input className="input min-h-[40px] w-full min-w-0 sm:w-64 sm:flex-none" placeholder={depActual ? t(`Flujo nuevo en ${depActual.nombre}`, `New flow in ${depActual.nombre}`) : t("Nombre del flujo nuevo", "New flow name")} value={nombre}
              onChange={(e) => setNombre(e.target.value)} onKeyDown={(e) => e.key === "Enter" && crear()} aria-label={t("Nombre del flujo nuevo", "New flow name")} />
            <button className="btn btn-gold min-h-[40px] flex-1 justify-center whitespace-nowrap sm:flex-none" disabled={!!busy} onClick={() => crear()}><Plus size={15} /> {t("Nuevo flujo", "New flow")}</button>
            {!!tpl.data?.length && <button className="btn min-h-[40px] flex-1 justify-center sm:flex-none" onClick={() => setPlantillas(!plantillas)} aria-expanded={plantillas}><LayoutTemplate size={15} /> {t("Plantillas", "Templates")} <ChevronDown size={14} className={plantillas ? "rotate-180" : ""} /></button>}
          </div>
        )}
      </div>
      <ErrorText error={err} />
      {plantillas && !!tpl.data?.length && (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tpl.data.map((tp) => (
            <button key={tp.clave} disabled={!!busy} onClick={() => crear(tp.clave)} className="card p-3 text-left transition hover:border-gold hover:shadow disabled:opacity-60">
              <div className="text-[13.5px] font-semibold text-navy">{tp.nombre}</div>
              <div className="mt-0.5 text-[11.5px] text-slate-500">{tp.area}</div>
              <div className="mt-1 line-clamp-2 text-[12px] text-slate-600">{tp.descripcion}</div>
              {busy === tp.clave && <div className="mt-1 text-[11.5px] text-gold-600">{t("Creando…", "Creating…")}</div>}
            </button>
          ))}
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[240px_1fr] lg:gap-6">
        {/* Barra lateral (computadora) */}
        <aside className="hidden lg:block">
          <div className="sticky top-4 space-y-4">
            <div className="space-y-0.5">
              <Opcion id="todos" n={todos.length}>{t("Todos los flujos", "All flows")}</Opcion>
              <Opcion id="mios" n={conteo(esMio)}>{t("Míos", "Mine")}</Opcion>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between px-2.5 text-[11.5px] font-bold uppercase tracking-wide text-slate-500">
                {t("Departamentos", "Departments")}
                {can("owner") && <button type="button" className="rounded px-1.5 py-0.5 text-[12px] font-semibold normal-case text-navy hover:bg-navy-50" onClick={() => setEditDep(null)}>{t("+ Nuevo", "+ New")}</button>}
              </div>
              <div className="space-y-0.5">
                {deps.map((d) => (
                  <div key={d.id} className="group relative">
                    <Opcion id={String(d.id)} n={conteo((f) => f.departamento === d.id)} color={d.color}>{d.nombre}</Opcion>
                    {can("owner") && <button type="button" aria-label={`${t("Configurar", "Settings")} ${d.nombre}`} onClick={() => setEditDep(d)}
                      className="absolute right-8 top-1/2 hidden -translate-y-1/2 rounded p-1 text-slate-400 hover:text-navy group-hover:block"><Settings2 size={14} /></button>}
                  </div>
                ))}
                {!!conteo((f) => !f.departamento) && <Opcion id="sin" n={conteo((f) => !f.departamento)} color="">{t("Sin departamento", "No department")}</Opcion>}
                {!deps.length && <p className="px-2.5 text-[12px] text-slate-500">{can("owner") ? t("Crea tus departamentos para ordenar los flujos y decidir quién edita cada uno.", "Create your departments to organize flows and decide who edits each one.") : t("Aún no hay departamentos.", "No departments yet.")}</p>}
              </div>
            </div>
          </div>
        </aside>

        <main className="min-w-0">
          {/* Selector de departamento (celular y tableta) */}
          <div className="mb-3 flex gap-2 lg:hidden">
            <select className="input min-h-[44px] flex-1 text-[16px]" value={ver} onChange={(e) => poner("ver", e.target.value === "todos" ? "" : e.target.value)} aria-label={t("Departamento", "Department")}>
              <option value="todos">{t("Todos los flujos", "All flows")} ({todos.length})</option>
              <option value="mios">{t("Míos", "Mine")} ({conteo(esMio)})</option>
              {deps.map((d) => <option key={d.id} value={d.id}>{d.nombre} ({conteo((f) => f.departamento === d.id)})</option>)}
              {!!conteo((f) => !f.departamento) && <option value="sin">{t("Sin departamento", "No department")} ({conteo((f) => !f.departamento)})</option>}
            </select>
            {can("owner") && <button type="button" className="btn min-h-[44px] min-w-[44px] justify-center" onClick={() => setEditDep(depActual || null)} aria-label={depActual ? t("Configurar departamento", "Department settings") : t("Nuevo departamento", "New department")}>{depActual ? <Settings2 size={18} /> : <Plus size={18} />}</button>}
          </div>

          {depActual && (
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px]" style={{ borderLeft: `5px solid ${depActual.color}` }}>
              <b className="text-navy">{depActual.nombre}</b><span className="font-mono text-slate-500">{depActual.abreviatura}</span>
              {depActual.responsable && <span className="text-slate-600"><User size={12} className="mr-0.5 inline" />{miembros.find((m) => m.user_id === depActual.responsable)?.name}</span>}
              <span className="text-slate-600"><Users size={12} className="mr-0.5 inline" />{depActual.editores.length ? `${t("Editan", "Editors")}: ${depActual.editores.map((id) => miembros.find((m) => m.user_id === id)?.name).filter(Boolean).join(", ")}` : t("Lo edita cualquier editor", "Any editor can edit")}</span>
            </div>
          )}

          {/* Filtros */}
          <div className="mb-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full min-w-0 sm:w-auto sm:max-w-xs sm:flex-1"><Search size={14} className="absolute left-2.5 top-3 text-slate-400" />
                <input className="input min-h-[40px] pl-8" placeholder={t("Buscar por nombre, código, proyecto…", "Search by name, code, project…")} value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label={t("Buscar flujo", "Search flows")} /></div>
              <select className="input min-h-[40px] w-auto" value={cat} onChange={(e) => poner("cat", e.target.value)} aria-label={t("Categoría", "Category")}>
                <option value="">{t("Todas las categorías", "All categories")}</option>{CATS.map((c) => <option key={c.id} value={c.id}>{c.corto}</option>)}<option value="sin">{t("Sin categoría", "No category")}</option>
              </select>
              {!!proyectos.length && (
                <select className="input min-h-[40px] w-auto max-w-[200px]" value={proy} onChange={(e) => poner("proy", e.target.value)} aria-label={t("Proyecto", "Project")}>
                  <option value="">{t("Todos los proyectos", "All projects")}</option>{proyectos.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              )}
              <div className="ml-auto flex rounded-lg border border-slate-300 bg-white p-0.5" role="group" aria-label={t("Vista", "View")}>
                {([["tarjetas", LayoutGrid, t("Tarjetas", "Cards")], ["lista", List, t("Lista", "List")], ["mapa", MapIcon, t("Mapa de procesos", "Process map")]] as const).map(([id, Icono, tt]) => (
                  <button key={id} type="button" title={tt} aria-pressed={vista === id} onClick={() => poner("vista", id === "tarjetas" ? "" : id)}
                    className={`flex min-h-[36px] min-w-[40px] items-center justify-center gap-1 rounded-md px-2 text-[12.5px] ${vista === id ? "bg-navy text-white" : "text-slate-600"}`}>
                    <Icono size={15} /><span className="hidden xl:inline">{tt}</span></button>
                ))}
              </div>
            </div>
            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {[["", t("Todos", "All"), enAlcance.length], ["borrador", t("Borrador", "Draft"), porEstado("borrador")], ["en_revision", t("En revisión", "In review"), porEstado("en_revision")],
                ["oficial", t("Oficial", "Official"), porEstado("oficial")], ["vencido", t("Revisión vencida", "Review overdue"), porEstado("vencido")]].map(([id, tt, n]) => (
                <button key={id as string} type="button" onClick={() => poner("estado", id as string)}
                  className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-semibold ${estado === id ? "border-navy bg-navy text-white" : "border-slate-300 bg-white text-slate-600"}`}>
                  {tt} <span className="opacity-70">{n}</span></button>
              ))}
            </div>
          </div>

          {q.isLoading ? <Loading /> : !lista.length ? (
            <div className="card p-10 text-center text-[13.5px] text-slate-500">
              {todos.length ? t("Ningún flujo coincide con estos filtros.", "No flows match these filters.") : t("Todavía no hay flujos. Empieza con «Nuevo flujo» o una plantilla.", "No flows yet. Start with \"New flow\" or a template.")}
            </div>
          ) : vista === "mapa" ? <MapaProcesos flujos={lista} /> : vista === "lista" ? <Tabla flujos={lista} onOrganizar={setOrganizar} /> : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {lista.map((f) => <Tarjeta key={f.id} f={f} onOrganizar={f.puede_editar ? () => setOrganizar(f) : undefined} />)}
            </div>
          )}
          <p className="mt-3 text-[12px] text-slate-400">{lista.length} {t("de", "of")} {todos.length} {t("flujo(s). Los subprocesos se abren desde su paso.", "flow(s). Subprocesses open from their step.")}</p>
        </main>
      </div>

      {organizar && <Organizar f={organizar} deps={deps} miembros={miembros} proyectos={proyectos} onClose={() => setOrganizar(null)} />}
      {editDep !== undefined && <EditarDepartamento dep={editDep} miembros={miembros} onClose={() => setEditDep(undefined)} />}
    </div>
  );
}
