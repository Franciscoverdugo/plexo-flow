import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, ChevronUp, Clock, Lightbulb, MapPin } from "lucide-react";
import { get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date, dateTime, num } from "../lib/format";
import { ErrorText } from "../components/ui";
import Evidencia from "../components/Evidencia";

/**
 * Bandeja de calidad: problemas (REG-PA) y mejoras (KZ) de toda la empresa.
 * Nuevo → Atendido («Ya voy») → En acción → Por verificar → Cerrado. Cada uno lleva al paso del flujo donde nació.
 */
const ESTADOS = [
  { k: "abierto", t: "Nuevos" }, { k: "atendido", t: "Atendidos" }, { k: "en_proceso", t: "En acción" },
  { k: "verificar", t: "Por verificar" }, { k: "resuelto", t: "Cerrados" },
];
const NIVEL: Record<string, { t: string; c: string }> = {
  alta: { t: "▲▲▲ Crítica", c: "border-red-700 bg-red-700 text-white" },
  media: { t: "▲▲ Media", c: "border-orange-700 bg-orange-700 text-white" },
  baja: { t: "▲ Baja", c: "border-slate-500 text-slate-700" },
};
const CATEGORIA: Record<string, string> = { paro: "Paro", defecto: "Defecto", seguridad: "Seguridad", material: "Material", instruccion: "La instrucción está mal", otro: "Otro" };

