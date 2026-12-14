import { Fragment, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Mail, QrCode, RefreshCw, Search, Trash2 } from "lucide-react";
import { API, api, del, get, patch, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { BELTS, date, dateTime, ROLES, ROLES_EN } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { Card, ErrorText, Field, Loading, Page } from "../components/ui";

const DESC: Record<string, [string, string]> = {
  admin: ["Todo, incluido invitar, quitar personas y departamentos", "Everything, including inviting and removing people and departments"],
  owner: ["Edita todos los flujos y maneja departamentos", "Edits every flow and manages departments"],
  editor: ["Documenta y cambia los flujos de sus departamentos", "Documents and changes the flows of their departments"],
  calidad: ["Registra findings, evidencia y pasos de trabajo en piso; no cambia el diagrama", "Records findings, evidence and work steps on the floor; doesn't change the diagram"],
  viewer: ["Solo consulta", "Read only"],
  reporta: ["Solo reporta problemas desde el QR del paso", "Only reports problems from the step QR code"],
};
const TONO: Record<string, string> = { admin: "bg-navy text-white", owner: "bg-navy-100 text-navy", editor: "bg-emerald-100 text-emerald-800", calidad: "bg-amber-100 text-amber-900", viewer: "bg-slate-100 text-slate-700", reporta: "bg-slate-100 text-slate-600" };

function iniciales(n: string) {
  return n.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0]?.toUpperCase()).join("") || "?";
}

/** Código corto con QR para unirse sin correo. */
function CodigoInvitacion({ onError }: { onError: (e: any) => void }) {
  const { t, idioma } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["codigo-invitacion"], queryFn: () => get<any>("/orgs/current/codigo/") });
  const [rol, setRol] = useState("editor");
  const [copiado, setCopiado] = useState(false);
  const roles = idioma === "en" ? ROLES_EN : ROLES;
  const hacer = async (fn: () => Promise<any>) => { onError(null); try { await fn(); await qc.invalidateQueries({ queryKey: ["codigo-invitacion"] }); } catch (e) { onError(e); } };
  const c = q.data;
  return (
    <Card title={t("Código de invitación", "Invitation code")}>
      <p className="mb-3 text-[12.5px] text-slate-500">{t("Para que tu equipo se una sin correo: comparte el código o pega el QR en la pared. Vence en 7 días y nunca da rol de administrador.", "So your team can join without email: share the code or put the QR on the wall. It expires in 7 days and never grants administrator rights.")}</p>
      {q.isLoading ? <Loading /> : c ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <img src={`${API}/orgs/current/codigo/qr.svg?v=${c.codigo}`} alt={t("QR para unirse", "QR code to join")} className="h-28 w-28 rounded border border-slate-200 bg-white p-1" />
            <div className="min-w-0">
              <div className="font-mono text-[24px] font-bold tracking-wider text-navy">{c.codigo}</div>
              <div className="text-[12px] text-slate-500">{roles[c.role]} · {t("vence", "expires")} {date(c.expires_at)} · {c.usos} {t("uso(s)", "use(s)")}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn min-h-[40px] justify-center" onClick={async () => { try { await navigator.clipboard.writeText(c.enlace); setCopiado(true); setTimeout(() => setCopiado(false), 2000); } catch { prompt(t("Copia el enlace:", "Copy the link:"), c.enlace); } }}>
              <Copy size={14} /> {copiado ? t("¡Copiado!", "Copied!") : t("Copiar enlace", "Copy link")}</button>
            <button className="btn min-h-[40px] justify-center" onClick={() => window.open(`${API}/orgs/current/codigo/qr.svg`, "_blank")}><QrCode size={14} /> {t("Imprimir QR", "Print QR")}</button>
            <button className="btn min-h-[40px] justify-center" onClick={() => confirm(t("¿Crear un código nuevo? El actual deja de servir.", "Create a new code? The current one stops working.")) && hacer(() => post("/orgs/current/codigo/", { role: c.role }))}><RefreshCw size={14} /> {t("Nuevo código", "New code")}</button>
            <button className="btn btn-danger min-h-[40px] justify-center" onClick={() => hacer(() => del("/orgs/current/codigo/"))}><Trash2 size={14} /> {t("Revocar", "Revoke")}</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <select className="input w-auto min-h-[40px]" value={rol} onChange={(e) => setRol(e.target.value)} aria-label={t("Rol", "Role")}>
            {["editor", "calidad", "viewer"].map((r) => <option key={r} value={r}>{roles[r]}</option>)}
          </select>
          <button className="btn btn-gold min-h-[40px]" onClick={() => hacer(() => post("/orgs/current/codigo/", { role: rol }))}><QrCode size={15} /> {t("Crear código", "Create code")}</button>
        </div>
      )}
    </Card>
  );
}

