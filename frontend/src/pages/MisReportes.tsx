import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, ScanLine } from "lucide-react";
import { get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime } from "../lib/format";

/** Mis reportes: lo que yo envié desde el piso y en qué va. Es la pantalla de inicio del rol «Solo reporta». */
const ESTADO: Record<string, { t: string; c: string }> = {
  abierto: { t: "Recibido", c: "border-red-700 text-red-800" },
  atendido: { t: "Ya van en camino", c: "border-amber-700 text-amber-800" },
  en_proceso: { t: "En atención", c: "border-amber-700 text-amber-800" },
  verificar: { t: "Verificando", c: "border-amber-700 text-amber-800" },
  resuelto: { t: "Cerrado", c: "border-emerald-700 text-emerald-800" },
};
const NIVEL: Record<string, string> = { alta: "▲▲▲ Crítica", media: "▲▲ Media", baja: "▲ Baja" };

export default function MisReportes() {
  const { me, logout } = useAuth();
  const q = useQuery({ queryKey: ["mis-reportes"], queryFn: () => get<any[]>("/reportes/mios/") });
  const qc = useQueryClient();
  const confirmar = async (id: string, resuelto: boolean) => {
    await post(`/reportes/${id}/confirmar/`, { resuelto });
    qc.invalidateQueries({ queryKey: ["mis-reportes"] });
  };
  const solo = me.role === "reporta";
  return (
    <div className={solo ? "min-h-[100dvh] bg-slate-50" : ""}>
      {solo && (
        <div className="flex items-center justify-between bg-navy px-4 py-3 text-white" style={{ paddingTop: "max(12px, env(safe-area-inset-top))" }}>
          <b className="brand text-[16px]">Plexo Flow</b>
          <button type="button" onClick={logout} className="flex min-h-[40px] items-center gap-1 text-[13px] text-navy-100"><LogOut size={16} /> Salir</button>
        </div>
      )}
      <div className="mx-auto max-w-[640px] space-y-3 p-4">
        <h1 className="brand text-[22px] font-bold text-navy">Mis reportes</h1>
        <div className="flex items-start gap-3 rounded-xl border-2 border-dashed border-slate-400 bg-white p-3 text-[14px] text-slate-700">
          <ScanLine size={28} className="flex-none text-navy" />
          <span>Para reportar, escanea con la cámara el código QR de tu estación. Abre el paso correcto y la instrucción vigente.</span>
        </div>
        {q.isLoading && <p className="text-slate-500">Cargando…</p>}
        {q.data?.length === 0 && <p className="text-slate-500">Todavía no has enviado reportes.</p>}
        <ul className="space-y-2">
          {(q.data || []).map((r) => {
            const e = ESTADO[r.estado] || ESTADO.abierto;
            const cuerpo = (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] text-slate-500">{r.folio}</span>
                  <span className={`rounded-full border-2 px-2 text-[12px] font-bold ${e.c}`}>{e.t}</span>
                </div>
                <div className="text-[15.5px] font-semibold leading-snug">
                  <span className={`mr-1.5 rounded border px-1 text-[11px] font-bold ${r.tipo === "mejora" ? "border-navy text-navy" : "border-red-700 text-red-700"}`}>{r.tipo === "mejora" ? "Mejora" : "Problema"}</span>
                  {r.texto}
                </div>
                <div className="text-[12.5px] text-slate-600">
                  {r.paso ? `Paso ${String(r.paso.numero || "").padStart(2, "0")} · ${r.paso.texto} · ` : ""}{r.flujo_nombre}
                </div>
                <div className="flex flex-wrap gap-x-3 text-[12px] text-slate-500">
                  {r.nivel && <span>{NIVEL[r.nivel]}</span>}<span>{dateTime(r.created_at)}</span>{r.fotos.length > 0 && <span>{r.fotos.length} foto(s)</span>}
                </div>
                {r.estado === "resuelto" && (r.accion || r.resultado) && <div className="rounded bg-emerald-50 p-2 text-[13px] text-emerald-900"><b>Qué se hizo:</b> {r.resultado || r.accion}</div>}
              </>
            );
            return (
              <li key={r.id} className="grid gap-1 rounded-xl border border-slate-300 bg-white p-3">
                {solo ? cuerpo : <Link to={`/flujo/${r.flujo}?vista=lienzo&paso=${r.id}`} className="grid gap-1">{cuerpo}</Link>}
                {r.estado === "resuelto" && r.confirmado == null && (
                  <div className="mt-1 grid gap-2">
                    <b className="text-[14px]">¿Quedó resuelto?</b>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => confirmar(r.id, true)} className="min-h-[52px] rounded-xl bg-emerald-700 text-[16px] font-bold text-white">Sí</button>
                      <button type="button" onClick={() => confirmar(r.id, false)} className="min-h-[52px] rounded-xl border-2 border-red-700 text-[16px] font-bold text-red-700">No, sigue igual</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
