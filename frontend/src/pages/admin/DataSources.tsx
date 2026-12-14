import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { del, get, post, rows } from "../../lib/api";
import { Badge, ErrorText, Field, Modal, Page } from "../../components/ui";

export default function DataSources() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["datasources"], queryFn: () => get("/datasources/") });
  const [edit, setEdit] = useState<any>(null);
  const [err, setErr] = useState<any>(null);
  const [test, setTest] = useState<Record<number, string>>({});
  return (
    <Page title="Fuentes de datos" subtitle="Conexiones de solo lectura que usan las métricas de los procesos. La cadena de conexión vive en una variable de entorno del servidor (PLEXO_DS_...), nunca en la base de datos."
      actions={<button className="btn btn-primary" onClick={() => setEdit({ name: "", kind: "postgresql", env_var: "PLEXO_DS_", description: "" })}>Nueva fuente de datos</button>}>
      <section className="card">
        <table className="tbl">
          <thead><tr><th>Nombre</th><th>Tipo</th><th>Variable de entorno</th><th>Configurada</th><th /></tr></thead>
          <tbody>{rows(q.data).map((d: any) => (
            <tr key={d.id}>
              <td className="font-semibold">{d.name}<div className="text-xs font-normal text-slate-500">{d.description}</div></td><td>{d.kind}</td><td className="font-mono text-xs">{d.env_var}</td>
              <td>{d.configured ? <Badge tone="green">Sí</Badge> : <Badge tone="amber">Variable sin definir</Badge>}</td>
              <td className="text-right">
                <button className="btn btn-sm" onClick={async () => { try { const r = await post(`/datasources/${d.id}/test/`); setTest({ ...test, [d.id]: `OK · ${JSON.stringify(r.rows?.[0] ?? r)}` }); } catch (e: any) { setTest({ ...test, [d.id]: e.message }); } }}>Probar</button>
                <button className="btn btn-sm btn-danger ml-1" onClick={async () => { await del(`/datasources/${d.id}/`); qc.invalidateQueries({ queryKey: ["datasources"] }); }}>Eliminar</button>
                {test[d.id] && <div className="mt-1 text-xs">{test[d.id]}</div>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      {edit && (
        <Modal title="Nueva fuente de datos" onClose={() => setEdit(null)} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn btn-primary" onClick={async () => { try { await post("/datasources/", edit); qc.invalidateQueries({ queryKey: ["datasources"] }); setEdit(null); } catch (e) { setErr(e); } }}>Guardar</button></>}>
          <ErrorText error={err} />
          <div className="space-y-3">
            <Field label="Nombre"><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Tipo"><select className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="postgresql">PostgreSQL</option><option value="mssql">SQL Server</option><option value="sqlite">Archivo SQLite</option></select></Field>
            <Field label="Variable de entorno" hint="Defínela en el archivo .env del servidor, p. ej. PLEXO_DS_SAPCONTROL=postgresql://readonly_user:...@host/db"><input className="input font-mono" value={edit.env_var} onChange={(e) => setEdit({ ...edit, env_var: e.target.value.toUpperCase() })} /></Field>
            <Field label="Descripción"><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </Page>
  );
}
