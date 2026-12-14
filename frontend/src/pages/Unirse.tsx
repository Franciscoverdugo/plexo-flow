import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ROLES, ROLES_EN } from "../lib/format";
import { SelectorIdioma, useI18n } from "../lib/i18n";
import { ErrorText } from "../components/ui";
import PublicFrame from "../components/PublicFrame";

/** Unirse a una empresa con el código (o el QR) que te dieron. */
export default function Unirse() {
  const { codigo = "" } = useParams();
  const { me } = useAuth();
  const { t, idioma } = useI18n();
  const nav = useNavigate();
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ["unirse", codigo], queryFn: () => get(`/unirse/${encodeURIComponent(codigo)}/`), retry: false });
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const rol = (r: string) => (idioma === "en" ? ROLES_EN : ROLES)[r] || r;
  const entrar = async () => {
    setBusy(true); setErr(null);
    try { await post(`/unirse/${encodeURIComponent(codigo)}/`); await qc.invalidateQueries(); nav("/", { replace: true }); window.location.reload(); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const aqui = `/unirse/${encodeURIComponent(codigo)}`;
  return (
    <PublicFrame title={t("Unirte a una empresa", "Join a company")}>
      <div className="mb-3 flex justify-end"><SelectorIdioma /></div>
      {info.isLoading ? <p className="text-[13px] text-slate-500">{t("Revisando el código…", "Checking the code…")}</p>
        : info.isError ? (
          <p className="text-[14px] text-red-700">{t("El código no existe, ya venció o lo revocaron. Pide uno nuevo a quien administra la empresa.", "The code doesn't exist, expired or was revoked. Ask your company administrator for a new one.")}</p>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border-2 border-navy/20 bg-navy-50/50 p-4 text-center">
              <div className="text-[12px] uppercase tracking-wide text-slate-500">{t("Te invitan a", "You're invited to")}</div>
              <div className="brand text-[22px] font-bold text-navy">{info.data.organization}</div>
              <div className="mt-1 text-[13px] text-slate-600">{t("como", "as")} <b>{rol(info.data.role)}</b> · <span className="font-mono">{codigo.toUpperCase()}</span></div>
            </div>
            <ErrorText error={err} />
            {me.authenticated ? (
              <button className="btn btn-gold min-h-[48px] w-full justify-center text-[15px]" disabled={busy} onClick={entrar}>
                {t(`Unirme como ${me.full_name}`, `Join as ${me.full_name}`)}</button>
            ) : (
              <div className="grid gap-2">
                <Link className="btn btn-gold min-h-[48px] justify-center text-[15px]" to={`/registro?codigo=${encodeURIComponent(codigo)}`}>{t("Crear mi cuenta y unirme", "Create my account and join")}</Link>
                <Link className="btn min-h-[48px] justify-center" to={`/login?next=${encodeURIComponent(aqui)}`}>{t("Ya tengo cuenta: entrar", "I have an account: sign in")}</Link>
              </div>
            )}
          </div>
        )}
    </PublicFrame>
  );
}
