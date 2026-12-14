import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, MonitorSmartphone, PenLine, Printer, X } from "lucide-react";
import { get, patch } from "../lib/api";
import { useAuth } from "../lib/auth";
import { rev2 } from "../lib/asme";
import { ordenar } from "../lib/cuadricula";
import { num } from "../lib/format";
import { EncabezadoControlado, ESTADO_REV, Firmas, ImpresionControlada } from "../components/Encabezado";
import { ErrorText } from "../components/ui";

/**
 * Instrucción de trabajo (IT-ÁREA-NNN.PP) de un paso: sale de sus pasos de trabajo (el subproceso), con foto grande,
 * quién lo hace, tiempo, clase de valor y punto clave; más seguridad, calidad, herramientas, materiales y EPP.
 * Usa las mismas revisiones y firmas que el procedimiento del subproceso. Se imprime en carta y tiene modo estación
 * (un paso por pantalla, letra grande) para la tableta en el puesto.
 */
const VALOR: Record<string, { s: string; c: string }> = { va: { s: "VA", c: "#15803d" }, necesario: { s: "NNVA", c: "#b45309" }, desperdicio: { s: "NVA", c: "#b91c1c" } };
const lineas = (t?: string) => (t || "").split("\n").map((x) => x.trim()).filter(Boolean);
export const codigoIT = (codigo: string) => codigo.replace(/^PRO-/i, "IT-").replace(/^(?!IT-)/, "IT-");

