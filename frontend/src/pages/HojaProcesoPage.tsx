import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, FileText, PenLine, Printer, QrCode } from "lucide-react";
import { get } from "../lib/api";
import { useAuth } from "../lib/auth";
import { codigoHP, rev2 } from "../lib/asme";
import { EncabezadoControlado, ESTADO_REV, Firmas, ImpresionControlada } from "../components/Encabezado";
import { FASE2 } from "../lib/fase";
import { HojaTabla, HojaTarjetas, ResumenHoja } from "../components/HojaProceso";
import { Asme, NOMBRE_SIMBOLO, type Simbolo } from "../lib/asme";

/** Hoja de proceso HP-ÁREA-NNN: la forma «documento» del flujo. Usa las mismas revisiones que el procedimiento. */
export default function HojaProcesoPage() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const { me } = useAuth();
  const vivo = useQuery({ queryKey: ["flujo", id], queryFn: () => get(`/flujos/${id}/`) });
  const met = useQuery({ queryKey: ["metricas-hoja", id, vivo.dataUpdatedAt], queryFn: () => get(`/flujos/${id}/metricas/`), enabled: !!vivo.data, placeholderData: (p) => p });
  const revs = useQuery({ queryKey: ["flujo-revisiones", id], queryFn: () => get<any[]>(`/flujos/${id}/revisiones/`) });
  const pedida = sp.get("rev");
  const vigente = (revs.data || []).find((r) => r.estado === "aprobada");
  const elegida = pedida === "borrador" ? null : pedida ? (revs.data || []).find((r) => String(r.numero) === pedida) : vigente;
  const snap = useQuery({ queryKey: ["flujo-revision", elegida?.id], queryFn: () => get(`/flujo-revisiones/${elegida.id}/`), enabled: !!elegida, placeholderData: (p) => p });
  if (!vivo.data || !revs.data || (elegida ? !snap.data : !met.data)) return <div className="p-6 text-[13px] text-slate-500">Preparando hoja de proceso…</div>;

  const f = elegida ? snap.data.contenido.flujo : vivo.data;
  const m = elegida ? snap.data.contenido.metricas : met.data;
  const codigo = codigoHP(f.codigo || f.codigo_efectivo || vivo.data.codigo_efectivo);
  const controlado = elegida?.estado === "aprobada";
  const marca = !elegida ? "BORRADOR · COPIA NO CONTROLADA" : controlado ? "" : `${ESTADO_REV[elegida.estado].toUpperCase()} · NO VIGENTE`;
  const empresa = { name: me.organization?.name || "", logo: (me.organization as any)?.logo };
  const u = f.unidad_tiempo;

  return (
    <div className="min-h-full bg-slate-100 print:bg-white">
      <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2">
        <Link to={`/flujo/${id}`} className="btn btn-sm"><ArrowLeft size={14} /><span className="hidden sm:inline"> Volver</span></Link>
        <Link to={`/flujo/${id}?vista=lienzo`} className="btn btn-sm"><PenLine size={14} /> Editar en el lienzo</Link>
        <Link to={`/flujo/${id}/documento${elegida ? `?rev=${elegida.numero}` : ""}`} className="btn btn-sm"><FileText size={14} /> Procedimiento</Link>
        {FASE2 && <Link to={`/flujo/${id}/qr`} className="btn btn-sm" title="Un código QR por actividad para pegar en cada estación"><QrCode size={14} /> Etiquetas QR</Link>}
        <select className="input w-auto py-1 text-[13px]" value={elegida ? String(elegida.numero) : "borrador"} onChange={(e) => setSp(e.target.value === "borrador" ? { rev: "borrador" } : { rev: e.target.value })}
          aria-label="Revisión">
          <option value="borrador">Borrador actual</option>
          {revs.data.map((r: any) => <option key={r.id} value={r.numero}>{rev2(r.numero)} · {ESTADO_REV[r.estado]}</option>)}
        </select>
        <button className="btn btn-primary btn-sm ml-auto" onClick={() => window.print()}><Printer size={14} /><span className="hidden sm:inline"> Imprimir / PDF</span></button>
      </div>

      <article className="relative mx-auto max-w-[27.9cm] bg-white p-3 text-[11px] leading-snug text-slate-800 sm:my-5 sm:p-5 lg:p-8 sm:shadow print:m-0 print:max-w-none print:p-0 print:pr-1 print:shadow-none">
        <ImpresionControlada empresa={empresa.name} pie={`${codigo} · ${rev2(elegida?.numero)} · ${f.nombre}`} controlado={controlado} marca={marca} horizontal />
        <EncabezadoControlado empresa={empresa} tipoDoc="Hoja de proceso" titulo={f.nombre} codigo={codigo} rev={elegida} revisionMeses={f.revision_meses} dueno={f.dueno} />
        <Firmas rev={elegida} />

        <div className="mt-4"><ResumenHoja metricas={m} unidad={u} /></div>

        <div className="mb-1.5 mt-4 space-y-1 text-[10.5px] text-slate-600">
          <div className="grid grid-cols-3 gap-x-3 gap-y-1 sm:flex sm:flex-wrap sm:gap-x-4">
            {(["op", "tr", "in", "de", "al"] as Simbolo[]).map((s) => <span key={s} className="inline-flex items-center gap-1 whitespace-nowrap"><Asme s={s} size={12} color="#111" />{NOMBRE_SIMBOLO[s]}</span>)}
          </div>
          <div><b className="text-green-700">VA</b> agrega valor · <b className="text-amber-700">NNVA</b> necesario sin agregar valor · <b className="text-red-700">NVA</b> desperdicio (las esperas son NVA)</div>
        </div>
        {/* Celular: tarjetas. Computadora e impresión: tabla ASME. */}
        <div className="sm:hidden print:hidden"><HojaTarjetas flujo={f} metricas={m} onAbrir={elegida ? undefined : (pid) => nav(`/flujo/${id}?vista=lienzo&paso=${pid}`)} /></div>
        <div className="hidden sm:block print:block"><HojaTabla flujo={f} metricas={m} /></div>

        <p className="mt-3 text-[9.5px] text-slate-500">
          Referencias: {codigo.replace(/^HP-/, "PRO-")} (procedimiento) · símbolos de proceso ASME · ANSI/ISO/ASQ Q9001-2015 (4.4 y 7.5).
          Tiempos en {u === "h" ? "horas" : u === "d" ? "días" : "minutos"}; el tiempo de cada renglón de demora es la espera antes de la actividad indicada.
        </p>
      </article>
    </div>
  );
}
