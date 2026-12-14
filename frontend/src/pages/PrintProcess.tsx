import { useEffect } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { get } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date, dateTime, REV_STATES, UNITS } from "../lib/format";
import { staticDiagramHTML, steps, metrics, fmt } from "../editor/engine";

/** Controlled-document print view: open the browser print dialog and "Save as PDF". */
export default function PrintProcess() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const { me } = useAuth();
  const proc = useQuery({ queryKey: ["process", id], queryFn: () => get(`/processes/${id}/`) });
  const revId = sp.get("rev") || proc.data?.revisions?.find((r: any) => r.state === "approved")?.id || proc.data?.revisions?.[0]?.id;
  const rev = useQuery({ queryKey: ["revision", revId ? +revId : null], queryFn: () => get(`/revisions/${revId}/`), enabled: !!revId });
  const ready = proc.data && rev.data;
  useEffect(() => { if (ready) setTimeout(() => window.print(), 600); }, [ready]);
  if (!ready) return <div className="p-6">Preparando documento…</div>;
  const p = proc.data, r = rev.data, c = r.content || {};
  const unit = c.unit || "days";
  const unitLabel = UNITS[unit] || unit;
  const section = (title: string, map: any) => {
    if (!map) return null;
    const st = steps(map), m = metrics(map);
    return (
      <section className="mb-5 break-inside-avoid-page">
        <h2 className="mb-1 border-b-2 border-navy pb-0.5 text-[14px] font-bold text-navy">{title}</h2>
        <div className="fe ro overflow-hidden" dangerouslySetInnerHTML={{ __html: staticDiagramHTML(map, { unit }) }} />
        <table className="mt-2 w-full border-collapse text-[10px]">
          <tbody>
            <tr><th className="border bg-navy px-1 text-white">Paso #</th>{st.map((s: any) => <td key={s.n.id} className="border text-center font-bold">{s.num}</td>)}<td className="border bg-slate-100 text-center font-bold">Total</td></tr>
            <tr><th className="border bg-navy px-1 text-white">Tiempo ({unitLabel})</th>{st.map((s: any) => <td key={s.n.id} className="border text-center">{s.n.time ?? ""}</td>)}<td className="border bg-slate-100 text-center font-bold">{fmt(m.total)}</td></tr>
            <tr><th className="border bg-navy px-1 text-white">VA/NVA/NNVA</th>{st.map((s: any) => <td key={s.n.id} className="border text-center">{s.n.vt}</td>)}<td className="border bg-slate-100 text-center font-bold">{fmt(m.pva)}% VA</td></tr>
          </tbody>
        </table>
      </section>
    );
  };
  const approved = r.state === "approved";
  return (
    <div className="mx-auto max-w-[1400px] bg-white p-6 text-[12px] print:p-0">
      <style>{`@page { size: landscape; margin: 12mm 10mm;
        @top-left { content: "${(me.organization?.name || "").replace(/"/g, "'")}"; font: 8pt Inter, sans-serif; color: #64748b; }
        @top-right { content: "${p.code} · Rev. ${r.number} · ${String(p.name).replace(/"/g, "'")}"; font: 8pt Inter, sans-serif; color: #64748b; }
        @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt Inter, sans-serif; color: #64748b; } }
        .fe .cv{overflow:visible!important}`}</style>
      <table className="mb-4 w-full border-collapse text-[11px]">
        <tbody>
          <tr>
            <td rowSpan={2} className="w-1/3 border border-slate-400 p-2"><div className="text-[16px] font-bold text-navy">{p.name}</div><div>{p.code} · Mapa del proceso (SIPOC y carriles)</div></td>
            <td className="border border-slate-400 p-1.5"><b>Revisión:</b> {r.number} ({REV_STATES[r.state] || r.state})</td>
            <td className="border border-slate-400 p-1.5"><b>Vigente desde:</b> {date(r.effective_date)}</td>
            <td className="border border-slate-400 p-1.5"><b>Responsable:</b> {p.owner?.full_name}</td>
          </tr>
          <tr>
            <td className="border border-slate-400 p-1.5"><b>Elaboró:</b> {r.created_by?.full_name || "—"}<br /><b>Envió a revisión:</b> {r.submitted_by?.full_name || "—"} {r.submitted_at && `(${dateTime(r.submitted_at)})`}<br /><b>Aprobó:</b> {r.approved_by?.full_name || "—"} {r.approved_at && `(${dateTime(r.approved_at)})`}</td>
            <td className="border border-slate-400 p-1.5"><b>Próxima revisión:</b> {date(r.next_review_date)}</td>
            <td className="border border-slate-400 p-1.5"><b>Cambio:</b> {r.change_summary}</td>
          </tr>
        </tbody>
      </table>
      {!approved && <div className="mb-3 border-2 border-red-600 p-2 text-center font-bold text-red-700">BORRADOR · NO APROBADO · NO USAR COMO DOCUMENTO CONTROLADO</div>}
      <section className="mb-5">
        <h2 className="mb-1 border-b-2 border-navy pb-0.5 text-[14px] font-bold text-navy">SIPOC</h2>
        <table className="w-full border-collapse text-[11px]">
          <thead><tr className="bg-navy text-white">{["Proveedores", "Entradas", "Proceso", "Salidas", "Clientes"].map((h) => <th key={h} className="border border-slate-400 p-1 text-left">{h}</th>)}</tr></thead>
          <tbody>{(c.sipoc?.rows || []).map((row: any, i: number) => (
            <tr key={i}><td className="border border-slate-400 p-1">{row.s}</td><td className="border border-slate-400 p-1">{row.i}</td>
              {i === 0 && <td rowSpan={c.sipoc.rows.length} className="border border-slate-400 p-1 text-center font-bold text-navy">{c.sipoc.process}</td>}
              <td className="border border-slate-400 p-1">{row.o}</td><td className="border border-slate-400 p-1">{row.c}</td></tr>
          ))}</tbody>
        </table>
      </section>
      {section("Flujo actual", c.asis)}
      {section("Flujo propuesto", c.tobe)}
      <section className="mb-4 break-inside-avoid">
        <h2 className="mb-1 border-b-2 border-navy pb-0.5 text-[14px] font-bold text-navy">Historial de cambios</h2>
        <table className="w-full border-collapse text-[11px]">
          <thead><tr className="bg-slate-100">{["Rev.", "Estado", "Descripción del cambio", "Aprobó", "Fecha"].map((h) => <th key={h} className="border border-slate-400 p-1 text-left">{h}</th>)}</tr></thead>
          <tbody>{[...(p.revisions || [])].sort((a: any, b: any) => a.number - b.number).map((x: any) => (
            <tr key={x.id}><td className="border border-slate-400 p-1">{x.number}</td><td className="border border-slate-400 p-1">{REV_STATES[x.state] || x.state}</td>
              <td className="border border-slate-400 p-1">{x.change_summary || "—"}</td><td className="border border-slate-400 p-1">{x.approved_by?.full_name || "—"}</td>
              <td className="border border-slate-400 p-1">{date(x.approved_at || x.created_at)}</td></tr>
          ))}</tbody>
        </table>
      </section>
      <div className="mt-4 flex justify-between border-t pt-1 text-[10px] text-slate-500">
        <span>Copia no controlada al imprimirse. La versión controlada está en Plexo Flow.</span>
        <span>Impreso el {dateTime(new Date().toISOString())} por {me.full_name || "invitado"} · SHA-256 {r.content_sha256?.slice(0, 16) || "—"}</span>
      </div>
    </div>
  );
}
