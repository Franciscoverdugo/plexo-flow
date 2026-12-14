import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, MoveHorizontal } from "lucide-react";
import { get, qs } from "../lib/api";
import { dateTime, MONTHS } from "../lib/format";
import { Badge, Card, Empty, Kpi, Loading } from "./ui";

export const STATUS_BG: Record<string, string> = { green: "bg-[#C6E0B4] text-[#1E4620]", amber: "bg-[#FFE699] text-[#5C4400]", red: "bg-[#F4B6B0] text-[#6B1410]" };
export const STATUS_LETTER: Record<string, string> = { green: "V", amber: "A", red: "R" };

export function fmtVal(v: any, dec = 1) {
  if (v === null || v === undefined || v === "") return "";
  return Number(v).toLocaleString("es-MX", { maximumFractionDigits: dec, minimumFractionDigits: 0 });
}

export function DirIcon({ d }: { d: string }) {
  if (d === "up") return <span title="Más alto es mejor" className="inline-flex"><ArrowUp size={14} /></span>;
  if (d === "down") return <span title="Más bajo es mejor" className="inline-flex"><ArrowDown size={14} /></span>;
  return <span title="Dentro de un rango" className="inline-flex"><MoveHorizontal size={14} /></span>;
}

export const VERDICT: Record<string, [string, string, string]> = {
  in_control: ["green", "Bajo control y en meta", "Sin señales de causa especial y ningún indicador en rojo este mes."],
  stable_off_target: ["amber", "Estable pero fuera de meta", "El proceso es predecible, pero algunos indicadores no llegan al plan: hay que cambiar el sistema (Kaizen / A3)."],
  out_of_control: ["red", "Fuera de control", "Al menos un indicador muestra señales de causa especial: encuentra y elimina la causa asignable (PDCA)."],
};

const FLAG_TONE: Record<string, string> = { red_twice: "red", out_of_control: "red", no_countermeasure: "amber", covered: "gray", not_judged: "gray" };

