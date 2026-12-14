import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronLeft, CornerDownRight, Plus, Shapes, Trash2, Undo2 } from "lucide-react";
import { del, get, patch, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ordenar } from "../lib/cuadricula";
import { Asme, simbolo } from "../lib/asme";
import { useI18n } from "../lib/i18n";
import { ErrorText, Loading } from "../components/ui";
import Presencia from "../components/Presencia";

/**
 * Vista Tabla: el mismo flujo del lienzo, construido y editado fila por fila (como la hoja de proceso, pero editable).
 * Cada fila es un paso; una decisión muestra sus salidas debajo («Sí → 06», «No → 03») y el retrabajo se marca con ↩.
 * Todo lo que se cambia aquí se ve en el lienzo, acomodado en su carril.
 */
const TIPOS: [string, string, string][] = [
  ["paso", "Operación", "Operation"], ["inspeccion", "Inspección", "Inspection"], ["decision", "Decisión", "Decision"],
  ["transporte", "Transporte", "Transport"], ["espera", "Espera", "Wait"], ["almacen", "Almacén", "Storage"], ["sistema", "Sistema", "System"],
];
const VALORES: [string, string][] = [["va", "VA"], ["necesario", "NNVA"], ["desperdicio", "NVA"]];

export default function TablaFlujo() {
  const { id } = useParams();
  const { can } = useAuth();
  const { t, idioma } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["flujo", id], queryFn: () => get<any>(`/flujos/${id}/`), refetchInterval: 8000 });
  const puestos = useQuery({ queryKey: ["puestos"], queryFn: () => get<string[]>("/puestos/") });
  const [err, setErr] = useState<any>(null);
  const [ocupado, setOcupado] = useState(false);
  const f = q.data;
  if (!f) return <Loading />;
  const editable = can("editor") && f.puede_editar !== false;
  const pasos = ordenar<any>(f.nodos, f.conexiones);
  const num = new Map(pasos.map((n, i) => [n.id, i + 1]));
  const carriles: any[] = f.carriles || [];
  const salidas = (nid: string) => (f.conexiones as any[]).filter((c) => c.origen === nid);
  const refrescar = () => qc.invalidateQueries({ queryKey: ["flujo", id] });
  const hacer = async (fn: () => Promise<any>) => {
    setErr(null); setOcupado(true);
    try { await fn(); await refrescar(); } catch (e) { setErr(e); } finally { setOcupado(false); }
  };
  const guardar = (n: any, campo: string, valor: any) => {
    if ((n[campo] ?? "") === (valor ?? "")) return;
    hacer(async () => {
      await patch(`/nodos/${n.id}/`, { [campo]: valor });
      if (campo === "carril") await post(`/flujos/${id}/encarrilar/`);
    });
  };
  const nombreTipo = (k: string) => { const x = TIPOS.find((y) => y[0] === k); return x ? (idioma === "en" ? x[2] : x[1]) : k; };

  /** Paso nuevo: se crea al final (antes del Fin) y, si se pidió en medio, se mueve después de esa fila. */
  const agregar = (despuesDe?: any) => hacer(async () => {
    const carril = despuesDe?.carril || carriles[carriles.length - 1]?.id || (await post<any>("/carriles/", { flujo: Number(id), nombre: t("Área", "Area") })).id;
    if (!f.nodos.some((n: any) => n.tipo === "inicio")) await post(`/flujos/${id}/recorrido/`, { carril, texto: t("Inicio", "Start"), tipo: "inicio", primero: true });
    const n = await post<any>(`/flujos/${id}/recorrido/`, { carril, texto: t("Nuevo paso", "New step"), tipo: "paso" });
    const ultimoReal = [...pasos].reverse().find((x) => x.tipo !== "fin");
    if (despuesDe && ultimoReal && despuesDe.id !== ultimoReal.id) await post(`/nodos/${n.id}/reordenar/`, { despues_de: despuesDe.id });
    setTimeout(() => (document.getElementById(`txt-${n.id}`) as HTMLInputElement | null)?.select(), 400);
  });
  /** Subir o bajar una fila: se reacomoda después del paso que corresponda y las flechas se unen solas. */
  const mover = (n: any, d: -1 | 1) => {
    const i = pasos.findIndex((x) => x.id === n.id);
    const destino = d < 0 ? pasos[i - 2] : pasos[i + 1];
    if (!destino || destino.tipo === "fin") return;
    hacer(() => post(`/nodos/${n.id}/reordenar/`, { despues_de: destino.id }));
  };
  /** Borrar una fila sin romper el flujo: lo que entraba se une con lo que salía. */
  const borrar = (n: any) => {
    if (!confirm(t(`¿Borrar «${n.texto}»? Las flechas se unen con el siguiente paso.`, `Delete "${n.texto}"? Arrows are joined to the next step.`))) return;
    hacer(async () => {
      const entran = (f.conexiones as any[]).filter((c) => c.destino === n.id && c.origen !== n.id);
      const salen = salidas(n.id).filter((c) => c.destino !== n.id);
      for (const a of entran) for (const s of salen.slice(0, 1))
        if (!(f.conexiones as any[]).some((c) => c.origen === a.origen && c.destino === s.destino))
          await post("/conexiones/", { flujo: Number(id), origen: a.origen, destino: s.destino, etiqueta: a.etiqueta || "" }).catch(() => null);
      await del(`/nodos/${n.id}/`);
    });
  };
  const opcionesDestino = (origen: string) => pasos.filter((x) => x.id !== origen && x.tipo !== "inicio");

  return (
    <div className="flex min-h-[100dvh] flex-col bg-slate-50">
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <Link to={`/flujo/${id}?vista=lienzo`} className="grid h-10 w-10 place-items-center rounded hover:bg-slate-100" aria-label={t("Volver", "Back")}><ChevronLeft size={22} /></Link>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">{f.codigo_efectivo} · {t("Vista tabla", "Table view")}</div>
          <b className="block truncate text-[15px] text-navy">{f.nombre}</b>
        </div>
        <Presencia flujoId={id!} modo={editable ? "editando" : "viendo"} />
        <div className="flex rounded-full border border-slate-300 bg-white p-0.5 text-[12.5px] font-semibold">
          <Link to={`/flujo/${id}?vista=lienzo`} className="flex min-h-[36px] items-center gap-1 rounded-full px-3 text-slate-600"><Shapes size={14} /> {t("Lienzo", "Canvas")}</Link>
          <span className="flex min-h-[36px] items-center rounded-full bg-navy px-3 text-white">{t("Tabla", "Table")}</span>
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl space-y-3 p-3 sm:p-5">
        <p className="text-[13px] text-slate-600">{t("Escribe el flujo como una lista: cada fila es un paso. En una decisión, elige a qué paso va cada salida (Sí / No). Lo que cambies aquí se ve en el lienzo.", "Write the flow as a list: each row is a step. For a decision, choose where each exit goes (Yes / No). Changes appear on the canvas.")}</p>
        <ErrorText error={err} />
        <datalist id="puestos-tabla">{(puestos.data || []).map((p) => <option key={p} value={p} />)}</datalist>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="hidden grid-cols-[44px_150px_minmax(0,1fr)_150px_150px_90px_96px_112px] gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11.5px] font-semibold uppercase tracking-wide text-slate-500 lg:grid">
            <span>#</span><span>{t("Símbolo", "Symbol")}</span><span>{t("Qué se hace", "What is done")}</span><span>{t("Área", "Area")}</span><span>{t("Quién lo hace", "Who does it")}</span>
            <span>{t("Tiempo", "Time")} ({f.unidad_tiempo})</span><span>{t("Valor", "Value")}</span><span />
          </div>
          {pasos.map((n, i) => {
            const extremo = n.tipo === "inicio" || n.tipo === "fin";
            const sal = salidas(n.id);
            const siguiente = pasos[i + 1];
            // salidas que se muestran: todas las de una decisión; en los demás, solo las que no van al paso siguiente (regresos, saltos)
            const visibles = n.tipo === "decision" ? sal : sal.filter((c) => c.destino !== siguiente?.id);
            return (
              <div key={n.id} className="border-b border-slate-100 last:border-0">
                <div className={`grid grid-cols-[36px_minmax(0,1fr)] items-start gap-2 lg:items-center px-3 py-2 lg:grid-cols-[44px_150px_minmax(0,1fr)_150px_150px_90px_96px_112px] ${extremo ? "bg-slate-50/60" : ""}`}>
                  <span className="grid h-7 w-9 place-items-center border border-navy font-mono text-[12px] font-bold text-navy">{String(i + 1).padStart(2, "0")}</span>
                  {extremo ? (
                    <span className="flex items-center gap-2 text-[14px] font-semibold text-slate-700 lg:col-span-7">{n.tipo === "inicio" ? "▶" : "■"} {n.texto}</span>
                  ) : (
                    <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4 lg:contents">
                      <label className="col-span-2 sm:col-span-1 lg:col-span-1"><span className="sr-only">{t("Símbolo", "Symbol")}</span>
                        <div className="flex items-center gap-1.5"><span className="shrink-0">{n.tipo === "decision" ? "◇" : <Asme s={simbolo(n.tipo)} size={15} color="#111" />}</span>
                          <select className="input min-h-[40px]" disabled={!editable || ocupado} value={n.tipo === "subproceso" ? "paso" : n.tipo} onChange={(e) => guardar(n, "tipo", e.target.value)}>
                            {TIPOS.map(([k]) => <option key={k} value={k}>{nombreTipo(k)}</option>)}
                          </select></div></label>
                      <label className="col-span-2 sm:col-span-3 lg:col-span-1"><span className="sr-only">{t("Qué se hace", "What is done")}</span>
                        <input id={`txt-${n.id}`} className="input min-h-[40px] font-medium" disabled={!editable} defaultValue={n.texto} key={`t-${n.texto}`}
                          onBlur={(e) => e.target.value.trim() && guardar(n, "texto", e.target.value.trim())}
                          onKeyDown={(e) => { if (e.key === "Enter") { (e.target as HTMLInputElement).blur(); if (editable && !e.shiftKey) agregar(n); } }} /></label>
                      <label><span className="text-[11px] text-slate-500 lg:sr-only">{t("Área", "Area")}</span>
                        <select className="input min-h-[40px]" disabled={!editable || ocupado} value={n.carril ?? ""} onChange={(e) => guardar(n, "carril", Number(e.target.value))}>
                          {carriles.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                        </select></label>
                      <label><span className="text-[11px] text-slate-500 lg:sr-only">{t("Quién lo hace", "Who does it")}</span>
                        <input className="input min-h-[40px]" list="puestos-tabla" disabled={!editable} defaultValue={n.responsable || ""} key={`r-${n.responsable}`}
                          placeholder={t("Puesto", "Job title")} onBlur={(e) => guardar(n, "responsable", e.target.value.trim())} /></label>
                      <label><span className="text-[11px] text-slate-500 lg:sr-only">{t("Tiempo", "Time")} ({f.unidad_tiempo})</span>
                        <input className="input min-h-[40px] text-right tabular-nums" inputMode="decimal" disabled={!editable} defaultValue={n.tiempo_trabajo ?? ""} key={`m-${n.tiempo_trabajo}`}
                          onBlur={(e) => { const v = e.target.value.replace(",", ".").trim(); guardar(n, "tiempo_trabajo", v === "" ? null : Number(v)); }} /></label>
                      <label><span className="text-[11px] text-slate-500 lg:sr-only">{t("Valor", "Value")}</span>
                        <select className={`input min-h-[40px] font-bold ${n.valor === "va" ? "text-emerald-700" : n.valor === "desperdicio" ? "text-red-700" : n.valor ? "text-amber-700" : "text-slate-400"}`}
                          disabled={!editable || ocupado} value={n.valor || ""} onChange={(e) => guardar(n, "valor", e.target.value)}>
                          <option value="">—</option>{VALORES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select></label>
                    </div>
                  )}
                  {editable && !extremo && (
                    <div className="col-span-2 flex justify-end gap-1 lg:col-span-1">
                      <button type="button" className="btn btn-sm" disabled={ocupado || i <= 1} onClick={() => mover(n, -1)} aria-label={t("Subir", "Move up")}><ArrowUp size={15} /></button>
                      <button type="button" className="btn btn-sm" disabled={ocupado || !pasos[i + 1] || pasos[i + 1].tipo === "fin"} onClick={() => mover(n, 1)} aria-label={t("Bajar", "Move down")}><ArrowDown size={15} /></button>
                      <button type="button" className="btn btn-sm btn-danger" disabled={ocupado} onClick={() => borrar(n)} aria-label={t("Borrar", "Delete")}><Trash2 size={15} /></button>
                    </div>
                  )}
                </div>

                {/* salidas: decisiones (Sí / No) y regresos (retrabajo) */}
                {!extremo && (visibles.length > 0 || n.tipo === "decision") && (
                  <div className="space-y-1.5 pb-2.5 pl-12 pr-3 lg:pl-[60px]">
                    {visibles.map((c) => {
                      const destino = num.get(c.destino) || 0;
                      const regreso = destino && destino <= i + 1;
                      return (
                        <div key={c.id} className={`flex flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 text-[13px] ${regreso ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
                          {regreso ? <Undo2 size={15} className="text-amber-700" /> : <CornerDownRight size={15} className="text-slate-500" />}
                          <input className="input min-h-[36px] w-28" disabled={!editable} defaultValue={c.etiqueta || ""} key={`e-${c.etiqueta}`} placeholder={n.tipo === "decision" ? t("Sí / No", "Yes / No") : t("Etiqueta", "Label")}
                            onBlur={(e) => e.target.value !== (c.etiqueta || "") && hacer(() => patch(`/conexiones/${c.id}/`, { etiqueta: e.target.value.trim() }))} aria-label={t("Etiqueta de la salida", "Exit label")} />
                          <span className="text-slate-500">→</span>
                          <select className="input min-h-[36px] w-auto max-w-[260px]" disabled={!editable || ocupado} value={c.destino}
                            onChange={(e) => hacer(() => patch(`/conexiones/${c.id}/`, { destino: e.target.value }))} aria-label={t("Va al paso", "Goes to step")}>
                            {opcionesDestino(n.id).map((x) => <option key={x.id} value={x.id}>{String(num.get(x.id)).padStart(2, "0")} · {x.texto}</option>)}
                          </select>
                          {regreso && <span className="font-semibold text-amber-800">↩ {t(`regresa al paso ${String(destino).padStart(2, "0")} (retrabajo)`, `back to step ${String(destino).padStart(2, "0")} (rework)`)}</span>}
                          {editable && <button type="button" className="ml-auto text-slate-400 hover:text-red-700" disabled={ocupado} onClick={() => hacer(() => del(`/conexiones/${c.id}/`))} aria-label={t("Quitar salida", "Remove exit")}><Trash2 size={14} /></button>}
                        </div>
                      );
                    })}
                    {editable && n.tipo === "decision" && (
                      <button type="button" className="btn btn-sm" disabled={ocupado} onClick={() => {
                        const dest = opcionesDestino(n.id).find((x) => !sal.some((c) => c.destino === x.id));
                        if (dest) hacer(() => post("/conexiones/", { flujo: Number(id), origen: n.id, destino: dest.id, etiqueta: sal.length ? t("No", "No") : t("Sí", "Yes") }));
                      }}><Plus size={14} /> {t("Salida", "Exit")}</button>
                    )}
                  </div>
                )}
                {editable && !extremo && (
                  <button type="button" disabled={ocupado} onClick={() => agregar(n)} className="hidden w-full px-3 pb-1 text-left text-[12px] text-slate-400 hover:text-navy lg:block">+ {t("paso después de este", "step after this one")}</button>
                )}
              </div>
            );
          })}
          {!pasos.length && <p className="p-6 text-center text-[14px] text-slate-500">{t("Todavía no hay pasos.", "No steps yet.")}</p>}
        </div>
        {editable && (
          <button type="button" disabled={ocupado} onClick={() => agregar()} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-navy text-[16px] font-bold text-white disabled:opacity-50">
            <Plus size={20} /> {t("Agregar paso al final", "Add step at the end")}</button>
        )}
        <p className="text-[12px] text-slate-500">{t("Enter en «qué se hace» agrega el siguiente paso. Las flechas ↑↓ cambian el orden y unen las flechas solas.", "Enter in \"what is done\" adds the next step. ↑↓ reorder and rejoin arrows automatically.")}</p>
      </div>
    </div>
  );
}
