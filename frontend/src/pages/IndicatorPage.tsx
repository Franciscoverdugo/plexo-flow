import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Plus, Save, Settings } from "lucide-react";
import { get, patch, post, rows } from "../lib/api";
import { date, MONTHS, STAGES } from "../lib/format";
import { Badge, Card, ErrorText, Field, Kpi, Loading, Modal, Page, stageTone } from "../components/ui";
import { DirIcon, fmtVal, STATUS_BG, STATUS_LETTER } from "../components/scorecard";

const NAVY = "#1F4E79";
const SOURCES: Record<string, string> = { observations: "observaciones", "monthly actuals": "reales mensuales" };

function Dot(props: any) {
  const { cx, cy, payload } = props;
  if (cx == null || cy == null) return null;
  const sig = payload.signals?.length;
  const fill = payload.history ? "#B0B8C4" : sig ? "#C62828" : NAVY;
  return <circle cx={cx} cy={cy} r={sig ? 5 : 3.5} fill={fill} stroke="#fff" strokeWidth={1.5} />;
}

export function IndicatorSettings({ initial, onClose, onSaved }: { initial: any; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>({ ...initial, owner_id: initial.owner?.id ?? "" });
  const [err, setErr] = useState<any>(null);
  const users = useQuery({ queryKey: ["directory"], queryFn: () => get("/directory/") });
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const n = (v: any) => (v === "" || v === null || v === undefined ? null : +v);
  const save = async () => {
    try {
      const body = { ...f, owner_id: f.owner_id ? +f.owner_id : null, target: n(f.target), range_low: n(f.range_low), range_high: n(f.range_high), previous_year: n(f.previous_year),
        green_at: +f.green_at, amber_at: +f.amber_at, first_judged_month: +f.first_judged_month, decimals: +f.decimals, limits_from: f.limits_from || null };
      delete body.owner; delete body.updated_at; delete body.process_code; delete body.process_name;
      f.id ? await patch(`/indicators/${f.id}/`, body) : await post("/indicators/", body);
      onSaved();
      onClose();
    } catch (e) { setErr(e); }
  };
  return (
    <Modal title={f.id ? `Ajustes del indicador · ${f.name}` : "Nuevo indicador"} wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!f.name} onClick={save}>Guardar</button></>}>
      <ErrorText error={err} />
      <div className="grid grid-cols-4 gap-3">
        <Field label="Código"><input className="input" value={f.code} onChange={s("code")} /></Field>
        <Field label="Nombre" className="col-span-3"><input className="input" value={f.name} onChange={s("name")} /></Field>
        <Field label="Área"><input className="input" value={f.area} onChange={s("area")} /></Field>
        <Field label="Subárea"><input className="input" value={f.sub_area} onChange={s("sub_area")} /></Field>
        <Field label="Unidad"><input className="input" value={f.unit} onChange={s("unit")} /></Field>
        <Field label="Responsable"><select className="input" value={f.owner_id} onChange={s("owner_id")}><option value="">—</option>{rows(users.data).map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></Field>
        <Field label="Dirección"><select className="input" value={f.direction} onChange={s("direction")}><option value="up">Más alto es mejor</option><option value="down">Más bajo es mejor</option><option value="range">Dentro de un rango</option></select></Field>
        <Field label="Tipo"><select className="input" value={f.kind} onChange={s("kind")}><option value="monthly">Valor mensual</option><option value="cumulative">Acumulado en el año</option></select></Field>
        <Field label="De resultado / de proceso"><select className="input" value={f.lead_lag} onChange={s("lead_lag")}><option value="lagging">De resultado (lagging)</option><option value="leading">De proceso (leading)</option></select></Field>
        <Field label="Meta anual"><input className="input" type="number" value={f.target ?? ""} onChange={s("target")} /></Field>
        {f.direction === "range" && <><Field label="Límite inferior del rango"><input className="input" type="number" value={f.range_low ?? ""} onChange={s("range_low")} /></Field><Field label="Límite superior del rango"><input className="input" type="number" value={f.range_high ?? ""} onChange={s("range_high")} /></Field></>}
        <Field label="Resultado del año anterior"><input className="input" type="number" value={f.previous_year ?? ""} onChange={s("previous_year")} /></Field>
        <Field label="Verde desde (% del plan)"><input className="input" type="number" value={f.green_at} onChange={s("green_at")} /></Field>
        <Field label="Amarillo desde (% del plan)"><input className="input" type="number" value={f.amber_at} onChange={s("amber_at")} /></Field>
        <Field label="Primer mes evaluado" hint="Para KPI de resultado"><input className="input" type="number" min={1} max={12} value={f.first_judged_month} onChange={s("first_judged_month")} /></Field>
        <Field label="Decimales"><input className="input" type="number" min={0} max={4} value={f.decimals} onChange={s("decimals")} /></Field>
        <Field label="Límites de control desde" hint="Recalcúlalos después de un cambio documentado"><input className="input" type="date" value={f.limits_from ?? ""} onChange={s("limits_from")} /></Field>
        <Field label="Definición: fórmula y fuente de datos" className="col-span-4"><textarea className="input" rows={2} value={f.definition} onChange={s("definition")} /></Field>
      </div>
    </Modal>
  );
}

