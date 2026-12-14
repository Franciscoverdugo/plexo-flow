import { date, dateTime } from "../lib/format";
import { rev2 } from "../lib/asme";

/**
 * Encabezado controlado del formato documental Plexo (ANSI/ISO/ASQ Q9001-2015 7.5.2): logo de la empresa del cliente,
 * tipo de documento, título, código, revisión de dos dígitos, estado, vigencia, próxima revisión, dueño y firmas.
 */
export const ESTADO_REV: Record<string, string> = { en_revision: "En revisión", aprobada: "Vigente", reemplazada: "Reemplazada", rechazada: "Rechazada" };

export type Empresa = { name: string; logo?: string | null };

const td = "border border-slate-400 px-1.5 py-1 align-top";
const k = "text-[9px] font-semibold uppercase tracking-wide text-slate-500";

export function EncabezadoControlado({ empresa, tipoDoc, titulo, codigo, rev, revisionMeses, dueno }: {
  empresa: Empresa; tipoDoc: string; titulo: string; codigo: string; rev: any | null; revisionMeses?: number; dueno?: string;
}) {
  const controlado = rev?.estado === "aprobada";
  const estado = rev ? `${controlado ? "● " : ""}${ESTADO_REV[rev.estado]}` : "Borrador";
  const dato = (titulo: string, valor: any, extra = "") => (
    <div className="min-w-0 border-t border-slate-300 px-2 py-1.5"><div className={k}>{titulo}</div><div className={`truncate font-semibold ${extra}`}>{valor}</div></div>
  );
  return (
    <>
    {/* Celular: bloque apilado que nunca se sale de la pantalla */}
    <div className="border border-slate-500 text-[12px] sm:hidden print:hidden">
      <div className="flex items-center gap-2 bg-slate-50 px-2 py-1.5">
        {empresa.logo ? <img src={empresa.logo} alt={`Logo de ${empresa.name}`} className="h-8 max-w-[96px] object-contain" /> : null}
        <div className="min-w-0 text-[10.5px] leading-tight text-slate-600"><b className="block truncate text-slate-800">{empresa.name}</b>{tipoDoc}</div>
      </div>
      <div className="border-t border-slate-300 px-2 py-1.5"><div className="brand text-[16px] font-bold leading-snug text-navy">{titulo}</div></div>
      <div className="grid grid-cols-2 [&>*:nth-child(odd)]:border-r [&>*:nth-child(odd)]:border-slate-300">
        {dato("Código", <span className="font-mono">{codigo}</span>)}
        {dato("Revisión", rev2(rev?.numero))}
        {dato("Estado", estado, controlado ? "text-emerald-700" : "text-red-700")}
        {dato("Vigente desde", rev?.vigente_desde ? date(rev.vigente_desde) : "—")}
        {dato("Próxima revisión", rev?.proxima_revision ? date(rev.proxima_revision) : `cada ${revisionMeses || 12} meses`)}
        {dato("Dueño del proceso", dueno || "—")}
      </div>
    </div>
    <div className="hidden sm:block print:block">
      <table className="w-full border-collapse text-[10.5px]">
        <tbody>
          <tr>
            <td className={`${td} w-[28%]`} rowSpan={3}>
              <div className="flex h-full flex-col justify-center gap-1">
                {empresa.logo
                  ? <img src={empresa.logo} alt={`Logo de ${empresa.name}`} className="max-h-14 max-w-[170px] object-contain object-left" />
                  : <div className="brand text-[15px] font-bold text-navy">{empresa.name}</div>}
                {empresa.logo && <div className="text-[10px] font-semibold text-slate-700">{empresa.name}</div>}
                <div className="text-[9.5px] text-slate-500">Sistema de gestión · {tipoDoc}</div>
              </div>
            </td>
            <td className={td} colSpan={3}><div className={k}>{tipoDoc}</div><div className="brand text-[15px] font-bold text-navy">{titulo}</div></td>
          </tr>
          <tr>
            <td className={td}><div className={k}>Código</div><b className="font-mono">{codigo}</b></td>
            <td className={td}><div className={k}>Revisión</div><b>{rev2(rev?.numero)}</b></td>
            <td className={td}><div className={k}>Estado</div><b className={controlado ? "text-emerald-700" : "text-red-700"}>{rev ? `${controlado ? "● " : ""}${ESTADO_REV[rev.estado]}` : "Borrador"}</b></td>
          </tr>
          <tr>
            <td className={td}><div className={k}>Vigente desde</div>{rev?.vigente_desde ? date(rev.vigente_desde) : "—"}</td>
            <td className={td}><div className={k}>Próxima revisión</div>{rev?.proxima_revision ? date(rev.proxima_revision) : `cada ${revisionMeses || 12} meses`}</td>
            <td className={td}><div className={k}>Dueño del proceso</div>{dueno || "—"}</td>
          </tr>
        </tbody>
      </table>
    </div>
    </>
  );
}