export default function ScorecardView({ processId, title }: { processId?: number; title?: string }) {
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [allWeeks, setAllWeeks] = useState(false);
  const q = useQuery({ queryKey: ["scorecard", processId, year], queryFn: () => get("/control/scorecard/" + qs({ process: processId, year })) });
  if (q.isLoading || !q.data) return <Loading />;
  const d = q.data;
  const s = d.summary;
  const maxWeek = Math.max(0, ...d.groups.flatMap((g: any) => g.sub_areas.flatMap((x: any) => x.indicators.flatMap((r: any) => Object.keys(r.weeks).map(Number)))));
  const weeks = Array.from({ length: maxWeek }, (_, i) => i + 1).filter((w) => allWeeks || w > maxWeek - 12);
  const v = d.verdict ? VERDICT[d.verdict] : null;
  const cell = "border border-slate-300 px-1.5 py-1";
  const head = "border border-[#0B3A5C] bg-[#0F4C75] px-1.5 py-1.5 text-[11px] font-semibold text-white";
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center gap-3">
        {v && (
          <div className={`flex items-center gap-3 rounded border px-4 py-2 ${v[0] === "green" ? "border-green-300 bg-green-50" : v[0] === "amber" ? "border-amber-300 bg-amber-50" : "border-red-300 bg-red-50"}`}>
            <span className={`h-3 w-3 rounded-full ${v[0] === "green" ? "bg-green-600" : v[0] === "amber" ? "bg-amber-500" : "bg-red-600"}`} />
            <div><div className="font-semibold">{title ? `${title}: ` : ""}{v[1]}</div><div className="text-xs text-slate-600">{v[2]}</div></div>
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={allWeeks} onChange={(e) => setAllWeeks(e.target.checked)} /> Todas las semanas</label>
          <select className="input w-24" value={year} onChange={(e) => setYear(+e.target.value)}>{[0, 1, 2].map((i) => <option key={i}>{new Date().getFullYear() - i}</option>)}</select>
          <button className="btn" onClick={() => window.print()}>Imprimir / PDF</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Kpi label="Indicadores" value={s.indicators} />
        <Kpi label="En verde este mes" value={s.green} tone="green" />
        <Kpi label="En amarillo" value={s.amber} tone={s.amber ? "amber" : undefined} />
        <Kpi label="En rojo" value={s.red} tone={s.red ? "red" : undefined} />
        <Kpi label="Bajo control estadístico" value={`${s.in_control} / ${s.indicators}`} tone={s.out_of_control ? "red" : "green"} sub={s.out_of_control ? `${s.out_of_control} con señales` : "Sin señales"} />
        <Kpi label="Acciones PDCA abiertas" value={s.open_actions} sub={s.overdue_actions ? `${s.overdue_actions} vencidas` : "Ninguna vencida"} tone={s.overdue_actions ? "red" : undefined} />
        <Kpi label="En verde en el año" value={`${s.ytd_green} / ${s.indicators}`} />
      </div>

      {!d.groups.length ? <Empty>Todavía no hay indicadores. Define los KPI de este proceso en la lista de Indicadores.</Empty> : (
        <section className="card overflow-x-auto p-3">
          <div className="mb-2 bg-black px-3 py-1 text-center text-[13px] font-bold tracking-wide text-white">TABLERO DE INDICADORES {d.process ? `· ${d.process.code} ${d.process.name.toUpperCase()}` : ""} · {d.year}</div>
          <table className="border-collapse text-[12px]">
            <thead>
              <tr>
                <th className={head} colSpan={2} />
                <th className={`${head} min-w-[230px]`}>Indicador</th>
                <th className={head}>Responsable</th>
                <th className={head}>Última actualización</th>
                <th className="w-2" />
                <th className={head}>Año actual</th><th className={head}>Año anterior</th><th className={head}>Meta</th><th className={head}>Dir.</th><th className={head}>Control</th>
                <th className="w-2" />
                {MONTHS.map((m) => <th key={m} className={`${head} w-[54px]`}>{m}</th>)}
                <th className="w-2" />
                {weeks.map((w) => <th key={w} className={`${head} w-[44px]`}>S{w}</th>)}
              </tr>
            </thead>
            <tbody>
              {d.groups.map((g: any) => {
                const areaRows = g.sub_areas.reduce((n: number, x: any) => n + x.indicators.length, 0);
                return (
                  <Fragment key={g.area}>
                    {g.sub_areas.map((sa: any, si: number) => sa.indicators.map((r: any, ri: number) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        {si === 0 && ri === 0 && <td rowSpan={areaRows} className="border border-[#0B3A5C] bg-[#0F4C75] px-1 text-center text-[11px] font-bold uppercase text-white [writing-mode:vertical-rl] rotate-180">{g.area}</td>}
                        {ri === 0 && <td rowSpan={sa.indicators.length} className="border border-[#0B3A5C] bg-[#1B5E8C] px-1 text-center text-[10.5px] font-semibold text-white [writing-mode:vertical-rl] rotate-180">{sa.name || "—"}</td>}
                        <td className={`${cell} bg-[#0F4C75] text-white`}><Link to={`/indicators/${r.id}`} className="hover:underline">{r.code && <span className="mr-1 opacity-70">{r.code}</span>}{r.name}{r.unit && <span className="opacity-70"> ({r.unit})</span>}</Link>{!!r.process_code && d.process && r.process !== d.process.id && <div className="text-[10px] opacity-70">{r.process_code} {r.process_name}</div>}</td>
                        <td className={`${cell} bg-[#0F4C75] text-center text-white`}>{r.owner}</td>
                        <td className={`${cell} bg-[#0F4C75] text-center text-[11px] text-white`}>{r.last_update ? dateTime(r.last_update).split(",").slice(0, 2).join(",") : ""}</td>
                        <td />
                        <td className={`${cell} text-center font-semibold tabular-nums ${r.ytd.status ? STATUS_BG[r.ytd.status] : ""}`}>{fmtVal(r.ytd.actual, r.decimals)}</td>
                        <td className={`${cell} text-center tabular-nums`}>{fmtVal(r.previous_year, r.decimals)}</td>
                        <td className={`${cell} text-center tabular-nums`}>{r.direction === "range" ? `${fmtVal(r.range_low)}–${fmtVal(r.range_high)}` : fmtVal(r.target, r.decimals)}</td>
                        <td className={`${cell} text-center`}><DirIcon d={r.direction} /></td>
                        <td className={`${cell} text-center`} title={r.control.message}>
                          {r.control.in_control === null ? "—" : r.control.in_control ? <span className="text-green-700">● Estable</span> : <span className="font-semibold text-red-700">▲ Señales</span>}
                        </td>
                        <td />
                        {r.months.map((m: any) => (
                          <td key={m.month} title={m.judged ? `Plan ${fmtVal(m.plan, r.decimals)} · real ${fmtVal(m.actual, r.decimals)} · ${m.performance}%${m.comment ? `\n${m.comment}` : ""}` : "Sin evaluar"}
                            className={`${cell} text-center tabular-nums ${m.status ? STATUS_BG[m.status] : ""}`}>
                            {fmtVal(m.actual, r.decimals)}{m.comment && <span className="ml-0.5 align-super text-[8px]">●</span>}
                          </td>
                        ))}
                        <td />
                        {weeks.map((w) => <td key={w} className={`${cell} text-center tabular-nums text-[11px]`}>{fmtVal(r.weeks[w], r.decimals)}</td>)}
                      </tr>
                    )))}
                    <tr><td colSpan={25 + weeks.length} className="h-2" /></tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <div className="mt-2 text-[11px] text-slate-500">
            Color del mes: V (verde) en 100% del plan o más, A (amarillo) en 90% o más, R (rojo) abajo de eso. En indicadores donde más bajo es mejor se usa plan ÷ real; en indicadores de rango, dentro del rango es 100%.
            Los meses en blanco todavía no se evalúan. ● = comentario de causa / contramedida. Control: gráfica de individuales, reglas de Western Electric sobre los últimos 8 puntos. Haz clic en un indicador para ver su gráfica de control, plan contra real y bitácora PDCA.
          </div>
        </section>
      )}

      {!!d.exceptions.length && (
        <Card title="Revisión mensual: excepciones a discutir" bodyClass="p-0">
          <table className="tbl">
            <thead><tr><th>Indicador</th><th>Responsable</th><th>Este mes</th><th>Mes anterior</th><th>Alerta</th><th>Comentario del mes</th></tr></thead>
            <tbody>
              {d.exceptions.map((e: any, i: number) => (
                <tr key={i}>
                  <td><Link className="link" to={`/indicators/${e.id}`}>{e.name}</Link><div className="text-xs text-slate-500">{e.process_code}</div></td>
                  <td>{e.owner}</td>
                  <td>{e.this ? <span className={`inline-block w-6 rounded text-center text-xs font-bold ${STATUS_BG[e.this]}`}>{STATUS_LETTER[e.this]}</span> : "—"}</td>
                  <td>{e.last ? <span className={`inline-block w-6 rounded text-center text-xs font-bold ${STATUS_BG[e.last]}`}>{STATUS_LETTER[e.last]}</span> : "—"}</td>
                  <td><Badge tone={FLAG_TONE[e.flag]}>{e.text}</Badge></td>
                  <td className="max-w-[420px] text-xs">{e.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
