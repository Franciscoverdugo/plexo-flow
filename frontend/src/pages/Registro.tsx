import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post } from "../lib/api";
import { ErrorText } from "../components/ui";
import PublicFrame from "../components/PublicFrame";
import BotonGoogle from "../components/BotonGoogle";
import { useAuth } from "../lib/auth";
import { SelectorIdioma, useI18n } from "../lib/i18n";

export default function Registro() {
  const { t } = useI18n();
  const [f, setF] = useState({ name: "", email: "", company: "", password: "" });
  // con código de invitación (QR): se une a esa empresa en vez de crear una
  const [codigo] = useState(() => new URLSearchParams(window.location.search).get("codigo") || "");
  const cod = useQuery({ queryKey: ["unirse", codigo], queryFn: () => get<any>(`/unirse/${encodeURIComponent(codigo)}/`), enabled: !!codigo, retry: false });
  const [err, setErr] = useState<any>(null);
  const [listo, setListo] = useState(false);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const { me } = useAuth();
  const qc = useQueryClient();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await post("/auth/signup/", codigo ? { ...f, codigo } : f);
      if (r?.activa) { await qc.invalidateQueries(); nav("/", { replace: true }); return; }  // sin verificación de correo: entra directo
      setListo(true);
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  };
  if (listo)
    return (
      <PublicFrame title={t("Revisa tu correo", "Check your email")} subtitle={t(`Te enviamos un enlace a ${f.email} para activar tu cuenta. Vence en 48 horas.`, `We sent a link to ${f.email} to activate your account. It expires in 48 hours.`)}
        footer={<Link to="/login" className="font-semibold text-gold hover:underline">{t("Ir a entrar", "Go to sign in")}</Link>}>
        <p className="text-[13px] text-slate-600">{t(`Cuando lo abras, entrarás directo a tu empresa «${f.company}» para empezar a estructurar tu primer proceso.`, `When you open it, you'll go straight to your company "${f.company}" to start mapping your first process.`)}</p>
      </PublicFrame>
    );
  return (
    <PublicFrame title={t("Crea tu cuenta", "Create your account")} subtitle={t("Gratis. Mapea tus procesos, mide y mejora con tu equipo.", "Free. Map your processes, measure and improve with your team.")}
      footer={<>{t("¿Ya tienes cuenta?", "Already have an account?")} <Link to="/login" className="font-semibold text-gold hover:underline">{t("Entra", "Sign in")}</Link></>}>
      <div className="mb-3 flex justify-end"><SelectorIdioma /></div>
      {(me as any).google_client_id && !codigo && (
        <div className="mb-4">
          <BotonGoogle clientId={(me as any).google_client_id} />
          <div className="mt-3 flex items-center gap-2 text-[11.5px] text-slate-400"><span className="h-px flex-1 bg-slate-200" />{t("o con tu correo", "or with your email")}<span className="h-px flex-1 bg-slate-200" /></div>
        </div>
      )}
      <form onSubmit={submit} className="space-y-3">
        <ErrorText error={err} />
        <label className="block"><span className="label">{t("Tu nombre", "Your name")}</span><input className="input" autoFocus autoComplete="name" value={f.name} onChange={set("name")} /></label>
        <label className="block"><span className="label">{t("Correo", "Email")}</span><input className="input" type="email" autoComplete="email" value={f.email} onChange={set("email")} /></label>
        {codigo ? (
          <div className="rounded-lg border border-navy/20 bg-navy-50/50 px-3 py-2 text-[13px]">{cod.data ? <>{t("Te unirás a", "You'll join")} <b>{cod.data.organization}</b></> : cod.isError ? <span className="text-red-700">{t("El código ya no sirve.", "The code is no longer valid.")}</span> : "…"}</div>
        ) : <label className="block"><span className="label">{t("Nombre de tu empresa", "Company name")}</span><input className="input" autoComplete="organization" value={f.company} onChange={set("company")} /></label>}
        <label className="block">
          <span className="label">{t("Contraseña", "Password")}</span>
          <input className="input" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} />
          <span className="mt-1 block text-[11.5px] text-slate-500">{t("Mínimo 15 caracteres. Una frase de varias palabras es fácil de recordar y difícil de adivinar.", "At least 15 characters. A phrase of several words is easy to remember and hard to guess.")}</span>
        </label>
        <button className="btn btn-gold w-full justify-center" disabled={busy || !f.name || !f.email || (!f.company && !codigo) || !f.password}>{t("Crear mi cuenta", "Create my account")}</button>
      </form>
    </PublicFrame>
  );
}
