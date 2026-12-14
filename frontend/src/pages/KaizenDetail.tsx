import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Download, Plus, Save } from "lucide-react";
import { API, get, patch, post, rows } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ACTION_STATUS, date, dateTime, ECRS, KINDS, money, num, REVIEW, SAVINGS, STAGES, WASTES } from "../lib/format";
import { Badge, Card, ErrorText, Field, Loading, Modal, Page, Rag, SignDialog } from "../components/ui";
import { reviewTone, savingsTone } from "../components/kaizen";

const EDIT_FIELDS = ["kind", "title", "problem", "root_cause", "countermeasure", "waste", "ecrs", "changes_flow", "stage", "due_date", "time_before", "time_after", "time_unit",
  "annual_volume", "labor_rate", "other_savings_annual", "currency", "savings_type", "planned_start", "actual_finish", "budget", "actual_cost", "scope_planned",
  "scope_delivered_pct", "implemented_on", "metric", "standardization", "owner_id"];
const NUMERIC = new Set(["time_before", "time_after", "annual_volume", "scope_delivered_pct", "metric", "owner_id"]);
const PDCA = ["plan", "do", "check", "act", "closed"];

function Steps({ stage }: { stage: string }) {
  const idx = PDCA.indexOf(stage);
  return (
    <div className="flex items-center gap-1">
      {PDCA.map((s, i) => (
        <div key={s} className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${stage === "cancelled" ? "bg-slate-100 text-slate-400" : i < idx ? "bg-navy-100 text-navy" : i === idx ? "bg-navy text-white" : "bg-slate-100 text-slate-500"}`}>
          {i < idx && <Check size={12} />}{STAGES[s]}
        </div>
      ))}
      {stage === "cancelled" && <Badge tone="red">Cancelado</Badge>}
    </div>
  );
}

export default function KaizenDetail() {
  const { id } = useParams();
  const { me, can } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["kaizen", id], queryFn: () => get(`/kaizens/${id}/`) });
  const k = q.data;
  const [f, setF] = useState<any>(null);
  const [err, setErr] = useState<any>(null);
  const [dlg, setDlg] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [vals, setVals] = useState<any>({});
  const [act, setAct] = useState({ description: "", due_date: "", owner_id: "" });
  const users = useQuery({ queryKey: ["directory"], queryFn: () => get("/directory/") });
  const metrics = useQuery({ queryKey: ["metrics", k?.process], queryFn: () => get(`/metrics/?process=${k.process}`), enabled: !!k });
  useEffect(() => { if (k) setF({ ...k, owner_id: k.owner?.id ?? "" }); }, [k?.id, k?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = useMemo(() => k && f && EDIT_FIELDS.some((x) => String(f[x] ?? "") !== String(x === "owner_id" ? k.owner?.id ?? "" : k[x] ?? "")), [k, f]);
  if (q.isLoading || !k || !f) return <Loading />;

  const isReviewer = !!me.is_ci_reviewer || can("admin") || (can("owner") && me.id === k.process_owner_id);
  const canEdit = (can("editor") || k.owner?.id === me.id || k.created_by?.id === me.id || isReviewer) && k.stage !== "closed";
  const locked = k.savings_status === "validated";
  const set = (x: string) => (e: any) => setF({ ...f, [x]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["kaizen", id] }); qc.invalidateQueries({ queryKey: ["kaizens"] }); qc.invalidateQueries({ queryKey: ["dash-imp"] }); };
  const run = async (fn: () => Promise<any>) => { setErr(null); try { await fn(); refresh(); setDlg(null); setComment(""); } catch (e) { setErr(e); } };
  const save = (extra: any = {}) => run(async () => {
    const body: any = {};
    EDIT_FIELDS.forEach((x) => {
      const cur = x === "owner_id" ? k.owner?.id ?? "" : k[x] ?? "";
      if (String(f[x] ?? "") !== String(cur)) body[x] = f[x] === "" ? null : NUMERIC.has(x) ? +f[x] : f[x];
    });
    if (body.time_unit === null) delete body.time_unit;
    await patch(`/kaizens/${id}/`, { ...body, ...extra });
  });
  const input = (x: string, type = "text", props: any = {}) => {
    const { lock, ...rest } = props;
    return <input className="input" type={type} disabled={!canEdit || lock} value={f[x] ?? ""} onChange={set(x)} {...rest} />;
  };
  const area = (x: string, rowsN = 3) => <textarea className="input" rows={rowsN} disabled={!canEdit} value={f[x] ?? ""} onChange={set(x)} />;
  const tc = k.triple_constraint;
  const cur = k.currency;

  return (
    <Page
      title={<span>{k.code} · {k.title}</span>}
      subtitle={<span><Link className="link" to={`/processes/${k.process}?tab=kaizen`}>{k.process_code} {k.process_name}</Link>{k.node_label && ` · paso "${k.node_label}"`} · {KINDS[k.kind]} · abierto por {k.created_by?.full_name} el {date(k.created_at)}</span>}
      actions={
        <>
          {canEdit && <button className="btn btn-primary" disabled={!dirty} onClick={() => save()}><Save size={15} /> {dirty ? "Guardar" : "Guardado"}</button>}
          <a className="btn" href={`${API}/kaizens/${k.id}/pptx/`}><Download size={15} /> Descargar Kaizen (PPT)</a>
        </>
      }
    >
      <ErrorText error={err} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Steps stage={k.stage} />
        <Badge tone={reviewTone[k.review_status]}>Revisión del Black Belt: {REVIEW[k.review_status]}</Badge>
        <Badge tone={savingsTone[k.savings_status]}>Ahorro: {SAVINGS[k.savings_status]}</Badge>
        {k.effectiveness !== "pending" && <Badge tone={k.effectiveness === "effective" ? "green" : "red"}>{k.effectiveness === "effective" ? "Efectividad verificada" : "No efectivo"}</Badge>}
      </div>

      {/* Black Belt review banner */}
      {k.review_status !== "accepted" && k.stage !== "cancelled" && (
        <div className={`mb-4 flex flex-wrap items-center gap-3 rounded border px-4 py-3 text-[13px] ${k.review_status === "returned" ? "border-red-200 bg-red-50" : "border-amber-300 bg-amber-50"}`}>
          {k.review_status === "submitted" && <span><b>Esperando revisión del Black Belt.</b> El Kaizen se queda en Planear hasta que lo acepten.</span>}
          {k.review_status === "returned" && <span><b>Devuelto por {k.reviewed_by?.full_name}:</b> {k.review_comment}</span>}
          <div className="ml-auto flex gap-2">
            {isReviewer && k.review_status === "submitted" && <>
              <button className="btn btn-primary btn-sm" onClick={() => run(() => post(`/kaizens/${id}/review/`, { decision: "accepted", comment }))}>Aceptar</button>
              <button className="btn btn-sm" onClick={() => setDlg("returned")}>Devolver para más información</button>
              <button className="btn btn-danger btn-sm" onClick={() => setDlg("rejected")}>Rechazar</button>
            </>}
            {k.review_status === "returned" && canEdit && <button className="btn btn-primary btn-sm" onClick={() => run(() => post(`/kaizens/${id}/resubmit/`))}>Volver a enviar</button>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="1 · Antecedentes">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Título" className="col-span-2">{input("title")}</Field>
            <Field label="Tipo"><select className="input" disabled={!canEdit} value={f.kind} onChange={set("kind")}>{Object.entries(KINDS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></Field>
            <Field label="Responsable"><select className="input" disabled={!canEdit} value={f.owner_id} onChange={set("owner_id")}>{rows(users.data).map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></Field>
            <Field label="Etapa"><select className="input" disabled={!canEdit} value={f.stage} onChange={set("stage")}>{Object.entries(STAGES).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></Field>
            <Field label="Desperdicio"><select className="input" disabled={!canEdit} value={f.waste} onChange={set("waste")}><option value="">—</option>{Object.entries(WASTES).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></Field>
            <Field label="ECRS"><select className="input" disabled={!canEdit} value={f.ecrs} onChange={set("ecrs")}><option value="">—</option>{Object.entries(ECRS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></Field>
            <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" disabled={!canEdit} checked={!!f.changes_flow} onChange={set("changes_flow")} /> Cambia el flujo</label>
          </div>
        </Card>
        <Card title="2 · Problema y causa raíz">
          <Field label="Problema / condición actual">{area("problem")}</Field>
          <Field label="Causa raíz (5 porqués, Ishikawa)" className="mt-3">{area("root_cause")}</Field>
        </Card>
        <Card title="3 · Contramedida y estandarización">
          <Field label="Contramedida (qué cambia)">{area("countermeasure")}</Field>
          <Field label="Estandarización (Actuar): SOP, instrucción de trabajo, capacitación" className="mt-3">{area("standardization", 2)}</Field>
          {k.revision_number && <div className="mt-2 text-xs text-slate-500">Implementado en la revisión {k.revision_number} del proceso el {date(k.implemented_on)}.</div>}
        </Card>

        <Card title="4 · Ahorros (tiempo y dinero)" actions={k.savings_status === "validated" && <Badge tone="green">Validado por {k.savings_validated_by?.full_name}</Badge>}>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Tiempo antes">{input("time_before", "number", { lock: locked })}</Field>
            <Field label="Tiempo después">{input("time_after", "number", { lock: locked })}</Field>
            <Field label="Unidad"><select className="input" disabled={!canEdit || locked} value={f.time_unit} onChange={set("time_unit")}><option value="min">minutos</option><option value="h">horas</option><option value="d">días (8 h)</option></select></Field>
            <Field label="Veces por año">{input("annual_volume", "number", { lock: locked })}</Field>
            <Field label="Costo de mano de obra / hora">{input("labor_rate", "number", { lock: locked })}</Field>
            <Field label="Moneda"><select className="input" disabled={!canEdit || locked} value={f.currency} onChange={set("currency")}><option>USD</option><option>MXN</option></select></Field>
            <Field label="Otros ahorros / año" hint="Material, scrap, fletes">{input("other_savings_annual", "number", { lock: locked })}</Field>
            <Field label="Tipo de ahorro" className="col-span-2"><select className="input" disabled={!canEdit} value={f.savings_type} onChange={set("savings_type")}><option value="hard">Ahorro duro (impacta el estado de resultados)</option><option value="soft">Ahorro blando (capacidad liberada)</option><option value="avoidance">Costo evitado</option></select></Field>
          </div>
          <table className="tbl mt-3">
            <thead><tr><th /><th className="text-right">Horas / año</th><th className="text-right">Dinero / año</th></tr></thead>
            <tbody>
              <tr><td>Estimado (reportado)</td><td className="text-right tabular-nums">{num(k.est_hours_annual, 0)}</td><td className="text-right tabular-nums">{money(k.est_savings_annual, cur)}</td></tr>
              <tr><td><b>Validado por el Black Belt</b></td><td className="text-right font-semibold tabular-nums">{num(k.validated_hours_annual, 0)}</td><td className="text-right font-semibold tabular-nums">{money(k.validated_savings_annual, cur)}</td></tr>
            </tbody>
          </table>
          {k.savings_notes && <div className="mt-2 rounded bg-slate-50 p-2 text-xs"><b>Notas de validación{k.savings_validated_at ? ` (${dateTime(k.savings_validated_at)})` : ""}:</b> {k.savings_notes}</div>}
          <div className="mt-3 flex flex-wrap gap-2">
            {canEdit && ["not_claimed", "rejected"].includes(k.savings_status) && <button className="btn btn-primary btn-sm" onClick={() => save({ savings_status: "claimed" })}>Reportar ahorro para validación</button>}
            {canEdit && k.savings_status === "claimed" && <button className="btn btn-sm" onClick={() => save({ savings_status: "not_claimed" })}>Retirar reporte</button>}
            {me.is_ci_reviewer && ["claimed", "rejected"].includes(k.savings_status) && <button className="btn btn-primary btn-sm" onClick={() => { setVals({ hours_annual: k.est_hours_annual ?? "", savings_annual: k.est_savings_annual ?? "", notes: "", decision: "validated" }); setDlg("validate"); }}>Validar ahorro (Black Belt)</button>}
            {me.is_ci_reviewer && k.savings_status === "validated" && <button className="btn btn-sm" onClick={() => { setVals({ decision: "claimed", notes: "" }); setDlg("validate"); }}>Reabrir validación</button>}
          </div>
        </Card>

        <Card title="5 · Triple restricción (tiempo, costo, alcance)" actions={tc?.score != null && <span className="text-[13px]">Puntaje <b>{tc.score}</b>/100</span>}>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Inicio planeado">{input("planned_start", "date")}</Field>
            <Field label="Fecha límite">{input("due_date", "date")}</Field>
            <Field label="Fin real">{input("actual_finish", "date")}</Field>
            <Field label={`Presupuesto (${cur})`}>{input("budget", "number")}</Field>
            <Field label={`Costo real (${cur})`}>{input("actual_cost", "number")}</Field>
            <Field label="% de alcance entregado">{input("scope_delivered_pct", "number", { min: 0, max: 100 })}</Field>
            <Field label="Alcance comprometido (un entregable por línea)" className="col-span-3">{area("scope_planned", 3)}</Field>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-[13px]">
            <div className="rounded border p-2"><div className="label">Tiempo</div><Rag status={tc?.time?.status} label={tc?.time?.variance_days == null ? "En plan" : tc.time.variance_days > 0 ? `${tc.time.variance_days} días de retraso` : `${-tc.time.variance_days} días antes`} /></div>
            <div className="rounded border p-2"><div className="label">Costo</div><Rag status={tc?.cost?.status} label={k.cpi == null ? "—" : `CPI ${k.cpi} · ${money(Math.abs(k.cost_variance), cur)} ${k.cost_variance >= 0 ? "abajo" : "arriba"} del presupuesto`} /></div>
            <div className="rounded border p-2"><div className="label">Alcance</div><Rag status={tc?.scope?.status} label={k.scope_delivered_pct == null ? "—" : `${k.scope_delivered_pct}% entregado`} /></div>
          </div>
          {k.roi != null && <div className="mt-2 text-[13px]">Retorno de la inversión: <b>{k.roi}x</b> (ahorro validado / costo real)</div>}
        </Card>

        <Card title="6 · Verificar: efectividad (ISO 9001 10.2.1 d)">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Implementado el" hint="Divide la métrica en antes / después">{input("implemented_on", "date")}</Field>
            <Field label="Métrica a verificar"><select className="input" disabled={!canEdit} value={f.metric ?? ""} onChange={set("metric")}><option value="">—</option>{rows(metrics.data).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
          </div>
          {k.effectiveness !== "pending" && <div className="mt-3 rounded bg-slate-50 p-2 text-[13px]"><b>{k.effectiveness === "effective" ? "Efectivo" : "No efectivo"}</b> · verificado por {k.verified_by?.full_name} el {dateTime(k.verified_at)}<div className="text-xs">{k.effectiveness_notes}</div></div>}
          {isReviewer && k.review_status === "accepted" && k.stage !== "closed" && <button className="btn btn-sm mt-3" onClick={() => { setVals({ effectiveness: "effective", notes: "" }); setDlg("verify"); }}>Registrar verificación de efectividad</button>}
          {k.metric && <div className="mt-2 text-xs"><Link className="link" to={`/processes/${k.process}?tab=metrics`}>Ver la gráfica antes / después y la prueba t</Link></div>}
        </Card>
      </div>

      <Card title="7 · Plan de acción" className="mt-4" bodyClass="p-0">
        <table className="tbl">
          <thead><tr><th>Acción</th><th>Responsable</th><th>Fecha límite</th><th>Estado</th><th>Hecha el</th></tr></thead>
          <tbody>
            {k.actions.map((a: any) => (
              <tr key={a.id}>
                <td>{a.description}</td><td>{a.owner?.full_name || "—"}</td>
                <td className={a.is_overdue ? "font-semibold text-red-700" : ""}>{date(a.due_date)}{a.is_overdue && " (vencida)"}</td>
                <td>
                  <select className="input w-auto py-0.5" disabled={!canEdit && a.owner?.id !== me.id} value={a.status} onChange={(e) => run(() => patch(`/actions/${a.id}/`, { status: e.target.value }))}>
                    {Object.entries(ACTION_STATUS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}
                  </select>
                </td>
                <td>{date(a.completed_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {canEdit && (
          <div className="flex gap-2 border-t p-3">
            <input className="input flex-1" placeholder="Nueva acción" value={act.description} onChange={(e) => setAct({ ...act, description: e.target.value })} />
            <select className="input w-48" value={act.owner_id} onChange={(e) => setAct({ ...act, owner_id: e.target.value })}><option value="">Responsable</option>{rows(users.data).map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>
            <input className="input w-40" type="date" value={act.due_date} onChange={(e) => setAct({ ...act, due_date: e.target.value })} />
            <button className="btn" disabled={!act.description} onClick={() => run(async () => { await post("/actions/", { kaizen: k.id, description: act.description, due_date: act.due_date || null, owner_id: act.owner_id ? +act.owner_id : null }); setAct({ description: "", due_date: "", owner_id: "" }); })}><Plus size={14} /> Agregar</button>
          </div>
        )}
      </Card>

      {(dlg === "returned" || dlg === "rejected") && (
        <Modal title={dlg === "returned" ? "Devolver para más información" : "Rechazar Kaizen"} onClose={() => setDlg(null)}
          footer={<><button className="btn" onClick={() => setDlg(null)}>Cancelar</button><button className="btn btn-primary" disabled={!comment.trim()} onClick={() => run(() => post(`/kaizens/${id}/review/`, { decision: dlg, comment }))}>Enviar</button></>}>
          <ErrorText error={err} />
          <Field label="Comentario para el autor"><textarea className="input" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        </Modal>
      )}
      {dlg === "validate" && (
        <SignDialog title={vals.decision === "claimed" ? "Reabrir validación de ahorro" : "Validar ahorro"} meaning={vals.decision === "validated" ? "Validé estos ahorros anuales con datos" : "Cambié la validación del ahorro"}
          onClose={() => setDlg(null)} onSign={async (password) => { await post(`/kaizens/${id}/validate-savings/`, { ...vals, password }); refresh(); }}>
          {vals.decision !== "claimed" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Decisión" className="col-span-2"><select className="input" value={vals.decision} onChange={(e) => setVals({ ...vals, decision: e.target.value })}><option value="validated">Validado</option><option value="rejected">No validado</option></select></Field>
              {vals.decision === "validated" && <><Field label="Horas / año"><input className="input" type="number" value={vals.hours_annual} onChange={(e) => setVals({ ...vals, hours_annual: e.target.value })} /></Field>
                <Field label={`Ahorro / año (${cur})`}><input className="input" type="number" value={vals.savings_annual} onChange={(e) => setVals({ ...vals, savings_annual: e.target.value })} /></Field></>}
            </div>
          )}
          <Field label="Cómo se verificó (fuente de datos, periodo, supuestos)" className="mt-3"><textarea className="input" rows={3} value={vals.notes} onChange={(e) => setVals({ ...vals, notes: e.target.value })} /></Field>
        </SignDialog>
      )}
      {dlg === "verify" && (
        <SignDialog title="Verificación de efectividad" meaning="Verifiqué la efectividad de esta mejora" onClose={() => setDlg(null)}
          onSign={async (password) => { await post(`/kaizens/${id}/verify/`, { ...vals, password }); refresh(); }}>
          <Field label="Resultado"><select className="input" value={vals.effectiveness} onChange={(e) => setVals({ ...vals, effectiveness: e.target.value })}><option value="effective">Efectivo</option><option value="not_effective">No efectivo</option><option value="pending">Pendiente (deshacer)</option></select></Field>
          <Field label="Evidencia" className="mt-3"><textarea className="input" rows={3} value={vals.notes} onChange={(e) => setVals({ ...vals, notes: e.target.value })} /></Field>
        </SignDialog>
      )}
    </Page>
  );
}
