import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { get } from "../../lib/api";
import { date, num, REV_STATES } from "../../lib/format";
import { Badge, Card, stateTone } from "../../components/ui";

const FIELD: Record<string, string> = { text: "Texto", type: "Figura", time: "Tiempo", vt: "Tipo de valor", lane: "Carril", manual: "Manual", bottleneck: "Cuello de botella", subprocess: "Subproceso" };

function MiniTrend({ data, k, label, unit = "" }: { data: any[]; k: string; label: string; unit?: string }) {
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-slate-600">{label}</div>
      <div className="h-36">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="#E5E7EB" vertical={false} />
            <XAxis dataKey="rev" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} width={36} />
            <Tooltip formatter={(v: any) => `${num(v)}${unit}`} />
            <Line dataKey={k} name={label} stroke="#1F4E79" strokeWidth={2} dot={{ r: 4 }} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export default function RevisionsTab({ proc }: { proc: any }) {
  const revs = proc.revisions;
  const [a, setA] = useState<number | "">(revs[1]?.id ?? "");
  const [b, setB] = useState<number | "">(revs[0]?.id ?? "");
  const [tobe, setTobe] = useState(false);
  const evo = useQuery({ queryKey: ["evolution", proc.id], queryFn: () => get(`/processes/${proc.id}/evolution/`) });
  const diff = useQuery({
    queryKey: ["diff", a, b, tobe],
    queryFn: () => get(tobe ? `/revisions/${b}/diff/?map=tobe` : `/revisions/${b}/diff/?against=${a}`),
    enabled: !!b && (tobe || !!a),
  });
  const d = diff.data;
  const trend = (evo.data || []).map((e: any) => ({ rev: `Rev. ${e.number}`, lead: e.metrics.lead_time, pva: e.metrics.pct_va, handoffs: e.metrics.handoffs, steps: e.metrics.steps }));
  const metricRow = (k: string, label: string, lower = true, unit = "") => {
    if (!d?.metrics_old) return null;
    const o = d.metrics_old[k], n = d.metrics_new[k], delta = n - o;
    const good = lower ? delta < 0 : delta > 0;
    return <tr key={k}><td>{label}</td><td className="tabular-nums">{num(o)}{unit}</td><td className="tabular-nums">{num(n)}{unit}</td><td className={`tabular-nums ${delta === 0 ? "" : good ? "text-green-700" : "text-red-700"}`}>{delta > 0 ? "+" : ""}{num(delta)}{unit}</td></tr>;
  };
  return (
    <div className="space-y-4">
      <Card title="Cómo ha mejorado el flujo (revisiones aprobadas)">
        {trend.length < 2 ? <p className="text-slate-500">La gráfica aparece cuando hay dos revisiones aprobadas.</p> : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <MiniTrend data={trend} k="lead" label="Lead time" />
            <MiniTrend data={trend} k="pva" label="% valor agregado" unit="%" />
            <MiniTrend data={trend} k="handoffs" label="Traspasos entre roles" />
            <MiniTrend data={trend} k="steps" label="Pasos" />
          </div>
        )}
      </Card>

      <Card title="Historial de revisiones (ISO 9001 7.5.3)" bodyClass="p-0">
        <table className="tbl">
          <thead><tr><th>Rev.</th><th>Estado</th><th>Resumen del cambio</th><th>Elaboró</th><th>Envió</th><th>Aprobó (firma electrónica)</th><th>Vigente desde</th><th>Lead time</th><th>% VA</th></tr></thead>
          <tbody>
            {revs.map((r: any) => (
              <tr key={r.id}>
                <td className="font-semibold">{r.number}</td>
                <td><Badge tone={stateTone[r.state]}>{REV_STATES[r.state] || r.state}</Badge></td>
                <td className="max-w-[320px]">{r.change_summary}{r.review_comment && <div className="text-xs italic text-slate-500">Revisión: {r.review_comment}</div>}</td>
                <td>{r.created_by?.full_name}<div className="text-xs text-slate-500">{date(r.created_at)}</div></td>
                <td>{r.submitted_by?.full_name || "—"}<div className="text-xs text-slate-500">{r.submitted_at && date(r.submitted_at)}</div></td>
                <td>{r.approved_by ? <>{r.approved_by.full_name}<div className="text-xs text-slate-500">{date(r.approved_at)} · {r.signature_meaning}</div>{r.content_sha256 && <div className="font-mono text-[10px] text-slate-400" title={r.content_sha256}>SHA-256 {r.content_sha256.slice(0, 12)}…</div>}</> : "—"}</td>
                <td>{date(r.effective_date)}</td>
                <td className="tabular-nums">{num(r.metrics?.asis?.lead_time)}</td>
                <td className="tabular-nums">{num(r.metrics?.asis?.pct_va)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Comparar revisiones: qué cambió"
        actions={
          <div className="flex items-center gap-2 text-[13px]">
            {!tobe && <select className="input w-auto py-1" value={a} onChange={(e) => setA(+e.target.value)}>{revs.map((r: any) => <option key={r.id} value={r.id}>Rev. {r.number}</option>)}</select>}
            {!tobe && <span>→</span>}
            <select className="input w-auto py-1" value={b} onChange={(e) => setB(+e.target.value)}>{revs.map((r: any) => <option key={r.id} value={r.id}>Rev. {r.number}</option>)}</select>
            <label className="flex items-center gap-1"><input type="checkbox" checked={tobe} onChange={(e) => setTobe(e.target.checked)} /> flujo actual contra propuesto de esta revisión</label>
          </div>
        }>
        {!d ? <p className="text-slate-500">Elige dos revisiones.</p> : d.detail ? <p className="text-slate-500">{d.detail}</p> : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_1fr]">
            <table className="tbl">
              <thead><tr><th>Indicador</th><th>Antes</th><th>Después</th><th>Cambio</th></tr></thead>
              <tbody>
                {metricRow("lead_time", "Lead time")}
                {metricRow("pct_va", "% valor agregado", false, "%")}
                {metricRow("nva", "Tiempo de desperdicio (NVA)")}
                {metricRow("steps", "Pasos")}
                {metricRow("handoffs", "Traspasos")}
                {metricRow("manual", "Pasos manuales")}
                {metricRow("bottlenecks", "Cuellos de botella")}
              </tbody>
            </table>
            <div className="space-y-3 text-[13px]">
              {!!d.added.length && <div><div className="label text-green-700">Pasos agregados ({d.added.length})</div>{d.added.map((n: any) => <div key={n.id} className="border-l-4 border-green-500 bg-green-50 px-2 py-1 mb-1">{n.text} <span className="text-xs text-slate-500">· {n.lane} · {n.time ?? "—"} · {n.vt}</span></div>)}</div>}
              {!!d.removed.length && <div><div className="label text-red-700">Pasos eliminados ({d.removed.length})</div>{d.removed.map((n: any) => <div key={n.id} className="mb-1 border-l-4 border-red-500 bg-red-50 px-2 py-1 line-through decoration-red-400">{n.text} <span className="text-xs text-slate-500 no-underline">· {n.lane}</span></div>)}</div>}
              {!!d.changed.length && <div><div className="label text-amber-700">Pasos modificados ({d.changed.length})</div>{d.changed.map((c: any) => (
                <div key={c.id} className="mb-1 border-l-4 border-amber-400 bg-amber-50 px-2 py-1">
                  <b>{c.text}</b>
                  {Object.entries(c.changes).map(([k, v]: any) => <div key={k} className="text-xs">{FIELD[k] || k}: <span className="text-red-700 line-through">{String(v.from ?? "—")}</span> → <span className="text-green-700">{String(v.to ?? "—")}</span></div>)}
                </div>
              ))}</div>}
              {(d.links_added?.length || d.links_removed?.length) ? <div className="text-xs text-slate-500">Conectores: +{d.links_added.length} / −{d.links_removed.length}</div> : null}
              {!d.added.length && !d.removed.length && !d.changed.length && <p className="text-slate-500">Sin cambios en los pasos.</p>}
            </div>
          </div>
        )}
      </Card>
      {(evo.data || []).some((e: any) => e.kaizens.length) && (
        <Card title="Kaizens implementados por revisión" bodyClass="p-0">
          <table className="tbl"><tbody>{(evo.data || []).filter((e: any) => e.kaizens.length).map((e: any) => (
            <tr key={e.id}><td className="w-24 font-semibold">Rev. {e.number}</td><td>{e.kaizens.map((k: any) => <div key={k.id}><Link className="link" to={`/kaizen/${k.id}`}>{k.code}</Link> {k.title}</div>)}</td></tr>
          ))}</tbody></table>
        </Card>
      )}
    </div>
  );
}
