import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post, rows } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date, KINDS, money, REVIEW, SAVINGS } from "../lib/format";
import { Badge, Card, ErrorText, Field, Modal } from "../components/ui";
import { reviewTone, savingsTone } from "../components/kaizen";
import { Page } from "../components/ui";

export default function ReviewQueue() {
  const { me, can } = useAuth();
  const qc = useQueryClient();
  const reviewer = !!me.is_ci_reviewer || can("owner");
  const submitted = useQuery({ queryKey: ["kaizens", "submitted"], queryFn: () => get("/kaizens/?review_status=submitted") });
  const claimed = useQuery({ queryKey: ["kaizens", "claimed"], queryFn: () => get("/kaizens/?savings_status=claimed") });
  const proposals = useQuery({ queryKey: ["proposals", "open"], queryFn: () => get("/proposals/?status=open") });
  const revisions = useQuery({ queryKey: ["revisions", "in_review"], queryFn: () => get("/revisions/?state=in_review") });
  const mine = useQuery({ queryKey: ["kaizens", "mine"], queryFn: () => get(`/kaizens/?owner=${me.id}`), enabled: !reviewer });
  const [dlg, setDlg] = useState<any>(null);
  const [comment, setComment] = useState("");
  const [err, setErr] = useState<any>(null);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["kaizens"] }); qc.invalidateQueries({ queryKey: ["proposals"] }); qc.invalidateQueries({ queryKey: ["dash-imp"] }); };
  const decide = async (url: string, decision: string, c = "") => {
    setErr(null);
    try { await post(url, { decision, comment: c }); refresh(); setDlg(null); setComment(""); } catch (e) { setErr(e); }
  };

  if (!reviewer) {
    const myProps = rows(proposals.data).filter((p: any) => p.created_by?.id === me.id);
    return (
      <Page title="Mis propuestas" subtitle="Las mejoras que propusiste y cómo va su revisión con el Black Belt.">
        <Card title="Mis Kaizens" bodyClass="p-0">
          <table className="tbl"><thead><tr><th>Kaizen</th><th>Proceso</th><th>Revisión</th><th>Ahorro</th></tr></thead>
            <tbody>{rows(mine.data).map((k: any) => (
              <tr key={k.id}><td><Link className="link" to={`/kaizen/${k.id}`}>{k.code}</Link> {k.title}</td><td>{k.process_code}</td>
                <td><Badge tone={reviewTone[k.review_status]}>{REVIEW[k.review_status]}</Badge>{k.review_comment && <div className="text-xs italic">{k.review_comment}</div>}</td>
                <td><Badge tone={savingsTone[k.savings_status]}>{SAVINGS[k.savings_status]}</Badge></td></tr>
            ))}</tbody></table>
          {!rows(mine.data).length && <div className="p-4 text-slate-500">Todavía no tienes Kaizens. Propón una mejora desde cualquier paso de un proceso.</div>}
        </Card>
        <Card title="Mis propuestas abiertas" className="mt-4" bodyClass="p-0">
          <table className="tbl"><tbody>{myProps.map((p: any) => <tr key={p.id}><td><Link className="link" to={`/processes/${p.process}`}>{p.process_code}</Link> · {p.node_label}</td><td>{p.text}</td><td>{date(p.created_at)}</td></tr>)}</tbody></table>
          {!myProps.length && <div className="p-4 text-slate-500">No tienes propuestas abiertas.</div>}
        </Card>
      </Page>
    );
  }

  return (
    <Page title="Pendientes de revisión (Black Belt)" subtitle="Todo lo que espera una decisión: Kaizens nuevos, ahorros por validar, propuestas de mejora y revisiones de flujo.">
      <ErrorText error={err} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title={`Kaizens por revisar (${rows(submitted.data).length})`} bodyClass="p-0">
          <table className="tbl">
            <tbody>
              {rows(submitted.data).map((k: any) => (
                <tr key={k.id}>
                  <td><Link className="link font-semibold" to={`/kaizen/${k.id}`}>{k.code}</Link> {k.title}
                    <div className="text-xs text-slate-500">{k.process_code} · {KINDS[k.kind]} · de {k.created_by?.full_name} · {date(k.created_at)}</div>
                    {k.problem && <div className="mt-1 text-xs">{k.problem}</div>}</td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn btn-primary btn-sm" onClick={() => decide(`/kaizens/${k.id}/review/`, "accepted")}>Aceptar</button>
                    <button className="btn btn-sm ml-1" onClick={() => setDlg({ url: `/kaizens/${k.id}/review/`, decision: "returned", title: `Devolver ${k.code}` })}>Devolver</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows(submitted.data).length && <div className="p-4 text-slate-500">Nada pendiente.</div>}
        </Card>
        <Card title={`Ahorros por validar (${rows(claimed.data).length})`} bodyClass="p-0">
          <table className="tbl">
            <tbody>
              {rows(claimed.data).map((k: any) => (
                <tr key={k.id}>
                  <td><Link className="link font-semibold" to={`/kaizen/${k.id}`}>{k.code}</Link> {k.title}<div className="text-xs text-slate-500">{k.process_code} · {k.owner?.full_name}</div></td>
                  <td className="text-right tabular-nums">{money(k.est_savings_annual, k.currency)}<div className="text-xs text-slate-500">{k.est_hours_annual ?? "—"} h / año reportadas</div></td>
                  <td className="text-right"><Link className="btn btn-sm" to={`/kaizen/${k.id}`}>Validar</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows(claimed.data).length && <div className="p-4 text-slate-500">Nada pendiente.</div>}
        </Card>
        <Card title={`Propuestas de mejora en pasos del proceso (${rows(proposals.data).length})`} bodyClass="p-0">
          <table className="tbl">
            <tbody>
              {rows(proposals.data).map((p: any) => (
                <tr key={p.id}>
                  <td><Link className="link" to={`/processes/${p.process}`}>{p.process_code}</Link> · <b>{p.node_label}</b>{p.changes_flow && <Badge tone="blue">Cambia el flujo</Badge>}
                    <div className="mt-1">{p.text}</div><div className="text-xs text-slate-500">{p.created_by?.full_name} · {date(p.created_at)}</div></td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn btn-primary btn-sm" onClick={async () => { await decide(`/proposals/${p.id}/review/`, "accepted"); }}>Aceptar</button>
                    <button className="btn btn-sm ml-1" onClick={() => setDlg({ url: `/proposals/${p.id}/review/`, decision: "rejected", title: "Rechazar propuesta" })}>Rechazar</button>
                    <button className="btn btn-sm ml-1" onClick={async () => { const k = await post(`/proposals/${p.id}/to-kaizen/`); refresh(); window.location.href = `/kaizen/${k.id}`; }}>Convertir en Kaizen</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows(proposals.data).length && <div className="p-4 text-slate-500">Nada pendiente.</div>}
        </Card>
        <Card title={`Revisiones de flujo por aprobar (${rows(revisions.data).length})`} bodyClass="p-0">
          <table className="tbl">
            <tbody>
              {rows(revisions.data).map((r: any) => (
                <tr key={r.id}>
                  <td><Link className="link font-semibold" to={`/processes/${r.process}?tab=revisions`}>{r.process_code} rev. {r.number}</Link> {r.process_name}
                    <div className="text-xs">{r.change_summary}</div><div className="text-xs text-slate-500">Enviada por {r.submitted_by?.full_name} · {date(r.submitted_at)}</div></td>
                  <td className="text-right"><Link className="btn btn-sm" to={`/processes/${r.process}`}>Revisar</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows(revisions.data).length && <div className="p-4 text-slate-500">Nada pendiente.</div>}
        </Card>
      </div>
      {dlg && (
        <Modal title={dlg.title} onClose={() => setDlg(null)} footer={<><button className="btn" onClick={() => setDlg(null)}>Cancelar</button><button className="btn btn-primary" disabled={!comment.trim()} onClick={() => decide(dlg.url, dlg.decision, comment)}>Enviar</button></>}>
          <ErrorText error={err} />
          <Field label="Comentario para el autor"><textarea className="input" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        </Modal>
      )}
    </Page>
  );
}