export default function Equipo() {
  const { me, refresh } = useAuth();
  const { t, idioma } = useI18n();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["empresa-actual", me.organization?.id], queryFn: () => get("/orgs/current/") });
  const [inv, setInv] = useState({ email: "", role: "editor" });
  const [nueva, setNueva] = useState("");
  const [unirme, setUnirme] = useState("");
  const [buscar, setBuscar] = useState("");
  const [err, setErr] = useState<any>(null);
  const [aviso, setAviso] = useState("");
  const roles = idioma === "en" ? ROLES_EN : ROLES;
  const recargar = () => qc.invalidateQueries({ queryKey: ["empresa-actual"] });
  const intenta = async (fn: () => Promise<any>, ok = "") => {
    setErr(null); setAviso("");
    try { await fn(); if (ok) setAviso(ok); await recargar(); } catch (e) { setErr(e); }
  };
  if (q.isLoading) return <Loading />;
  const d = q.data;
  const admin = d?.my_role === "admin";
  const personas = (d.members as any[]).filter((m) => !buscar || `${m.name} ${m.email} ${m.job_title}`.toLowerCase().includes(buscar.toLowerCase()));
  const porRol = Object.keys(ROLES).map((r) => [r, (d.members as any[]).filter((m) => m.role === r).length] as const).filter(([, n]) => n);

  return (
    <Page title={t("Equipo", "Team")} subtitle={t(`${d?.name}: cada empresa tiene sus propios datos; nada se comparte con otras.`, `${d?.name}: each company has its own data; nothing is shared with others.`)}>
      <ErrorText error={err} />
      {aviso && <div className="mb-3 rounded border border-green-200 bg-green-50 px-3 py-2 text-[13px] text-green-800">{aviso}</div>}
      <div className="grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-72"><Search size={14} className="absolute left-2.5 top-3 text-slate-400" />
              <input className="input min-h-[40px] pl-8" placeholder={t("Buscar persona…", "Search people…")} value={buscar} onChange={(e) => setBuscar(e.target.value)} /></div>
            <div className="flex flex-wrap gap-1.5 text-[12px]">
              {porRol.map(([r, n]) => <span key={r} className={`rounded-full px-2.5 py-1 font-semibold ${TONO[r]}`}>{roles[r]} · {n}</span>)}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {personas.map((m: any) => (
              <div key={m.user_id} className="card p-3">
                <div className="flex items-start gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-navy text-[15px] font-bold text-white">{iniciales(m.name)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14.5px] font-semibold text-navy">{m.name}{m.user_id === me.id && <span className="ml-1 font-normal text-slate-400">({t("tú", "you")})</span>}</div>
                    <div className="truncate text-[12px] text-slate-500">{m.job_title || m.email}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${TONO[m.role]}`} title={DESC[m.role]?.[idioma === "en" ? 1 : 0]}>{roles[m.role]}</span>
                      {m.belt && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">{BELTS[m.belt]}</span>}
                      {m.departamentos.map((dp: any) => (
                        <span key={dp.id} className="inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600">
                          <span className="h-2 w-2 rounded-full" style={{ background: dp.color }} />{dp.nombre}</span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="mt-2 text-[11.5px] text-slate-400">{t("Desde", "Since")} {date(m.since)}{m.ultimo_acceso ? ` · ${t("último acceso", "last seen")} ${dateTime(m.ultimo_acceso)}` : ""}</div>
                {admin && m.user_id !== me.id && (
                  <div className="mt-2 grid grid-cols-[1fr_1fr_auto] gap-2 border-t border-slate-100 pt-2">
                    <select className="input min-h-[40px] py-1" value={m.role} aria-label={t("Rol", "Role")} title={DESC[m.role]?.[idioma === "en" ? 1 : 0]}
                      onChange={(e) => intenta(() => patch(`/orgs/current/members/${m.user_id}/`, { role: e.target.value }), t("Rol actualizado.", "Role updated."))}>
                      {Object.keys(ROLES).map((k) => <option key={k} value={k}>{roles[k]}</option>)}
                    </select>
                    <select className="input min-h-[40px] py-1" value={m.belt || ""} aria-label={t("Cinta", "Belt")} title={t("Black Belt y Master aprueban versiones oficiales en esta empresa", "Black Belt and Master approve official versions in this company")}
                      onChange={(e) => intenta(() => patch(`/orgs/current/members/${m.user_id}/`, { belt: e.target.value }), t("Cinta actualizada.", "Belt updated."))}>
                      {Object.entries(BELTS).map(([k, v]) => <option key={k} value={k}>{k ? v : t("Sin cinta", "No belt")}</option>)}
                    </select>
                    <button className="btn btn-danger min-h-[40px] min-w-[40px] justify-center" aria-label={t(`Quitar a ${m.name}`, `Remove ${m.name}`)}
                      onClick={() => confirm(t(`¿Quitar a ${m.name} de ${d.name}? Su cuenta no se borra.`, `Remove ${m.name} from ${d.name}? Their account is not deleted.`)) &&
                        intenta(() => del(`/orgs/current/members/${m.user_id}/`), t("Persona quitada de la empresa.", "Person removed from the company."))}><Trash2 size={15} /></button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <Card title={t("Qué puede hacer cada rol", "What each role can do")}>
            <dl className="grid gap-x-4 gap-y-1.5 text-[12.5px] sm:grid-cols-[auto_1fr]">
              {Object.keys(ROLES).map((r) => <Fragment key={r}><dt className="font-semibold text-slate-700">{roles[r]}</dt><dd className="text-slate-500">{DESC[r][idioma === "en" ? 1 : 0]}</dd></Fragment>)}
            </dl>
            <p className="mt-2 text-[12px] text-slate-500">{t("Los permisos por departamento se configuran en Flujos → Departamentos.", "Per-department permissions are set in Flows → Departments.")}</p>
          </Card>
        </div>

        <div className="space-y-4">
          {admin && <CodigoInvitacion onError={setErr} />}
          {admin && (
            <Card title={t("Invitar por correo", "Invite by email")}>
              <div className="space-y-3">
                <Field label={t("Correo", "Email")}><input className="input" type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
                <Field label={t("Rol", "Role")} hint={DESC[inv.role]?.[idioma === "en" ? 1 : 0]}>
                  <select className="input" value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>
                    {Object.keys(ROLES).map((k) => <option key={k} value={k}>{roles[k]}</option>)}
                  </select>
                </Field>
                <button className="btn btn-gold min-h-[40px] w-full justify-center" disabled={!inv.email}
                  onClick={() => intenta(async () => { await post("/orgs/current/invitations/", inv); setInv({ email: "", role: inv.role }); },
                    t("Invitación enviada. El enlace vence en 7 días.", "Invitation sent. The link expires in 7 days."))}><Mail size={15} /> {t("Enviar invitación", "Send invitation")}</button>
              </div>
              {!!d.invitations?.length && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="label">{t("Pendientes", "Pending")}</div>
                  {d.invitations.map((i: any) => (
                    <div key={i.id} className="flex items-center justify-between gap-2 py-1 text-[13px]">
                      <span className="min-w-0 truncate">{i.email} · {roles[i.role]}<span className="block text-[11.5px] text-slate-400">{t("vence", "expires")} {date(i.expires_at)}</span></span>
                      <button className="btn btn-sm" onClick={() => intenta(() => del(`/orgs/current/invitations/${i.id}/`), t("Invitación cancelada.", "Invitation cancelled."))}>{t("Cancelar", "Cancel")}</button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
          {admin && (
            <Card title={t("Logo de la empresa", "Company logo")}>
              <p className="mb-2 text-[12.5px] text-slate-500">{t("Sale en el encabezado de los procedimientos y hojas de proceso. PNG, JPG o WebP de hasta 2 MB.", "Shown in the header of procedures and process sheets. PNG, JPG or WebP up to 2 MB.")}</p>
              {(me.organization as any)?.logo
                ? <img src={(me.organization as any).logo} alt="Logo" className="mb-2 max-h-16 max-w-full rounded border border-slate-200 bg-white object-contain p-1" />
                : <p className="mb-2 text-[12.5px] text-slate-400">{t("Todavía no hay logo: el encabezado muestra el nombre de la empresa.", "No logo yet: the header shows the company name.")}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn btn-sm cursor-pointer">
                  {t("Subir logo", "Upload logo")}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => {
                    const file = e.target.files?.[0]; e.target.value = "";
                    if (!file) return;
                    const fd = new FormData(); fd.append("logo", file);
                    intenta(async () => { await api("/orgs/current/logo/", { form: fd }); await refresh(); }, t("Logo actualizado.", "Logo updated."));
                  }} />
                </label>
                {(me.organization as any)?.logo && <button className="btn btn-sm" onClick={() => intenta(async () => { await del("/orgs/current/logo/"); await refresh(); }, t("Logo quitado.", "Logo removed."))}>{t("Quitar", "Remove")}</button>}
              </div>
            </Card>
          )}
          <Card title={t("Otra empresa", "Another company")}>
            <p className="mb-2 text-[12.5px] text-slate-500">{t("¿Te dieron un código? Úsalo para unirte. ¿Llevas otro negocio? Crea otra empresa; sus datos quedan separados.", "Got a code? Use it to join. Running another business? Create another company; its data stays separate.")}</p>
            <div className="mb-2 flex gap-2">
              <input className="input min-h-[40px] font-mono uppercase" placeholder="ABCD-2345" value={unirme} onChange={(e) => setUnirme(e.target.value)} aria-label={t("Código de invitación", "Invitation code")} />
              <button className="btn min-h-[40px]" disabled={unirme.replace(/[^a-z0-9]/gi, "").length !== 8} onClick={() => nav(`/unirse/${unirme.trim()}`)}>{t("Unirme", "Join")}</button>
            </div>
            <div className="flex gap-2">
              <input className="input min-h-[40px]" placeholder={t("Nombre de la empresa", "Company name")} value={nueva} onChange={(e) => setNueva(e.target.value)} />
              <button className="btn min-h-[40px]" disabled={!nueva} onClick={() => intenta(async () => { await post("/orgs/", { name: nueva }); setNueva(""); await qc.invalidateQueries(); await refresh(); }, t("Empresa creada.", "Company created."))}>{t("Crear", "Create")}</button>
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}
