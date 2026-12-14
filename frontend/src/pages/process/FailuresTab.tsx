import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Camera, Plus, Trash2 } from "lucide-react";
import { api, del, get, patch, post, rows } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { date, STAGES } from "../../lib/format";
import { Badge, Card, ErrorText, Field, Modal } from "../../components/ui";

const AP_TONE: Record<string, string> = { H: "bg-red-600 text-white", M: "bg-amber-400 text-slate-900", L: "bg-green-600 text-white" };
const statusTone: Record<string, string> = { open: "red", in_analysis: "amber", closed: "green" };
const STATUS: Record<string, string> = { open: "Abierta", in_analysis: "En análisis", closed: "Cerrada" };

function steps(content: any) {
  return (content?.asis?.nodes || []).filter((n: any) => ["process", "decision", "inventory", "transport", "inspect"].includes(n.type));
}

function FailureModal({ proc, nodes, modes, initial, onClose }: { proc: any; nodes: any[]; modes: any[]; initial: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<any>({ status: "open", occurred_on: new Date().toISOString().slice(0, 10), description: "", findings: "", reference: "", node_id: "", mode: "", ...initial });
  const [files, setFiles] = useState<FileList | null>(null);
  const [newMode, setNewMode] = useState("");
  const [err, setErr] = useState<any>(null);
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    try {
      let mode = f.mode || null;
      if (newMode.trim()) mode = (await post("/failure-modes/", { process: proc.id, name: newMode.trim() })).id;
      const node = nodes.find((n) => n.id === f.node_id);
      const body = { process: proc.id, node_id: f.node_id || "", node_label: node?.text || "", occurred_on: f.occurred_on, status: f.status, description: f.description, findings: f.findings, reference: f.reference, mode };
      const saved = f.id ? await patch(`/failures/${f.id}/`, body) : await post("/failures/", body);
      if (files?.length) {
        const fd = new FormData();
        Array.from(files).forEach((x) => fd.append("image", x));
        await api(`/failures/${saved.id}/photos/`, { method: "POST", form: fd });
      }
      qc.invalidateQueries({ queryKey: ["failures", proc.id] });
      qc.invalidateQueries({ queryKey: ["failure-stats", proc.id] });
      qc.invalidateQueries({ queryKey: ["failure-modes", proc.id] });
      onClose();
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title={f.id ? "Editar registro de falla" : "Registrar una falla"} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!f.description} onClick={save}>Guardar</button></>}>
      <ErrorText error={err} />
      <div className="grid grid-cols-3 gap-3">
        <Field label="Fecha"><input type="date" className="input" value={f.occurred_on} onChange={s("occurred_on")} /></Field>
        <Field label="Estado"><select className="input" value={f.status} onChange={s("status")}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Referencia (ticket, número de serie)"><input className="input" value={f.reference} onChange={s("reference")} /></Field>
        <Field label="Paso del proceso" className="col-span-2"><select className="input" value={f.node_id} onChange={s("node_id")}><option value="">Todo el proceso</option>{nodes.map((n) => <option key={n.id} value={n.id}>{n.text}</option>)}</select></Field>
        <Field label="Modo de falla">
          <select className="input" value={f.mode || ""} onChange={s("mode")}><option value="">Sin clasificar</option>{modes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          <input className="input mt-1" placeholder="…o escribe un nuevo modo de falla" value={newMode} onChange={(e) => setNewMode(e.target.value)} />
        </Field>
        <Field label="Qué pasó" className="col-span-3"><textarea className="input" rows={3} value={f.description} onChange={s("description")} /></Field>
        <Field label="Hallazgos (análisis, evidencia)" className="col-span-3"><textarea className="input" rows={3} value={f.findings} onChange={s("findings")} /></Field>
        <Field label="Evidencia fotográfica" className="col-span-3" hint="JPG / PNG, hasta 15 MB cada una. Puedes elegir varias."><input type="file" accept="image/*" multiple onChange={(e) => setFiles(e.target.files)} /></Field>
      </div>
    </Modal>
  );
}

