import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Globe2, Search, Trash2 } from "lucide-react";
import { del, get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { ErrorText, Loading, Modal } from "../components/ui";
import { Miniatura } from "./Lienzos";

/** Comunidad: flujos que otras empresas compartieron (anonimizados) para verlos y duplicarlos como punto de partida. */
export default function Galeria() {
  const { can } = useAuth();
  const { t } = useI18n();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [industria, setIndustria] = useState("");
  const lista = useQuery({ queryKey: ["galeria"], queryFn: () => get<any[]>("/galeria/") });
  const [abierta, setAbierta] = useState<number | null>(null);
  const det = useQuery({ queryKey: ["galeria", abierta], queryFn: () => get<any>(`/galeria/${abierta}/`), enabled: abierta != null });
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const industrias = Array.from(new Set((lista.data || []).map((p) => p.industria).filter(Boolean))).sort() as string[];
  const vis = (lista.data || []).filter((p) => (!industria || p.industria === industria) &&
    (!q || `${p.titulo} ${p.descripcion} ${p.industria} ${p.areas.join(" ")}`.toLowerCase().includes(q.toLowerCase())));
  const duplicar = async (id: number) => {
    setBusy(true); setErr(null);
    try { const r = await post<any>(`/galeria/${id}/duplicar/`); qc.invalidateQueries({ queryKey: ["flujos"] }); nav(`/flujo/${r.id}`); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const retirar = async (id: number) => {
    if (!confirm(t("¿Retirar esta publicación de la comunidad? Las copias que otros ya hicieron se quedan con ellos.", "Withdraw this from the community? Copies others already made stay with them."))) return;
    try { await del(`/galeria/${id}/`); setAbierta(null); qc.invalidateQueries({ queryKey: ["galeria"] }); } catch (e) { setErr(e); }
  };
  return (
    <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-6">
      <h1 className="brand flex items-center gap-2 text-[22px] font-bold text-navy sm:text-[24px]"><Globe2 size={22} /> {t("Comunidad", "Community")}</h1>
      <p className="mb-4 max-w-[75ch] text-[13px] text-slate-500">{t("Flujos que otras empresas compartieron, sin datos de la empresa ni de las personas. Duplica uno como punto de partida y adáptalo a tu operación. Para compartir uno tuyo: ábrelo → Exportar → Compartir en la comunidad.", "Flows other companies shared, without company or personal data. Duplicate one as a starting point and adapt it. To share yours: open it → Export → Share with the community.")}</p>
      <ErrorText error={err} />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative w-full sm:w-80"><Search size={14} className="absolute left-2.5 top-3 text-slate-400" />
          <input className="input min-h-[40px] pl-8" placeholder={t("Buscar: compras, almacén, quejas…", "Search: purchasing, warehouse, complaints…")} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {!!industrias.length && (
          <select className="input min-h-[40px] w-auto" value={industria} onChange={(e) => setIndustria(e.target.value)} aria-label={t("Industria", "Industry")}>
            <option value="">{t("Todas las industrias", "All industries")}</option>{industrias.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
        )}
      </div>
      {lista.isLoading ? <Loading /> : !vis.length ? (
        <div className="card p-10 text-center text-[13.5px] text-slate-500">{(lista.data || []).length ? t("Nada coincide con la búsqueda.", "Nothing matches.") : t("Todavía nadie ha compartido flujos. ¡Sé el primero!", "No one has shared flows yet. Be the first!")}</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {vis.map((p) => (
            <button key={p.id} type="button" onClick={() => setAbierta(p.id)} className="card overflow-hidden text-left transition hover:border-navy hover:shadow-md">
              <div className="h-32 border-b border-slate-100 bg-slate-50 p-2"><Miniatura m={p.miniatura} /></div>
              <div className="space-y-1 p-3">
                <div className="brand text-[15px] font-bold leading-tight text-navy">{p.titulo}</div>
                {p.descripcion && <div className="line-clamp-2 text-[12.5px] text-slate-600">{p.descripcion}</div>}
                <div className="flex flex-wrap gap-x-2 text-[11.5px] text-slate-500">
                  {p.industria && <span className="font-semibold text-slate-700">{p.industria}</span>}
                  <span>{p.pasos} {t("pasos", "steps")}</span><span>· {p.areas.length} {t("áreas", "areas")}</span>
                  <span>· {p.duplicados} {t("copias", "copies")}</span><span>· {p.autor || t("Anónimo", "Anonymous")}</span>
                  {p.mia && <span className="font-semibold text-emerald-700">· {t("de tu empresa", "yours")}</span>}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
      {abierta != null && (
        <Modal wide title={det.data?.titulo || "…"} onClose={() => setAbierta(null)}
          footer={<>
            {det.data?.mia && can("owner") && <button className="btn btn-danger mr-auto" onClick={() => retirar(abierta)}><Trash2 size={14} /> {t("Retirar", "Withdraw")}</button>}
            <button className="btn" onClick={() => setAbierta(null)}>{t("Cerrar", "Close")}</button>
            {can("editor") && <button className="btn btn-gold" disabled={busy || !det.data} onClick={() => duplicar(abierta)}><Copy size={14} /> {t("Duplicar a mi empresa", "Duplicate to my company")}</button>}
          </>}>
          {!det.data ? <Loading /> : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-2">
                <div className="h-48 rounded border border-slate-200 bg-slate-50 p-2"><Miniatura m={det.data.miniatura} /></div>
                {det.data.descripcion && <p className="text-[13px] text-slate-700">{det.data.descripcion}</p>}
                <p className="text-[12px] text-slate-500">{det.data.industria ? `${det.data.industria} · ` : ""}{det.data.autor || t("Anónimo", "Anonymous")} · {date(det.data.created_at)}</p>
                <div className="flex flex-wrap gap-1">{det.data.areas.map((a: string) => <span key={a} className="rounded-full border border-slate-200 px-2 py-0.5 text-[11.5px]">{a}</span>)}</div>
              </div>
              <ol className="max-h-80 space-y-1 overflow-y-auto rounded border border-slate-200 p-2 text-[13px]">
                {(det.data.contenido.nodos as any[]).filter((n) => n.tipo !== "inicio" && n.tipo !== "fin").map((n, i) => (
                  <li key={i}><b>{i + 1}.</b> {n.texto}{n.responsable ? <span className="text-slate-500"> · {n.responsable}</span> : null}</li>
                ))}
              </ol>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
