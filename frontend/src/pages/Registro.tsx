import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { post } from "../lib/api";
import { ErrorText } from "../components/ui";
import PublicFrame from "../components/PublicFrame";
import BotonGoogle from "../components/BotonGoogle";
import { useAuth } from "../lib/auth";

export default function Registro() {
  const [f, setF] = useState({ name: "", email: "", company: "", password: "" });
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
      const r = await post("/auth/signup/", f);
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
      <PublicFrame title="Revisa tu correo" subtitle={`Te enviamos un enlace a ${f.email} para activar tu cuenta. Vence en 48 horas.`}
        footer={<Link to="/login" className="font-semibold text-gold hover:underline">Ir a entrar</Link>}>
        <p className="text-[13px] text-slate-600">Cuando lo abras, entrarás directo a tu empresa «{f.company}» para empezar a estructurar tu primer proceso.</p>
      </PublicFrame>
    );
  return (
    <PublicFrame title="Crea tu cuenta" subtitle="Gratis. Mapea tus procesos, mide y mejora con tu equipo."
      footer={<>¿Ya tienes cuenta? <Link to="/login" className="font-semibold text-gold hover:underline">Entra</Link></>}>
      {(me as any).google_client_id && (
        <div className="mb-4">
          <BotonGoogle clientId={(me as any).google_client_id} />
          <div className="mt-3 flex items-center gap-2 text-[11.5px] text-slate-400"><span className="h-px flex-1 bg-slate-200" />o con tu correo<span className="h-px flex-1 bg-slate-200" /></div>
        </div>
      )}
      <form onSubmit={submit} className="space-y-3">
        <ErrorText error={err} />
        <label className="block"><span className="label">Tu nombre</span><input className="input" autoFocus autoComplete="name" value={f.name} onChange={set("name")} /></label>
        <label className="block"><span className="label">Correo</span><input className="input" type="email" autoComplete="email" value={f.email} onChange={set("email")} /></label>
        <label className="block"><span className="label">Nombre de tu empresa</span><input className="input" autoComplete="organization" value={f.company} onChange={set("company")} /></label>
        <label className="block">
          <span className="label">Contraseña</span>
          <input className="input" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} />
          <span className="mt-1 block text-[11.5px] text-slate-500">Mínimo 15 caracteres. Una frase de varias palabras es fácil de recordar y difícil de adivinar.</span>
        </label>
        <button className="btn btn-gold w-full justify-center" disabled={busy || !f.name || !f.email || !f.company || !f.password}>Crear mi cuenta</button>
      </form>
    </PublicFrame>
  );
}
