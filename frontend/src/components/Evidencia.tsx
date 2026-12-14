import { useState } from "react";
import { X } from "lucide-react";

const CATEGORIA: Record<string, string> = { paro: "Paro", defecto: "Defecto", seguridad: "Seguridad", material: "Material", instruccion: "La instrucción está mal", otro: "Otro" };
const BENEFICIO: Record<string, string> = { tiempo: "tiempo", calidad: "calidad", seguridad: "seguridad" };

/** Origen y evidencia de un problema o mejora: quién lo reportó desde el piso, contra qué revisión, y sus fotos (tocar amplía). */
export default function Evidencia({ p, compacto = false }: { p: any; compacto?: boolean }) {
  const [grande, setGrande] = useState<string | null>(null);
  const fotos = p.fotos || [];
  if (!fotos.length && p.origen !== "piso") return null;
  const lado = compacto ? "h-12 w-12" : "h-16 w-16";
  return (
    <div className="space-y-1.5">
      {p.origen === "piso" && (
        <div className="text-[12px] text-slate-600">
          Reportado desde el piso{p.reportado_por_nombre ? <> por <b>{p.reportado_por_nombre}</b></> : null}
          {p.categoria ? <> · {CATEGORIA[p.categoria] || p.categoria}</> : null}
          {p.beneficio ? <> · gana en {BENEFICIO[p.beneficio]}</> : null}
          {p.revision_reportada ? <> · Rev. {String(p.revision_reportada).padStart(2, "0")}</> : null}
        </div>
      )}
      {fotos.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {fotos.map((f: any, i: number) => (
            <button key={f.id} type="button" onClick={() => setGrande(f.url)} className="overflow-hidden rounded border border-slate-300" aria-label={`Ver foto ${i + 1}`}>
              <img src={f.url} alt={`Evidencia ${i + 1}`} loading="lazy" className={`${lado} object-cover`} />
            </button>
          ))}
        </div>
      )}
      {grande && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/85 p-3" onClick={() => setGrande(null)}>
          <img src={grande} alt="Evidencia" className="max-h-[88vh] max-w-full rounded" />
          <button type="button" aria-label="Cerrar" className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-white text-slate-900"><X size={20} /></button>
        </div>
      )}
    </div>
  );
}