export default function InstruccionTrabajo() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const { me, can } = useAuth();
  const qc = useQueryClient();
  const vivo = useQuery({ queryKey: ["flujo", id], queryFn: () => get(`/flujos/${id}/`) });
  const revs = useQuery({ queryKey: ["flujo-revisiones", id], queryFn: () => get<any[]>(`/flujos/${id}/revisiones/`) });
  const [estacion, setEstacion] = useState(false);
  const [editar, setEditar] = useState(false);
  const pedida = sp.get("rev");
  const vigente = (revs.data || []).find((r) => r.estado === "aprobada");
  const elegida = pedida === "borrador" ? null : pedida ? (revs.data || []).find((r) => String(r.numero) === pedida) : vigente;
  const snap = useQuery({ queryKey: ["flujo-revision", elegida?.id], queryFn: () => get(`/flujo-revisiones/${elegida.id}/`), enabled: !!elegida, placeholderData: (p) => p });
  if (!vivo.data || !revs.data || (elegida && !snap.data)) return <div className="p-6 text-[13px] text-slate-500">Preparando la instrucción de trabajo…</div>;
  const f = elegida ? snap.data.contenido.flujo : vivo.data;
  const codigo = codigoIT(f.codigo || vivo.data.codigo_efectivo);
  const controlado = elegida?.estado === "aprobada";
  const marca = !elegida ? "BORRADOR · COPIA NO CONTROLADA" : controlado ? "" : `${ESTADO_REV[elegida.estado].toUpperCase()} · NO VIGENTE`;
  const empresa = { name: me.organization?.name || "", logo: (me.organization as any)?.logo };
  const pasos = ordenar<any>(f.nodos, f.conexiones).filter((n) => n.tipo !== "inicio" && n.tipo !== "fin");
  // de dónde sale esta IT: en una revisión, tal como quedó congelado al publicarla (no el flujo vivo)
  const rutaDoc = ((elegida ? f.ruta : null) || vivo.data.ruta || []) as any[];
  const padre = rutaDoc[rutaDoc.length - 1];
  const navPadre = (vivo.data.ruta || [])[(vivo.data.ruta || []).length - 1];
  const refPadre = padre ? `${padre.codigo}${padre.revision ? ` Rev. ${String(padre.revision).padStart(2, "0")}` : ""}${padre.numero ? ` · Paso ${String(padre.numero).padStart(2, "0")}` : ""}` : "";
  const u = f.unidad_tiempo;
  const total = pasos.reduce((a, n) => a + (n.tiempo_trabajo || 0), 0);
  const puestos = [...new Set(pasos.map((n) => n.responsable).filter(Boolean))];
  const foto = (n: any) => (n.fotos || []).find((x: any) => x.tipo !== "video");
  // a dónde va cada salida de una decisión (el operador lo necesita; el VA/NNVA no, ese es del analista)
  const pos = new Map(pasos.map((x, k) => [x.id, k + 1]));
  const salidasDe = (n: any) => n.tipo !== "decision" ? [] : (f.conexiones as any[]).filter((c) => c.origen === n.id)
    .map((c) => ({ etiqueta: c.etiqueta, paso: pos.get(c.destino) ?? "fin", regreso: (pos.get(c.destino) ?? 999) <= (pos.get(n.id) ?? 0) }));

  const revTxt = elegida ? `${rev2(elegida.numero)} · ${ESTADO_REV[elegida.estado]}` : "Borrador";
  if (estacion) return <ModoEstacion pasos={pasos} codigo={codigo} titulo={f.nombre} f={f} u={u} revTxt={revTxt} aviso={marca} onSalir={() => setEstacion(false)} />;

  return (
    <div className="min-h-full bg-slate-100 print:bg-white">
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <Link to={navPadre ? `/flujo/${navPadre.id}/paso/${navPadre.paso_id}` : `/flujo/${id}`} className="btn btn-sm"><ArrowLeft size={14} /><span className="hidden sm:inline"> Volver</span></Link>
        <Link to={`/flujo/${id}/recorrido`} className="btn btn-sm"><PenLine size={14} /> Pasos de trabajo</Link>
        {can("editor") && <button className="btn btn-sm" onClick={() => setEditar(true)}>Seguridad, calidad y herramientas</button>}
        <select className="input w-auto py-1 text-[13px]" value={elegida ? String(elegida.numero) : "borrador"} onChange={(e) => setSp(e.target.value === "borrador" ? { rev: "borrador" } : { rev: e.target.value })} aria-label="Revisión">
          <option value="borrador">Borrador actual</option>
          {revs.data.map((r: any) => <option key={r.id} value={r.numero}>{rev2(r.numero)} · {ESTADO_REV[r.estado]}</option>)}
        </select>
        <button className="btn btn-sm ml-auto" onClick={() => setEstacion(true)} title="Un paso por pantalla, letra grande, para la tableta en el puesto"><MonitorSmartphone size={14} /><span className="hidden sm:inline"> Modo estación</span></button>
        <button className="btn btn-primary btn-sm" onClick={() => window.print()}><Printer size={14} /><span className="hidden sm:inline"> Imprimir / PDF</span></button>
      </div>
      {vigente && elegida && pedida !== "borrador" && new Date(vivo.data.updated_at) > new Date(vigente.aprobado_en || vigente.vigente_desde || 0) && (
        <div className="no-print mx-auto mt-3 flex max-w-[21.6cm] flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          Hay cambios sin aprobar después de esta versión.
          <button className="font-semibold underline" onClick={() => setSp({ rev: "borrador" })}>Ver el borrador</button>
        </div>
      )}

      <article className="relative mx-auto max-w-[21.6cm] bg-white p-3 text-[12px] leading-snug text-slate-800 sm:my-5 sm:p-6 sm:shadow print:m-0 print:max-w-none print:p-0 print:shadow-none">
        <ImpresionControlada empresa={empresa.name} pie={`${codigo} · ${rev2(elegida?.numero)} · ${f.nombre}`} controlado={controlado} marca={marca} />
        <EncabezadoControlado empresa={empresa} tipoDoc="Instrucción de trabajo" titulo={f.nombre} codigo={codigo} rev={elegida} revisionMeses={f.revision_meses} dueno={f.dueno} />
        <Firmas rev={elegida} />

        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Caja t="Proceso"><b>{padre ? `${padre.codigo} · ${padre.nombre}` : f.nombre}</b>{padre && <div className="text-slate-600">Paso{padre.numero ? ` ${String(padre.numero).padStart(2, "0")}` : ""}: {padre.paso}</div>}</Caja>
          <Caja t="Lo hace">{puestos.length ? puestos.join(", ") : "—"}</Caja>
          <Caja t="Tiempo total">{num(total)} {u} · {pasos.length} pasos</Caja>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2 print:grid-cols-2">
          <Lista t="⚠ Seguridad" items={lineas(f.it_seguridad)} tono="border-red-700" vacio="Sin puntos de seguridad." />
          <Lista t="◆ Puntos clave de calidad" items={lineas(f.it_calidad)} tono="border-navy" vacio="Sin puntos de calidad." />
          <Lista t="Herramientas y equipo" items={lineas(f.it_herramientas)} vacio="—" />
          <Lista t="Materiales" items={lineas(f.it_materiales)} vacio="—" />
          <Lista t="Equipo de protección (EPP)" items={lineas(f.it_epp)} vacio="—" />
        </div>

        <h2 className="mb-2 mt-4 border-b-2 border-navy pb-0.5 text-[13px] font-bold text-navy">Pasos</h2>
        {pasos.length === 0 && <p className="text-slate-500">Todavía no hay pasos de trabajo. Documéntalos en el recorrido.</p>}
        <ol className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
          {pasos.map((n, i) => (
            <li key={n.id} className="break-inside-avoid overflow-hidden rounded border border-slate-400">
              {foto(n) ? <img src={foto(n).url} alt="" className="aspect-[4/3] w-full object-cover" /> : <div className="grid aspect-[4/3] place-items-center bg-slate-50 text-[11px] text-slate-400">Sin foto</div>}
              <div className="space-y-1 p-2.5">
                <div className="flex items-start gap-2">
                  <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-navy text-[15px] font-bold text-white">{i + 1}</span>
                  <b className="text-[14px] leading-snug">{n.texto}</b>
                </div>
                {n.detalle && <p className="text-[12px] text-slate-700"><b>Punto clave:</b> {n.detalle}</p>}
                <div className="flex flex-wrap gap-x-3 text-[11.5px] text-slate-600">
                  {n.responsable && <span><b>Quién:</b> {n.responsable}</span>}
                  {n.tiempo_trabajo != null && <span><b>Tiempo estándar:</b> {num(n.tiempo_trabajo)} {u}</span>}
                </div>
                {salidasDe(n).length > 0 && <div className="text-[12px] text-slate-700">{salidasDe(n).map((s, k) => <div key={k}><b>{s.etiqueta || "→"}</b> → paso {s.paso}{s.regreso ? " (regresa)" : ""}</div>)}</div>}
                <div className="hidden">
                </div>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-[10px] text-slate-500">Esta instrucción sale de los pasos de trabajo documentados en Plexo Flow. Referencia: {padre ? `${refPadre} «${padre.paso}» (procedimiento) · ${padre.codigo.replace(/^PRO-/, "HP-")} (hoja de proceso)` : `${codigo.replace(/^IT-/, "PRO-")} (procedimiento)`}.</p>
      </article>
      {editar && <EditarIT f={vivo.data} onCerrar={() => setEditar(false)} onListo={() => { setEditar(false); qc.invalidateQueries({ queryKey: ["flujo", id] }); }} />}
    </div>
  );
}

function Caja({ t, children }: { t: string; children: React.ReactNode }) {
  return <div className="rounded border border-slate-400 px-2 py-1.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">{t}</div>{children}</div>;
}

function Lista({ t, items, tono = "border-slate-400", vacio }: { t: string; items: string[]; tono?: string; vacio: string }) {
  return (
    <div className={`rounded border-l-4 ${tono} border border-slate-300 px-2.5 py-1.5`}>
      <div className="text-[11px] font-bold">{t}</div>
      {items.length ? <ul className="list-disc pl-4">{items.map((x, i) => <li key={i}>{x}</li>)}</ul> : <div className="text-slate-400">{vacio}</div>}
    </div>
  );
}

function EditarIT({ f, onCerrar, onListo }: { f: any; onCerrar: () => void; onListo: () => void }) {
  const [v, setV] = useState({ it_seguridad: f.it_seguridad || "", it_calidad: f.it_calidad || "", it_herramientas: f.it_herramientas || "", it_materiales: f.it_materiales || "", it_epp: f.it_epp || "" });
  const [err, setErr] = useState<any>(null);
  const campo = (k: keyof typeof v, t: string, ej: string) => (
    <label className="block"><span className="label">{t} <span className="font-normal text-slate-400">(uno por línea)</span></span>
      <textarea className="input" rows={3} placeholder={ej} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  );
  return (
    <div className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-2 sm:items-center" onClick={onCerrar}>
      <div className="max-h-[92dvh] w-full max-w-[560px] space-y-3 overflow-y-auto rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><b className="text-[16px]">Datos de la instrucción</b><button onClick={onCerrar} aria-label="Cerrar" className="grid h-10 w-10 place-items-center rounded-full hover:bg-slate-100"><X size={18} /></button></div>
        {campo("it_seguridad", "Seguridad", "Usar guantes anticorte\nNo meter la mano con la máquina en marcha")}
        {campo("it_calidad", "Puntos clave de calidad", "Alinear la tela con la marca\nRevisar que el corte no se desvíe")}
        {campo("it_herramientas", "Herramientas y equipo", "Cortadora de banda 2\nRegla metálica")}
        {campo("it_materiales", "Materiales", "Tela según orden\nEtiquetas de lote")}
        {campo("it_epp", "Equipo de protección (EPP)", "Guantes anticorte\nLentes de seguridad")}
        <ErrorText error={err} />
        <button className="btn btn-primary min-h-[44px] w-full justify-center" onClick={async () => { try { await patch(`/flujos/${f.id}/`, v); onListo(); } catch (e) { setErr(e); } }}>Guardar</button>
      </div>
    </div>
  );
}

/** Modo estación: un paso por pantalla, foto grande y letra grande; se avanza tocando o deslizando. */
function ModoEstacion({ pasos, codigo, titulo, f, u, revTxt, aviso, onSalir }: { pasos: any[]; codigo: string; titulo: string; f: any; u: string; revTxt: string; aviso: string; onSalir: () => void }) {
  const [i, setI] = useState(-1);  // -1 = portada con seguridad y EPP
  const [x0, setX0] = useState<number | null>(null);
  // la tableta del puesto no se apaga mientras la instrucción está abierta
  useEffect(() => {
    let lock: any = null;
    const pedir = async () => { try { lock = await (navigator as any).wakeLock?.request("screen"); } catch { /* sin permiso: sigue igual */ } };
    pedir();
    const vis = () => document.visibilityState === "visible" && pedir();
    document.addEventListener("visibilitychange", vis);
    return () => { document.removeEventListener("visibilitychange", vis); lock?.release?.().catch(() => {}); };
  }, []);
  const ir = (d: number) => setI((k) => Math.max(-1, Math.min(pasos.length - 1, k + d)));
  const n = i >= 0 ? pasos[i] : null;
  const foto = n && (n.fotos || []).find((x: any) => x.tipo !== "video");
  const video = n && (n.fotos || []).find((x: any) => x.tipo === "video");
  return (
    <div className="flex min-h-[100dvh] flex-col bg-slate-900 text-white" onTouchStart={(e) => setX0((e.target as HTMLElement).closest("video") ? null : e.touches[0].clientX)}
      onTouchEnd={(e) => { if (x0 != null) { const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 50) ir(d < 0 ? 1 : -1); } setX0(null); }}>
      <div className="flex items-center gap-3 bg-navy px-4 py-3">
        <button onClick={onSalir} aria-label="Salir" className="grid h-11 w-11 place-items-center rounded-full bg-white/10"><X size={22} /></button>
        <div className="min-w-0 flex-1"><div className="font-mono text-[13px] text-navy-100">{codigo} · {revTxt}</div><b className="block truncate text-[18px]">{titulo}</b></div>
        <span className="text-[16px] font-bold">{i >= 0 ? `${i + 1} / ${pasos.length}` : "Antes de empezar"}</span>
      </div>
      {aviso && <div className="bg-red-600 px-4 py-2 text-center text-[16px] font-bold">⚠ {aviso}: no es la instrucción aprobada</div>}
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-4">
        {!n ? (
          <div className="w-full max-w-3xl space-y-4 text-[22px]">
            {lineas(f.it_seguridad).length > 0 && <div className="rounded-xl border-4 border-red-500 p-4"><b className="text-red-300">⚠ Seguridad</b><ul className="mt-1 list-disc pl-6">{lineas(f.it_seguridad).map((x, k) => <li key={k}>{x}</li>)}</ul></div>}
            {lineas(f.it_calidad).length > 0 && <div className="rounded-xl border-2 border-sky-400 p-4"><b className="text-sky-300">◆ Puntos clave de calidad</b><ul className="mt-1 list-disc pl-6">{lineas(f.it_calidad).map((x, k) => <li key={k}>{x}</li>)}</ul></div>}
            {lineas(f.it_epp).length > 0 && <div className="rounded-xl border-2 border-white/30 p-4"><b>Equipo de protección</b><ul className="mt-1 list-disc pl-6">{lineas(f.it_epp).map((x, k) => <li key={k}>{x}</li>)}</ul></div>}
            <p className="text-center text-[18px] text-white/70">{pasos.length} pasos · toca «Siguiente» para empezar</p>
          </div>
        ) : (
          <>
            {video && !foto ? <video src={video.url} controls playsInline className="max-h-[55dvh] w-full max-w-4xl rounded-xl bg-black object-contain" />
              : foto ? <img src={foto.url} alt="" className="max-h-[55dvh] w-full max-w-4xl rounded-xl object-contain" /> : null}
            <div className="w-full max-w-4xl">
              <div className="flex items-start gap-3"><span className="grid h-14 w-14 flex-none place-items-center rounded-full bg-gold text-[28px] font-bold text-slate-900">{i + 1}</span>
                <b className="text-[30px] leading-tight">{n.texto}</b></div>
              {n.detalle && <p className="mt-2 text-[22px] text-white/90"><b>Punto clave:</b> {n.detalle}</p>}
              <p className="mt-2 text-[18px] text-white/70">{[n.responsable, n.tiempo_trabajo != null && `${num(n.tiempo_trabajo)} ${u}`].filter(Boolean).join(" · ")}</p>
            </div>
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 p-4" style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom))" }}>
        <button onClick={() => ir(-1)} disabled={i < 0} className="flex min-h-[72px] items-center justify-center gap-2 rounded-2xl bg-white/10 text-[22px] font-bold disabled:opacity-30"><ChevronLeft size={28} /> Anterior</button>
        <button onClick={() => (i >= pasos.length - 1 ? onSalir() : ir(1))} className="flex min-h-[72px] items-center justify-center gap-2 rounded-2xl bg-gold text-[22px] font-bold text-slate-900">{i >= pasos.length - 1 ? "Terminar" : "Siguiente"} <ChevronRight size={28} /></button>
      </div>
    </div>
  );
}
