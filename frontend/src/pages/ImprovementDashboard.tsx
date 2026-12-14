import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { get, qs } from "../lib/api";
import { BELTS, KINDS, MONTHS, money, num, pct, STAGES, WASTES } from "../lib/format";
import { Badge, Card, Kpi, Loading, Page, Rag } from "../components/ui";
import { useAuth } from "../lib/auth";

const NAVY = "#1F4E79";
const PLAN = "#8A94A6";

function ratioTone(actual?: number | null, target?: number | null) {
  if (actual == null || !target) return undefined;
  return actual >= target ? "green" : actual >= target * 0.8 ? "amber" : "red";
}

function Delta({ base, cur, lowerIsBetter, unit = "" }: { base: number; cur: number; lowerIsBetter?: boolean; unit?: string }) {
  if (base == null || cur == null) return <span>—</span>;
  const d = cur - base;
  const good = lowerIsBetter ? d < 0 : d > 0;
  return (
    <span className="tabular-nums">
      {num(base)}{unit} → <b>{num(cur)}{unit}</b>{" "}
      {Math.abs(d) > 0.001 && <span className={good ? "text-green-700" : "text-red-700"}>({d > 0 ? "+" : ""}{num(d)}{unit})</span>}
    </span>
  );
}

export default function ImprovementDashboard() {
  const { me } = useAuth();
  const [year, setYear] = useState<number | "">("");
  const q = useQuery({ queryKey: ["dash-imp", year], queryFn: () => get("/dashboard/improvement/" + qs({ year })) });
  if (q.isLoading || !q.data) return <Loading />;
  const d = q.data;
  const k = d.kpis;
  const cur = k.currency;
  const chart = d.bowler.map((b: any) => ({ month: MONTHS[b.month - 1], "Real (acumulado)": b.cum_actual, "Plan (acumulado)": b.cum_plan, "Validado en el mes": b.actual }));
  const queueTotal = d.queue.kaizen_submissions + d.queue.savings_to_validate + d.queue.proposals_open + d.queue.revisions_in_review;
  return (
    <Page
      title="Tablero de mejora continua"
      subtitle={`Los ahorros cuentan cuando un Black Belt los valida (anualizados). Año ${d.year}.`}
      actions={
        <>
          <select className="input w-28" value={year || d.year} onChange={(e) => setYear(+e.target.value)}>
            {d.years.map((y: number) => <option key={y}>{y}</option>)}
          </select>
          <button className="btn" onClick={() => window.print()}>Imprimir / PDF</button>
        </>
      }
    >
      {queueTotal > 0 && (me.is_ci_reviewer || me.role === "owner" || me.role === "admin") && (
        <Link to="/review" className="no-print mb-4 flex items-center gap-3 rounded border border-amber-300 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900 hover:bg-amber-100">
          <b>Esperan tu revisión:</b>
          {d.queue.kaizen_submissions > 0 && <span>{d.queue.kaizen_submissions} Kaizen(s) nuevo(s)</span>}
          {d.queue.savings_to_validate > 0 && <span>· {d.queue.savings_to_validate} ahorro(s) por validar</span>}
          {d.queue.proposals_open > 0 && <span>· {d.queue.proposals_open} propuesta(s) de mejora</span>}
          {d.queue.revisions_in_review > 0 && <span>· {d.queue.revisions_in_review} revisión(es) de flujo</span>}
          <span className="ml-auto font-semibold">Ver pendientes →</span>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Kpi label="Ahorro validado" value={money(k.validated_savings, cur, true)} tone={ratioTone(k.validated_savings, k.savings_target)}
          target={k.savings_target ? `Meta ${money(k.savings_target, cur, true)}` : "Sin meta definida"} sub={k.savings_target ? pct((100 * k.validated_savings) / k.savings_target) : undefined} />
        <Kpi label="Horas liberadas / año" value={num(k.validated_hours, 0)} tone={ratioTone(k.validated_hours, k.hours_target)} target={k.hours_target ? `Meta ${num(k.hours_target, 0)}` : undefined} />
        <Kpi label="Kaizens cerrados" value={k.kaizens_closed} tone={ratioTone(k.kaizens_closed, k.kaizen_target)} target={k.kaizen_target ? `Meta ${k.kaizen_target}` : undefined} sub={`${k.kaizens_active} activos`} />
        <Kpi label="Efectividad" value={pct(k.effectiveness_rate)} sub="Efectivos / verificados" tone={k.effectiveness_rate == null ? undefined : k.effectiveness_rate >= 80 ? "green" : "amber"} />
        <Kpi label="A tiempo" value={pct(k.on_time_rate)} sub="Terminados en la fecha planeada" tone={k.on_time_rate == null ? undefined : k.on_time_rate >= 80 ? "green" : k.on_time_rate >= 60 ? "amber" : "red"} />
        <Kpi label="Desempeño en costo" value={k.avg_cpi == null ? "—" : k.avg_cpi.toFixed(2)} sub="CPI = presupuesto / real" tone={k.avg_cpi == null ? undefined : k.avg_cpi >= 1 ? "green" : k.avg_cpi >= 0.9 ? "amber" : "red"} />
        <Kpi label="Alcance entregado" value={pct(k.avg_scope)} sub="Promedio de lo terminado" tone={k.avg_scope == null ? undefined : k.avg_scope >= 95 ? "green" : "amber"} />
        <Kpi label="ROI" value={k.roi == null ? "—" : `${k.roi}x`} sub={`Invertido ${money(k.implementation_cost, cur, true)}`} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Ahorros: plan contra real (acumulado)" className="xl:col-span-2">
          <div className="h-64">
            <ResponsiveContainer>
              <ComposedChart data={chart} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                <CartesianGrid stroke="#E5E7EB" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(v) => money(v, cur, true)} tick={{ fontSize: 12, fill: "#64748B" }} axisLine={false} tickLine={false} width={70} />
                <Tooltip formatter={(v: any) => money(v, cur)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Validado en el mes" fill={NAVY} radius={[4, 4, 0, 0]} barSize={18} />
                <Line dataKey="Real (acumulado)" stroke={NAVY} strokeWidth={2} dot={{ r: 4 }} connectNulls={false} />
                <Line dataKey="Plan (acumulado)" stroke={PLAN} strokeWidth={2} strokeDasharray="5 4" dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Kaizens por etapa (PDCA)">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={d.pipeline.filter((p: any) => p.stage !== "cancelled").map((p: any) => ({ ...p, label: STAGES[p.stage] || p.label }))} layout="vertical" margin={{ left: 8, right: 24 }}>
                <CartesianGrid stroke="#E5E7EB" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="label" tick={{ fontSize: 12, fill: "#334155" }} axisLine={false} tickLine={false} width={60} />
                <Tooltip />
                <Bar dataKey="count" name="Kaizens" fill={NAVY} radius={[0, 4, 4, 0]} barSize={18} label={{ position: "right", fontSize: 12, fill: "#334155" }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title="Bowler chart: ahorros por mes" className="mt-4" bodyClass="overflow-x-auto">
        <table className="tbl text-center">
          <thead>
            <tr><th className="text-left">Métrica</th>{MONTHS.map((m) => <th key={m} className="text-center">{m}</th>)}<th className="text-center">Año</th></tr>
          </thead>
          <tbody>
            <tr><td className="text-left font-semibold">Plan (acum.)</td>{d.bowler.map((b: any) => <td key={b.month} className="tabular-nums text-slate-500">{money(b.cum_plan, cur, true)}</td>)}<td className="tabular-nums">{money(k.savings_target, cur, true)}</td></tr>
            <tr>
              <td className="text-left font-semibold">Real (acum.)</td>
              {d.bowler.map((b: any) => (
                <td key={b.month} className={`tabular-nums font-semibold ${b.status === "green" ? "bg-green-100 text-green-900" : b.status === "red" ? "bg-red-100 text-red-900" : ""}`}>
                  {b.cum_actual == null ? "" : money(b.cum_actual, cur, true)}
                </td>
              ))}
              <td className="tabular-nums font-semibold">{money(k.validated_savings, cur, true)}</td>
            </tr>
            <tr><td className="text-left font-semibold">Horas liberadas</td>{d.bowler.map((b: any) => <td key={b.month} className="tabular-nums">{b.hours ? num(b.hours, 0) : b.hours === 0 ? "0" : ""}</td>)}<td className="tabular-nums">{num(k.validated_hours, 0)}</td></tr>
            <tr><td className="text-left font-semibold">Kaizens cerrados</td>{d.bowler.map((b: any) => <td key={b.month} className="tabular-nums">{b.closed ?? ""}</td>)}<td className="tabular-nums">{k.kaizens_closed}</td></tr>
          </tbody>
        </table>
        <div className="mt-2 text-xs text-slate-500">Verde: real acumulado igual o arriba del plan. Rojo: abajo del plan. Plan = meta anual / 12.</div>
      </Card>

      <Card title="Desempeño de procesos: línea base (primer flujo aprobado) contra actual" className="mt-4" bodyClass="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr><th>Proceso</th><th>Rev.</th><th>Lead time</th><th>% valor agregado</th><th>Traspasos</th><th>Rendimiento a la primera (90 d previos → últimos 90 d)</th><th>Fallas abiertas</th><th className="text-right">Ahorro validado</th></tr>
          </thead>
          <tbody>
            {d.processes.map((p: any) => (
              <tr key={p.id}>
                <td><Link className="link" to={`/processes/${p.id}`}>{p.code}</Link> {p.name}</td>
                <td>{p.current_revision}</td>
                <td><Delta base={p.lead_time.baseline} cur={p.lead_time.current} lowerIsBetter /></td>
                <td><Delta base={p.pct_va.baseline} cur={p.pct_va.current} unit="%" /></td>
                <td><Delta base={p.handoffs.baseline} cur={p.handoffs.current} lowerIsBetter /></td>
                <td>{p.fpy.current == null ? <span className="text-slate-400">Captura el volumen mensual</span> : <Delta base={p.fpy.previous} cur={p.fpy.current} unit="%" />}</td>
                <td className="tabular-nums">{p.open_failures}</td>
                <td className="text-right tabular-nums">{p.savings ? money(p.savings, cur) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Mayores ahorros validados" bodyClass="p-0">
          <table className="tbl">
            <tbody>
              {d.top_savings.map((r: any) => (
                <tr key={r.id}>
                  <td><Link className="link" to={`/kaizen/${r.id}`}>{r.code}</Link><div className="text-xs text-slate-500">{r.title}</div></td>
                  <td className="text-right tabular-nums"><b>{money(r.savings, r.currency)}</b><div className="text-xs text-slate-500">{num(r.hours, 0)} h · ROI {r.roi ?? "—"}x</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Ahorros por tipo de desperdicio" bodyClass="p-0">
          <table className="tbl">
            <thead><tr><th>Desperdicio</th><th className="text-right">Kaizens</th><th className="text-right">Ahorro</th></tr></thead>
            <tbody>{d.by_waste.map((r: any) => <tr key={r.waste}><td>{WASTES[r.waste] || r.waste}</td><td className="text-right tabular-nums">{r.count}</td><td className="text-right tabular-nums">{money(r.savings, cur)}</td></tr>)}</tbody>
          </table>
          <table className="tbl">
            <thead><tr><th>Tipo</th><th className="text-right">Cantidad</th><th className="text-right">Ahorro</th></tr></thead>
            <tbody>{d.by_kind.map((r: any) => <tr key={r.kind}><td>{KINDS[r.kind] || r.label}</td><td className="text-right tabular-nums">{r.count}</td><td className="text-right tabular-nums">{money(r.savings, cur)}</td></tr>)}</tbody>
          </table>
        </Card>
        <Card title="Líderes de mejora" bodyClass="p-0">
          <table className="tbl">
            <thead><tr><th>Persona</th><th className="text-right">Kaizens</th><th className="text-right">Cerrados</th><th className="text-right">Ahorro</th></tr></thead>
            <tbody>
              {d.leaderboard.map((r: any) => (
                <tr key={r.name}><td>{r.name}{r.belt && <div className="text-xs text-slate-500">{BELTS[r.belt]}</div>}</td><td className="text-right tabular-nums">{r.kaizens}</td><td className="text-right tabular-nums">{r.closed}</td><td className="text-right tabular-nums">{money(r.savings, cur)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </Page>
  );
}
