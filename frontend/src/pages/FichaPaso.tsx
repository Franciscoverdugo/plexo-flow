import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Camera, Check, ChevronLeft, Lightbulb, Pencil, Play, Video, X } from "lucide-react";
import { api, del, get, patch, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Asme, simbolo } from "../lib/asme";
import { medida, ordenar } from "../lib/cuadricula";
import { date, num } from "../lib/format";
import { reducir } from "../lib/captura";
import { ErrorText } from "../components/ui";
import { KAIZEN } from "../lib/fase";
import NuevoFinding from "../components/NuevoFinding";

/**
 * Ficha del paso: todo lo de una caja del flujo en un solo lugar. Arriba el paso (fotos, símbolo, área, tiempo, valor);
 * abajo sus findings (problemas, REG-PA) y sus Kaizen (KZ) en tabla, con la evidencia en grande: fotos y video.
 */
const ESTADO: Record<string, { t: string; c: string }> = {
  abierto: { t: "Abierto", c: "border-red-700 text-red-800" },
  atendido: { t: "En acción", c: "border-amber-700 text-amber-800" },
  en_proceso: { t: "En acción", c: "border-amber-700 text-amber-800" },
  verificar: { t: "En acción", c: "border-amber-700 text-amber-800" },
  resuelto: { t: "Cerrado", c: "border-emerald-700 text-emerald-800" },
};
const NIVEL = (s?: number | null) => (!s ? null : s >= 4 ? "▲▲▲ Crítica" : s === 3 ? "▲▲ Media" : "▲ Baja");
const VALOR: Record<string, string> = { va: "VA · agrega valor", necesario: "NNVA · necesario", desperdicio: "NVA · desperdicio" };

const ETQ = (n: any) => {
  const cerrado = n.estado === "resuelto";
  if (n.tipo === "kaizen") return cerrado ? { t: "Aplicada", c: "border-emerald-700 bg-emerald-50 text-emerald-800" } : n.estado && n.estado !== "abierto" ? { t: "En acción", c: "border-amber-700 text-amber-800" } : { t: "Propuesta", c: "border-navy text-navy" };
  return cerrado ? { t: "Resuelto", c: "border-emerald-700 bg-emerald-50 text-emerald-800" } : n.estado && n.estado !== "abierto" ? { t: "En acción", c: "border-amber-700 text-amber-800" } : { t: "Abierto", c: "border-red-700 text-red-800" };
};

