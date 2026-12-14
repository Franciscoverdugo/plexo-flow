import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Plus } from "lucide-react";
import { get, post, rows } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { date, num } from "../../lib/format";
import { Badge, Card, Empty, ErrorText, Field, Modal } from "../../components/ui";

const VERDICT: Record<string, [string, string]> = { improved: ["green", "Mejoró"], worse: ["red", "Empeoró"], no_significant_change: ["gray", "Sin cambio significativo"], insufficient_data: ["amber", "Faltan datos"] };

function MetricModal({ proc, onClose }: { proc: any; onClose: () => void }) {
  const qc = useQueryClient();
  const sources = useQuery({ queryKey: ["datasources"], queryFn: () => get("/datasources/") });
  const [f, setF] = useState<any>({ name: "", unit: "", direction: "lower", target: "", aggregation: "week", source: "", query: "" });
  const [err, setErr] = useState<any>(null);
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try {
      await post("/metrics/", { ...f, process: proc.id, target: f.target === "" ? null : +f.target, source: f.source || null });
      qc.invalidateQueries({ queryKey: ["metrics", proc.id] });
      onClose();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title="Nueva métrica del proceso" wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!f.name} onClick={save}>Crear</button></>}>
      <ErrorText error={err} />
      <div className="grid grid-cols-3 gap-3">
        <Field label="Nombre" className="col-span-2"><input className="input" value={f.name} onChange={s("name")} /></Field>
        <Field label="Unidad"><input className="input" value={f.unit} onChange={s("unit")} placeholder="días, %, ppm" /></Field>
        <Field label="Es mejor cuando es"><select className="input" value={f.direction} onChange={s("direction")}><option value="lower">Más bajo</option><option value="higher">Más alto</option></select></Field>
        <Field label="Meta"><input className="input" type="number" value={f.target} onChange={s("target")} /></Field>
        <Field label="Agrupar por"><select className="input" value={f.aggregation} onChange={s("aggregation")}><option value="none">Sin agrupar</option><option value="day">Día</option><option value="week">Semana</option><option value="month">Mes</option></select></Field>
        <Field label="Fuente de datos" className="col-span-3" hint="Déjala vacía para capturar los valores a mano o importar un CSV. Una fuente de base de datos corre una consulta de solo lectura que regresa fecha, valor.">
          <select className="input" value={f.source} onChange={s("source")}><option value="">Manual / CSV</option>{rows(sources.data).map((d: any) => <option key={d.id} value={d.id}>{d.name} ({d.kind})</option>)}</select>
        </Field>
        {f.source && <Field label="Consulta SELECT (fecha, valor)" className="col-span-3"><textarea className="input font-mono text-xs" rows={5} value={f.query} onChange={s("query")} /></Field>}
      </div>
    </Modal>
  );
}

