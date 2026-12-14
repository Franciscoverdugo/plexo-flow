import { useEffect, useState } from "react";
import { post } from "../lib/api";
import { useI18n } from "../lib/i18n";

/** Quién más tiene abierto este flujo ahora mismo (avisa cada 15 s mientras la pestaña está visible). */
export default function Presencia({ flujoId, modo }: { flujoId: string | number; modo: "viendo" | "editando" | "recorrido" }) {
  const { t } = useI18n();
  const [otros, setOtros] = useState<{ id: number; nombre: string; modo: string }[]>([]);
  useEffect(() => {
    let vivo = true;
    const avisar = async () => {
      if (document.visibilityState !== "visible") return;
      try { const r = await post<any>(`/flujos/${flujoId}/presencia/`, { modo }); if (vivo) setOtros(r.otros || []); } catch { /* sin red: se reintenta */ }
    };
    avisar();
    const i = setInterval(avisar, 15_000);
    document.addEventListener("visibilitychange", avisar);
    return () => { vivo = false; clearInterval(i); document.removeEventListener("visibilitychange", avisar); };
  }, [flujoId, modo]);
  if (!otros.length) return null;
  const MODO: Record<string, string> = { viendo: t("viendo", "viewing"), editando: t("editando", "editing"), recorrido: t("en piso", "on the floor") };
  return (
    <div className="flex items-center -space-x-1.5" title={otros.map((o) => `${o.nombre} · ${MODO[o.modo] || o.modo}`).join("\n")} aria-label={t("También aquí", "Also here")}>
      {otros.slice(0, 4).map((o) => (
        <span key={o.id} className={`grid h-8 w-8 place-items-center rounded-full border-2 border-white text-[11px] font-bold text-white ${o.modo === "editando" ? "bg-emerald-600" : o.modo === "recorrido" ? "bg-amber-600" : "bg-slate-500"}`}>
          {o.nombre.split(/\s+/).slice(0, 2).map((x) => x[0]?.toUpperCase()).join("")}</span>
      ))}
      {otros.length > 4 && <span className="grid h-8 w-8 place-items-center rounded-full border-2 border-white bg-slate-200 text-[11px] font-bold text-slate-700">+{otros.length - 4}</span>}
    </div>
  );
}
