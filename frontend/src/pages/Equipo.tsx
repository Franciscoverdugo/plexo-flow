import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, del, get, patch, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date, ROLES } from "../lib/format";
import { Card, ErrorText, Field, Loading, Page } from "../components/ui";

const ROLES_DESC: Record<string, string> = {
  admin: "Todo, incluido invitar y quitar personas",
  owner: "Aprueba los procesos de los que es dueño",
  editor: "Documenta procesos, fallas y mejoras",
  calidad: "Ve todos los flujos y registra findings, Kaizen y evidencia; no cambia el flujo ni aprueba",
  viewer: "Solo consulta",
  reporta: "Solo reporta problemas y mejoras desde el QR del paso, y ve sus reportes",
};

export default function Equipo() {
  const { me, refresh } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["empresa-actual", me.organization?.id], queryFn: () => get("/orgs/current/") });
  const [inv, setInv] = useState({ email: "", role: "editor" });
  const [nueva, setNueva] = useState("");
  const [err, setErr] = useState<any>(null);
  const [aviso, setAviso] = useState("");
  const recargar = () => qc.invalidateQueries({ queryKey: ["empresa-actual"] });
  const intenta = async (fn: () => Promise<any>, ok = "") => {
    setErr(null); setAviso("");
    try { await fn(); if (ok) setAviso(ok); await recargar(); } catch (e) { setErr(e); }
  };
  if (q.isLoading) return <Loading />;
  const d = q.data;
  const admin = d?.my_role === "admin";
  return (
    <Page title="Equipo" subtitle={`Empresa: ${d?.name}. Cada empresa tiene sus propios datos; nada se comparte con otras.`}>
      <ErrorText error={err} />
      {aviso && <div className="mb-3 rounded border border-green-200 bg-green-50 px-3 py-2 text-[13px] text-green-800">{aviso}</div>}
      <div className="grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card title={`Personas (${d.members.length})`} bodyClass="p-0">
          <div className="overflow-x-auto"><table className="tbl">
            <thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Desde</th>{admin && <th />}</tr></thead>
            <tbody>
              {d.members.map((m: any) => (
                <tr key={m.user_id}>
                  <td className="font-medium">{m.name}{m.user_id === me.id && <span className="ml-1 text-slate-400">(tú)</span>}</td>
                  <td className="text-slate-500">{m.email}</td>
                  <td>
                    {admin ? (
                      <select className="input min-w-[150px] py-1" value={m.role} title={ROLES_DESC[m.role]}
                        onChange={(e) => intenta(() => patch(`/orgs/current/members/${m.user_id}/`, { role: e.target.value }), "Rol actualizado.")}>
                        {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    ) : ROLES[m.role]}
                  </td>
                  <td className="whitespace-nowrap text-slate-500">{date(m.since)}</td>
                  {admin && (
                    <td>{m.user_id !== me.id && (
                      <button className="btn btn-sm btn-danger" onClick={() => confirm(`¿Quitar a ${m.name} de ${d.name}? Su cuenta no se borra.`) &&
                        intenta(() => del(`/orgs/current/members/${m.user_id}/`), "Persona quitada de la empresa.")}>Quitar</button>
                    )}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>
        <div className="space-y-4">
          {admin && (
            <Card title="Logo de la empresa">
              <p className="mb-2 text-[12.5px] text-slate-500">Sale en el encabezado de los procedimientos y hojas de proceso. PNG, JPG o WebP de hasta 2 MB.</p>
              {(me.organization as any)?.logo
                ? <img src={(me.organization as any).logo} alt="Logo actual" className="mb-2 max-h-16 max-w-full rounded border border-slate-200 bg-white object-contain p-1" />
                : <p className="mb-2 text-[12.5px] text-slate-400">Todavía no hay logo: el encabezado muestra el nombre de la empresa.</p>}
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn btn-sm cursor-pointer">
                  Subir logo
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => {
                    const file = e.target.files?.[0]; e.target.value = "";
                    if (!file) return;
                    const fd = new FormData(); fd.append("logo", file);
                    intenta(async () => { await api("/orgs/current/logo/", { form: fd }); await refresh(); }, "Logo actualizado.");
                  }} />
                </label>
                {(me.organization as any)?.logo && <button className="btn btn-sm" onClick={() => intenta(async () => { await del("/orgs/current/logo/"); await refresh(); }, "Logo quitado.")}>Quitar</button>}
              </div>
            </Card>
          )}
          {admin && (
            <Card title="Invitar a alguien">
              <div className="space-y-3">
                <Field label="Correo"><input className="input" type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
                <Field label="Rol" hint={ROLES_DESC[inv.role]}>
                  <select className="input" value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>
                    {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </Field>
                <button className="btn btn-gold w-full justify-center" disabled={!inv.email}
                  onClick={() => intenta(async () => { await post("/orgs/current/invitations/", inv); setInv({ email: "", role: inv.role }); },
                    "Invitación enviada. El enlace vence en 7 días.")}>Enviar invitación</button>
              </div>
              {!!d.invitations?.length && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="label">Pendientes</div>
                  {d.invitations.map((i: any) => (
                    <div key={i.id} className="flex items-center justify-between py-1 text-[13px]">
                      <span>{i.email} · {ROLES[i.role]}<span className="block text-[11.5px] text-slate-400">vence {date(i.expires_at)}</span></span>
                      <button className="btn btn-sm" onClick={() => intenta(() => del(`/orgs/current/invitations/${i.id}/`), "Invitación cancelada.")}>Cancelar</button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
          <Card title="Otra empresa">
            <p className="mb-2 text-[12.5px] text-slate-500">¿Llevas más de un negocio? Crea otra empresa; sus datos quedan separados y cambias entre ellas desde el menú.</p>
            <div className="flex gap-2">
              <input className="input" placeholder="Nombre de la empresa" value={nueva} onChange={(e) => setNueva(e.target.value)} />
              <button className="btn" disabled={!nueva} onClick={() => intenta(async () => { await post("/orgs/", { name: nueva }); setNueva(""); await qc.invalidateQueries(); await refresh(); }, "Empresa creada.")}>Crear</button>
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}