function MetricCard({ m, kaizens }: { m: any; kaizens: any[] }) {
  const qc = useQueryClient();
  const { can } = useAuth();
  const series = useQuery({ queryKey: ["series", m.id], queryFn: () => get(`/metrics/${m.id}/series/`) });
  const implemented = kaizens.filter((k) => k.implemented_on);
  const [kz, setKz] = useState<string>(implemented[0]?.id ? String(implemented[0].id) : "");
  const analysis = useQuery({ queryKey: ["analysis", m.id, kz], queryFn: () => get(`/metrics/${m.id}/analysis/?kaizen=${kz}`), enabled: !!kz });
  const [csv, setCsv] = useState<string | null>(null);
  const [err, setErr] = useState<any>(null);
  const a = analysis.data;
  const v = a ? VERDICT[a.verdict] : null;
  return (
    <Card title={<>{m.name} <span className="font-normal text-slate-500">({m.unit}, {m.direction === "lower" ? "más bajo es mejor" : "más alto es mejor"}{m.target != null ? `, meta ${m.target}` : ""})</span></>}
      actions={!m.source && can("editor") && <button className="btn btn-sm" onClick={() => setCsv("date,value\n")}>Agregar datos</button>}>
      {series.error ? <ErrorText error={series.error} /> : (
        <div className="h-64">
          <ResponsiveContainer>
            <LineChart data={series.data?.points || []} margin={{ top: 16, right: 24, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#E5E7EB" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} minTickGap={30} />
              <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} width={40} />
              <Tooltip />
              {m.target != null && <ReferenceLine y={m.target} stroke="#8A94A6" strokeDasharray="5 4" label={{ value: "Meta", position: "right", fontSize: 11, fill: "#64748B" }} />}
              {(series.data?.markers || []).map((k: any) => <ReferenceLine key={k.kaizen} x={k.date} stroke="#D97706" label={{ value: k.code, position: "top", fontSize: 11, fill: "#92400E" }} />)}
              <Line dataKey="value" name={m.name} stroke="#1F4E79" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[13px]">
        <b>Antes / después</b>
        <select className="input w-auto py-1" value={kz} onChange={(e) => setKz(e.target.value)}>
          <option value="">Elige un Kaizen</option>
          {implemented.map((k) => <option key={k.id} value={k.id}>{k.code} · implementado el {date(k.implemented_on)}</option>)}
        </select>
        {a && (
          <>
            <span>Promedio antes <b>{num(a.mean_before, 2)}</b> (n={a.n_before})</span>
            <span>después <b>{num(a.mean_after, 2)}</b> (n={a.n_after})</span>
            {a.change_pct != null && <span>{a.change_pct > 0 ? "+" : ""}{a.change_pct}%</span>}
            {a.p_value != null && <span>p = {a.p_value}</span>}
            {v && <Badge tone={v[0]}>{v[1]}</Badge>}
            {a.meets_target != null && <Badge tone={a.meets_target ? "green" : "red"}>{a.meets_target ? "Cumple la meta" : "Abajo de la meta"}</Badge>}
          </>
        )}
      </div>
      {a?.message && <div className="mt-1 text-xs text-slate-500">{a.message} Prueba t de Welch, 95% de confianza.</div>}
      {csv !== null && (
        <Modal title={`Agregar datos · ${m.name}`} onClose={() => setCsv(null)}
          footer={<><button className="btn" onClick={() => setCsv(null)}>Cancelar</button><button className="btn btn-primary" onClick={async () => { try { await post(`/metrics/${m.id}/import/`, { csv }); qc.invalidateQueries({ queryKey: ["series", m.id] }); qc.invalidateQueries({ queryKey: ["analysis", m.id] }); setCsv(null); } catch (e) { setErr(e); } }}>Importar</button></>}>
          <ErrorText error={err} />
          <Field label="CSV: date,value (un renglón por dato, fecha AAAA-MM-DD)"><textarea className="input font-mono text-xs" rows={10} value={csv} onChange={(e) => setCsv(e.target.value)} /></Field>
        </Modal>
      )}
    </Card>
  );
}

export default function MetricsTab({ proc }: { proc: any }) {
  const { can } = useAuth();
  const [adding, setAdding] = useState(false);
  const metrics = useQuery({ queryKey: ["metrics", proc.id], queryFn: () => get(`/metrics/?process=${proc.id}`) });
  const kaizens = useQuery({ queryKey: ["kaizens", { process: proc.id }], queryFn: () => get(`/kaizens/?process=${proc.id}`) });
  const ms = rows(metrics.data);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[13px] text-slate-500">Conecta el proceso con datos reales para comprobar si cada mejora funcionó (ISO 9001 9.1). Las fechas de implementación de los Kaizens se marcan en las gráficas.</p>
        {can("editor") && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={15} /> Nueva métrica</button>}
      </div>
      {!ms.length && <Empty>Este proceso todavía no tiene métricas. Usa «Nueva métrica» para agregar la primera.</Empty>}
      {ms.map((m: any) => <MetricCard key={m.id} m={m} kaizens={rows(kaizens.data)} />)}
      {adding && <MetricModal proc={proc} onClose={() => setAdding(false)} />}
    </div>
  );
}
