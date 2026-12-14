import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FilePlus2, Printer, Save, Send, Undo2 } from "lucide-react";
import { BASE, get, patch, post, rows } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { date, REV_STATES, REVIEW } from "../../lib/format";
import { Badge, Card, ErrorText, Field, Modal, SignDialog, stateTone } from "../../components/ui";
import { NewKaizenModal, ProposeModal, reviewTone } from "../../components/kaizen";
import FlowEditor from "../../editor/FlowEditor";

const PROPOSAL_STATUS: Record<string, string> = { open: "Abierta", accepted: "Aceptada", rejected: "Rechazada" };
const EMPTY_MAP = { lanes: [{ id: "l1", name: "Rol 1", rows: 1 }], nodes: [], links: [] };

function Sipoc({ sipoc, editable, onChange }: { sipoc: any; editable: boolean; onChange: (s: any) => void }) {
  const rws = sipoc?.rows?.length ? sipoc.rows : [{ s: "", i: "", o: "", c: "" }];
  const set = (i: number, k: string, v: string) => onChange({ ...sipoc, rows: rws.map((r: any, j: number) => (j === i ? { ...r, [k]: v } : r)) });
  const cell = (r: any, i: number, k: string) =>
    editable ? <input className="w-full border-0 bg-transparent px-1 py-0.5 text-[13px] focus:bg-yellow-50 focus:outline-none" value={r[k] || ""} onChange={(e) => set(i, k, e.target.value)} /> : <span>{r[k]}</span>;
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[560px] border-collapse text-[13px]">
      <thead>
        <tr className="bg-navy text-white">{["Proveedores", "Entradas", "Proceso", "Salidas", "Clientes"].map((h) => <th key={h} className="border border-navy-700 px-2 py-1.5 text-left font-semibold">{h}</th>)}</tr>
      </thead>
      <tbody>
        {rws.map((r: any, i: number) => (
          <tr key={i}>
            <td className="border border-slate-300 px-2 py-1">{cell(r, i, "s")}</td>
            <td className="border border-slate-300 px-2 py-1">{cell(r, i, "i")}</td>
            {i === 0 && (
              <td rowSpan={rws.length} className="border border-slate-300 bg-navy-50 px-2 py-1 text-center align-middle font-semibold text-navy">
                {editable ? <input className="w-full border-0 bg-transparent text-center font-semibold focus:outline-none" value={sipoc?.process || ""} onChange={(e) => onChange({ ...sipoc, process: e.target.value })} /> : sipoc?.process}
              </td>
            )}
            <td className="border border-slate-300 px-2 py-1">{cell(r, i, "o")}</td>
            <td className="border border-slate-300 px-2 py-1">{cell(r, i, "c")}</td>
          </tr>
        ))}
        {editable && (
          <tr><td colSpan={5} className="pt-1">
            <button className="btn btn-sm" onClick={() => onChange({ ...sipoc, rows: [...rws, { s: "", i: "", o: "", c: "" }] })}>+ Fila</button>
            {rws.length > 1 && <button className="btn btn-sm ml-1" onClick={() => onChange({ ...sipoc, rows: rws.slice(0, -1) })}>− Quitar última fila</button>}
          </td></tr>
        )}
      </tbody>
    </table></div>
  );
}