export default function FichaPaso() {
  const { id, pid } = useParams();
  const { can } = useAuth();
  const editable = can("calidad");  // Calidad registra findings, Kaizen y evidencia
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["flujo", id], queryFn: () => get(`/flujos/${id}/`) });
  const [selId, setSelId] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<"todos" | "problema" | "kaizen">("todos");
  const [editando, setEditando] = useState(false);
  const [grande, setGrande] = useState<any>(null);
  const [err, setErr] = useState<any>(null);
  // ?tab=findings abre directo los findings y ?nuevo=1 la hoja para registrar uno (desde el recorrido)
  const [pestana, setPestana] = useState<"trabajo" | "findings">(() => (new URLSearchParams(window.location.search).get("tab") === "findings" ? "findings" : "trabajo"));
  const [nuevoFinding, setNuevoFinding] = useState(() => new URLSearchParams(window.location.search).get("nuevo") === "1");
  const [cerrando, setCerrando] = useState(false);
  const [comentario, setComentario] = useState("");
  const f = q.data;
  if (!f) return <div className="p-6 text-slate-500">Cargando…</div>;
  const paso = f.nodos.find((n: any) => n.id === pid);
  if (!paso) return <div className="p-6">Ese paso ya no existe. <Link className="link" to={`/flujo/${id}`}>Volver al flujo</Link></div>;
  const numero = ordenar<any>(f.nodos, f.conexiones).findIndex((n) => n.id === pid) + 1;
  const area = (f.carriles || []).find((c: any) => c.id === paso.carril)?.nombre;
  const registros = f.nodos.filter((n: any) => n.sobre === pid && (n.tipo === "problema" || (KAIZEN && n.tipo === "kaizen")))
    .sort((a: any, b: any) => (a.estado === "resuelto" ? 1 : 0) - (b.estado === "resuelto" ? 1 : 0) || String(b.created_at).localeCompare(String(a.created_at)));
  const lista = registros.filter((n: any) => filtro === "todos" || n.tipo === filtro);
  // el registro seleccionado; «paso» muestra la evidencia del propio paso
  const sel = selId === "paso" ? null : registros.find((n: any) => n.id === selId) || (selId === null ? registros[0] : null);
  const despues = (sel?.fotos || []).filter((x: any) => x.despues);  // evidencia del cierre (la del reporte no cuenta)
  const actual = sel || paso;
  const refrescar = () => qc.invalidateQueries({ queryKey: ["flujo", id] });

  const agregar = async (tipo: string) => {
    if (tipo === "problema") { setNuevoFinding(true); return; }
    const texto = prompt(tipo === "problema" ? "¿Qué problema (finding) encontraste en este paso?" : "¿Qué mejora (Kaizen) propones para este paso?");
    if (!texto?.trim()) return;
    setErr(null);
    const k = f.nodos.filter((n: any) => n.sobre === pid && (n.tipo === "problema") === (tipo === "problema")).length;
    const y = tipo === "problema" ? paso.y - 62 - 60 * k : paso.y + medida(paso.tipo).h + 6 + 60 * k;
    try {
      const n = await post("/nodos/", { flujo: Number(id), tipo, texto: texto.trim(), sobre: pid, x: paso.x + 8, y, carril: paso.carril, severidad: tipo === "problema" ? 3 : null });
      setSelId(n.id);
      refrescar();
    } catch (e) { setErr(e); }
  };
  const marcar = async (n: any, cerrar: boolean) => {
    setErr(null);
    try {
      await patch(`/nodos/${n.id}/`, cerrar ? { estado: "resuelto", resultado: comentario.trim() } : { estado: "abierto" });
      setCerrando(false); refrescar();
    } catch (e) { setErr(e); }
  };

  return (
    <div className="min-h-full bg-slate-50 pb-10">
      {nuevoFinding && editable && (
        <NuevoFinding flujo={f} paso={paso} onCerrar={() => setNuevoFinding(false)}
          onListo={(n) => { setNuevoFinding(false); setPestana("findings"); setSelId(n.id); refrescar(); }} />
      )}
      <div className="sticky top-0 z-20 flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <button type="button" onClick={() => ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(`/flujo/${id}?vista=lienzo&paso=${pid}`))}
          className="grid h-10 w-10 place-items-center rounded hover:bg-slate-100" aria-label="Volver"><ChevronLeft size={22} /></button>
        <div className="min-w-0 flex-1"><div className="truncate text-[12px] text-slate-500">{f.nombre}{area ? ` · ${area}` : ""}</div>
          <b className="flex items-center gap-1.5 truncate text-[15px] text-navy"><Asme s={simbolo(paso.tipo)} size={15} color="#111" /> Paso {String(numero).padStart(2, "0")} · {paso.texto}</b></div>
        <span className="hidden text-[12.5px] text-slate-600 sm:block">{paso.tiempo_trabajo != null ? `${num(paso.tiempo_trabajo)} ${f.unidad_tiempo}` : ""}{paso.valor ? ` · ${VALOR[paso.valor]}` : ""}</span>
      </div>

      <div className="mx-auto max-w-7xl space-y-4 p-3 sm:p-5">
        <div className="flex gap-1 border-b border-slate-200">
          {([["trabajo", "Pasos de trabajo"], ["findings", `Findings (${registros.length})`]] as const).map(([k, t]) => (
            <button key={k} type="button" onClick={() => setPestana(k)}
              className={`min-h-[44px] border-b-[3px] px-4 text-[14px] font-semibold ${pestana === k ? "border-navy text-navy" : "border-transparent text-slate-500"}`}>{t}</button>
          ))}
        </div>
        <ErrorText error={err} />
        {pestana === "trabajo" ? <PasosTrabajo paso={paso} flujoId={id!} editable={can("calidad") && (can("owner") || !can("editor") || (q.data as any)?.puede_editar !== false)} onVer={setGrande} onError={setErr} /> : <>
        {/* Carrusel grande + detalle al lado (en celular, uno arriba del otro) */}
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
          <Carrusel items={actual.fotos || []} onVer={setGrande} titulo={sel ? `${sel.folio || ""} · ${sel.texto}` : "Evidencia del paso"} />
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            {sel ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-slate-500">
                      {sel.tipo === "kaizen" ? <><Lightbulb size={14} className="text-navy" /> Kaizen · mejora</> : <><AlertTriangle size={14} className="text-red-700" /> Finding · problema</>}
                    </div>
                    <div className="font-mono text-[12px] text-slate-500">{sel.folio}</div>
                    <h2 className="text-[18px] font-bold leading-snug">{sel.texto}</h2>
                  </div>
                  <span className={`whitespace-nowrap rounded-full border-2 px-2.5 py-0.5 text-[12.5px] font-bold ${ETQ(sel).c}`}>{ETQ(sel).t}</span>
                </div>
                {sel.tipo === "problema" && NIVEL(sel.severidad) && <div className="text-[13px] font-bold text-red-700">{NIVEL(sel.severidad)}</div>}
                {sel.detalle && <p className="text-[14px] text-slate-700">{sel.detalle}</p>}
                <div className="grid grid-cols-2 gap-2 text-[13px]">
                  <Dato t={sel.tipo === "problema" ? "Acción" : "Contramedida"} v={sel.accion || "—"} /><Dato t="Responsable" v={sel.responsable || "—"} />
                  <Dato t="Fecha compromiso" v={sel.fecha_compromiso ? date(sel.fecha_compromiso) : "—"} /><Dato t="Registrado" v={date(sel.created_at)} />
                </div>
                {sel.resultado && <div className="rounded-lg bg-emerald-50 p-2.5 text-[13.5px] text-emerald-900"><b>{sel.estado === "resuelto" ? "Comentario de cierre" : "Resultado"}:</b> {sel.resultado}</div>}
                <div className="grid gap-1 rounded-lg bg-slate-50 p-2.5 text-[12.5px] text-slate-700">
                  <span>Registró: <b>{sel.creado_por_nombre || sel.reportado_por_nombre || "—"}</b> · {date(sel.created_at)}{sel.revision_reportada ? ` · sobre la Rev. ${String(sel.revision_reportada).padStart(2, "0")} oficial` : ""}</span>
                  {sel.estado === "resuelto" && <span>{sel.tipo === "kaizen" ? "Aplicó" : "Resolvió"}: <b>{sel.resuelto_por_nombre || "—"}</b>{sel.resuelto_en ? ` · ${date(sel.resuelto_en)}` : ""}</span>}
                </div>
                {editable && (
                  <div className="space-y-2">
                    {sel.estado !== "resuelto" && cerrando ? (
                      <div className="space-y-2 rounded-xl border-2 border-emerald-700 p-3">
                        <b className="text-[14px]">{sel.tipo === "kaizen" ? "Cerrar como aplicada" : "Cerrar como resuelto"}</b>
                        <label className="block"><span className="label">Comentario de cierre (obligatorio)</span>
                          <textarea className="input" rows={3} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Qué se hizo y cómo quedó" /></label>
                        <div className={`text-[13px] ${despues.length ? "text-emerald-800" : "text-red-700"}`}>
                          {despues.length ? `✓ Evidencia del después: ${despues.length} archivo(s)` : "Falta la foto o el video del DESPUÉS (la del reporte no cuenta)."}
                        </div>
                        <Subir nodo={sel} fotosMax={3} video despues onListo={refrescar} onError={setErr} />
                        <div className="grid grid-cols-2 gap-2">
                          <button type="button" className="btn min-h-[48px] justify-center" onClick={() => setCerrando(false)}>Cancelar</button>
                          <button type="button" disabled={!comentario.trim() || !despues.length} onClick={() => marcar(sel, true)}
                            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-lg bg-emerald-700 font-bold text-white disabled:opacity-40"><Check size={18} /> Confirmar</button>
                        </div>
                      </div>
                    ) : sel.estado !== "resuelto"
                      ? <button type="button" onClick={() => { setComentario(sel.resultado || ""); setCerrando(true); }} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 text-[16px] font-bold text-white">
                          <Check size={20} /> {sel.tipo === "kaizen" ? "Marcar como aplicada" : "Marcar como resuelto"}</button>
                      : <button type="button" onClick={() => marcar(sel, false)} className="min-h-[44px] w-full rounded-xl border-2 border-slate-300 text-[14px] font-semibold text-slate-700">Reabrir</button>}
                    {!cerrando && <Subir nodo={sel} fotosMax={3} video onListo={refrescar} onError={setErr} />}
                    <button type="button" className="btn min-h-[44px] w-full justify-center" onClick={() => setEditando(!editando)}><Pencil size={15} /> {editando ? "Cerrar edición" : "Editar datos"}</button>
                    {editando && <Editor key={sel.id} n={sel} tipo={sel.tipo} onListo={() => { setEditando(false); refrescar(); }} onCambio={refrescar} onError={setErr} />}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="text-[12px] font-bold uppercase tracking-wide text-slate-500">Evidencia del paso</div>
                <h2 className="text-[18px] font-bold">{paso.texto}</h2>
                <div className="grid grid-cols-2 gap-2 text-[13px]">
                  <Dato t="Área" v={area || "—"} /><Dato t="Responsable" v={paso.responsable || "—"} />
                  <Dato t="Tiempo" v={paso.tiempo_trabajo != null ? `${num(paso.tiempo_trabajo)} ${f.unidad_tiempo}` : "—"} /><Dato t="Valor" v={VALOR[paso.valor] || "Sin clasificar"} />
                </div>
                {paso.detalle && <p className="text-[14px] text-slate-700">{paso.detalle}</p>}
                {editable && <Subir nodo={paso} fotosMax={3} video onListo={refrescar} onError={setErr} />}
                {registros.length === 0 && <p className="text-[13.5px] text-slate-500">Este paso no tiene findings. Agrégalos abajo.</p>}
              </>
            )}
          </div>
        </section>

        {/* Tabla de registros del paso */}
        <section className="rounded-xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5">
            {KAIZEN && ([["todos", `Todos (${registros.length})`], ["problema", `Findings (${registros.filter((n: any) => n.tipo === "problema").length})`], ["kaizen", `Kaizen (${registros.filter((n: any) => n.tipo === "kaizen").length})`]] as const).map(([k, t]) => (
              <button key={k} type="button" onClick={() => setFiltro(k)} className={`min-h-[40px] rounded-full border px-3 text-[13px] font-semibold ${filtro === k ? "border-navy bg-navy text-white" : "border-slate-300"}`}>{t}</button>
            ))}
            {editable && (
              <div className="ml-auto flex gap-2">
                <button type="button" onClick={() => agregar("problema")} className="btn min-h-[44px]"><AlertTriangle size={15} className="text-red-700" /> + Finding</button>
                {KAIZEN && <button type="button" onClick={() => agregar("kaizen")} className="btn btn-primary min-h-[44px]"><Lightbulb size={15} /> + Kaizen</button>}
              </div>
            )}
          </div>
          <ul className="divide-y divide-slate-100">
            <li>
              <button type="button" onClick={() => setSelId("paso")} className={`grid w-full grid-cols-[64px_1fr_auto] items-center gap-3 px-3 py-2.5 text-left ${!sel ? "bg-navy-50" : "hover:bg-slate-50"}`}>
                <Mini items={paso.fotos || []} />
                <span className="min-w-0"><span className="block text-[11.5px] font-bold uppercase tracking-wide text-slate-500">Paso</span><span className="block truncate font-semibold">Evidencia del paso</span></span>
                <span className="text-[12px] text-slate-500">{(paso.fotos || []).length} archivos</span>
              </button>
            </li>
            {lista.map((n: any) => (
              <li key={n.id}>
                <button type="button" onClick={() => { setSelId(n.id); setEditando(false); setCerrando(false); window.innerWidth < 1024 && window.scrollTo({ top: 0, behavior: "smooth" }); }}
                  className={`grid w-full grid-cols-[64px_1fr_auto] items-center gap-3 px-3 py-2.5 text-left sm:grid-cols-[64px_110px_1fr_160px_110px_auto] ${sel?.id === n.id ? "bg-navy-50" : "hover:bg-slate-50"}`}>
                  <Mini items={n.fotos || []} />
                  <span className="hidden font-mono text-[11.5px] text-slate-500 sm:block">{n.folio}</span>
                  <span className="min-w-0">
                    <span className={`block text-[11.5px] font-bold uppercase tracking-wide ${n.tipo === "kaizen" ? "text-navy" : "text-red-700"}`}>{n.tipo === "kaizen" ? "Kaizen" : "Finding"}{n.tipo === "problema" && NIVEL(n.severidad) ? ` · ${NIVEL(n.severidad)}` : ""}</span>
                    <span className="block truncate font-semibold">{n.texto}</span>
                    <span className="block truncate text-[12px] text-slate-500">{[n.creado_por_nombre && `Registró ${n.creado_por_nombre}`, n.estado === "resuelto" && n.resuelto_por_nombre && `${n.tipo === "kaizen" ? "Aplicó" : "Resolvió"} ${n.resuelto_por_nombre}`].filter(Boolean).join(" · ")}</span>
                    <span className="block truncate text-[12px] text-slate-500 sm:hidden">{[n.responsable, n.fecha_compromiso && date(n.fecha_compromiso)].filter(Boolean).join(" · ")}</span>
                  </span>
                  <span className="hidden truncate text-[13px] sm:block">{n.responsable || "—"}</span>
                  <span className="hidden text-[13px] sm:block">{n.fecha_compromiso ? date(n.fecha_compromiso) : "—"}</span>
                  <span className={`whitespace-nowrap rounded-full border-2 px-2 text-[12px] font-bold ${ETQ(n).c}`}>{ETQ(n).t}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        </>}
      </div>

      {grande && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/90 p-3" onClick={() => setGrande(null)}>
          {grande.tipo === "video"
            ? <video src={grande.url} controls autoPlay playsInline className="max-h-[88vh] max-w-full rounded" onClick={(e) => e.stopPropagation()} />
            : <img src={grande.url} alt="Evidencia" className="max-h-[88vh] max-w-full rounded" />}
          <button type="button" aria-label="Cerrar" className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-white text-slate-900"><X size={20} /></button>
        </div>
      )}
    </div>
  );
}

/** Pasos de trabajo del paso (su subproceso): lo que se hace, quién, tiempo, valor y foto. Se documentan en el recorrido. */
function PasosTrabajo({ paso, flujoId, editable, onVer, onError }: { paso: any; flujoId: string; editable: boolean; onVer: (x: any) => void; onError: (e: any) => void }) {
  const nav = useNavigate();
  const sub = useQuery({ queryKey: ["flujo", String(paso.subflujo)], queryFn: () => get(`/flujos/${paso.subflujo}/`), enabled: !!paso.subflujo });
  const pasos = sub.data ? ordenar<any>(sub.data.nodos, sub.data.conexiones).filter((n) => n.tipo !== "inicio" && n.tipo !== "fin") : [];
  const abrir = async () => {
    try { const sid = paso.subflujo || (await post(`/nodos/${paso.id}/subproceso/`)).id; nav(`/flujo/${sid}/recorrido`); } catch (e) { onError(e); }
  };
  const total = pasos.reduce((a, n) => a + (n.tiempo_trabajo || 0), 0);
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-bold">Pasos de trabajo</h2>
          <p className="text-[13px] text-slate-600">{paso.subflujo ? <>Subproceso <b className="font-mono">{paso.subflujo_codigo}</b> · {pasos.length} pasos · {num(total)} {sub.data?.unidad_tiempo || "min"}</> : "Todavía no se documenta lo que se hace en este paso."}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {paso.subflujo && pasos.length > 0 && <Link to={`/flujo/${paso.subflujo}/it`} className="btn min-h-[44px]">Instrucción de trabajo (IT)</Link>}
          {editable && <button type="button" onClick={abrir} className="btn btn-primary min-h-[44px]">{paso.subflujo ? "Editar pasos de trabajo" : "Documentar pasos de trabajo"}</button>}
        </div>
      </div>
      {pasos.length > 0 && (
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {pasos.map((n, i) => {
            const foto = (n.fotos || []).find((x: any) => x.tipo !== "video") || (n.fotos || [])[0];
            return (
              <li key={n.id} className="grid grid-cols-[28px_64px_1fr_auto] items-center gap-3 p-2.5">
                <span className="text-center font-mono text-[13px] font-bold text-navy">{i + 1}</span>
                {foto ? <button type="button" onClick={() => onVer(foto)} className="h-12 w-16 overflow-hidden rounded">{foto.tipo === "video" ? <span className="grid h-full place-items-center bg-slate-800 text-white"><Play size={16} /></span> : <img src={foto.url} alt="" className="h-full w-full object-cover" />}</button>
                  : <span className="grid h-12 w-16 place-items-center rounded bg-slate-100 text-[10px] text-slate-400">sin foto</span>}
                <span className="min-w-0"><b className="block text-[14px] leading-snug">{n.texto}</b><span className="text-[12.5px] text-slate-600">{[n.responsable, n.tiempo_trabajo != null && `${num(n.tiempo_trabajo)} ${sub.data?.unidad_tiempo}`].filter(Boolean).join(" · ")}</span></span>
                <span className="text-[12px] font-bold">{VALOR[n.valor]?.split(" ·")[0] || <span className="font-normal text-amber-700">sin valor</span>}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** Carrusel de evidencia: una foto o video en grande, flechas y miniaturas; deslizar con el dedo cambia. */
function Carrusel({ items, onVer, titulo }: { items: any[]; onVer: (x: any) => void; titulo: string }) {
  const [i, setI] = useState(0);
  const [x0, setX0] = useState<number | null>(null);
  const k = Math.min(i, Math.max(0, items.length - 1));
  const actual = items[k];
  const ir = (d: number) => setI((k + d + items.length) % items.length);
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
      <div className="relative aspect-[4/3] w-full sm:aspect-[16/10]"
        onTouchStart={(e) => setX0(e.touches[0].clientX)} onTouchEnd={(e) => { if (x0 != null && items.length > 1) { const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 40) ir(d < 0 ? 1 : -1); } setX0(null); }}>
        {!actual ? (
          <div className="grid h-full place-items-center text-[14px] text-slate-400">Sin evidencia todavía</div>
        ) : actual.tipo === "video" ? (
          <video key={actual.url} src={actual.url} controls playsInline preload="metadata" className="h-full w-full object-contain" />
        ) : (
          <button type="button" onClick={() => onVer(actual)} className="h-full w-full" aria-label="Ver a pantalla completa">
            <img src={actual.url} alt="" className="h-full w-full object-contain" />
          </button>
        )}
        {items.length > 1 && (
          <>
            <button type="button" onClick={() => ir(-1)} aria-label="Anterior" className="absolute left-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-slate-900"><ChevronLeft size={22} /></button>
            <button type="button" onClick={() => ir(1)} aria-label="Siguiente" className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 rotate-180 place-items-center rounded-full bg-white/85 text-slate-900"><ChevronLeft size={22} /></button>
          </>
        )}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-3 pb-2 pt-6 text-[13px] font-semibold text-white">
          {titulo}{items.length > 0 && <span className="float-right font-normal">{k + 1} / {items.length}</span>}
        </div>
      </div>
      {items.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto bg-slate-800 p-1.5">
          {items.map((x, j) => (
            <button key={x.id} type="button" onClick={() => setI(j)} className={`relative h-14 w-20 flex-none overflow-hidden rounded ${j === k ? "ring-2 ring-gold" : "opacity-70"}`}>
              {x.tipo === "video" ? <span className="grid h-full w-full place-items-center bg-slate-700 text-white"><Play size={18} /></span> : <img src={x.url} alt="" className="h-full w-full object-cover" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Mini({ items }: { items: any[] }) {
  const x = items.find((y) => y.tipo !== "video") || items[0];
  if (!x) return <span className="grid h-12 w-16 place-items-center rounded bg-slate-100 text-[10px] text-slate-400">sin foto</span>;
  return x.tipo === "video" ? <span className="grid h-12 w-16 place-items-center rounded bg-slate-800 text-white"><Play size={16} /></span> : <img src={x.url} alt="" className="h-12 w-16 rounded object-cover" />;
}

function Dato({ t, v }: { t: string; v: string }) {
  return <div className="rounded-lg bg-slate-50 px-2.5 py-1.5"><div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{t}</div><div className="font-semibold">{v}</div></div>;
}


/** Subir fotos (reducidas en el teléfono) y un video de hasta 60 s / 50 MB. */
function Subir({ nodo, fotosMax, onListo, onError, video = false, despues = false }: { nodo: any; fotosMax: number; onListo: () => void; onError: (e: any) => void; video?: boolean; despues?: boolean }) {
  const [subiendo, setSubiendo] = useState("");
  const mias = (nodo.fotos || []).filter((x: any) => !!x.despues === despues);  // antes y después cuentan por separado
  const fotos = mias.filter((x: any) => x.tipo !== "video").length;
  const tieneVideo = mias.some((x: any) => x.tipo === "video");
  const subirFoto = async (file?: File) => {
    if (!file) return;
    setSubiendo("Subiendo foto…"); onError(null);
    try { const fd = new FormData(); fd.append("fotos", await reducir(file)); if (despues) fd.append("despues", "1"); await api(`/nodos/${nodo.id}/fotos/`, { method: "POST", form: fd }); onListo(); }
    catch (e) { onError(e); } finally { setSubiendo(""); }
  };
  const subirVideo = async (file?: File) => {
    if (!file) return;
    onError(null);
    const dur = await new Promise<number>((res) => { const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => { res(v.duration); URL.revokeObjectURL(v.src); }; v.onerror = () => res(0); v.src = URL.createObjectURL(file); });
    if (dur > 61) { onError(new Error(`El video dura ${Math.round(dur)} s; el máximo es 60 s.`)); return; }
    if (file.size > 50 * 1024 * 1024) { onError(new Error("El video pesa más de 50 MB; grábalo más corto.")); return; }
    setSubiendo("Subiendo video…");
    try { const fd = new FormData(); fd.append("video", file); if (despues) fd.append("despues", "1"); await api(`/nodos/${nodo.id}/video/`, { method: "POST", form: fd }); onListo(); }
    catch (e) { onError(e); } finally { setSubiendo(""); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fotos < fotosMax && (
        <label className="btn min-h-[44px] cursor-pointer"><Camera size={16} /> Foto ({fotos}/{fotosMax})
          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; subirFoto(x); }} /></label>
      )}
      {video && !tieneVideo && (
        <label className="btn min-h-[44px] cursor-pointer"><Video size={16} /> Video (60 s)
          <input type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; subirVideo(x); }} /></label>
      )}
      {subiendo && <span className="text-[13px] text-slate-500">{subiendo}</span>}
    </div>
  );
}



function Editor({ n, tipo, onListo, onCambio, onError }: { n: any; tipo: "problema" | "kaizen"; onListo: () => void; onCambio: () => void; onError: (e: any) => void }) {
  const est = n.estado === "resuelto" ? "resuelto" : !n.estado || n.estado === "abierto" ? "abierto" : "en_proceso";
  const [f, setF] = useState({ texto: n.texto || "", detalle: n.detalle || "", accion: n.accion || "", responsable: n.responsable || "",
    fecha_compromiso: n.fecha_compromiso || "", estado: est, resultado: n.resultado || "", severidad: n.severidad ? (n.severidad >= 4 ? 5 : n.severidad === 3 ? 3 : 1) : "" as any });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const guardar = async () => {
    onError(null);
    try {
      await patch(`/nodos/${n.id}/`, { ...f, fecha_compromiso: f.fecha_compromiso || null, severidad: tipo === "problema" && f.severidad ? Number(f.severidad) : n.severidad });
      onListo();
    } catch (e) { onError(e); }
  };
  const quitar = async (x: any) => { if (confirm(x.tipo === "video" ? "¿Quitar el video?" : "¿Quitar la foto?")) { await del(`/fotos/${x.id}/`); onCambio(); } };
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="block sm:col-span-2"><span className="label">{tipo === "problema" ? "Finding" : "Kaizen (idea)"}</span><input className="input" value={f.texto} onChange={set("texto")} /></label>
      <label className="block sm:col-span-2"><span className="label">{tipo === "problema" ? "Descripción" : "Situación actual"}</span><textarea className="input" rows={2} value={f.detalle} onChange={set("detalle")} /></label>
      <label className="block sm:col-span-2"><span className="label">{tipo === "problema" ? "Acción" : "Contramedida"}</span><input className="input" value={f.accion} onChange={set("accion")} /></label>
      <label className="block"><span className="label">Responsable</span><input className="input" value={f.responsable} onChange={set("responsable")} /></label>
      <label className="block"><span className="label">Fecha compromiso</span><input className="input" type="date" value={f.fecha_compromiso} onChange={set("fecha_compromiso")} /></label>
      <label className="block"><span className="label">Estado</span>
        <select className="input" value={f.estado} onChange={set("estado")}><option value="abierto">Abierto</option><option value="en_proceso">En acción</option>{f.estado === "resuelto" && <option value="resuelto">Cerrado</option>}</select></label>
      {tipo === "problema" && (
        <label className="block"><span className="label">Gravedad</span>
          <select className="input" value={f.severidad} onChange={set("severidad")}><option value="">—</option><option value={5}>▲▲▲ Crítica</option><option value={3}>▲▲ Media</option><option value={1}>▲ Baja</option></select></label>
      )}
      <label className="block sm:col-span-2"><span className="label">Resultado (antes y después)</span><textarea className="input" rows={2} value={f.resultado} onChange={set("resultado")} /></label>
      <div className="sm:col-span-2">
        <span className="label">Evidencia</span>
        <div className="mb-2 flex flex-wrap gap-2">
          {(n.fotos || []).map((x: any) => (
            <div key={x.id} className="relative">
              {x.tipo === "video" ? <div className="grid h-20 w-24 place-items-center rounded bg-slate-800 text-white"><Play size={20} /></div> : <img src={x.url} alt="" className="h-20 w-24 rounded object-cover" />}
              <button type="button" aria-label="Quitar" onClick={() => quitar(x)} className="absolute -right-2 -top-2 grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-white"><X size={14} /></button>
            </div>
          ))}
        </div>
        <Subir nodo={n} fotosMax={3} video onListo={onCambio} onError={onError} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <button type="button" className="btn btn-primary min-h-[44px]" onClick={guardar}>Guardar</button>
        <button type="button" className="btn min-h-[44px]" onClick={onListo}>Cancelar</button>
      </div>
    </div>
  );
}
