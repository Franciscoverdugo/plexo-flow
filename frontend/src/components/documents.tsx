import { useState } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Upload } from "lucide-react";
import { api, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date } from "../lib/format";
import { Badge, ErrorText, Field, Modal, SignDialog } from "./ui";

export const DOC_TYPES: Record<string, string> = { SOP: "Procedimiento estándar de operación", WI: "Instrucción de trabajo", FRM: "Formato / plantilla", SPEC: "Especificación", DOC: "Otro documento" };
const vTone: Record<string, string> = { draft: "amber", approved: "green", obsolete: "gray" };
const vLabel: Record<string, string> = { draft: "Borrador", approved: "Aprobada", obsolete: "Obsoleta" };

export function NewDocModal({ processId, nodes, initialNode, onClose }: { processId?: number; nodes?: any[]; initialNode?: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<any>({ doc_type: "SOP", title: "", node_id: initialNode || "", external_ref: "", process: processId || "" });
  const [file, setFile] = useState<File | null>(null);
  const [desc, setDesc] = useState("Primera emisión");
  const [err, setErr] = useState<any>(null);
  const save = async () => {
    try {
      const node = (nodes || []).find((n) => n.id === f.node_id);
      const d = await post("/documents/", { ...f, process: f.process || null, node_label: node?.text || "" });
      if (file) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("change_description", desc);
        await api(`/documents/${d.id}/upload/`, { method: "POST", form: fd });
      }
      qc.invalidateQueries({ queryKey: ["documents"] });
      onClose();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title="Nuevo documento controlado" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!f.title} onClick={save}>Crear</button></>}>
      <ErrorText error={err} />
      <div className="space-y-3">
        <Field label="Tipo"><select className="input" value={f.doc_type} onChange={(e) => setF({ ...f, doc_type: e.target.value })}>{Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select></Field>
        <Field label="Título"><input className="input" autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        {nodes && <Field label="Paso del proceso (cada paso puede tener su propio SOP)"><select className="input" value={f.node_id} onChange={(e) => setF({ ...f, node_id: e.target.value })}><option value="">Todo el proceso</option>{nodes.map((n) => <option key={n.id} value={n.id}>{n.text}</option>)}</select></Field>}
        <Field label="Referencia externa (opcional)"><input className="input" value={f.external_ref} onChange={(e) => setF({ ...f, external_ref: e.target.value })} /></Field>
        <Field label="Archivo (borrador versión 1)" hint="PDF, Word, Excel, PowerPoint o imagen."><input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
        {file && <Field label="Descripción del cambio"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

export function DocRow({ d, canManage, showProcess }: { d: any; canManage: boolean; showProcess?: boolean }) {
  const qc = useQueryClient();
  const { can, me } = useAuth();
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [sign, setSign] = useState<any>(null);
  const [file, setFile] = useState<File | null>(null);
  const [desc, setDesc] = useState("");
  const [err, setErr] = useState<any>(null);
  const draft = (d.versions || []).find((v: any) => v.status === "draft");
  const upload = async () => {
    try {
      const fd = new FormData();
      fd.append("file", file!);
      fd.append("change_description", desc);
      await api(`/documents/${d.id}/upload/`, { method: "POST", form: fd });
      qc.invalidateQueries({ queryKey: ["documents"] });
      setUp(false);
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <>
      <tr>
        <td className="whitespace-nowrap font-semibold">{d.code}</td>
        <td>{d.title}<div className="text-xs text-slate-500">{DOC_TYPES[d.doc_type]}</div></td>
        {showProcess && <td>{d.process ? <Link className="link" to={`/processes/${d.process}`}>{d.process_code}</Link> : "—"}</td>}
        <td>{d.node_label || <span className="text-slate-400">Todo el proceso</span>}</td>
        <td>{d.current ? <><a className="link" href={d.current.url}>Rev. {d.current.number}</a><div className="text-xs text-slate-500">Vigente desde {date(d.current.effective_date)}</div></> : <Badge tone="amber">Sin versión aprobada</Badge>}</td>
        <td>{d.current ? date(d.current.next_review_date) : "—"}</td>
        <td className="whitespace-nowrap text-right">
          {me.authenticated && <button className="btn btn-sm" onClick={() => setOpen(!open)}>Historial</button>}
          {can("editor") && !draft && <button className="btn btn-sm ml-1" onClick={() => setUp(true)}><Upload size={13} /> Nueva versión</button>}
          {draft && canManage && <button className="btn btn-sm btn-primary ml-1" onClick={() => setSign(draft)}>Aprobar rev. {draft.number}</button>}
          {draft && !canManage && <Badge tone="amber">Rev. {draft.number} esperando aprobación</Badge>}
        </td>
      </tr>
      {open && (
        <tr><td colSpan={showProcess ? 7 : 6} className="bg-slate-50">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-slate-500"><th className="py-1">Rev.</th><th>Estado</th><th>Cambio</th><th>Subida</th><th>Aprobada</th><th>SHA-256</th></tr></thead>
            <tbody>{(d.versions || []).map((v: any) => (
              <tr key={v.id}><td className="py-1"><a className="link" href={v.url}>{v.number}</a></td><td><Badge tone={vTone[v.status]}>{vLabel[v.status] || v.status}</Badge></td><td>{v.change_description}</td>
                <td>{v.uploaded_by?.full_name} {date(v.uploaded_at)}</td><td>{v.approved_by ? `${v.approved_by.full_name} ${date(v.approved_at)}` : "—"}</td><td className="font-mono text-[10px]">{v.sha256?.slice(0, 16)}…</td></tr>
            ))}</tbody>
          </table>
        </td></tr>
      )}
      {up && (
        <Modal title={`Nueva versión de ${d.code}`} onClose={() => setUp(false)} footer={<><button className="btn" onClick={() => setUp(false)}>Cancelar</button><button className="btn btn-primary" disabled={!file || !desc} onClick={upload}>Subir borrador</button></>}>
          <ErrorText error={err} />
          <Field label="Archivo"><input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
          <Field label="Qué cambió" className="mt-3"><input className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
        </Modal>
      )}
      {sign && (
        <SignDialog title={`Aprobar ${d.code} rev. ${sign.number}`} meaning="Apruebo esta versión del documento para uso; la versión anterior queda obsoleta"
          onClose={() => setSign(null)} onSign={async (password) => { await post(`/documents/${d.id}/versions/${sign.id}/approve/`, { password }); qc.invalidateQueries({ queryKey: ["documents"] }); }}>
          <p className="text-[13px]">{sign.original_name}: {sign.change_description}</p>
        </SignDialog>
      )}
    </>
  );
}

export function DocTable({ docs, canManage, showProcess, onNew }: { docs: any[]; canManage: (d: any) => boolean; showProcess?: boolean; onNew?: () => void }) {
  const { can } = useAuth();
  return (
    <section className="card">
      <div className="card-h"><span>Documentos controlados</span>{onNew && can("editor") && <button className="btn btn-primary btn-sm" onClick={onNew}><Plus size={14} /> Nuevo documento</button>}</div>
      <table className="tbl">
        <thead><tr><th>Código</th><th>Título</th>{showProcess && <th>Proceso</th>}<th>Paso</th><th>Versión vigente</th><th>Próxima revisión</th><th /></tr></thead>
        <tbody>{docs.map((d) => <DocRow key={d.id} d={d} canManage={canManage(d)} showProcess={showProcess} />)}</tbody>
      </table>
      {!docs.length && <div className="p-6 text-center text-slate-500">Todavía no hay documentos controlados.</div>}
    </section>
  );
}