export default function FlowTab({ proc }: { proc: any }) {
  const { me, can } = useAuth();
  const qc = useQueryClient();
  const nav = useNavigate();
  const working = proc.revisions.find((r: any) => r.state === "draft" || r.state === "in_review");
  const approved = proc.revisions.find((r: any) => r.state === "approved");
  const [revId, setRevId] = useState<number | null>((me.authenticated && working?.id) || approved?.id || proc.revisions[0]?.id || null);
  const [which, setWhich] = useState<"asis" | "tobe">("asis");
  const [content, setContent] = useState<any>(null);
  const [dirty, setDirty] = useState(false);
  const [sel, setSel] = useState<any>(null);
  const [dlg, setDlg] = useState<string | null>(null);
  const [err, setErr] = useState<any>(null);
  const [summary, setSummary] = useState("");
  const [comment, setComment] = useState("");
  const [kzIds, setKzIds] = useState<number[]>([]);

  useEffect(() => {
    const w = proc.revisions.find((r: any) => r.state === "draft" || r.state === "in_review");
    if (!proc.revisions.some((r: any) => r.id === revId)) setRevId((me.authenticated && w?.id) || approved?.id || null);
  }, [proc.revisions]); // eslint-disable-line react-hooks/exhaustive-deps

  const revQ = useQuery({ queryKey: ["revision", revId], queryFn: () => get(`/revisions/${revId}/`), enabled: !!revId });
  const rev = revQ.data;
  useEffect(() => {
    if (rev) {
      setContent(rev.content);
      setDirty(false);
      setSummary(rev.change_summary || "");
    }
  }, [rev?.id, rev?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const authed = me.authenticated;
  const failures = useQuery({ queryKey: ["failures", proc.id], queryFn: () => get(`/failures/?process=${proc.id}`), enabled: authed });
  const proposals = useQuery({ queryKey: ["proposals", proc.id], queryFn: () => get(`/proposals/?process=${proc.id}`), enabled: authed });
  const docs = useQuery({ queryKey: ["documents", proc.id], queryFn: () => get(`/documents/?process=${proc.id}`) });
  const kaizens = useQuery({ queryKey: ["kaizens", { process: proc.id }], queryFn: () => get(`/kaizens/?process=${proc.id}`), enabled: authed });
  const allProcs = useQuery({ queryKey: ["process-list"], queryFn: () => get("/processes/") });

  const badges = useMemo(() => {
    const b: Record<string, any> = {};
    const g = (id: string) => (b[id] ||= { failures: 0, proposals: 0, docs: 0, kaizens: [] as string[] });
    rows(failures.data).forEach((f: any) => f.node_id && f.status !== "closed" && g(f.node_id).failures++);
    rows(proposals.data).forEach((p: any) => p.node_id && p.status === "open" && g(p.node_id).proposals++);
    rows(docs.data).forEach((d: any) => d.node_id && g(d.node_id).docs++);
    rows(kaizens.data).forEach((k: any) => k.node_id && !["closed", "cancelled"].includes(k.stage) && g(k.node_id).kaizens.push(k.code));
    return b;
  }, [failures.data, proposals.data, docs.data, kaizens.data]);
  const procOptions = useMemo(() => rows(allProcs.data).map((p: any) => ({ id: p.id, code: p.code, name: p.name })), [allProcs.data]);

  if (!revId) return <div className="text-slate-500">No hay revisión que mostrar.</div>;
  if (!rev || !content) return <div className="text-slate-500">Cargando flujo…</div>;

  const isDraft = rev.state === "draft";
  const isReview = rev.state === "in_review";
  const canEdit = isDraft && can("editor");
  const isReviewer = me.is_ci_reviewer || can("admin") || (can("owner") && proc.owner?.id === me.id) || proc.can_review;
  const map = content[which] || (which === "tobe" ? null : EMPTY_MAP);
  const unit = content.unit || "days";

  const upd = (c: any) => { setContent(c); setDirty(true); };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["process", String(proc.id)] });
    qc.invalidateQueries({ queryKey: ["revision", revId] });
    qc.invalidateQueries({ queryKey: ["dash-imp"] });
    qc.invalidateQueries({ queryKey: ["tree"] });
  };
  const run = async (fn: () => Promise<any>) => {
    setErr(null);
    try { await fn(); refresh(); setDlg(null); } catch (e) { setErr(e); }
  };
  const save = () => run(async () => { await patch(`/revisions/${revId}/`, { content, change_summary: summary }); setDirty(false); });
  const nodeRecords = (id: string) => ({
    failures: rows(failures.data).filter((f: any) => f.node_id === id),
    proposals: rows(proposals.data).filter((p: any) => p.node_id === id),
    docs: rows(docs.data).filter((d: any) => d.node_id === id),
    kaizens: rows(kaizens.data).filter((k: any) => k.node_id === id),
  });
  const rec = sel ? nodeRecords(sel.id) : null;

  return (
    <div>
      <ErrorText error={err} />
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <select className="input w-auto" value={revId} onChange={(e) => { if (!dirty || confirm("¿Descartar los cambios sin guardar?")) setRevId(+e.target.value); }}>
          {proc.revisions.map((r: any) => <option key={r.id} value={r.id}>Revisión {r.number} · {REV_STATES[r.state] || r.state}</option>)}
        </select>
        <Badge tone={stateTone[rev.state]}>{(REV_STATES[rev.state] || rev.state).toUpperCase()}</Badge>
        <div className="ml-2 inline-flex overflow-hidden rounded border border-slate-300">
          {(["asis", "tobe"] as const).map((w) => (
            <button key={w} onClick={() => setWhich(w)} className={`px-3 py-1.5 text-[13px] ${which === w ? "bg-navy text-white" : "bg-white hover:bg-slate-50"}`}>{w === "asis" ? "Flujo actual" : "Flujo propuesto"}</button>
          ))}
        </div>
        {canEdit && (
          <select className="input w-auto" value={unit} onChange={(e) => upd({ ...content, unit: e.target.value })} title="Unidad de tiempo">
            <option value="min">Minutos</option><option value="h">Horas</option><option value="days">Días</option>
          </select>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {canEdit && <button className="btn btn-primary" disabled={!dirty} onClick={save}><Save size={15} /> {dirty ? "Guardar borrador" : "Guardado"}</button>}
          {canEdit && <button className="btn" onClick={() => setDlg("submit")}><Send size={15} /> Enviar a aprobación</button>}
          {isReview && isReviewer && <button className="btn btn-primary" onClick={() => setDlg("approve")}><CheckCircle2 size={15} /> Aprobar</button>}
          {isReview && isReviewer && <button className="btn" onClick={() => setDlg("return")}><Undo2 size={15} /> Devolver</button>}
          {!working && can("editor") && <button className="btn" onClick={() => setDlg("newrev")}><FilePlus2 size={15} /> Cambiar este flujo</button>}
          <button className="btn" onClick={() => window.open(`${BASE}/print/process/${proc.id}?rev=${revId}`, "_blank")}><Printer size={15} /> Imprimir / PDF</button>
        </div>
      </div>
      {rev.review_comment && rev.state === "draft" && <div className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-[13px]"><b>Devuelta por el revisor:</b> {rev.review_comment}</div>}
      {isReview && <div className="mb-3 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-[13px]">Enviada por {rev.submitted_by?.full_name} el {date(rev.submitted_at)}: <i>{rev.change_summary}</i>. {isReviewer ? "Revisa los cambios en la pestaña Revisiones y luego aprueba o devuelve." : "Esperando al responsable del proceso o a un Black Belt."}</div>}

      <Card title="SIPOC" className="mb-3">
        <Sipoc sipoc={content.sipoc} editable={canEdit} onChange={(s) => upd({ ...content, sipoc: s })} />
      </Card>

      <div className="grid grid-cols-1 gap-3">
        <div className="card overflow-hidden p-0">
          {map ? (
            <FlowEditor mapKey={`${rev.id}-${which}-${rev.updated_at}`} map={map} readOnly={!canEdit} unit={unit} processes={procOptions} processId={proc.id}
              badges={badges} onChange={(m) => upd({ ...content, [which]: m })} onSelect={setSel} onDrill={(id) => nav(`/processes/${id}`)} />
          ) : (
            <div className="p-8 text-center text-slate-500">
              Esta revisión no tiene flujo propuesto.
              {canEdit && <div className="mt-3"><button className="btn btn-primary" onClick={() => upd({ ...content, tobe: JSON.parse(JSON.stringify(content.asis || EMPTY_MAP)) })}>Empezar el flujo propuesto con una copia del actual</button></div>}
            </div>
          )}
        </div>
        {authed && (
          <Card title={sel ? `Registros del paso · ${sel.text}` : "Registros del paso"} bodyClass="p-3 text-[13px]">
            {!sel ? (
              <p className="text-slate-500">Haz clic en una figura para ver sus fallas, propuestas de mejora, SOPs y Kaizens. Cualquiera puede proponer una mejora en un paso; el responsable del proceso o un Black Belt la revisa.</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-5">
                <div className="flex flex-col gap-1.5">
                  <button className="btn btn-sm btn-primary" onClick={() => setDlg("propose")}>Proponer mejora</button>
                  <button className="btn btn-sm" onClick={() => setDlg("kaizen")}>Nuevo Kaizen</button>
                  <button className="btn btn-sm" onClick={() => nav(`/processes/${proc.id}?tab=failures&node=${sel.id}`)}>Registrar falla</button>
                </div>
                <section>
                  <div className="label">Propuestas de mejora ({rec!.proposals.length})</div>
                  {rec!.proposals.map((p: any) => (
                    <div key={p.id} className="mb-1.5 rounded border border-slate-200 p-2">
                      <div>{p.text}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                        <Badge tone={p.status === "open" ? "amber" : p.status === "rejected" ? "red" : "green"}>{PROPOSAL_STATUS[p.status] || p.status}</Badge>
                        {p.changes_flow && <Badge tone="blue">Cambia el flujo</Badge>}
                        {p.created_by?.full_name} · {date(p.created_at)}
                        {p.kaizen_code && <Link className="link" to={`/kaizen/${p.kaizen}`}>{p.kaizen_code}</Link>}
                      </div>
                      {p.review_comment && <div className="mt-1 text-xs italic">Revisor: {p.review_comment}</div>}
                    </div>
                  ))}
                </section>
                <section>
                  <div className="label">Kaizens ({rec!.kaizens.length})</div>
                  {rec!.kaizens.map((k: any) => (
                    <div key={k.id} className="mb-1"><Link className="link" to={`/kaizen/${k.id}`}>{k.code}</Link> {k.title} <Badge tone={reviewTone[k.review_status]}>{REVIEW[k.review_status]}</Badge></div>
                  ))}
                </section>
                <section>
                  <div className="label">SOP / documentos ({rec!.docs.length})</div>
                  {rec!.docs.map((d: any) => (
                    <div key={d.id} className="mb-1">{d.current?.url ? <a className="link" href={d.current.url}>{d.code}</a> : d.code} {d.title} {d.current && <span className="text-xs text-slate-500">v{d.current.number}</span>}</div>
                  ))}
                  <button className="btn btn-sm mt-1" onClick={() => nav(`/processes/${proc.id}?tab=documents&node=${sel.id}`)}>Agregar SOP para este paso</button>
                </section>
                <section>
                  <div className="label">Fallas ({rec!.failures.length})</div>
                  {rec!.failures.slice(0, 6).map((f: any) => (
                    <div key={f.id} className="mb-1 flex gap-2">
                      <span className="whitespace-nowrap text-xs text-slate-500">{date(f.occurred_on)}</span>
                      <span>{f.description}</span>
                    </div>
                  ))}
                </section>
              </div>
            )}
          </Card>
        )}
      </div>

      {dlg === "submit" && (
        <Modal title="Enviar revisión a aprobación" onClose={() => setDlg(null)}
          footer={<><button className="btn" onClick={() => setDlg(null)}>Cancelar</button><button className="btn btn-primary" disabled={!summary.trim()} onClick={() => run(async () => { await patch(`/revisions/${revId}/`, { content, change_summary: summary }); await post(`/revisions/${revId}/submit/`, { change_summary: summary }); })}>Enviar</button></>}>
          <ErrorText error={err} />
          <Field label="Qué cambió y por qué (lo ve el revisor y queda en el historial)"><textarea className="input" rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
        </Modal>
      )}
      {dlg === "return" && (
        <Modal title="Regresar la revisión a borrador" onClose={() => setDlg(null)}
          footer={<><button className="btn" onClick={() => setDlg(null)}>Cancelar</button><button className="btn btn-primary" disabled={!comment.trim()} onClick={() => run(() => post(`/revisions/${revId}/reject/`, { comment }))}>Devolver</button></>}>
          <ErrorText error={err} />
          <Field label="Qué hay que cambiar"><textarea className="input" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        </Modal>
      )}
      {dlg === "approve" && (
        <SignDialog title={`Aprobar revisión ${rev.number}`} meaning="Apruebo esta revisión del proceso como la versión controlada" confirmLabel="Aprobar y firmar"
          onClose={() => setDlg(null)} onSign={async (password) => { await post(`/revisions/${revId}/approve/`, { password, comment, kaizen_ids: kzIds }); refresh(); }}>
          <Field label="Comentario (opcional)"><input className="input" value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
          {rows(kaizens.data).filter((k: any) => k.changes_flow && !k.implemented_in_revision).length > 0 && (
            <div className="mt-3">
              <div className="label">Kaizens que implementa esta revisión</div>
              {rows(kaizens.data).filter((k: any) => k.changes_flow && !k.implemented_in_revision).map((k: any) => (
                <label key={k.id} className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={kzIds.includes(k.id)} onChange={(e) => setKzIds(e.target.checked ? [...kzIds, k.id] : kzIds.filter((x) => x !== k.id))} /> {k.code} {k.title}
                </label>
              ))}
            </div>
          )}
        </SignDialog>
      )}
      {dlg === "newrev" && (
        <Modal title="Iniciar una nueva revisión" onClose={() => setDlg(null)}
          footer={<>
            <button className="btn" onClick={() => setDlg(null)}>Cancelar</button>
            {content.tobe && <button className="btn" onClick={() => run(async () => { const r = await post(`/processes/${proc.id}/new-revision/`, { promote_tobe: true }); setRevId(r.id); })}>Partir del flujo propuesto</button>}
            <button className="btn btn-primary" onClick={() => run(async () => { const r = await post(`/processes/${proc.id}/new-revision/`, {}); setRevId(r.id); })}>Copiar el flujo aprobado</button>
          </>}>
          <ErrorText error={err} />
          <p>Se crea una copia en borrador. Edítala y luego envíala a aprobación. La revisión aprobada sigue vigente hasta que se apruebe la nueva.</p>
        </Modal>
      )}
      {dlg === "propose" && sel && <ProposeModal processId={proc.id} node={sel} onClose={() => setDlg(null)} />}
      {dlg === "kaizen" && <NewKaizenModal process={proc} node={sel} onClose={() => setDlg(null)} />}
    </div>
  );
}
