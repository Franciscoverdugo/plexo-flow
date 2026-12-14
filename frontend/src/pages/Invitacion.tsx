import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ROLES } from "../lib/format";
import { ErrorText } from "../components/ui";
import PublicFrame from "../components/PublicFrame";

export default function Invitacion() {
  const { token } = useParams();
  const { me } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ["invitacion", token], queryFn: () => get(`/invitations/${token}/`), retry: false });
  const [f, setF] = useState({ name: "", password: "" });
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const aceptar = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post(`/invitations/${token}/accept/`, me.authenticated ? {} : f);
      await qc.invalidateQueries();
      nav("/", { replace: true });
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };
  if (info.isLoading) return <PublicFrame title="Invitación"><p className="text-[13px] text-slate-500">Cargando…</p></PublicFrame>;
  if (info.isError)
    return (
      <PublicFrame title="Invitación no disponible" footer={<Link to="/login" className="font-semibold text-gold hover:underline">Ir a entrar</Link>}>
        <p className="text-[13px] text-slate-600">La invitación no existe, ya se usó o venció. Pide a quien te invitó que te mande otra.</p>
      </PublicFrame>
    );
  const d = info.data;
  const titulo = `Te invitaron a «${d.organization}»`;
  const sub = `Entrarás como ${ROLES[d.role] || d.role}. Invitación para ${d.email}.`;
  if (me.authenticated)
    return (
      <PublicFrame title={titulo} subtitle={sub}>
        <ErrorText error={err} />
        <button className="btn btn-gold w-full justify-center" disabled={busy} onClick={() => aceptar()}>Aceptar y entrar</button>
      </PublicFrame>
    );
  if (d.has_account)
    return (
      <PublicFrame title={titulo} subtitle={sub}>
        <p className="mb-3 text-[13px] text-slate-600">Ya tienes cuenta con ese correo. Entra y vuelve a abrir este enlace para aceptar.</p>
        <Link className="btn btn-primary w-full justify-center" to={`/login?next=/invitacion/${token}`}>Entrar</Link>
      </PublicFrame>
    );
  return (
    <PublicFrame title={titulo} subtitle={sub}>
      <form onSubmit={aceptar} className="space-y-3">
        <ErrorText error={err} />
        <label className="block"><span className="label">Tu nombre</span><input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="block">
          <span className="label">Crea una contraseña</span>
          <input className="input" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <span className="mt-1 block text-[11.5px] text-slate-500">Mínimo 15 caracteres.</span>
        </label>
        <button className="btn btn-gold w-full justify-center" disabled={busy || !f.name || !f.password}>Aceptar invitación</button>
      </form>
    </PublicFrame>
  );
}
