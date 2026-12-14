import { useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { api, post } from "../lib/api";
import { reducir } from "../lib/captura";
import { useI18n } from "../lib/i18n";
import { ErrorText } from "./ui";

/**
 * Registrar un finding en piso en una sola hoja: foto primero (opcional pero recomendada), qué está mal,
 * gravedad con 3 botones grandes y guardar. Queda pegado al paso y ligado a la versión oficial vigente.
 */
export default function NuevoFinding({ flujo, paso, onListo, onCerrar }: { flujo: any; paso: any; onListo: (n: any) => void; onCerrar: () => void }) {
  const { t } = useI18n();
  const [texto, setTexto] = useState("");
  const [sev, setSev] = useState(3);
  const [foto, setFoto] = useState<File | null>(null);
  const [vista, setVista] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<any>(null);
  const camara = useRef<HTMLInputElement>(null);
  const elegir = async (f?: File) => {
    if (!f) return;
    const r = await reducir(f);
    setFoto(r); setVista(URL.createObjectURL(r));
  };
  const guardar = async () => {
    if (!texto.trim()) { setErr(t("Escribe qué está mal.", "Describe what's wrong.")); return; }
    setBusy(true); setErr(null);
    try {
      const k = flujo.nodos.filter((n: any) => n.sobre === paso.id && n.tipo === "problema").length;
      const n = await post("/nodos/", { flujo: flujo.id, tipo: "problema", texto: texto.trim(), sobre: paso.id, x: paso.x + 8, y: paso.y - 62 - 60 * k,
        carril: paso.carril, severidad: sev });
      if (foto) {
        const fd = new FormData(); fd.append("fotos", foto);
        try { await api(`/nodos/${n.id}/fotos/`, { method: "POST", form: fd }); } catch { /* el finding ya quedó; la foto se agrega después */ }
      }
      onListo(n);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const SEV = [[1, t("Baja", "Low"), "▲", "border-slate-400"], [3, t("Media", "Medium"), "▲▲", "border-amber-500"], [5, t("Crítica", "Critical"), "▲▲▲", "border-red-600"]] as const;
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 sm:items-center" onClick={onCerrar}>
      <div className="max-h-[94dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: "max(16px, env(safe-area-inset-bottom))" }} role="dialog" aria-label={t("Nuevo finding", "New finding")}>
        <div className="mb-3 flex items-center justify-between">
          <b className="text-[17px] text-red-800">⚠ {t("Nuevo finding", "New finding")}</b>
          <button type="button" onClick={onCerrar} aria-label={t("Cerrar", "Close")} className="grid h-11 w-11 place-items-center rounded-full hover:bg-slate-100"><X size={20} /></button>
        </div>
        <p className="mb-3 truncate text-[13px] text-slate-500">{t("En el paso", "On step")}: <b className="text-slate-700">{paso.texto}</b></p>
        <input ref={camara} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = ""; }} />
        {vista ? (
          <div className="relative mb-3">
            <img src={vista} alt="" className="max-h-56 w-full rounded-xl object-cover" />
            <button type="button" onClick={() => camara.current?.click()} className="absolute bottom-2 right-2 rounded-full bg-white/95 px-3 py-2 text-[13px] font-semibold shadow">{t("Cambiar foto", "Retake")}</button>
          </div>
        ) : (
          <button type="button" onClick={() => camara.current?.click()} className="mb-3 flex min-h-[88px] w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-red-300 bg-red-50 text-[15px] font-semibold text-red-800">
            <Camera size={26} /> {t("Tomar foto del problema", "Take a photo of the problem")}</button>
        )}
        <label className="block"><span className="label">{t("¿Qué está mal?", "What's wrong?")}</span>
          <textarea className="input text-[16px]" rows={3} value={texto} autoFocus onChange={(e) => setTexto(e.target.value)} placeholder={t("Ej.: 3 de cada 10 rollos salen con barra", "E.g. 3 out of 10 rolls come out with a bar defect")} /></label>
        <div className="mt-3"><span className="label">{t("Gravedad", "Severity")}</span>
          <div className="grid grid-cols-3 gap-2">
            {SEV.map(([v, n, s, borde]) => (
              <button key={v} type="button" onClick={() => setSev(v)} aria-pressed={sev === v}
                className={`min-h-[56px] rounded-xl border-2 text-[14px] font-bold ${sev === v ? `${borde} bg-slate-900 text-white` : "border-slate-200 text-slate-700"}`}>
                <span className="block text-[12px]">{s}</span>{n}</button>
            ))}
          </div>
        </div>
        <div className="mt-3"><ErrorText error={err} /></div>
        <button type="button" disabled={busy || !texto.trim()} onClick={guardar}
          className="mt-2 min-h-[56px] w-full rounded-xl bg-red-700 text-[17px] font-bold text-white disabled:opacity-40">{busy ? t("Guardando…", "Saving…") : t("Guardar finding", "Save finding")}</button>
      </div>
    </div>
  );
}
