import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Globe2, ShieldCheck } from "lucide-react";
import { post } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { ErrorText, Field, Modal } from "./ui";
import { Miniatura } from "../pages/Lienzos";

/** Compartir el flujo en la comunidad: primero se ve exactamente lo que saldrá (anonimizado), luego se publica. */
export default function PublicarComunidad({ flujoId, onClose }: { flujoId: number | string; onClose: () => void }) {
  const { t } = useI18n();
  const vp = useQuery({ queryKey: ["galeria-vista", flujoId], queryFn: () => post<any>(`/flujos/${flujoId}/galeria/vista-previa/`), retry: false });
  const [v, setV] = useState<{ titulo: string | null; descripcion: string; industria: string; autor: boolean }>({ titulo: null, descripcion: "", industria: "", autor: false });
  const [err, setErr] = useState<any>(null);
  const [listo, setListo] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const c = vp.data?.contenido;
  const titulo = v.titulo ?? c?.nombre ?? "";
  const publicar = async () => {
    setBusy(true); setErr(null);
    try { setListo(await post("/galeria/", { flujo: flujoId, titulo, descripcion: v.descripcion, industria: v.industria, mostrar_autor: v.autor })); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const ETQ: Record<string, string> = { "[EMPRESA]": t("nombre de la empresa", "company name"), "[PERSONA]": t("nombres de personas", "people's names"),
    "[CORREO]": t("correos", "emails"), "[TELÉFONO]": t("teléfonos", "phone numbers"), "[WEB]": t("direcciones web", "web addresses") };
  return (
    <Modal wide title={<span className="inline-flex items-center gap-2"><Globe2 size={18} /> {t("Compartir en la comunidad", "Share with the community")}</span>} onClose={onClose}
      footer={listo ? <button className="btn btn-primary" onClick={onClose}>{t("Listo", "Done")}</button> : <>
        <button className="btn" onClick={onClose}>{t("Cancelar", "Cancel")}</button>
        <button className="btn btn-gold" disabled={busy || !c || !titulo.trim()} onClick={publicar}>{t("Publicar copia anónima", "Publish anonymous copy")}</button></>}>
      {listo ? (
        <p className="text-[14px] text-slate-700">{t("Publicado. Otras empresas ya pueden verlo y duplicarlo desde Comunidad. Puedes retirarlo cuando quieras.", "Published. Other companies can now see and duplicate it from Community. You can withdraw it anytime.")}</p>
      ) : vp.isLoading ? <p className="text-[13px] text-slate-500">{t("Preparando la copia anónima…", "Preparing the anonymous copy…")}</p> : vp.isError ? <ErrorText error={vp.error} /> : (
        <div className="space-y-3">
          <ErrorText error={err} />
          <div className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[12.5px] text-emerald-900">
            <ShieldCheck size={18} className="shrink-0" />
            <div>
              <b>{t("Se publica una copia, no tu flujo.", "A copy is published, not your flow.")}</b>{" "}
              {t("Se quitan", "Removed:")} {vp.data.quitado.findings} findings, {vp.data.quitado.documentos} {t("documentos", "documents")}, {vp.data.quitado.fotos} {t("fotos/videos, proveedores, clientes y referencias", "photos/videos, suppliers, customers and references")}.
              {vp.data.reemplazos.length > 0 && <> {t("Se reemplazaron", "Replaced")}: {vp.data.reemplazos.map((r: string) => ETQ[r] || r).join(", ")}.</>}
              <div className="mt-1 text-emerald-800">{t("Revisa abajo que no quede nada confidencial (por ejemplo nombres de clientes escritos en un paso). Si algo no debe salir, cámbialo en el flujo y vuelve a abrir esto.", "Check below that nothing confidential remains (e.g. customer names written in a step). If something shouldn't go out, change it in the flow and reopen this.")}</div>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-3">
              <Field label={t("Título", "Title")}><input className="input" value={titulo} maxLength={160} onChange={(e) => setV({ ...v, titulo: e.target.value })} /></Field>
              <Field label={t("Para qué sirve", "What it's for")}><textarea className="input" rows={3} maxLength={2000} value={v.descripcion} onChange={(e) => setV({ ...v, descripcion: e.target.value })} placeholder={t("Ej.: flujo de compras para una planta mediana, con aprobación por monto", "E.g. purchasing flow for a mid-size plant, with approval by amount")} /></Field>
              <Field label={t("Industria", "Industry")}><input className="input" list="industrias" value={v.industria} maxLength={60} onChange={(e) => setV({ ...v, industria: e.target.value })} />
                <datalist id="industrias">{["Manufactura", "Textil", "Alimentos", "Logística", "Servicios", "Salud", "Construcción", "Comercio", "Software"].map((x) => <option key={x} value={x} />)}</datalist></Field>
              <label className="flex min-h-[40px] items-center gap-2 text-[13px]"><input type="checkbox" className="h-4 w-4" checked={v.autor} onChange={(e) => setV({ ...v, autor: e.target.checked })} />
                {t("Mostrar mi nombre como autor (si no, aparece como anónimo)", "Show my name as author (otherwise it appears as anonymous)")}</label>
            </div>
            <div className="min-w-0">
              <div className="h-36 rounded border border-slate-200 bg-slate-50 p-2"><Miniatura m={vp.data.miniatura} /></div>
              <div className="label mt-2">{t("Lo que se verá", "What others will see")}</div>
              <ol className="max-h-56 space-y-1 overflow-y-auto rounded border border-slate-200 p-2 text-[12.5px]">
                {(c.nodos as any[]).filter((n) => n.tipo !== "inicio" && n.tipo !== "fin").map((n, i) => (
                  <li key={i}><b>{i + 1}.</b> {n.texto}{n.responsable ? <span className="text-slate-500"> · {n.responsable}</span> : null}{n.detalle ? <span className="block pl-4 text-slate-500">{n.detalle}</span> : null}</li>
                ))}
              </ol>
              {c.descripcion && <p className="mt-2 text-[12px] text-slate-500"><b>{t("Objetivo", "Purpose")}:</b> {c.descripcion}</p>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
