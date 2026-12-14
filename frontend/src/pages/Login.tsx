import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { SelectorIdioma, useI18n } from "../lib/i18n";
import { ErrorText } from "../components/ui";
import PublicFrame from "../components/PublicFrame";
import BotonGoogle from "../components/BotonGoogle";

export default function Login() {
  const { me } = useAuth();
  const { t } = useI18n();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  // a dónde volver al entrar (p. ej. el QR de un paso); solo rutas internas
  // se lee una sola vez al montar: un re-render después de navegar ya no tiene ?next
  const [next] = useState(() => {
    const pedido = new URLSearchParams(window.location.search).get("next") || "/";
    return pedido.startsWith("/") && !pedido.startsWith("//") ? pedido : "/";
  });
  if (me.authenticated && window.location.pathname.endsWith("/login")) setTimeout(() => nav(next, { replace: true }), 0);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post("/auth/login/", { username: u.trim(), password: p });
      await qc.invalidateQueries();
      nav(next, { replace: true });
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };
  return (
    <PublicFrame title={t("Entrar", "Sign in")} footer={<>{t("¿No tienes cuenta?", "No account yet?")} <Link to="/registro" className="font-semibold text-gold hover:underline">{t("Regístrate gratis", "Sign up free")}</Link></>}>
      <div className="mb-3 flex justify-end"><SelectorIdioma /></div>
      <form onSubmit={submit} className="space-y-3">
        <ErrorText error={err} />
        <label className="block"><span className="label">{t("Correo", "Email")}</span><input className="input" autoFocus autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} /></label>
        <label className="block"><span className="label">{t("Contraseña", "Password")}</span><input className="input" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} /></label>
        <button className="btn btn-primary w-full justify-center" disabled={busy || !u || !p}>{t("Entrar", "Sign in")}</button>
      </form>
      {(me as any).google_client_id && (
        <div className="mt-4">
          <div className="mb-3 flex items-center gap-2 text-[11.5px] text-slate-400"><span className="h-px flex-1 bg-slate-200" />{t("o", "or")}<span className="h-px flex-1 bg-slate-200" /></div>
          <BotonGoogle clientId={(me as any).google_client_id} siguiente={next} />
        </div>
      )}
      <p className="mt-4 text-[11.5px] leading-snug text-slate-500">
        {t(`Aviso de privacidad: ${me.privacy?.controller || "Plexo Consulting"} usa tu nombre, correo y actividad en este sistema solo para documentar y mejorar los procesos de tu empresa. La actividad queda en una bitácora. Para ejercer tus derechos ARCO (acceso, rectificación, cancelación, oposición) escribe a ${me.privacy?.contact || "contacto@plexoconsulting.com"}.`,
          `Privacy notice: ${me.privacy?.controller || "Plexo Consulting"} uses your name, email and activity in this system only to document and improve your company's processes. Activity is kept in an audit log. To access, correct or delete your data, write to ${me.privacy?.contact || "contacto@plexoconsulting.com"}.`)}
      </p>
    </PublicFrame>
  );
}