export default function IndicatorPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [year, setYear] = useState(new Date().getFullYear());
  const q = useQuery({ queryKey: ["indicator", id, year], queryFn: () => get(`/indicators/${id}/card/?year=${year}`) });
  const [edit, setEdit] = useState<Record<number, any>>({});
  const [err, setErr] = useState<any>(null);
  const [dlg, setDlg] = useState<string | null>(null);
  const [act, setAct] = useState<any>(null);
  const [csv, setCsv] = useState("");
  const users = useQuery({ queryKey: ["directory"], queryFn: () => get("/directory/") });
  useEffect(() => setEdit({}), [q.data?.indicator?.updated_at, year]);
  if (q.isLoading || !q.data) return <Loading />;
  const d = q.data, ind = d.indicator, b = d.bowler, ch = d.chart, dec = ind.decimals;
  const refresh = () => { qc.invalidateQueries({ queryKey: ["indicator", id] }); qc.invalidateQueries({ queryKey: ["scorecard"] }); };
  const dirty = Object.keys(edit).length > 0;
  const val = (m: any, k: string) => (edit[m.month]?.[k] !== undefined ? edit[m.month][k] : m[k] ?? "");
  const setVal = (m: number, k: string, v: any) => setEdit({ ...edit, [m]: { ...(edit[m] || {}), [k]: v } });
  const saveMonths = async () => {
    setErr(null);
    try { await post(`/indicators/${id}/months/`, { year, rows: Object.entries(edit).map(([month, v]) => ({ month: +month, ...v })) }); setEdit({}); refresh(); } catch (e) { setErr(e); }
  };
  const chartData = (ch.points || []).map((p: any) => ({ ...p, label: date(p.date) }));
  const lastJudged = [...b.months].reverse().find((m: any) => m.judged);
  const hasLimits = ch.cl != null;
  const ys = [...chartData.map((p: any) => p.value), ...(hasLimits ? [ch.ucl, ch.lcl] : []), ...(ind.target != null && ind.direction !== "range" ? [ind.target] : []),
    ...(ind.direction === "range" ? [ind.range_low, ind.range_high] : [])].filter((v) => v != null);
  const pad = ys.length ? (Math.max(...ys) - Math.min(...ys)) * 0.08 || 1 : 1;
  const domain = ys.length ? [Math.floor((Math.min(...ys) - pad) * 10) / 10, Math.ceil((Math.max(...ys) + pad) * 10) / 10] : ["auto", "auto"];
  const iCell = "border border-slate-300 px-1 py-0.5 text-center";
  const inp = "w-full bg-[#FFF2CC] px-1 py-0.5 text-center text-[12px] tabular-nums focus:outline-none focus:ring-1 focus:ring-navy";
  return (
    <Page
      title={<span>{ind.code && `${ind.code} · `}{ind.name}</span>}
      subtitle={<span><Link className="link" to={`/processes/${ind.process}?tab=control`}>{ind.process_code} {ind.process_name}</Link> · {ind.area}{ind.sub_area && ` / ${ind.sub_area}`} · Responsable: {ind.owner?.full_name || "—"} · {ind.unit} · <DirIcon d={ind.direction} /> {ind.direction === "up" ? "más alto es mejor" : ind.direction === "down" ? "más bajo es mejor" : `rango ${ind.range_low}–${ind.range_high}`}</span>}
      actions={<>
        <select className="input w-24" value={year} onChange={(e) => setYear(+e.target.value)}>{[0, 1, 2].map((i) => <option key={i}>{new Date().getFullYear() - i}</option>)}</select>
        {d.can_define && <button className="btn" onClick={() => setDlg("settings")}><Settings size={15} /> Ajustes</button>}
        <button className="btn" onClick={() => window.print()}>Imprimir / PDF</button>
      </>}
    >
      <ErrorText error={err} />
      {ind.definition && <p className="-mt-2 mb-3 text-[13px] text-slate-600">{ind.definition}</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Acumulado del año" value={fmtVal(b.ytd.actual, dec)} sub={b.ytd.performance != null ? `${b.ytd.performance}% del plan` : undefined} tone={b.ytd.status || undefined} />
        <Kpi label="Meta anual" value={ind.direction === "range" ? `${ind.range_low}–${ind.range_high}` : fmtVal(ind.target, dec)} sub={`Año anterior ${fmtVal(ind.previous_year, dec) || "—"}`} />
        <Kpi label="Último mes evaluado" value={lastJudged ? `${MONTHS[lastJudged.month - 1]} · ${fmtVal(lastJudged.actual, dec)}` : "—"} sub={lastJudged ? `Plan ${fmtVal(lastJudged.plan, dec)} · ${lastJudged.performance}%` : undefined} tone={lastJudged?.status || undefined} />
        <Kpi label="Control estadístico" value={ch.in_control == null ? "—" : ch.in_control ? "Estable" : "Con señales"} tone={ch.in_control == null ? undefined : ch.in_control ? "green" : "red"} sub={ch.source === "monthly actuals" ? "Con base en los reales mensuales" : `${ch.n} puntos`} />
        <Kpi label="Acciones PDCA abiertas" value={d.actions.filter((a: any) => a.stage !== "closed").length} sub={`${d.actions.length} en total`} />
      </div>

      <Card title={`Gráfica de control (individuales, I-MR) · ${SOURCES[ch.source] || ch.source}`} className="mt-4"
        actions={d.can_report && <button className="btn btn-sm" onClick={() => setDlg("data")}><Plus size={13} /> Agregar datos</button>}>
        <div className="h-72">
          <ResponsiveContainer>
            <LineChart data={chartData} margin={{ top: 10, right: 60, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#E5E7EB" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} minTickGap={40} />
              <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} width={44} domain={domain as any} tickFormatter={(v) => fmtVal(v, dec)} />
              <Tooltip formatter={(v: any) => fmtVal(v, dec + 1)} labelFormatter={(l, p: any) => `${l}${p?.[0]?.payload?.signals?.length ? ` · regla de señal ${p[0].payload.signals.join(", ")}` : ""}${p?.[0]?.payload?.history ? " · antes de los límites" : ""}`} />
              {hasLimits && <ReferenceLine y={ch.ucl} stroke="#C62828" strokeDasharray="6 4" label={{ value: `LSC ${fmtVal(ch.ucl, dec + 1)}`, position: "right", fontSize: 11, fill: "#C62828" }} />}
              {hasLimits && <ReferenceLine y={ch.cl} stroke="#2E7D32" label={{ value: `LC ${fmtVal(ch.cl, dec + 1)}`, position: "right", fontSize: 11, fill: "#2E7D32" }} />}
              {hasLimits && <ReferenceLine y={ch.lcl} stroke="#C62828" strokeDasharray="6 4" label={{ value: `LIC ${fmtVal(ch.lcl, dec + 1)}`, position: "right", fontSize: 11, fill: "#C62828" }} />}
              {ind.target != null && ind.direction !== "range" && <ReferenceLine y={ind.target} stroke="#8A94A6" strokeDasharray="2 3" label={{ value: "Meta", position: "insideTopLeft", fontSize: 11, fill: "#64748B" }} />}
              {ind.direction === "range" && <ReferenceLine y={ind.range_low} stroke="#8A94A6" strokeDasharray="2 3" />}
              {ind.direction === "range" && <ReferenceLine y={ind.range_high} stroke="#8A94A6" strokeDasharray="2 3" />}
              {ch.limits_from && <ReferenceLine x={date(ch.limits_from)} stroke="#D97706" label={{ value: "Límites recalculados", position: "insideTopRight", fontSize: 11, fill: "#92400E" }} />}
              <Line dataKey="value" stroke={NAVY} strokeWidth={1.5} dot={<Dot />} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className={`mt-2 rounded px-3 py-2 text-[13px] ${ch.in_control === false ? "bg-red-50 text-red-800" : ch.in_control ? "bg-green-50 text-green-800" : "bg-slate-50"}`}>
          {ch.message}
          {ch.in_control && lastJudged?.status && lastJudged.status !== "green" && <b> El proceso es estable pero no llega al plan: para mejorarlo hay que cambiar el sistema (abre un Kaizen / A3), no reaccionar a puntos sueltos.</b>}
        </div>
        <div className="mt-1 text-xs text-slate-500">Los puntos rojos rompen una regla de Western Electric (1: más allá de 3σ · 2: 2 de 3 más allá de 2σ · 3: 4 de 5 más allá de 1σ · 4: 8 de un mismo lado · T: 6 subiendo o bajando). Los puntos grises son de antes de recalcular los límites. LSC/LC/LIC = límite superior, central e inferior. σ = MR̄ / 1.128.</div>
      </Card>

      <Card title={`Plan contra real ${year} (bowler)`} className="mt-4" bodyClass="overflow-x-auto p-3"
        actions={dirty && <button className="btn btn-primary btn-sm" onClick={saveMonths}><Save size={13} /> Guardar cambios</button>}>
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="bg-[#0F4C75] text-white">
              <th className="border border-[#0B3A5C] px-2 py-1 text-left">Fila</th>
              {MONTHS.map((m) => <th key={m} className="border border-[#0B3A5C] px-1 py-1">{m}</th>)}
              <th className="border border-[#0B3A5C] px-1 py-1">Acum. año</th>
              <th className="border border-[#0B3A5C] px-1 py-1">Meta anual</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th className="border border-slate-300 px-2 text-left">Plan</th>
              {b.months.map((m: any) => <td key={m.month} className={iCell}>{d.can_define ? <input className={inp} value={val(m, "plan")} onChange={(e) => setVal(m.month, "plan", e.target.value)} /> : fmtVal(m.plan, dec)}</td>)}
              <td className={iCell} /><td className={`${iCell} font-semibold`}>{ind.direction === "range" ? `${ind.range_low}–${ind.range_high}` : fmtVal(ind.target, dec)}</td>
            </tr>
            <tr>
              <th className="border border-slate-300 px-2 text-left">Real</th>
              {b.months.map((m: any) => <td key={m.month} className={iCell}>{d.can_report ? <input className={inp} value={val(m, "actual")} onChange={(e) => setVal(m.month, "actual", e.target.value)} /> : fmtVal(m.actual, dec)}</td>)}
              <td className={`${iCell} font-semibold`}>{fmtVal(b.ytd.actual, dec)}</td><td className={iCell} />
            </tr>
            <tr>
              <th className="border border-slate-300 px-2 text-left">Año anterior</th>
              {d.previous_year_months.map((v: any, i: number) => <td key={i} className={`${iCell} text-slate-500`}>{fmtVal(v, dec)}</td>)}
              <td className={iCell} /><td className={iCell} />
            </tr>
            <tr>
              <th className="border border-slate-300 px-2 text-left">Desempeño</th>
              {b.months.map((m: any) => <td key={m.month} className={`${iCell} tabular-nums`}>{m.performance != null ? `${Math.round(m.performance)}%` : ""}</td>)}
              <td className={`${iCell} font-semibold`}>{b.ytd.performance != null ? `${Math.round(b.ytd.performance)}%` : ""}</td><td className={iCell} />
            </tr>
            <tr>
              <th className="border border-slate-300 px-2 text-left">Estado</th>
              {b.months.map((m: any) => <td key={m.month} className={`${iCell} font-bold ${m.status ? STATUS_BG[m.status] : "text-slate-400"}`}>{m.status ? STATUS_LETTER[m.status] : "—"}</td>)}
              <td className={`${iCell} font-bold ${b.ytd.status ? STATUS_BG[b.ytd.status] : ""}`}>{b.ytd.status ? STATUS_LETTER[b.ytd.status] : "—"}</td><td className={iCell} />
            </tr>
            <tr>
              <th className="border border-slate-300 px-2 text-left align-top">Comentario<div className="text-[10px] font-normal text-slate-500">causa · contramedida · responsable · recuperación</div></th>
              {b.months.map((m: any) => (
                <td key={m.month} className="border border-slate-300 p-0 align-top">
                  {d.can_report ? <textarea rows={4} className="w-full resize-none bg-[#FFF2CC] p-1 text-[10.5px] leading-tight focus:outline-none" value={val(m, "comment")} onChange={(e) => setVal(m.month, "comment", e.target.value)} />
                    : <div className="p-1 text-[10.5px] leading-tight">{m.comment}</div>}
                </td>
              ))}
              <td className={iCell} /><td className={iCell} />
            </tr>
          </tbody>
        </table>
        <div className="mt-2 text-[11px] text-slate-500">Las celdas amarillas son para capturar. Escribe un comentario en cada mes en amarillo o rojo. No se evalúan los meses posteriores al actual ni los anteriores al primer mes evaluado (KPI de resultado).</div>
      </Card>

      <Card title="Bitácora de acciones PDCA" className="mt-4" bodyClass="p-0"
        actions={d.can_report && <button className="btn btn-primary btn-sm" onClick={() => setAct({ indicator: ind.id, year, month: lastJudged?.month || new Date().getMonth() + 1, problem: "", cause: "", countermeasure: "", owner_id: ind.owner?.id ?? "", due_date: "", stage: "plan", result: "" })}><Plus size={13} /> Nueva acción</button>}>
        <table className="tbl">
          <thead><tr><th>Mes</th><th>Problema (Planear)</th><th>Causa</th><th>Contramedida (Hacer)</th><th>Resultado (Verificar)</th><th>Responsable</th><th>Fecha límite</th><th>Etapa</th><th /></tr></thead>
          <tbody>
            {d.actions.map((a: any) => (
              <tr key={a.id} className="cursor-pointer" onClick={() => d.can_report && setAct({ ...a, owner_id: a.owner?.id ?? "" })}>
                <td className="whitespace-nowrap">{MONTHS[a.month - 1]} {a.year}</td><td>{a.problem}</td><td>{a.cause}</td><td>{a.countermeasure}</td><td>{a.result}</td>
                <td>{a.owner?.full_name}</td><td className={a.is_overdue ? "font-semibold text-red-700" : ""}>{date(a.due_date)}</td>
                <td><Badge tone={stageTone[a.stage]}>{STAGES[a.stage]}</Badge></td>
                <td onClick={(e) => e.stopPropagation()}>{a.kaizen ? <Link className="link" to={`/kaizen/${a.kaizen}`}>{a.kaizen_code}</Link> : d.can_report && <button className="btn btn-sm" onClick={async () => { await post(`/pdca-actions/${a.id}/to-kaizen/`); refresh(); }}>Escalar a Kaizen</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!d.actions.length && <div className="p-6 text-center text-slate-500">No hay acciones. Abre una cuando un mes no llegue al plan o la gráfica muestre una señal.</div>}
      </Card>

      {dlg === "settings" && <IndicatorSettings initial={ind} onClose={() => setDlg(null)} onSaved={refresh} />}
      {dlg === "data" && (
        <Modal title="Agregar datos" onClose={() => setDlg(null)} footer={<><button className="btn" onClick={() => setDlg(null)}>Cancelar</button><button className="btn btn-primary" onClick={async () => { try { await post(`/indicators/${id}/observations/`, { csv }); setCsv(""); setDlg(null); refresh(); } catch (e) { setErr(e); } }}>Importar</button></>}>
          <Field label="Un dato por línea: fecha,valor[,nota]" hint="Los valores semanales o diarios alimentan la gráfica de control y las columnas semanales del tablero. Si la fecha ya existe, se reemplaza el valor."><textarea className="input font-mono text-xs" rows={10} placeholder={"2026-12-04,27.5\n2026-12-11,26.9"} value={csv} onChange={(e) => setCsv(e.target.value)} /></Field>
        </Modal>
      )}
      {act && (
        <Modal title={act.id ? "Acción PDCA" : "Nueva acción PDCA"} wide onClose={() => setAct(null)}
          footer={<><button className="btn" onClick={() => setAct(null)}>Cancelar</button><button className="btn btn-primary" disabled={!act.problem} onClick={async () => {
            try {
              const body = { ...act, owner_id: act.owner_id ? +act.owner_id : null, due_date: act.due_date || null };
              delete body.owner; delete body.kaizen;
              act.id ? await patch(`/pdca-actions/${act.id}/`, body) : await post("/pdca-actions/", body);
              setAct(null); refresh();
            } catch (e) { setErr(e); }
          }}>Guardar</button></>}>
          <ErrorText error={err} />
          <div className="grid grid-cols-4 gap-3">
            <Field label="Mes"><select className="input" value={act.month} onChange={(e) => setAct({ ...act, month: +e.target.value })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field>
            <Field label="Responsable"><select className="input" value={act.owner_id} onChange={(e) => setAct({ ...act, owner_id: e.target.value })}><option value="">—</option>{rows(users.data).map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></Field>
            <Field label="Fecha límite"><input className="input" type="date" value={act.due_date || ""} onChange={(e) => setAct({ ...act, due_date: e.target.value })} /></Field>
            <Field label="Etapa"><select className="input" value={act.stage} onChange={(e) => setAct({ ...act, stage: e.target.value })}>{["plan", "do", "check", "act", "closed"].map((s) => <option key={s} value={s}>{STAGES[s]}</option>)}</select></Field>
            <Field label="Problema (qué muestran los datos)" className="col-span-4"><textarea className="input" rows={2} value={act.problem} onChange={(e) => setAct({ ...act, problem: e.target.value })} /></Field>
            <Field label="Causa" className="col-span-2"><textarea className="input" rows={3} value={act.cause} onChange={(e) => setAct({ ...act, cause: e.target.value })} /></Field>
            <Field label="Contramedida" className="col-span-2"><textarea className="input" rows={3} value={act.countermeasure} onChange={(e) => setAct({ ...act, countermeasure: e.target.value })} /></Field>
            <Field label="Resultado después de la contramedida (necesario para cerrar)" className="col-span-4"><textarea className="input" rows={2} value={act.result} onChange={(e) => setAct({ ...act, result: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </Page>
  );
}