function PfmeaModal({ proc, nodes, modes, initial, onClose }: any) {
  const qc = useQueryClient();
  const [f, setF] = useState<any>({ function: "", mode: "", effect: "", severity: 5, cause: "", prevention_controls: "", occurrence: 5, detection_controls: "", detection: 5, recommended_action: "", node_id: "", severity_after: "", occurrence_after: "", detection_after: "", ...initial });
  const [err, setErr] = useState<any>(null);
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const n = (v: any) => (v === "" || v === null || v === undefined ? null : +v);
  const suggest = async () => {
    if (!f.id) return;
    const r = await get(`/pfmea/${f.id}/suggest-occurrence/`);
    setF({ ...f, occurrence: r.suggested_occurrence });
  };
  const save = async () => {
    try {
      const node = nodes.find((x: any) => x.id === f.node_id);
      const body = { ...f, process: proc.id, node_label: node?.text || "", mode: f.mode || null, severity: n(f.severity), occurrence: n(f.occurrence), detection: n(f.detection), severity_after: n(f.severity_after), occurrence_after: n(f.occurrence_after), detection_after: n(f.detection_after) };
      delete body.ap; delete body.ap_after; delete body.rpn; delete body.kaizen;
      f.id ? await patch(`/pfmea/${f.id}/`, body) : await post("/pfmea/", body);
      qc.invalidateQueries({ queryKey: ["pfmea", proc.id] });
      onClose();
    } catch (e) {
      setErr(e);
    }
  };
  const rating = (k: string, label: string) => (
    <Field label={label}><select className="input" value={f[k] ?? ""} onChange={s(k)}><option value="">—</option>{Array.from({ length: 10 }, (_, i) => i + 1).map((i) => <option key={i}>{i}</option>)}</select></Field>
  );
  return (
    <Modal title={f.id ? "Editar línea del PFMEA" : "Nueva línea del PFMEA"} onClose={onClose} wide
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save}>Guardar</button></>}>
      <ErrorText error={err} />
      <div className="grid grid-cols-3 gap-3">
        <Field label="Paso del proceso"><select className="input" value={f.node_id} onChange={s("node_id")}><option value="">Todo el proceso</option>{nodes.map((x: any) => <option key={x.id} value={x.id}>{x.text}</option>)}</select></Field>
        <Field label="Función / requisito" className="col-span-2"><input className="input" value={f.function} onChange={s("function")} /></Field>
        <Field label="Modo de falla"><select className="input" value={f.mode || ""} onChange={s("mode")}><option value="">—</option>{modes.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        <Field label="Efecto" className="col-span-2"><input className="input" value={f.effect} onChange={s("effect")} /></Field>
        <Field label="Causa" className="col-span-3"><input className="input" value={f.cause} onChange={s("cause")} /></Field>
        <Field label="Controles de prevención"><input className="input" value={f.prevention_controls} onChange={s("prevention_controls")} /></Field>
        <Field label="Controles de detección" className="col-span-2"><input className="input" value={f.detection_controls} onChange={s("detection_controls")} /></Field>
        {rating("severity", "Severidad (S)")}
        <div>{rating("occurrence", "Ocurrencia (O)")}{f.id && <button className="link mt-1 text-xs" type="button" onClick={suggest}>Sugerir con el historial de fallas</button>}</div>
        {rating("detection", "Detección (D)")}
        <Field label="Acción recomendada" className="col-span-3"><input className="input" value={f.recommended_action} onChange={s("recommended_action")} /></Field>
        {rating("severity_after", "S después de la acción")}{rating("occurrence_after", "O después de la acción")}{rating("detection_after", "D después de la acción")}
      </div>
      <p className="mt-3 text-xs text-slate-500">La prioridad de acción (AP: H alta / M media / L baja) sigue la tabla del manual FMEA AIAG-VDA (2019). El RPN se muestra solo como referencia.</p>
    </Modal>
  );
}

