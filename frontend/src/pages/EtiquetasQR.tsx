import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { API, get } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ordenar } from "../lib/cuadricula";

/** Etiquetas QR por actividad: una por paso, para imprimir y pegar en la estación. El QR abre el reporte rápido de ese paso. */
export default function EtiquetasQR() {
  const { id } = useParams();
  const { me } = useAuth();
  const q = useQuery({ queryKey: ["flujo", id], queryFn: () => get(`/flujos/${id}/`) });
  if (!q.data) return <div className="p-6 text-[13px] text-slate-500">Preparando etiquetas…</div>;
  const f = q.data;
  const carril = new Map<number, string>((f.carriles || []).map((c: any) => [c.id, c.nombre]));
  const pasos = ordenar<any>(f.nodos, f.conexiones).map((n, i) => ({ n, numero: i + 1 })).filter(({ n }) => n.tipo !== "inicio" && n.tipo !== "fin");
  return (
    <div className="min-h-full bg-slate-100 print:bg-white">
      <style>{`@page { size: 8.5in 11in; margin: 1cm; }`}</style>
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <Link to={`/flujo/${id}/hoja`} className="btn btn-sm"><ArrowLeft size={14} /> Hoja de proceso</Link>
        <span className="text-[13px] text-slate-600">{pasos.length} etiquetas · {f.nombre}</span>
        <button className="btn btn-primary btn-sm ml-auto" onClick={() => window.print()}><Printer size={14} /> Imprimir</button>
      </div>
      <p className="no-print mx-auto max-w-[8.5in] px-4 pt-3 text-[13px] text-slate-600">
        Pega cada etiqueta en su estación. Al escanearla, el operador entra directo a reportar un problema o una mejora en ese paso,
        con la revisión vigente del procedimiento. Si el paso cambia de nombre, el QR sigue sirviendo.
      </p>
      <div className="mx-auto grid max-w-[8.5in] grid-cols-1 gap-3 p-4 sm:grid-cols-2 print:grid-cols-2 print:gap-2 print:p-0">
        {pasos.map(({ n, numero }) => (
          <div key={n.id} className="flex break-inside-avoid items-center gap-3 border-2 border-slate-900 bg-white p-3">
            <img src={`${API}/reportes/qr/${n.id}.svg`} alt={`QR del paso ${numero}`} className="h-32 w-32 flex-none" />
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{me.organization?.name}</div>
              <div className="font-mono text-[12px] font-bold text-navy">PASO {String(numero).padStart(2, "0")} · {f.codigo_efectivo}</div>
              <div className="text-[16px] font-bold leading-snug">{n.texto}</div>
              {carril.get(n.carril) && <div className="text-[12px] text-slate-600">{carril.get(n.carril)}</div>}
              <div className="mt-1.5 border-t border-slate-300 pt-1 text-[11.5px] font-semibold leading-snug">Escanea para reportar un <span className="text-red-700">problema</span> o una <span className="text-navy">mejora</span></div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
