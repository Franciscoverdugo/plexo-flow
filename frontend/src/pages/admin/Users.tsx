import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, patch, post, rows } from "../../lib/api";
import { BELTS, dateTime, ROLES } from "../../lib/format";
import { Badge, ErrorText, Field, Modal, Page } from "../../components/ui";

export default function Users() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["users"], queryFn: () => get("/users/") });
  const [edit, setEdit] = useState<any>(null);
  const [err, setErr] = useState<any>(null);
  const save = async () => {
    setErr(null);
    try {
      const body = { ...edit };
      if (!body.password) delete body.password;
      delete body.last_login; delete body.locked;
      edit.id ? await patch(`/users/${edit.id}/`, body) : await post("/users/", body);
      qc.invalidateQueries({ queryKey: ["users"] });
      setEdit(null);
    } catch (e) { setErr(e); }
  };
  const s = (k: string) => (e: any) => setEdit({ ...edit, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  return (
    <Page title="Usuarios" subtitle="Los usuarios se desactivan, nunca se eliminan, para que la bitácora de auditoría conserve sus nombres."
      actions={<button className="btn btn-primary" onClick={() => setEdit({ username: "", first_name: "", last_name: "", email: "", role: "viewer", belt: "", job_title: "", area: "", is_active: true, password: "" })}>Nuevo usuario</button>}>
      <section className="card">
        <table className="tbl">
          <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Cinta</th><th>Puesto / área</th><th>Último acceso</th><th>Estado</th></tr></thead>
          <tbody>{rows(q.data).map((u: any) => (
            <tr key={u.id} className="cursor-pointer" onClick={() => setEdit({ ...u, password: "" })}>
              <td className="font-semibold">{u.username}</td><td>{u.first_name} {u.last_name}</td><td>{ROLES[u.role]}</td><td>{u.belt ? BELTS[u.belt] : "—"}</td>
              <td>{u.job_title}<div className="text-xs text-slate-500">{u.area}</div></td><td>{dateTime(u.last_login)}</td>
              <td>{!u.is_active ? <Badge>Inactivo</Badge> : u.locked ? <Badge tone="red">Bloqueado</Badge> : <Badge tone="green">Activo</Badge>}</td>
            </tr>
          ))}</tbody>
        </table>
      </section>
      {edit && (
        <Modal title={edit.id ? `Editar ${edit.username}` : "Nuevo usuario"} onClose={() => setEdit(null)} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn btn-primary" onClick={save}>Guardar</button></>}>
          <ErrorText error={err} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Usuario"><input className="input" disabled={!!edit.id} value={edit.username} onChange={s("username")} /></Field>
            <Field label="Correo"><input className="input" value={edit.email} onChange={s("email")} /></Field>
            <Field label="Nombre(s)"><input className="input" value={edit.first_name} onChange={s("first_name")} /></Field>
            <Field label="Apellidos"><input className="input" value={edit.last_name} onChange={s("last_name")} /></Field>
            <Field label="Rol"><select className="input" value={edit.role} onChange={s("role")}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Cinta Lean Six Sigma" hint="Los Black Belts revisan y validan las mejoras"><select className="input" value={edit.belt} onChange={s("belt")}>{Object.entries(BELTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Puesto"><input className="input" value={edit.job_title} onChange={s("job_title")} /></Field>
            <Field label="Área"><input className="input" value={edit.area} onChange={s("area")} /></Field>
            <Field label={edit.id ? "Nueva contraseña (déjala vacía para no cambiarla)" : "Contraseña"} hint="Mínimo 15 caracteres" className="col-span-2"><input className="input" type="password" value={edit.password} onChange={s("password")} /></Field>
            <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={edit.is_active} onChange={s("is_active")} /> Activo</label>
          </div>
        </Modal>
      )}
    </Page>
  );
}
