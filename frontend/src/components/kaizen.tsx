import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { post } from "../lib/api";
import { date, ECRS, KINDS, money, REVIEW, SAVINGS, STAGES, WASTES } from "../lib/format";
import { Badge, ErrorText, Field, Modal, Rag, stageTone } from "./ui";

export const reviewTone: Record<string, string> = { submitted: "amber", returned: "red", accepted: "green", rejected: "gray" };
export const savingsTone: Record<string, string> = { not_claimed: "gray", claimed: "amber", validated: "green", rejected: "red" };

export function KaizenTable({ items, showProcess = true }: { items: any[]; showProcess?: boolean }) {
  if (!items.length) return <div className="p-6 text-center text-slate-500">Todavía no hay Kaizens. Crea uno desde un paso del proceso.</div>;
  return (
    <table className="tbl">
      <thead>
        <tr>
          <th>Kaizen</th>{showProcess && <th>Proceso / paso</th>}<th>Tipo</th><th>Etapa</th><th>Revisión del Black Belt</th><th>Responsable</th>
          <th>Fecha límite</th><th title="Tiempo · Costo · Alcance">Triple restricción</th><th className="text-right">Ahorro / año</th>
        </tr>
      </thead>
      <tbody>
        {items.map((k) => (
          <tr key={k.id}>
            <td className="max-w-[340px]"><Link className="link font-semibold" to={`/kaizen/${k.id}`}>{k.code}</Link> {k.title}</td>
            {showProcess && <td><Link className="link" to={`/processes/${k.process}`}>{k.process_code}</Link>{k.node_label && <div className="text-xs text-slate-500">{k.node_label}</div>}</td>}
            <td className="text-xs">{KINDS[k.kind]}</td>
            <td><Badge tone={stageTone[k.stage]}>{STAGES[k.stage]}</Badge></td>
            <td><Badge tone={reviewTone[k.review_status]}>{REVIEW[k.review_status]}</Badge></td>
            <td>{k.owner?.full_name || "—"}</td>
            <td className={k.schedule_variance_days > 0 && k.stage !== "closed" ? "font-semibold text-red-700" : ""}>{date(k.due_date)}</td>
            <td>
              <span className="flex gap-2 text-xs">
                <Rag status={k.triple_constraint?.time?.status} label="T" />
                <Rag status={k.triple_constraint?.cost?.status} label="C" />
                <Rag status={k.triple_constraint?.scope?.status} label="A" />
              </span>
            </td>
            <td className="text-right tabular-nums">
              {k.savings_status === "validated" ? <b>{money(k.validated_savings_annual, k.currency)}</b> : k.est_savings_annual != null ? <span className="text-slate-500">{money(k.est_savings_annual, k.currency)} est.</span> : "—"}
              <div><Badge tone={savingsTone[k.savings_status]}>{SAVINGS[k.savings_status]}</Badge></div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function NewKaizenModal({ process, node, onClose }: { process: { id: number; code: string; name: string }; node?: { id: string; text: string } | null; onClose: () => void }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState<any>({ kind: "kaizen", title: "", problem: "", countermeasure: "", waste: "", ecrs: "", changes_flow: false, due_date: "" });
  const [err, setErr] = useState<any>(null);
  const save = async () => {
    try {
      const k = await post("/kaizens/", { ...f, due_date: f.due_date || null, process: process.id, node_id: node?.id || "", node_label: node?.text || "" });
      qc.invalidateQueries();
      onClose();
      nav(`/kaizen/${k.id}`);
    } catch (e) {
      setErr(e);
    }
  };
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  return (
    <Modal title={`Nuevo Kaizen · ${process.code}${node ? ` · ${node.text}` : ""}`} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!f.title} onClick={save}>Enviar a revisión del Black Belt</button></>}>
      <ErrorText error={err} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Título" className="col-span-2"><input className="input" autoFocus value={f.title} onChange={s("title")} /></Field>
        <Field label="Tipo"><select className="input" value={f.kind} onChange={s("kind")}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Fecha límite"><input className="input" type="date" value={f.due_date} onChange={s("due_date")} /></Field>
        <Field label="Problema (qué pasa hoy)" className="col-span-2"><textarea className="input" rows={3} value={f.problem} onChange={s("problem")} /></Field>
        <Field label="Contramedida propuesta" className="col-span-2"><textarea className="input" rows={3} value={f.countermeasure} onChange={s("countermeasure")} /></Field>
        <Field label="Desperdicio que ataca"><select className="input" value={f.waste} onChange={s("waste")}><option value="">—</option>{Object.entries(WASTES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="ECRS"><select className="input" value={f.ecrs} onChange={s("ecrs")}><option value="">—</option>{Object.entries(ECRS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <label className="col-span-2 flex items-center gap-2 text-[13px]"><input type="checkbox" checked={f.changes_flow} onChange={s("changes_flow")} /> Cambia el flujo (se necesitará una nueva revisión del proceso)</label>
      </div>
      <p className="mt-3 text-xs text-slate-500">Un Black Belt revisa la propuesta. Una vez aceptado, el Kaizen pasa por Planear, Hacer, Verificar y Actuar; los ahorros se validan antes de cerrarlo.</p>
    </Modal>
  );
}

export function ProposeModal({ processId, node, onClose }: { processId: number; node: { id: string; text: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [cf, setCf] = useState(false);
  const [err, setErr] = useState<any>(null);
  const save = async () => {
    try {
      await post("/proposals/", { process: processId, node_id: node.id, node_label: node.text, text, changes_flow: cf });
      qc.invalidateQueries({ queryKey: ["proposals"] });
      qc.invalidateQueries({ queryKey: ["dash-imp"] });
      onClose();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title={`Proponer una mejora · ${node.text}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!text.trim()} onClick={save}>Enviar a revisión</button></>}>
      <ErrorText error={err} />
      <Field label="¿Qué cambiarías y por qué?"><textarea className="input" rows={5} autoFocus value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <label className="mt-3 flex items-center gap-2 text-[13px]"><input type="checkbox" checked={cf} onChange={(e) => setCf(e.target.checked)} /> Cambiaría el flujo</label>
      <p className="mt-3 text-xs text-slate-500">El responsable del proceso o un Black Belt revisa la propuesta. Las propuestas aceptadas pueden convertirse en Kaizen.</p>
    </Modal>
  );
}