const edad = (min: number) => (min < 60 ? `${min} min` : min < 60 * 48 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`);

export default function Problemas() {
  const { me, can } = useAuth();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const [estado, setEstado] = useState(sp.get("folio") ? "" : "abierto");
  const [tipo, setTipo] = useState("");
  const [nivel, setNivel] = useState("");
  const [flujo, setFlujo] = useState(sp.get("flujo") || "");
  const pasoF = sp.get("paso") || "";
  const [dias, setDias] = useState("");
  const [abierto, setAbierto] = useState<string | null>(null);
  const params = new URLSearchParams(Object.entries({ estado, tipo, nivel, flujo, dias, paso: pasoF }).filter(([, v]) => v));
  const q = useQuery({ queryKey: ["bandeja", me.organization?.id, params.toString()], queryFn: () => get(`/calidad/bandeja/?${params}`), refetchInterval: 60_000 });
  const flujos = useQuery({ queryKey: ["flujos"], queryFn: () => get<any>("/flujos/") });
  const equipo = useQuery({ queryKey: ["empresa"], queryFn: () => get("/orgs/current/") });
  const folio = sp.get("folio");
  useEffect(() => {
    const x = (q.data?.items || []).find((i: any) => i.folio === folio);
    if (x) { setAbierto(x.id); setTimeout(() => document.getElementById(`r-${x.id}`)?.scrollIntoView({ block: "center" }), 100); }
  }, [folio, q.data]);
  const items = (q.data?.items || []).filter((i: any) => !folio || estado || i.folio === folio);
  const t = q.data?.tablero;
  const listaFlujos: any[] = flujos.data?.results || flujos.data || [];

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-3 sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="brand text-[22px] font-bold text-navy">Bandeja de calidad</h1>
          <p className="text-[13px] text-slate-600">Problemas y mejoras reportados en los pasos de tus flujos. Atiende, asigna, da seguimiento y cierra.</p>
        </div>
      </div>

      {t && (
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          <Dato titulo="Abiertos" valor={t.abiertos} nota={`${t.problemas} problemas · ${t.mejoras} mejoras (30 días)`} />
          <Dato titulo="Vencidos" valor={t.vencidos} alerta={t.vencidos > 0} nota="sin «Ya voy» a tiempo" />
          <Dato titulo="A «Ya voy»" valor={t.min_a_ya_voy != null ? `${num(t.min_a_ya_voy)} min` : "—"} nota="promedio" />
          <Dato titulo="A cierre" valor={t.horas_a_cierre != null ? `${num(t.horas_a_cierre)} h` : "—"} nota="promedio" />
          <div className="col-span-2 rounded-lg border border-slate-200 bg-white p-2.5 lg:col-span-1">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Pasos con más reportes</div>
            {t.top_pasos.length === 0 ? <div className="text-[13px] text-slate-400">—</div> : t.top_pasos.slice(0, 3).map((p: any) => (
              <Link key={p.id} to={`/flujo/${p.flujo}?vista=lienzo&calidad=1&paso=${p.id}`} className="flex justify-between gap-2 text-[12.5px] hover:underline">
                <span className="truncate">{p.paso}</span><b className="text-red-700">{p.abiertos}</b>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {ESTADOS.map((e) => (
          <button key={e.k} type="button" onClick={() => { setEstado(e.k); if (folio) setSp({}); }}
            className={`min-h-[44px] whitespace-nowrap border-b-[3px] px-3 text-[13.5px] font-semibold ${estado === e.k ? "border-navy text-navy" : "border-transparent text-slate-500"}`}>
            {e.t} <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-[11.5px]">{q.data?.conteos?.[e.k] ?? "·"}</span>
          </button>
        ))}
        <button type="button" onClick={() => { setEstado(""); if (folio) setSp({}); }} className={`min-h-[44px] border-b-[3px] px-3 text-[13.5px] font-semibold ${estado === "" ? "border-navy text-navy" : "border-transparent text-slate-500"}`}>Todos</button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <select className="input w-auto" value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo">
          <option value="">Problemas y mejoras</option><option value="problema">Solo problemas</option><option value="mejora">Solo mejoras</option>
        </select>
        <select className="input w-auto" value={nivel} onChange={(e) => setNivel(e.target.value)} aria-label="Gravedad">
          <option value="">Toda gravedad</option><option value="alta">▲▲▲ Crítica</option><option value="media">▲▲ Media</option><option value="baja">▲ Baja</option>
        </select>
        <select className="input w-auto" value={flujo} onChange={(e) => setFlujo(e.target.value)} aria-label="Flujo">
          <option value="">Todos los flujos</option>{listaFlujos.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
        </select>
        <select className="input w-auto" value={dias} onChange={(e) => setDias(e.target.value)} aria-label="Periodo">
          <option value="">Cualquier fecha</option><option value="1">Hoy</option><option value="7">Últimos 7 días</option><option value="30">Últimos 30 días</option>
        </select>
      </div>

      {pasoF && (
        <div className="flex items-center gap-2 rounded-lg border border-navy/30 bg-navy-50 px-3 py-2 text-[13px]">
          Solo los reportes de un paso{items[0]?.paso ? <> · <b>{items[0].paso.texto}</b></> : null}
          <button type="button" className="ml-auto font-semibold text-navy underline" onClick={() => setSp({})}>Ver todos</button>
        </div>
      )}
      {q.isLoading && <p className="text-slate-500">Cargando…</p>}
      {q.data && items.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-[13.5px] text-slate-500">
          Nada aquí. Los reportes llegan desde el QR de cada paso (hoja de proceso → Etiquetas QR) o anotando en el lienzo.
        </p>
      )}
      <ul className="space-y-2">
        {items.map((r: any) => (
          <Reporte key={r.id} r={r} abierto={abierto === r.id} onToggle={() => setAbierto(abierto === r.id ? null : r.id)}
            miembros={equipo.data?.members || []} puede={can("editor") || (equipo.data?.members || []).some((m: any) => m.user_id === me.id && m.escala > 0)}
            onCambio={() => { qc.invalidateQueries({ queryKey: ["bandeja"] }); qc.invalidateQueries({ queryKey: ["flujo"] }); }} />
        ))}
      </ul>
    </div>
  );
}

function Dato({ titulo, valor, nota, alerta }: { titulo: string; valor: any; nota?: string; alerta?: boolean }) {
  return (
    <div className={`rounded-lg border bg-white p-2.5 ${alerta ? "border-red-300" : "border-slate-200"}`}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{titulo}</div>
      <div className={`text-[20px] font-bold ${alerta ? "text-red-700" : "text-navy"}`}>{valor}</div>
      {nota && <div className="text-[11.5px] text-slate-500">{nota}</div>}
    </div>
  );
}

function Reporte({ r, abierto, onToggle, miembros, puede, onCambio }: { r: any; abierto: boolean; onToggle: () => void; miembros: any[]; puede: boolean; onCambio: () => void }) {
  const [f, setF] = useState({ contramedida: r.accion || "", responsable: r.responsable || "", fecha_compromiso: r.fecha_compromiso || "", resultado: r.resultado || "" });
  const [err, setErr] = useState<any>(null);
  const [ocupado, setOcupado] = useState(false);
  const mover = async (accion: string, extra: Record<string, any> = {}) => {
    setErr(null); setOcupado(true);
    try { await post(`/calidad/${r.id}/mover/`, { accion, ...extra }); onCambio(); } catch (e) { setErr(e); } finally { setOcupado(false); }
  };
  const mejora = r.tipo === "mejora";
  const paso = r.paso;
  return (
    <li id={`r-${r.id}`} className={`rounded-xl border bg-white ${r.vencido ? "border-red-400" : "border-slate-200"} ${abierto ? "shadow-md" : ""}`}>
      <button type="button" onClick={onToggle} className="grid w-full grid-cols-[auto_1fr_auto] items-start gap-x-3 gap-y-1 p-3 text-left">
        <span className={`mt-0.5 grid h-9 w-9 place-items-center rounded-lg ${mejora ? "border-2 border-navy text-navy" : "bg-red-700 text-white"}`}>
          {mejora ? <Lightbulb size={18} /> : <AlertTriangle size={18} />}
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-mono text-[11.5px] text-slate-500">{r.folio}</span>
            {r.nivel && <span className={`rounded border px-1.5 text-[11px] font-bold ${NIVEL[r.nivel].c}`}>{NIVEL[r.nivel].t}</span>}
            {r.categoria && <span className="text-[11.5px] text-slate-500">{CATEGORIA[r.categoria]}</span>}
            {r.vencido && <span className="flex items-center gap-1 text-[11.5px] font-bold text-red-700"><Clock size={12} /> Vencido</span>}
            {r.escalado > 0 && <span className="text-[11.5px] font-bold text-red-700">{r.escalado === 2 ? "Escalado a gerencia" : "Escalado a supervisor"}</span>}
          </span>
          <span className="block text-[15px] font-semibold leading-snug text-slate-900">{r.texto}</span>
          <span className="flex flex-wrap items-center gap-x-1 text-[12px] text-slate-600">
            <MapPin size={12} />{paso ? <>Paso {String(paso.numero || "").padStart(2, "0")} · {paso.texto}{paso.carril ? ` · ${paso.carril}` : ""}</> : "Sin paso"} · {r.flujo_nombre}
          </span>
        </span>
        <span className="text-right text-[12px] text-slate-500">
          <span className="block font-semibold text-slate-700">{r.estado_nombre}</span>{edad(r.minutos)}
          <span className="mt-1 block">{abierto ? <ChevronUp size={18} className="ml-auto" /> : <ChevronDown size={18} className="ml-auto" />}</span>
        </span>
      </button>
      {abierto && (
        <div className="space-y-3 border-t border-slate-100 p-3">
          {r.detalle && <p className="text-[13.5px] text-slate-700">{r.detalle}</p>}
          <Evidencia p={{ ...r, reportado_por_nombre: r.reportado_por, revision_reportada: r.revision }} />
          <div className="grid gap-1 text-[12.5px] text-slate-600 sm:grid-cols-3">
            <span>Reportado: {dateTime(r.created_at)}</span>
            <span>Atiende: <b>{r.asignado_nombre || "sin asignar"}</b>{r.atendido_en ? ` · «Ya voy» ${dateTime(r.atendido_en)}` : ""}</span>
            {r.confirmado != null && <span>Quien reportó: {r.confirmado ? "✓ quedó resuelto" : "✗ no quedó resuelto"}</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {paso && <Link className="btn btn-sm" to={`/flujo/${r.flujo}?vista=lienzo&paso=${r.id}`}>Ver en el flujo</Link>}
            {puede && r.estado === "abierto" && <button type="button" disabled={ocupado} onClick={() => mover("ya_voy")} className="btn btn-primary min-h-[44px]">Ya voy</button>}
            {puede && (
              <select className="input w-auto" value={r.asignado_a || ""} onChange={(e) => e.target.value && mover("asignar", { usuario: Number(e.target.value) })} aria-label="Asignar a">
                <option value="">Asignar a…</option>{miembros.filter((m) => m.role !== "reporta").map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
              </select>
            )}
          </div>
          {puede && r.estado !== "resuelto" && (
            <div className="grid gap-2 rounded-lg bg-slate-50 p-2.5 sm:grid-cols-2">
              <label className="block sm:col-span-2"><span className="label">{mejora ? "Contramedida" : "Contención y acción"}</span>
                <input className="input" value={f.contramedida} onChange={(e) => setF({ ...f, contramedida: e.target.value })} placeholder="Qué se va a hacer" /></label>
              <label className="block"><span className="label">Responsable</span><input className="input" value={f.responsable} onChange={(e) => setF({ ...f, responsable: e.target.value })} /></label>
              <label className="block"><span className="label">Para cuándo</span><input className="input" type="date" value={f.fecha_compromiso} onChange={(e) => setF({ ...f, fecha_compromiso: e.target.value })} /></label>
              <button type="button" disabled={ocupado} className="btn min-h-[44px] sm:col-span-2" onClick={() => mover("en_accion", { contramedida: f.contramedida, responsable: f.responsable, fecha_compromiso: f.fecha_compromiso || null })}>
                Guardar acción · pasar a «En acción»</button>
              <label className="block sm:col-span-2"><span className="label">Qué se hizo (resultado)</span>
                <textarea className="input" rows={2} value={f.resultado} onChange={(e) => setF({ ...f, resultado: e.target.value })} placeholder="Ej.: se afiló la sierra y se agregó revisión de filo por turno" /></label>
              <button type="button" disabled={ocupado} className="btn min-h-[44px]" onClick={() => mover("verificar", { resultado: f.resultado })}>Por verificar</button>
              <button type="button" disabled={ocupado || !f.resultado.trim()} className="btn btn-gold min-h-[44px]" onClick={() => mover("cerrar", { resultado: f.resultado })}>Cerrar y avisar a quien reportó</button>
            </div>
          )}
          {r.estado === "resuelto" && (
            <div className="rounded-lg bg-emerald-50 p-2.5 text-[13px] text-emerald-900">
              <b>Cerrado{r.resuelto_en ? ` el ${date(r.resuelto_en)}` : ""}:</b> {r.resultado || r.accion || "—"}
              {puede && <button type="button" className="ml-2 underline" onClick={() => mover("reabrir")}>Reabrir</button>}
            </div>
          )}
          <ErrorText error={err} />
        </div>
      )}
    </li>
  );
}
