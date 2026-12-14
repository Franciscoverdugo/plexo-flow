import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FileText, PenLine, Printer } from "lucide-react";
import { get } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date } from "../lib/format";
import { rev2 } from "../lib/asme";

/**
 * Lista maestra de documentos (ISO 9001 7.5.3): el registro oficial de procedimientos y subprocesos con su código,
 * revisión vigente, estado, fechas y dueño. Se imprime para el auditor.
 */
const TONO: Record<string, string> = { Vigente: "border-emerald-700 text-emerald-800", "En revisión": "border-amber-700 text-amber-800", Borrador: "border-slate-500 text-slate-600" };

export default function ListaMaestra() {
  const { me } = useAuth();
  const nav = useNavigate();
  const [vista, setVista] = useState<"vigentes" | "todos" | "obsoletos">("vigentes");
  const todos = vista === "todos";
  const setTodos = (v: boolean) => setVista(v ? "todos" : "vigentes");
  const q = useQuery({ queryKey: ["lista-maestra", vista === "obsoletos"], queryFn: () => get<any[]>(`/lista-maestra/${vista === "obsoletos" ? "?obsoletos=1" : ""}`) });
  const filas = (q.data || []).filter((x) => vista !== "vigentes" || x.estado === "Vigente");
  const hoy = new Date().toISOString().slice(0, 10);
  // agrupada por departamento (el servidor ya la manda en ese orden)
  const grupos: { dep: any; filas: any[] }[] = [];
  for (const x of filas) {
    const k = x.departamento?.id ?? null;
    if (!grupos.length || (grupos[grupos.length - 1].dep?.id ?? null) !== k) grupos.push({ dep: x.departamento, filas: [] });
    grupos[grupos.length - 1].filas.push(x);
  }
  const Cabeza = ({ dep, n }: { dep: any; n: number }) => (
    <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: dep?.color || "#94a3b8" }} />
      <b>{dep?.nombre || "Sin departamento"}</b><span className="font-normal text-slate-500">· {n} documento(s)</span></span>
  );
  return (
    <div className="mx-auto max-w-6xl space-y-3 p-3 sm:p-5 print:max-w-none print:p-0">
      <style>{`@page { size: 11in 8.5in; margin: 1.4cm; }`}</style>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="brand text-[22px] font-bold text-navy">Documentos oficiales</h1>
          <p className="max-w-[72ch] text-[14px] text-slate-700">Los documentos de {me.organization?.name || "la empresa"} que salen de sus flujos: el procedimiento y la hoja de proceso de cada flujo, y la instrucción de trabajo (IT) de cada paso documentado. Se generan solos con la información del flujo. <b>Toca uno para abrirlo.</b></p>
          <p className="text-[12px] text-slate-500">Es el registro que pide un auditor (ISO 9001 7.5.3) · {date(hoy)}</p>
          <p className="hidden text-[11px] text-slate-600 print:block">LM-001 · Lista maestra de documentos · impresa el {new Date().toLocaleString()} por {me.full_name} · copia no controlada, válida solo el día de impresión</p>
        </div>
        <div className="no-print flex gap-2">
          <div className="flex rounded-full border border-slate-300 bg-white p-0.5 text-[13px] font-semibold">
            <button type="button" onClick={() => setTodos(false)} className={`rounded-full px-3 py-1.5 ${vista === "vigentes" ? "bg-navy text-white" : "text-slate-600"}`}>Vigentes</button>
            <button type="button" onClick={() => setTodos(true)} className={`rounded-full px-3 py-1.5 ${todos ? "bg-navy text-white" : "text-slate-600"}`}>Todos (con borradores)</button>
            <button type="button" onClick={() => setVista("obsoletos")} className={`rounded-full px-3 py-1.5 ${vista === "obsoletos" ? "bg-navy text-white" : "text-slate-600"}`}>Obsoletos</button>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => window.print()}><Printer size={15} /> Imprimir lista</button>
        </div>
      </div>
      {q.isLoading && <p className="text-slate-500">Cargando…</p>}
      {q.data && filas.length === 0 && (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-[14px] text-slate-600">
          Todavía no hay documentos vigentes. Un flujo pasa aquí cuando un Black Belt o un administrador aprueba su versión oficial («Publicar cambios» en el flujo).
          <button type="button" className="ml-1 font-semibold text-navy underline" onClick={() => setTodos(true)}>Ver también los borradores</button>
        </p>
      )}
      {/* Computadora e impresión: tabla */}
      <div className="hidden overflow-x-auto rounded-lg border border-slate-300 bg-white md:block print:block print:border-0">
        <table className="w-full border-collapse text-[12.5px] print:text-[10px]">
          <thead><tr className="bg-slate-100 text-left">
            {["Código", "Documento", "Tipo", "Responsable", "Versión", "Estado", "Vigente desde", "Aprobó", vista === "obsoletos" ? "Reemplazada" : "Revisar antes de", "Abrir"].map((h) => <th key={h} className="border-b border-slate-300 px-2.5 py-2 font-semibold">{h}</th>)}
          </tr></thead>
          {grupos.map((g) => (<tbody key={g.dep?.id ?? "sin"}>
            <tr className="bg-slate-50"><td colSpan={10} className="border-b border-slate-300 px-2.5 py-1.5 text-[12.5px]"><Cabeza dep={g.dep} n={g.filas.length} /></td></tr>
            {g.filas.map((x) => (
              <tr key={`${x.id}-${x.tipo}`} className="cursor-pointer border-b border-slate-200 align-top hover:bg-navy-50" onClick={() => nav(x.url)} title="Abrir el documento">
                <td className="whitespace-nowrap px-2.5 py-2 font-mono font-semibold">{x.codigo}</td>
                <td className="px-2.5 py-2"><b>{x.nombre}</b>{x.padre && <div className="text-[11.5px] text-slate-500">Subproceso de {x.padre.codigo} · {x.padre.paso}</div>}</td>
                <td className="px-2.5 py-2">{x.tipo}</td>
                <td className="px-2.5 py-2">{x.responsable || x.dueno || "—"}{x.responsable && x.dueno ? <div className="text-[11px] text-slate-500">{x.dueno}</div> : null}</td>
                <td className="px-2.5 py-2"><span className="whitespace-nowrap">{x.revision ? rev2(x.revision) : "—"}</span>{x.en_revision ? <div className="whitespace-nowrap text-[11px] text-amber-700">{rev2(x.en_revision)} en revisión</div> : null}{x.ultimo_cambio ? <div className="max-w-[180px] text-[11px] text-slate-500" title={x.ultimo_cambio}>{x.ultimo_cambio.length > 60 ? x.ultimo_cambio.slice(0, 59) + "…" : x.ultimo_cambio}</div> : null}</td>
                <td className="px-2.5 py-2"><span className={`whitespace-nowrap rounded-full border-2 px-2 text-[11.5px] font-bold ${TONO[x.estado]}`}>{x.estado}</span></td>
                <td className="whitespace-nowrap px-2.5 py-2">{x.vigente_desde ? date(x.vigente_desde) : "—"}</td>
                <td className="px-2.5 py-2">{x.aprobado_por || "—"}{x.aprobado_en ? <div className="whitespace-nowrap text-[11px] text-slate-500">{date(x.aprobado_en)}</div> : null}</td>
                {vista === "obsoletos" ? <td className="whitespace-nowrap px-2.5 py-2">{x.reemplazada_en ? date(x.reemplazada_en) : "—"}</td>
                  : <td className={`whitespace-nowrap px-2.5 py-2 ${x.proxima_revision && x.proxima_revision < hoy ? "font-bold text-red-700" : ""}`}>{x.proxima_revision ? date(x.proxima_revision) : "—"}</td>}
                <td className="whitespace-nowrap px-2.5 py-1.5 no-print" onClick={(e) => e.stopPropagation()}>
                  <div className="flex gap-1">
                    <Link className="btn btn-sm" to={x.url} title="Abrir el documento"><FileText size={14} /></Link>
                    <Link className="btn btn-sm" to={`/flujo/${x.id}?vista=lienzo`} title="Ir al flujo"><PenLine size={14} /></Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>))}
        </table>
      </div>
      {/* Celular: tarjetas */}
      <ul className="space-y-2 md:hidden print:hidden">
        {grupos.flatMap((g) => [<li key={`g-${g.dep?.id ?? "sin"}`} className="px-1 pt-2 text-[13px]"><Cabeza dep={g.dep} n={g.filas.length} /></li>, ...g.filas.map((x) => (
          <li key={`${x.id}-${x.tipo}`}>
            <div className="rounded-lg border border-slate-300 bg-white">
            <Link to={x.url} className="block p-3">
              <div className="flex items-start justify-between gap-2"><span className="font-mono text-[12.5px] font-semibold">{x.codigo}</span>
                <span className={`rounded-full border-2 px-2 text-[11.5px] font-bold ${TONO[x.estado]}`}>{x.estado}</span></div>
              <div className="text-[15px] font-semibold">{x.nombre}</div>
              <div className="text-[12.5px] text-slate-600">{x.tipo}{x.padre ? ` de ${x.padre.codigo}` : ""} · {x.revision ? rev2(x.revision) : "sin versión aprobada"}{x.proxima_revision ? ` · revisar antes de ${date(x.proxima_revision)}` : ""}</div>
            </Link>
            <div className="grid grid-cols-2 border-t border-slate-200 text-center text-[13px] font-semibold text-navy">
              <Link to={x.url} className="border-r border-slate-200 py-2.5">Abrir {x.tipo.toLowerCase()}</Link>
              <Link to={`/flujo/${x.id}?vista=lienzo`} className="py-2.5">Ir al flujo</Link>
            </div>
            </div>
          </li>
        ))])}
      </ul>
      <p className="text-[11px] text-slate-500">Toda copia impresa es no controlada. La versión vigente de cada documento es la revisión aprobada en Plexo Flow.</p>
    </div>
  );
}
