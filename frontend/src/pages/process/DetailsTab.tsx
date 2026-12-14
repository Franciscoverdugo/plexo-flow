import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { del, get, patch, post, rows } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { CATEGORIES } from "../../lib/format";
import { Card, ErrorText, Field } from "../../components/ui";
import { NewProcessModal } from "../Processes";

export default function DetailsTab({ proc }: { proc: any }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const editable = can("editor");
  const [f, setF] = useState({ name: proc.name, area: proc.area, purpose: proc.purpose, description: proc.description, review_interval_months: proc.review_interval_months, monthly_volume: proc.monthly_volume ?? "", owner_id: proc.owner?.id ?? "", category: proc.category });
  const [err, setErr] = useState<any>(null);
  const [saved, setSaved] = useState(false);
  const [sub, setSub] = useState(false);
  const [link, setLink] = useState({ customer: "", item: "" });
  const users = useQuery({ queryKey: ["directory"], queryFn: () => get("/directory/"), enabled: editable });
  const all = useQuery({ queryKey: ["process-list"], queryFn: () => get("/processes/") });
  const s = (k: string) => (e: any) => { setF({ ...f, [k]: e.target.value }); setSaved(false); };
  const refresh = () => qc.invalidateQueries({ queryKey: ["process", String(proc.id)] });
  const save = async () => {
    setErr(null);
    try {
      const body: any = { ...f, monthly_volume: f.monthly_volume === "" ? null : +f.monthly_volume, review_interval_months: +f.review_interval_months };
      if (body.owner_id === proc.owner?.id || body.owner_id === "") delete body.owner_id;
      await patch(`/processes/${proc.id}/`, body);
      refresh();
      setSaved(true);
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Card title="Información del proceso">
        <ErrorText error={err} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nombre" className="col-span-2"><input className="input" disabled={!editable} value={f.name} onChange={s("name")} /></Field>
          {!proc.parent && <Field label="Categoría"><select className="input" disabled={!editable} value={f.category} onChange={s("category")}>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>}
          <Field label="Área"><input className="input" disabled={!editable} value={f.area} onChange={s("area")} /></Field>
          <Field label="Responsable"><select className="input" disabled={!can("owner")} value={f.owner_id} onChange={s("owner_id")}><option value="">{proc.owner?.full_name || "—"}</option>{rows(users.data).map((u: any) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select></Field>
          <Field label="Revisar cada (meses)"><input className="input" type="number" min={1} disabled={!editable} value={f.review_interval_months} onChange={s("review_interval_months")} /></Field>
          <Field label="Volumen por mes" hint="Casos / unidades; se usa para el rendimiento a la primera"><input className="input" type="number" min={0} disabled={!editable} value={f.monthly_volume} onChange={s("monthly_volume")} /></Field>
          <Field label="Propósito / alcance" className="col-span-2"><textarea className="input" rows={3} disabled={!editable} value={f.purpose} onChange={s("purpose")} /></Field>
          <Field label="Descripción" className="col-span-2"><textarea className="input" rows={3} disabled={!editable} value={f.description} onChange={s("description")} /></Field>
        </div>
        {editable && <div className="mt-3 flex items-center gap-3"><button className="btn btn-primary" onClick={save}>Guardar</button>{saved && <span className="text-xs text-green-700">Guardado</span>}</div>}
      </Card>
      <div className="space-y-4">
        <Card title="Subprocesos" bodyClass="p-0" actions={editable && <button className="btn btn-sm" onClick={() => setSub(true)}><Plus size={13} /> Subproceso</button>}>
          <table className="tbl"><tbody>
            {proc.children.map((c: any) => <tr key={c.id}><td><Link className="link" to={`/processes/${c.id}`}>{c.code}</Link> {c.name}</td></tr>)}
            {!proc.children.length && <tr><td className="text-slate-500">No hay subprocesos. Liga un paso a un subproceso desde el editor de flujo para ver el detalle.</td></tr>}
          </tbody></table>
        </Card>
        <Card title="Interfaces (la salida de un proceso alimenta a otro)" bodyClass="p-0">
          <table className="tbl">
            <thead><tr><th>Dirección</th><th>Proceso</th><th>Qué fluye</th><th /></tr></thead>
            <tbody>
              {proc.fed_by.map((l: any) => <tr key={l.id}><td>Recibe de</td><td><Link className="link" to={`/processes/${l.supplier}`}>{l.supplier_code}</Link> {l.supplier_name}</td><td>{l.item}</td><td /></tr>)}
              {proc.feeds.map((l: any) => (
                <tr key={l.id}><td>Entrega a</td><td><Link className="link" to={`/processes/${l.customer}`}>{l.customer_code}</Link> {l.customer_name}</td><td>{l.item}</td>
                  <td className="text-right">{editable && <button className="text-slate-400 hover:text-red-600" onClick={async () => { await del(`/process-links/${l.id}/`); refresh(); }}><Trash2 size={14} /></button>}</td></tr>
              ))}
            </tbody>
          </table>
          {editable && (
            <div className="flex gap-2 border-t p-3">
              <select className="input" value={link.customer} onChange={(e) => setLink({ ...link, customer: e.target.value })}><option value="">Entrega a…</option>{rows(all.data).filter((p: any) => p.id !== proc.id).map((p: any) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}</select>
              <input className="input" placeholder="Salida / elemento" value={link.item} onChange={(e) => setLink({ ...link, item: e.target.value })} />
              <button className="btn" disabled={!link.customer || !link.item} onClick={async () => { await post("/process-links/", { supplier: proc.id, customer: +link.customer, item: link.item }); setLink({ customer: "", item: "" }); refresh(); }}>Agregar</button>
            </div>
          )}
        </Card>
      </div>
      {sub && <NewProcessModal parent={proc} onClose={() => setSub(false)} />}
    </div>
  );
}