export default function FailuresTab({ proc, content }: { proc: any; content: any }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [sp] = useSearchParams();
  const nodes = steps(content);
  const [edit, setEdit] = useState<any>(sp.get("node") ? { node_id: sp.get("node") } : null);
  const [pf, setPf] = useState<any>(null);
  const [filter, setFilter] = useState({ status: "", mode: "", node: "" });
  const [photo, setPhoto] = useState<string | null>(null);
  const list = useQuery({ queryKey: ["failures", proc.id], queryFn: () => get(`/failures/?process=${proc.id}`) });
  const stats = useQuery({ queryKey: ["failure-stats", proc.id], queryFn: () => get(`/failures/stats/?process=${proc.id}`) });
  const modes = useQuery({ queryKey: ["failure-modes", proc.id], queryFn: () => get(`/failure-modes/?process=${proc.id}`) });
  const pfmea = useQuery({ queryKey: ["pfmea", proc.id], queryFn: () => get(`/pfmea/?process=${proc.id}`) });
  const items = rows(list.data)
    .filter((f: any) => !filter.status || f.status === filter.status)
    .filter((f: any) => !filter.mode || String(f.mode) === filter.mode)
    .filter((f: any) => !filter.node || f.node_id === filter.node)
    .sort((a: any, b: any) => (a.occurred_on < b.occurred_on ? 1 : -1));
  const toKaizen = async (id: number) => {
    await post(`/pfmea/${id}/to-kaizen/`);
    qc.invalidateQueries({ queryKey: ["pfmea", proc.id] });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title={`Pareto por modo de falla (${stats.data?.total ?? 0} registros, ${stats.data?.open ?? 0} abiertas)`} className="xl:col-span-2">
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={stats.data?.pareto || []} layout="vertical" margin={{ left: 8, right: 24 }}>
                <CartesianGrid stroke="#E5E7EB" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="mode" width={260} tick={{ fontSize: 12, fill: "#334155" }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="count" name="Fallas" fill="#1F4E79" radius={[0, 4, 4, 0]} barSize={16} label={{ position: "right", fontSize: 12 }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Fallas por paso" bodyClass="p-0">
          <table className="tbl"><tbody>{(stats.data?.by_step || []).map((r: any) => <tr key={r.step}><td>{r.step}</td><td className="text-right tabular-nums">{r.count}</td></tr>)}</tbody></table>
        </Card>
      </div>

      <Card title="Registro de fallas" bodyClass="p-0"
        actions={<>
          <select className="input w-auto py-1" value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value })}><option value="">Todos los estados</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select className="input w-auto py-1" value={filter.mode} onChange={(e) => setFilter({ ...filter, mode: e.target.value })}><option value="">Todos los modos de falla</option>{rows(modes.data).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          <select className="input w-auto py-1" value={filter.node} onChange={(e) => setFilter({ ...filter, node: e.target.value })}><option value="">Todos los pasos</option>{nodes.map((n: any) => <option key={n.id} value={n.id}>{n.text}</option>)}</select>
          {can("editor") && <button className="btn btn-primary btn-sm" onClick={() => setEdit({})}><Plus size={14} /> Registrar falla</button>}
        </>}>
        <table className="tbl">
          <thead><tr><th className="w-28">Fecha</th><th>Paso</th><th>Modo de falla</th><th>Qué pasó / hallazgos</th><th>Estado</th><th className="w-[280px]">Evidencia</th></tr></thead>
          <tbody>
            {items.map((f: any) => (
              <tr key={f.id} className="cursor-pointer" onClick={() => can("editor") && setEdit({ ...f, mode: f.mode ?? "" })}>
                <td className="whitespace-nowrap">{date(f.occurred_on)}<div className="text-xs text-slate-500">{f.reference}</div></td>
                <td>{f.node_label || "Todo el proceso"}</td>
                <td>{f.mode_name || <span className="text-slate-400">Sin clasificar</span>}</td>
                <td><div>{f.description}</div>{f.findings && <div className="mt-1 text-xs text-slate-600"><b>Hallazgos:</b> {f.findings}</div>}</td>
                <td><Badge tone={statusTone[f.status]}>{STATUS[f.status] || f.status}</Badge></td>
                <td onClick={(e) => e.stopPropagation()}>
                  <div className="flex flex-wrap gap-1.5">
                    {f.photos.map((p: any) => (
                      <span key={p.id} className="group relative">
                        <img src={p.url} alt={p.caption} className="h-16 w-20 cursor-zoom-in rounded border object-cover" onClick={() => setPhoto(p.url)} />
                        {can("editor") && <button className="absolute right-0.5 top-0.5 hidden rounded bg-white/90 p-0.5 text-red-600 group-hover:block" onClick={async () => { await del(`/failures/${f.id}/photos/${p.id}/`); qc.invalidateQueries({ queryKey: ["failures", proc.id] }); }}><Trash2 size={12} /></button>}
                      </span>
                    ))}
                    {!f.photos.length && <span className="flex items-center gap-1 text-xs text-slate-400"><Camera size={13} /> Sin fotos</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!items.length && <div className="p-6 text-center text-slate-500">No hay fallas registradas. Usa «Registrar falla» cuando algo salga mal en el proceso.</div>}
      </Card>

      <Card title="PFMEA (AIAG-VDA, Action Priority)" bodyClass="p-0 overflow-x-auto"
        actions={can("editor") && <button className="btn btn-primary btn-sm" onClick={() => setPf({})}><Plus size={14} /> Línea del PFMEA</button>}>
        <table className="tbl text-[12.5px]">
          <thead>
            <tr><th>Paso / función</th><th>Modo de falla</th><th>Efecto</th><th className="text-center">S</th><th>Causa</th><th>Prevención</th><th className="text-center">O</th><th>Detección</th><th className="text-center">D</th><th className="text-center">AP</th><th>Acción</th><th className="text-center">S/O/D después</th><th className="text-center">AP después</th></tr>
          </thead>
          <tbody>
            {rows(pfmea.data).map((r: any) => (
              <tr key={r.id} className="cursor-pointer" onClick={() => can("editor") && setPf(r)}>
                <td><b>{r.node_label || "Proceso"}</b><div className="text-xs">{r.function}</div></td>
                <td>{r.mode_name}</td><td>{r.effect}</td><td className="text-center font-semibold">{r.severity}</td><td>{r.cause}</td><td>{r.prevention_controls}</td>
                <td className="text-center font-semibold">{r.occurrence}</td><td>{r.detection_controls}</td><td className="text-center font-semibold">{r.detection}</td>
                <td className="text-center"><span className={`inline-block w-7 rounded py-0.5 text-center text-xs font-bold ${AP_TONE[r.ap] || ""}`}>{r.ap}</span><div className="text-[10px] text-slate-400">RPN {r.rpn}</div></td>
                <td onClick={(e) => e.stopPropagation()}>{r.recommended_action}
                  <div className="mt-1">{r.kaizen ? <Link className="link text-xs" to={`/kaizen/${r.kaizen}`}>{r.kaizen_code} ({STAGES[r.kaizen_stage] || r.kaizen_stage})</Link> : r.recommended_action && can("editor") && <button className="btn btn-sm" onClick={() => toKaizen(r.id)}>Abrir Kaizen</button>}</div>
                </td>
                <td className="text-center">{r.severity_after ? `${r.severity_after}/${r.occurrence_after}/${r.detection_after}` : "—"}</td>
                <td className="text-center">{r.ap_after ? <span className={`inline-block w-7 rounded py-0.5 text-center text-xs font-bold ${AP_TONE[r.ap_after]}`}>{r.ap_after}</span> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows(pfmea.data).length && <div className="p-6 text-center text-slate-500">Todavía no hay líneas del PFMEA.</div>}
      </Card>

      {edit && <FailureModal proc={proc} nodes={nodes} modes={rows(modes.data)} initial={edit} onClose={() => setEdit(null)} />}
      {pf && <PfmeaModal proc={proc} nodes={nodes} modes={rows(modes.data)} initial={pf} onClose={() => setPf(null)} />}
      {photo && <Modal title="Evidencia" wide onClose={() => setPhoto(null)}><img src={photo} className="mx-auto max-h-[65vh]" /></Modal>}
    </div>
  );
}
