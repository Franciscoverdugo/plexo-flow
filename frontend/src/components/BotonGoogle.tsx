import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { post } from "../lib/api";
import { ErrorText } from "./ui";

declare global { interface Window { google?: any } }

let cargando: Promise<void> | null = null;
function cargarGIS() {
  if (window.google?.accounts?.id) return Promise.resolve();
  cargando ??= new Promise((ok, mal) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true; s.onload = () => ok(); s.onerror = () => mal(new Error("No cargó Google"));
    document.head.appendChild(s);
  });
  return cargando;
}

/**
 * Botón «Continuar con Google» (Google Identity Services). Google entrega un ID token; el servidor lo valida.
 * Si la persona no tiene cuenta, se le pide solo el nombre de su empresa.
 */
export default function BotonGoogle({ clientId, siguiente = "/" }: { clientId?: string | null; siguiente?: string }) {
  const caja = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  const qc = useQueryClient();
  const [err, setErr] = useState<any>(null);
  const [nuevo, setNuevo] = useState<{ credential: string; email: string } | null>(null);
  const [empresa, setEmpresa] = useState("");
  const [busy, setBusy] = useState(false);

  const entrar = async (credential: string, company?: string) => {
    setErr(null); setBusy(true);
    try {
      const r = await post("/auth/google/", company ? { credential, company } : { credential });
      if (r?.nuevo) { setNuevo({ credential, email: r.email }); return; }
      await qc.invalidateQueries();
      nav(siguiente, { replace: true });
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  useEffect(() => {
    if (!clientId) return;
    let vivo = true;
    cargarGIS().then(() => {
      if (!vivo || !caja.current) return;
      window.google.accounts.id.initialize({ client_id: clientId, callback: (r: any) => entrar(r.credential), ux_mode: "popup", locale: "es" });
      window.google.accounts.id.renderButton(caja.current, { theme: "outline", size: "large", text: "continue_with", shape: "rectangular", locale: "es", width: Math.min(caja.current.offsetWidth || 320, 400) });
    }).catch((e) => setErr(e));
    return () => { vivo = false; };
  }, [clientId]);

  if (!clientId) return null;
  if (nuevo)
    return (
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); entrar(nuevo.credential, empresa.trim()); }}>
        <p className="text-[13px] text-slate-600">Vas a crear tu cuenta con <b>{nuevo.email}</b>. ¿Cómo se llama tu empresa?</p>
        <input className="input" autoFocus placeholder="Nombre de tu empresa" value={empresa} onChange={(e) => setEmpresa(e.target.value)} />
        <ErrorText error={err} />
        <button className="btn btn-gold w-full justify-center" disabled={busy || !empresa.trim()}>Crear mi cuenta</button>
      </form>
    );
  return (
    <div className="space-y-2">
      <div ref={caja} className="flex min-h-[44px] justify-center" data-boton-google />
      <ErrorText error={err} />
    </div>
  );
}