export function Firmas({ rev }: { rev: any | null }) {
  const firma = (titulo: string, quien: any, cuando: string | null) => (
    <td className={`${td} w-1/3`}>
      <div className={k}>{titulo}</div>
      {quien ? <><div className="font-semibold">{quien.nombre}</div><div className="text-[10px] text-slate-600">{dateTime(cuando)} · firma electrónica</div></>
        : <div className="text-slate-400">— pendiente —</div>}
    </td>
  );
  const fila = (titulo: string, quien: any, cuando: string | null) => (
    <div className="flex items-baseline justify-between gap-2 border-t border-slate-300 px-2 py-1.5 first:border-t-0">
      <span className={k}>{titulo}</span>
      {quien ? <span className="min-w-0 truncate text-right"><b>{quien.nombre}</b> <span className="text-[10.5px] text-slate-500">{date(cuando)}</span></span> : <span className="text-slate-400">pendiente</span>}
    </div>
  );
  return (
    <>
      <div className="mt-2 border border-slate-500 text-[12px] sm:hidden print:hidden">
        {fila("Elaboró", rev?.elaborado_por, rev?.created_at)}{fila("Revisó", rev?.revisado_por, rev?.revisado_en)}{fila("Aprobó", rev?.aprobado_por, rev?.aprobado_en)}
      </div>
      <div className="hidden sm:block print:block">
        <table className="mt-2 w-full border-collapse text-[10.5px]"><tbody><tr>
          {firma("Elaboró", rev?.elaborado_por, rev?.created_at)}
          {firma("Revisó", rev?.revisado_por, rev?.revisado_en)}
          {firma("Aprobó", rev?.aprobado_por, rev?.aprobado_en)}
        </tr></tbody></table>
      </div>
      <p className="mt-1 text-[8.5px] leading-snug text-slate-500">
        <b>Control del documento:</b> la versión vigente es la revisión aprobada en Plexo Flow; toda copia impresa o PDF es no controlada.
        Las revisiones anteriores se conservan como reemplazadas. Aprobación con firma electrónica (contraseña del firmante) y huella SHA-256 del contenido;
        todo cambio genera una nueva revisión.{rev?.huella && <span className="break-all"> Huella: {rev.huella}</span>}
      </p>
    </>
  );
}

/** Reglas de impresión: encabezado y pie en cada hoja (código, revisión, página X de Y) y marca de agua si no está vigente. */
export function ImpresionControlada({ empresa, pie, controlado, marca, horizontal }: { empresa: string; pie: string; controlado: boolean; marca: string; horizontal?: boolean }) {
  const q = (t: string) => t.replace(/"/g, "'");
  return (
    <>
      <style>{`@page { size: ${horizontal ? "11in 8.5in" : "8.5in 11in"}; margin: 1.6cm 1.4cm 1.6cm 1.4cm;
        @top-left { content: "${q(empresa)}"; font: 8pt Inter, sans-serif; color: #64748b; }
        @top-right { content: "${q(pie)}"; font: 8pt Inter, sans-serif; color: #64748b; }
        @bottom-left { content: "${controlado ? "Copia impresa no controlada: verifica la revisión vigente en Plexo Flow." : "Documento no vigente: no usar para operar."}"; font: 7.5pt Inter, sans-serif; color: #94a3b8; }
        @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt Inter, sans-serif; color: #64748b; } }`}</style>
      {marca && (
        <div className="mb-2 flex items-center gap-2 border-2 border-red-700 px-2 py-1 text-[11.5px] font-bold uppercase tracking-wide text-red-700 print:hidden">
          <span aria-hidden>⚠</span>{marca}
        </div>
      )}
      {marca && (
        <div className="pointer-events-none absolute inset-0 z-10 hidden overflow-hidden print:fixed print:block" aria-hidden>
          <div className="absolute inset-x-0 top-[38%] select-none text-center text-[22px] font-black tracking-wider text-red-600/10 sm:text-[44px]" style={{ transform: "rotate(-24deg)" }}>{marca}</div>
        </div>
      )}
    </>
  );
}
