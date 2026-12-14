import { useMemo, useState } from "react";
import { KAIZEN } from "../lib/fase";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileCheck2, Printer } from "lucide-react";
import { get, patch, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date, dateTime, num } from "../lib/format";
import { ErrorText } from "../components/ui";
import { ordenar } from "../lib/cuadricula";
import { rev2 } from "../lib/asme";
import { EncabezadoControlado, Firmas, ImpresionControlada, type Empresa } from "../components/Encabezado";

/**
 * Documento controlado del procedimiento, generado del flujo. Estructura alineada a ANSI/ISO/ASQ Q9001-2015 (4.4 enfoque a
 * procesos; 7.5 información documentada) y a la guía ISO 10013; símbolos del diagrama según ISO 5807 (ANSI X3.5) / BPMN 2.0.
 * - Vigente: la revisión aprobada (copia congelada con firmas electrónicas y huella SHA-256).
 * - Borrador: el flujo como está hoy en el lienzo, marcado como copia no controlada.
 */

const PASOS = new Set(["paso", "decision", "inicio", "fin", "espera", "sistema", "subproceso", "transporte", "almacen", "inspeccion"]);
const TIPO: Record<string, string> = { inspeccion: "Inspección", paso: "Operación", decision: "Decisión", inicio: "Inicio", fin: "Fin", espera: "Espera", sistema: "Sistema", subproceso: "Subproceso", transporte: "Transporte", almacen: "Almacén" };
const VALOR: Record<string, string> = { va: "VA · agrega valor", necesario: "NNVA · necesario", desperdicio: "NVA · desperdicio" };
const MEDIO: Record<string, string> = { sistema: "Sistema", papel: "Papel", ambos: "Sistema y papel" };
const UNIDAD: Record<string, string> = { min: "min", h: "h", d: "días" };
const ESTADO: Record<string, string> = { abierto: "Abierto", en_proceso: "En proceso", resuelto: "Resuelto" };
const SEV = ["", "muy baja", "baja", "media", "alta", "crítica"];

type N = any;


function partir(t: string, max = 22): string[] {
  const out: string[] = [];
  let linea = "";
  for (const w of (t || "").split(/\s+/)) {
    if ((linea + " " + w).trim().length > max && linea) { out.push(linea); linea = w; } else linea = (linea + " " + w).trim();
  }
  if (linea) out.push(linea);
  return out.length > 3 ? [...out.slice(0, 2), out.slice(2).join(" ").slice(0, max - 1) + "…"] : out;
}

/**
 * Diagrama para el papel: en vertical (cada área es una columna y el tiempo corre hacia abajo) para que quepa en una hoja
 * carta y se lea. El orden de arriba a abajo sale de la posición horizontal en el lienzo; las columnas, de los carriles.
 */
function Diagrama({ flujo, numero }: { flujo: any; numero: Map<string, number> }) {
  const pasos: N[] = flujo.nodos.filter((n: N) => PASOS.has(n.tipo));
  if (!pasos.length) return <p className="text-[11px] text-slate-500">El flujo todavía no tiene pasos.</p>;
  const carriles: any[] = [...(flujo.carriles || [])];
  const sinArea = pasos.some((n) => !n.carril || !carriles.find((c) => c.id === n.carril));
  const columnas = [...carriles.map((c) => ({ id: c.id, nombre: c.nombre })), ...(sinArea ? [{ id: null, nombre: "Sin área" }] : [])];
  const col = (n: N) => Math.max(0, columnas.findIndex((c) => c.id === (carriles.find((k) => k.id === n.carril) ? n.carril : null)));
  // filas: posiciones x parecidas (±60) quedan en la misma fila
  const xs = [...new Set(pasos.map((n) => Math.round(n.x)))].sort((a, b) => a - b);
  const filaDeX = new Map<number, number>();
  let fila = -1, ultimo = -1e9;
  for (const x of xs) { if (x - ultimo > 60) fila++; filaDeX.set(x, fila); ultimo = x; }
  const lugar = new Map<string, { c: number; f: number; k: number }>();
  const ocupado = new Map<string, number>();
  for (const n of [...pasos].sort((a, b) => a.x - b.x || a.y - b.y)) {
    const c = col(n), f = filaDeX.get(Math.round(n.x))!, clave = `${c}:${f}`;
    const k = ocupado.get(clave) || 0;
    ocupado.set(clave, k + 1);
    lugar.set(n.id, { c, f, k });
  }
  const COL = 176, FIL = 92, CAB = 40, BW = 150, BH = 54;
  const filas = Math.max(...[...lugar.values()].map((l) => l.f + l.k * 0.45)) + 1;
  const W = columnas.length * COL, H = CAB + filas * FIL + 10;
  const caja = (n: N) => {
    const l = lugar.get(n.id)!;
    const cx = l.c * COL + COL / 2, cy = CAB + l.f * FIL + FIL / 2 + l.k * 40;
    const w = n.tipo === "decision" ? 100 : BW, h = n.tipo === "decision" ? 66 : n.tipo === "inicio" || n.tipo === "fin" ? 40 : BH;
    return { cx, cy, w, h, x: cx - w / 2, y: cy - h / 2 };
  };
  const por = new Map(pasos.map((n) => [n.id, n]));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: "23cm" }} fontFamily="Inter, sans-serif">
      <defs><marker id="pf" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#1a365d" /></marker></defs>
      {columnas.map((c, i) => (
        <g key={i}>
          <rect x={i * COL} y={0} width={COL} height={H} fill={i % 2 ? "#ffffff" : "#f8fafc"} stroke="#cbd5e1" />
          <rect x={i * COL} y={0} width={COL} height={CAB} fill="#1a365d" stroke="#cbd5e1" />
          {partir(c.nombre, 20).slice(0, 2).map((t, k, arr) => (
            <text key={k} x={i * COL + COL / 2} y={CAB / 2 + (k - (arr.length - 1) / 2) * 13 + 4} fontSize={11.5} fontWeight={700} textAnchor="middle" fill="#fff">{t}</text>
          ))}
        </g>
      ))}
      {flujo.conexiones.map((c: any) => {
        const a = por.get(c.origen), b = por.get(c.destino);
        if (!a || !b) return null;
        const A = caja(a), B = caja(b);
        let d: string, lx: number, ly: number;
        if (B.y > A.y + A.h - 2) { // hacia abajo
          const ym = A.y + A.h + 12;
          d = A.cx === B.cx ? `M${A.cx},${A.y + A.h} V${B.y - 2}` : `M${A.cx},${A.y + A.h} V${ym} H${B.cx} V${B.y - 2}`;
          lx = A.cx + 4; ly = A.y + A.h + 11;
        } else { // regreso (retrabajo): por la derecha
          const xr = Math.max(A.x + A.w, B.x + B.w) + 10;
          d = `M${A.x + A.w},${A.cy} H${xr} V${B.cy} H${B.x + B.w + 2}`;
          lx = xr + 3; ly = (A.cy + B.cy) / 2;
        }
        return (
          <g key={c.id}>
            <path d={d} fill="none" stroke="#1a365d" strokeWidth={1.4} markerEnd="url(#pf)" strokeDasharray={B.y > A.y + A.h - 2 ? undefined : "4 3"} />
            {c.etiqueta && <text x={lx} y={ly} fontSize={10.5} fontWeight={700} fill="#92400e">{c.etiqueta}</text>}
          </g>
        );
      })}
      {pasos.map((n) => {
        const { cx, cy, w, h, x, y } = caja(n);
        const lineas = partir(n.texto, n.tipo === "decision" ? 14 : 22).slice(0, n.tipo === "decision" ? 3 : 3);
        const borde = n.valor === "va" ? "#059669" : n.valor === "desperdicio" ? "#dc2626" : n.valor === "necesario" ? "#d97706" : "#1a365d";
        return (
          <g key={n.id}>
            {n.tipo === "decision"
              ? <path d={`M${cx},${y} L${x + w},${cy} L${cx},${y + h} L${x},${cy} z`} fill="#fff" stroke={borde} strokeWidth={1.8} />
              : <rect x={x} y={y} width={w} height={h} rx={n.tipo === "inicio" || n.tipo === "fin" ? h / 2 : 5} fill={n.tipo === "inicio" ? "#ecfdf5" : "#fff"}
                  stroke={borde} strokeWidth={1.8} strokeDasharray={n.tipo === "espera" ? "5 3" : undefined} />}
            {n.tipo === "subproceso" && <><line x1={x + 9} y1={y} x2={x + 9} y2={y + h} stroke={borde} strokeWidth={1.4} /><line x1={x + w - 9} y1={y} x2={x + w - 9} y2={y + h} stroke={borde} strokeWidth={1.4} /></>}
            {n.tipo === "sistema" && <rect x={x + 3} y={y + 3} width={w - 6} height={h - 6} rx={3} fill="none" stroke={borde} strokeWidth={0.8} />}
            {lineas.map((l, k) => (
              <text key={k} x={cx} y={cy + (k - (lineas.length - 1) / 2) * (n.tipo === "decision" ? 11 : 13) + 4} fontSize={n.tipo === "decision" ? 9.5 : 11.5}
                textAnchor="middle" fill="#0f172a">{l}</text>
            ))}
            {({ va: "VA", necesario: "NNVA", desperdicio: "NVA" } as Record<string, string>)[n.valor] && (
              <text x={n.tipo === "decision" ? cx : x + w - 5} y={n.tipo === "decision" ? y + h + 11 : y + 11} fontSize={8.5} fontWeight={700}
                textAnchor={n.tipo === "decision" ? "middle" : "end"} fill={borde}>{({ va: "VA", necesario: "NNVA", desperdicio: "NVA" } as Record<string, string>)[n.valor]}</text>
            )}
            {numero.has(n.id) && (
              <g><circle cx={x + 3} cy={y + 3} r={9.5} fill="#c8a84e" /><text x={x + 3} y={y + 7} fontSize={10.5} fontWeight={700} textAnchor="middle" fill="#1a365d">{numero.get(n.id)}</text></g>
            )}
          </g>
        );
      })}
    </svg>
  );
}


const ESTADO_REV: Record<string, string> = { en_revision: "En revisión", aprobada: "Vigente", reemplazada: "Reemplazada", rechazada: "Rechazada" };
const lineas = (t?: string) => (t || "").split("\n").map((x) => x.trim()).filter(Boolean);

/** Página: documento (lo que se imprime) + panel de control (ficha del proceso y revisiones), que no se imprime. */
export default function DocumentoFlujo() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const { me, can } = useAuth();
  const vivo = useQuery({ queryKey: ["flujo", id], queryFn: () => get(`/flujos/${id}/`) });
  const metVivo = useQuery({ queryKey: ["metricas-doc", id, vivo.dataUpdatedAt], queryFn: () => get(`/flujos/${id}/metricas/`), enabled: !!vivo.data,
    placeholderData: (previo) => previo });  // al recargar no se desmonta la página
  const revs = useQuery({ queryKey: ["flujo-revisiones", id], queryFn: () => get<any[]>(`/flujos/${id}/revisiones/`) });
  // Qué se muestra: ?rev=N, o la vigente si existe, o el borrador.
  const pedida = sp.get("rev");
  const vigente = (revs.data || []).find((r) => r.estado === "aprobada");
  const elegida = pedida === "borrador" ? null : pedida ? (revs.data || []).find((r) => String(r.numero) === pedida) : vigente;
  const snap = useQuery({ queryKey: ["flujo-revision", elegida?.id], queryFn: () => get(`/flujo-revisiones/${elegida.id}/`), enabled: !!elegida,
    placeholderData: (previo) => previo });

  if (!vivo.data || !revs.data || (elegida ? !snap.data : !metVivo.data))
    return <div className="p-6 text-[13px] text-slate-500">Preparando documento…</div>;
  const datos = elegida ? { flujo: snap.data.contenido.flujo, metricas: snap.data.contenido.metricas } : { flujo: vivo.data, metricas: metVivo.data };
  const ver = (rev: string | null) => setSp(rev ? { rev } : {});

  return (
    <div className="flex min-h-full flex-col bg-slate-100 lg:flex-row print:block print:bg-white">
      <PanelControl flujo={vivo.data} revs={revs.data} elegida={elegida} vigente={vigente} ver={ver} puedeEditar={can("editor")} puedeAprobar={!!me.is_ci_reviewer} />
      <div className="min-w-0 flex-1 overflow-auto print:overflow-visible">
        <Documento datos={datos} rev={elegida} revs={revs.data} empresa={{ name: me.organization?.name || "", logo: (me.organization as any)?.logo }} />
      </div>
    </div>
  );
}

function PanelControl({ flujo, revs, elegida, vigente, ver, puedeEditar, puedeAprobar }: any) {
  const qc = useQueryClient();
  const { me } = useAuth();
  const [tab, setTab] = useState<"rev" | "ficha">("rev");
  const [visible, setVisible] = useState(() => window.matchMedia("(min-width: 1024px)").matches); // en celular empieza plegado
  const [err, setErr] = useState<any>(null);
  const [cambio, setCambio] = useState("");
  const [firma, setFirma] = useState({ password: "", comentario: "" });
  const pendiente = revs.find((r: any) => r.estado === "en_revision");
  const recargar = () => { qc.invalidateQueries({ queryKey: ["flujo-revisiones"] }); qc.invalidateQueries({ queryKey: ["flujo"] }); qc.invalidateQueries({ queryKey: ["flujo-revision"] }); };
  const hacer = async (fn: () => Promise<any>) => {
    setErr(null);
    try { await fn(); setFirma({ password: "", comentario: "" }); setCambio(""); recargar(); } catch (e) { setErr(e); }
  };
  return (
    <aside className="no-print w-full shrink-0 border-b border-slate-200 bg-white p-3 text-[13px] lg:sticky lg:top-0 lg:h-screen lg:w-[340px] lg:overflow-y-auto lg:border-b-0 lg:border-r lg:p-4">
      <div className="mb-3 flex items-center gap-2">
        <Link to={`/flujo/${flujo.id}`} className="btn btn-sm"><ArrowLeft size={14} /> Volver al flujo</Link>
        <button className="btn btn-sm ml-auto lg:hidden" onClick={() => setVisible((v) => !v)}>{visible ? "Ocultar controles" : "Control y ficha"}</button>
        <button className="btn btn-sm lg:hidden" onClick={() => window.print()} aria-label="Imprimir"><Printer size={14} /></button>
      </div>
      <div className={visible ? "" : "hidden lg:block"}>
      <div className="mb-3 flex gap-1">
        <button className={`btn btn-sm flex-1 justify-center ${tab === "rev" ? "btn-primary" : ""}`} onClick={() => setTab("rev")}>Control del documento</button>
        <button className={`btn btn-sm flex-1 justify-center ${tab === "ficha" ? "btn-primary" : ""}`} onClick={() => setTab("ficha")}>Ficha del proceso</button>
      </div>
      <ErrorText error={err} />
      {tab === "ficha" ? <Ficha flujo={flujo} editable={puedeEditar} onGuardado={recargar} /> : (
        <div className="space-y-3">
          <div className="rounded border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-500">Estás viendo</div>
            <select className="input mt-1" value={elegida ? String(elegida.numero) : "borrador"} onChange={(e) => ver(e.target.value)}>
              <option value="borrador">Borrador actual (no controlado)</option>
              {revs.map((r: any) => <option key={r.id} value={r.numero}>Rev. {r.numero} · {ESTADO_REV[r.estado]}</option>)}
            </select>
            {!vigente && <p className="mt-2 text-amber-800">Aún no hay revisión vigente: el documento impreso sale como borrador.</p>}
          </div>

          {pendiente ? (
            <div className="rounded border border-amber-300 bg-amber-50 p-2.5">
              <div className="font-semibold text-amber-900">Rev. {pendiente.numero} en revisión</div>
              <div className="text-slate-700">{pendiente.descripcion_cambio}</div>
              <div className="mt-1 text-[12px] text-slate-600">
                Elaboró: {pendiente.elaborado_por?.nombre} · {date(pendiente.created_at)}<br />
                Revisó: {pendiente.revisado_por ? `${pendiente.revisado_por.nombre} · ${date(pendiente.revisado_en)}` : "pendiente"}
              </div>
              {(puedeEditar && !pendiente.revisado_por) || (puedeAprobar && pendiente.revisado_por) ? (
                <div className="mt-2 space-y-2">
                  <input className="input" type="password" autoComplete="current-password" placeholder="Tu contraseña (firma electrónica)"
                    value={firma.password} onChange={(e) => setFirma({ ...firma, password: e.target.value })} />
                  <input className="input" placeholder={pendiente.revisado_por ? "Motivo (solo si rechazas)" : "Comentario de revisión (opcional)"}
                    value={firma.comentario} onChange={(e) => setFirma({ ...firma, comentario: e.target.value })} />
                  <div className="flex gap-2">
                    {!pendiente.revisado_por
                      ? <button className="btn btn-primary btn-sm flex-1 justify-center" disabled={!firma.password}
                          onClick={() => hacer(() => post(`/flujo-revisiones/${pendiente.id}/revisar/`, firma))}>Firmar revisión</button>
                      : <button className="btn btn-gold btn-sm flex-1 justify-center" disabled={!firma.password}
                          onClick={() => hacer(() => post(`/flujo-revisiones/${pendiente.id}/aprobar/`, { password: firma.password }))}><FileCheck2 size={14} /> Aprobar y publicar</button>}
                    {puedeAprobar && <button className="btn btn-sm btn-danger" disabled={!firma.comentario}
                      onClick={() => hacer(() => post(`/flujo-revisiones/${pendiente.id}/rechazar/`, { comentario: firma.comentario }))}>Rechazar</button>}
                  </div>
                  {pendiente.revisado_por && (pendiente.elaborado_por?.id === (me as any).id || pendiente.revisado_por?.id === (me as any).id) && (
                    <p className="rounded bg-amber-100 px-2 py-1 text-[11.5px] text-amber-900">Vas a aprobar algo que tú mismo {pendiente.elaborado_por?.id === (me as any).id ? "elaboraste" : "revisaste"}. Se permite, pero lo recomendable es que apruebe otra persona; quedará registrado.</p>
                  )}
                  <p className="text-[11.5px] text-slate-500">Firmar pide tu contraseña: queda registrado quién, cuándo y una huella del contenido.</p>
                </div>
              ) : <p className="mt-2 text-[12px] text-slate-500">{pendiente.revisado_por ? "Falta que la apruebe un Black Belt o un administrador (otra persona, no quien la elaboró)." : "Falta que la revise alguien con rol de editor o más (otra persona, no quien la elaboró)."}</p>}
            </div>
          ) : puedeEditar && (
            <div className="rounded border border-slate-200 p-2.5">
              <div className="font-semibold text-navy">Publicar nueva revisión</div>
              <p className="mb-2 text-[12px] text-slate-500">Congela el flujo como está hoy y lo manda a revisión y aprobación. Mientras, el flujo se puede seguir editando.</p>
              <textarea className="input min-h-[60px]" placeholder="¿Qué cambió? (p. ej. «Emisión inicial» o «Se agrega validación de crédito»)" value={cambio} onChange={(e) => setCambio(e.target.value)} />
              <button className="btn btn-primary btn-sm mt-2 w-full justify-center" disabled={!cambio.trim()}
                onClick={() => hacer(() => post(`/flujos/${flujo.id}/revisiones/`, { descripcion_cambio: cambio }))}>Enviar a revisión</button>
            </div>
          )}

          <div>
            <div className="mb-1 text-[11.5px] font-semibold uppercase tracking-wide text-slate-500">Historial</div>
            {!revs.length ? <p className="text-slate-500">Sin revisiones todavía.</p> : (
              <ul className="space-y-1.5">{revs.map((r: any) => (
                <li key={r.id}>
                  <button className="w-full rounded border border-slate-200 px-2 py-1.5 text-left hover:bg-slate-50" onClick={() => ver(String(r.numero))}>
                    <b>Rev. {r.numero}</b> · <span className={r.estado === "aprobada" ? "font-semibold text-emerald-700" : r.estado === "rechazada" ? "text-red-700" : "text-slate-600"}>{ESTADO_REV[r.estado]}</span>
                    <div className="text-[12px] text-slate-600">{r.descripcion_cambio}</div>
                    {r.estado === "rechazada" && r.comentario && <div className="text-[12px] text-red-700">Motivo: {r.comentario}</div>}
                  </button>
                  <CambiosRev id={r.id} />
                </li>
              ))}</ul>
            )}
          </div>
        </div>
      )}
      <button className="btn btn-sm mt-4 w-full justify-center" onClick={() => window.print()}><Printer size={14} /> Imprimir / guardar PDF</button>
      </div>
    </aside>
  );
}

/** «Qué cambió» en una revisión respecto a la anterior publicada (calculado del diagrama). */
function CambiosRev({ id }: { id: number }) {
  const [ver, setVer] = useState(false);
  const q = useQuery({ queryKey: ["cambios-rev", id], queryFn: () => get(`/flujo-revisiones/${id}/cambios/`), enabled: ver });
  return (
    <div className="px-2 pb-1 text-[12px]">
      <button type="button" className="font-semibold text-navy underline" onClick={() => setVer(!ver)}>{ver ? "Ocultar cambios" : "Ver qué cambió"}</button>
      {ver && q.data && (
        <ul className="mt-1 space-y-0.5 text-slate-700">
          {q.data.cambios.length ? q.data.cambios.map((c: any, i: number) => <li key={i}>• {c.texto}</li>) : <li className="text-slate-500">Sin cambios.</li>}
        </ul>
      )}
    </div>
  );
}

const CAMPOS_FICHA: [string, string, string, boolean?][] = [
  ["codigo", "Código del documento", "PRO-PRD-001"],
  ["dueno", "Dueño del proceso (puesto)", "Gerente de producción"],
  ["alcance", "Alcance", "Desde que se confirma el pedido hasta que se embarca. No incluye cobranza.", true],
  ["proveedores", "Proveedores (quién entrega las entradas)", "Ventas; Almacén de hilo", true],
  ["entradas", "Entradas", "Pedido confirmado; hilo disponible", true],
  ["salidas", "Salidas", "Tela embarcada con su documentación", true],
  ["clientes", "Clientes (quién recibe las salidas)", "Cliente final; Facturación", true],
  ["recursos", "Recursos (personal, equipo, sistemas)", "Telares, urdidora, ERP", true],
  ["definiciones", "Definiciones (una por línea: término: significado)", "Plegador: rollo de hilos urdidos que alimenta el telar", true],
  ["referencias", "Referencias (una por línea)", "ANSI/ISO/ASQ Q9001-2015 cláusula 8.5\\nInstructivo de liberación de órdenes", true],
  ["retencion", "Conservación de registros", "Registros en sistema: 3 años; formatos en papel: 1 año"],
];

function Ficha({ flujo, editable, onGuardado }: { flujo: any; editable: boolean; onGuardado: () => void }) {
  const ini = Object.fromEntries([...CAMPOS_FICHA.map(([k]) => [k, flujo[k] ?? ""]), ["revision_meses", flujo.revision_meses ?? 12], ["descripcion", flujo.descripcion ?? ""]]);
  const [f, setF] = useState<any>(ini);
  const [err, setErr] = useState<any>(null);
  const [ok, setOk] = useState(false);
  const guardar = async () => {
    setErr(null); setOk(false);
    try { await patch(`/flujos/${flujo.id}/`, { ...f, revision_meses: Number(f.revision_meses) || 12 }); setOk(true); onGuardado(); } catch (e) { setErr(e); }
  };
  const faltan = ["descripcion", "dueno", "alcance", "entradas", "salidas"].filter((k) => !String(f[k] || "").trim());
  return (
    <fieldset disabled={!editable} className="space-y-2.5">
      <p className="text-[12px] text-slate-500">Lo que el documento necesita además del diagrama (ISO 9001, 4.4). Se guarda en el borrador; entra al documento controlado en la siguiente revisión.</p>
      {faltan.length > 0 && <p className="rounded bg-amber-50 px-2 py-1 text-[12px] text-amber-900">Falta: {faltan.map((k) => k === "descripcion" ? "objetivo" : k === "dueno" ? "dueño" : k).join(", ")}.</p>}
      <label className="block"><span className="label">Objetivo (para qué existe el proceso)</span>
        <textarea className="input min-h-[52px]" value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} /></label>
      {CAMPOS_FICHA.map(([k, etiqueta, ejemplo, largo]) => (
        <label key={k} className="block"><span className="label">{etiqueta}</span>
          {largo ? <textarea className="input min-h-[52px]" placeholder={ejemplo.replace("\\n", "\n")} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            : <input className="input" placeholder={ejemplo} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
        </label>
      ))}
      <label className="block"><span className="label">Revisar el documento cada (meses)</span>
        <input className="input w-24" type="number" min={1} max={60} value={f.revision_meses} onChange={(e) => setF({ ...f, revision_meses: e.target.value })} /></label>
      <ErrorText error={err} />
      {editable && <button className="btn btn-primary btn-sm w-full justify-center" onClick={guardar}>Guardar ficha</button>}
      {ok && <p className="text-[12px] text-emerald-700">Guardado en el borrador.</p>}
    </fieldset>
  );
}

/** Redacción de la actividad para el procedimiento: quién la hace, qué hace y qué registro deja. */
function redactar(n: any, area?: string) {
  const quien = n.responsable || area;
  const que = (n.texto || "").trim();
  const verbo = que ? que.charAt(0).toLowerCase() + que.slice(1) : "";
  const registro = n.medio === "sistema" ? "Registra en el sistema." : n.medio === "papel" ? "Registra en papel." : n.medio === "ambos" ? "Registra en el sistema y en papel." : "";
  return [quien ? `${quien}: ${verbo}.` : `${que}.`, registro].filter(Boolean).join(" ");
}

/** El documento impreso. Estructura ISO 10013: identificación y control, objetivo, alcance, responsabilidades, definiciones,
 *  entradas y salidas, recursos, diagrama, actividades, registros, indicadores, riesgos, referencias e historial de cambios. */
function Documento({ datos, rev, revs, empresa }: { datos: any; rev: any | null; revs: any[]; empresa: Empresa }) {
  const f = datos.flujo, m = datos.metricas;
  const orden = useMemo(() => ordenar<N>(f.nodos, f.conexiones), [f]);
  const numero = useMemo(() => new Map(orden.map((n, i) => [n.id, i + 1])), [orden]);
  const u = UNIDAD[f.unidad_tiempo] || f.unidad_tiempo;
  const codigo = f.codigo || f.codigo_efectivo || `FLU-${String(f.id).padStart(3, "0")}`;
  const controlado = rev?.estado === "aprobada";
  const marca = !rev ? "BORRADOR · COPIA NO CONTROLADA" : rev.estado === "en_revision" ? "EN REVISIÓN · NO VIGENTE" : rev.estado === "aprobada" ? "" : `${ESTADO_REV[rev.estado].toUpperCase()} · NO VIGENTE`;
  const revTexto = rev2(rev?.numero);
  const carril = new Map<number, string>((f.carriles || []).map((c: any) => [c.id, c.nombre]));
  const anot = (tipo: string) => f.nodos.filter((n: N) => n.tipo === tipo);
  const problemas = anot("problema").sort((a: N, b: N) => (b.severidad || 0) - (a.severidad || 0));
  const documentos = anot("documento");
  const sobre = (n: N) => (n.sobre && numero.has(n.sobre) ? `${numero.get(n.sobre)}. ${orden[numero.get(n.sobre)! - 1].texto}` : "—");
  const salidas = (n: N) => f.conexiones.filter((c: any) => c.origen === n.id && numero.has(c.destino));
  const inicios = orden.filter((n) => n.tipo === "inicio"), fines = orden.filter((n) => n.tipo === "fin");
  const responsables = [...new Set(orden.map((n) => n.responsable).filter(Boolean))];
  const historial = revs.filter((r) => r.estado === "aprobada" || r.estado === "reemplazada").sort((a, b) => a.numero - b.numero);
  const th = "border border-slate-400 bg-slate-100 px-1.5 py-1 text-left font-semibold";
  const td = "border border-slate-400 px-1.5 py-1 align-top";
  let sec = 0;
  const h2 = (t: string) => <h2 className="mb-1.5 mt-5 break-after-avoid border-b-2 border-navy pb-0.5 text-[13px] font-bold text-navy">{++sec}. {t}</h2>;
  const Vacio = ({ t }: { t: string }) => <p className="italic text-slate-400">{t}</p>;
  const pie = `${codigo} · ${revTexto} · ${f.nombre}`.replace(/"/g, "'");
  const firma = (titulo: string, quien: any, cuando: string | null) => (
    <td className={`${td} w-1/3`}>
      <div className="text-[10px] font-semibold uppercase text-slate-500">{titulo}</div>
      {quien ? <><div className="font-semibold">{quien.nombre}</div><div className="text-[10px] text-slate-600">{dateTime(cuando)} · firma electrónica</div></>
        : <div className="text-slate-400">— pendiente —</div>}
    </td>
  );

  return (
    <article className="relative mx-auto max-w-[21.6cm] bg-white p-4 text-[11px] sm:my-6 sm:p-10 leading-snug text-slate-800 shadow print:m-0 print:max-w-none print:p-0 print:pr-1 print:shadow-none">
      <ImpresionControlada empresa={empresa.name} pie={pie} controlado={controlado} marca={marca} />

      {/* Bloque de identificación y control (7.5.2 a) y firmas (7.5.2 c) */}
      <EncabezadoControlado empresa={empresa} tipoDoc="Procedimiento" titulo={f.nombre} codigo={codigo} rev={rev} revisionMeses={f.revision_meses} dueno={f.dueno} />
      <Firmas rev={rev} />

      {(f.ruta || []).length > 0 && (
        <p className="mt-3 border-l-4 border-navy bg-slate-50 px-2 py-1 text-[11px]">
          <b>Subproceso de:</b> {f.ruta.map((x: any) => `${x.codigo} ${x.nombre} · paso «${x.paso}»`).join(" › ")}. Este documento detalla ese paso y tiene su propia revisión y firmas.
        </p>
      )}
      {h2("Objetivo")}
      {f.descripcion ? <p>{f.descripcion}</p> : <Vacio t="Sin objetivo. Complétalo en la ficha del proceso." />}

      {h2("Alcance")}
      {f.alcance ? <p className="whitespace-pre-line">{f.alcance}</p> : null}
      <p className={f.alcance ? "mt-1" : ""}><b>Inicia:</b> {inicios.map((n) => n.texto).join(" / ") || "—"} · <b>Termina:</b> {fines.map((n) => n.texto).join(" / ") || "—"}</p>

      {h2("Responsabilidades")}
      <table className="w-full border-collapse text-[10.5px]">
        <thead><tr><th className={th}>Puesto / área</th><th className={th}>Responsabilidad en este proceso</th></tr></thead>
        <tbody>
          <tr><td className={td}><b>{f.dueno || "Dueño del proceso"}</b></td><td className={td}>Dueño del proceso: mantener este documento, medir sus indicadores y dar seguimiento a riesgos y acciones.</td></tr>
          {(f.carriles || []).map((c: any) => {
            const ps = orden.filter((n) => n.carril === c.id);
            return ps.length ? <tr key={c.id}><td className={td}>{c.nombre}</td><td className={td}>Ejecuta {ps.length === 1 ? "la actividad" : "las actividades"} {ps.map((n) => numero.get(n.id)).join(", ")}.</td></tr> : null;
          })}
          {responsables.length > 0 && <tr><td className={td}>Responsables nombrados</td><td className={td}>{responsables.join(" · ")}</td></tr>}
        </tbody>
      </table>

      {h2("Definiciones")}
      {lineas(f.definiciones).length ? (
        <table className="w-full border-collapse text-[10.5px]"><tbody>
          {lineas(f.definiciones).map((l, i) => { const [t, ...r] = l.split(":"); return <tr key={i}><td className={`${td} w-1/4 font-semibold`}>{t}</td><td className={td}>{r.join(":").trim() || "—"}</td></tr>; })}
        </tbody></table>
      ) : <Vacio t="Sin términos especiales." />}

      {h2("Entradas y salidas (SIPOC)")}
      <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[520px] border-collapse text-[10.5px] print:min-w-0">
        <thead><tr>{["Proveedores", "Entradas", "Proceso", "Salidas", "Clientes"].map((h) => <th key={h} className={`${th} w-1/5`}>{h}</th>)}</tr></thead>
        <tbody><tr>
          <td className={`${td} whitespace-pre-line`}>{f.proveedores || "—"}</td>
          <td className={`${td} whitespace-pre-line`}>{f.entradas || inicios.map((n) => n.texto).join("\n") || "—"}</td>
          <td className={td}><b>{f.nombre}</b><div className="text-slate-600">{orden.filter((n) => PASOS.has(n.tipo) && n.tipo !== "inicio" && n.tipo !== "fin").length} actividades</div></td>
          <td className={`${td} whitespace-pre-line`}>{f.salidas || fines.map((n) => n.texto).join("\n") || "—"}</td>
          <td className={`${td} whitespace-pre-line`}>{f.clientes || "—"}</td>
        </tr></tbody>
      </table></div>

      {h2("Recursos")}
      {f.recursos ? <p className="whitespace-pre-line">{f.recursos}</p> : <Vacio t="Sin recursos registrados." />}

      {h2("Diagrama del proceso")}
      <div className="break-inside-avoid"><Diagrama flujo={f} numero={numero} /></div>
      <Leyenda />

      {h2("Descripción de actividades")}
      <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[620px] border-collapse text-[10px] print:min-w-0">
        <thead><tr><th className={th}>#</th><th className={th}>Actividad</th><th className={th}>Área</th><th className={th}>Responsable</th>
          <th className={th}>Trabajo ({u})</th><th className={th}>Espera ({u})</th><th className={th}>Registro</th><th className={th}>Valor</th></tr></thead>
        <tbody>
          {orden.map((n, i) => (
            <tr key={n.id} className="break-inside-avoid">
              <td className={td}>{i + 1}</td>
              <td className={td}>
                {n.fotos?.[0] && <img src={n.fotos[0].url} alt="" className="float-right ml-2 h-14 w-[4.5rem] rounded-sm border border-slate-300 object-cover print:h-[1.7cm] print:w-[2.3cm]" />}
                <b>{n.texto}</b>{n.tipo !== "paso" && <span className="text-slate-500"> · {TIPO[n.tipo] || n.tipo}</span>}
                {n.tipo !== "inicio" && n.tipo !== "fin" && (
                  <div className="text-slate-700">{redactar(n, carril.get(n.carril))}</div>
                )}
                {n.subflujo_codigo && <div className="text-slate-700">Se detalla en el subproceso <b className="font-mono">{n.subflujo_codigo}</b> (documento propio).</div>}
                {n.manual && <span className="ml-1 border border-slate-500 px-1 text-[9px] font-bold">MANUAL</span>}
                {(m.cuello_botella?.id === n.id || n.cuello_botella) && <span className="ml-1 border border-slate-800 bg-slate-800 px-1 text-[9px] font-bold text-white">CUELLO DE BOTELLA</span>}
                {n.detalle && <div className="text-slate-600">{n.detalle}</div>}
                {n.tipo === "decision" && salidas(n).length > 0 && (
                  <div className="mt-0.5">{salidas(n).map((c: any) => (c.etiqueta ? `${c.etiqueta}: ir al ${numero.get(c.destino)}` : `sigue al ${numero.get(c.destino)}`)).join(" · ")}</div>
                )}
              </td>
              <td className={td}>{carril.get(n.carril) || "—"}</td>
              <td className={td}>{n.responsable || "—"}</td>
              <td className={td}>{n.tiempo_trabajo != null ? num(n.tiempo_trabajo) : "—"}</td>
              <td className={td}>{n.tiempo_espera != null ? num(n.tiempo_espera) : "—"}</td>
              <td className={td}>{MEDIO[n.medio] || "—"}</td>
              <td className={td}>{VALOR[n.valor] || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table></div>

      {orden.some((n: any) => n.subflujo_codigo) && (
        <>
          {h2("Subprocesos")}
          <table className="w-full border-collapse text-[10.5px]">
            <thead><tr><th className={th}>Paso</th><th className={th}>Subproceso (documento)</th></tr></thead>
            <tbody>{orden.filter((n: any) => n.subflujo_codigo).map((n: any) => (
              <tr key={n.id}><td className={td}>{numero.get(n.id)}. {n.texto}</td><td className={`${td} font-mono font-semibold`}>{n.subflujo_codigo}</td></tr>
            ))}</tbody>
          </table>
        </>
      )}
      {h2("Registros y documentos relacionados")}
      {documentos.length ? (
        <table className="w-full border-collapse text-[10.5px]">
          <thead><tr><th className={th}>Documento / registro</th><th className={th}>Se usa en</th><th className={th}>Detalle</th><th className={th}>Conservación</th></tr></thead>
          <tbody>{documentos.map((d: N) => <tr key={d.id}><td className={`${td} font-semibold`}>{d.texto}</td><td className={td}>{sobre(d)}</td><td className={td}>{d.detalle || "—"}</td><td className={td}>{f.retencion || "Definir"}</td></tr>)}</tbody>
        </table>
      ) : <Vacio t="No hay documentos ni registros anotados en el flujo." />}
      {m.en_papel > 0 && <p className="mt-1">{m.en_papel} {m.en_papel === 1 ? "actividad se registra" : "actividades se registran"} en papel (total o parcialmente).</p>}
      {f.retencion && <p className="mt-1"><b>Conservación de registros:</b> {f.retencion}</p>}

      {h2("Indicadores de desempeño")}
      <table className="border-collapse text-[10.5px]">
        <tbody>
          {[
            ["Tiempo de punta a punta (ruta más larga)", `${num(m.tiempo_total)} ${u}`],
            ["Trabajo real / espera", `${num(m.tiempo_trabajo)} / ${num(m.tiempo_espera)} ${u}`],
            ["Valor agregado", m.pct_valor_agregado != null ? `${num(m.pct_valor_agregado)} % del tiempo` : "—"],
            ...(m.tiempo_por_valor ? [["Tiempo VA / NNVA / NVA", `${num(m.tiempo_por_valor.va)} / ${num(m.tiempo_por_valor.necesario)} / ${num(m.tiempo_por_valor.desperdicio)} ${u}` + (m.tiempo_por_valor.sin ? ` · sin clasificar ${num(m.tiempo_por_valor.sin)}` : "")]] : []),
            ["Traspasos entre áreas", m.traspasos],
            ["Retrabajos (regresos)", m.retrabajos],
            ["Cuello de botella", m.cuello_botella ? `${m.cuello_botella.texto} (${num(m.cuello_botella.tiempo)} ${u})` : "—"],
          ].map(([k, v]) => <tr key={String(k)}><td className={`${td} bg-slate-50 font-semibold`}>{k}</td><td className={td}>{v}</td></tr>)}
        </tbody>
      </table>
      {m.sin_datos?.length > 0 && <p className="mt-1 text-amber-800">Faltan datos (tiempo, valor o área) en {m.sin_datos.length} {m.sin_datos.length === 1 ? "actividad" : "actividades"}: los indicadores pueden estar incompletos.</p>}

      {h2("Riesgos y acciones")}
      {problemas.length ? (
        <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[620px] border-collapse text-[10px] print:min-w-0">
          <thead><tr><th className={th}>Folio</th><th className={th}>Severidad</th><th className={th}>Riesgo / problema</th><th className={th}>Actividad</th><th className={th}>Acción</th><th className={th}>Responsable</th><th className={th}>Fecha</th><th className={th}>Estado</th></tr></thead>
          <tbody>
            {problemas.map((p: N) => (
              <tr key={p.id} className="break-inside-avoid">
                <td className={`${td} whitespace-nowrap font-mono text-[9px]`}>{p.folio || "—"}</td>
                <td className={td}>{p.severidad ? `${p.severidad} · ${SEV[p.severidad]}` : "—"}</td>
                <td className={td}><b>{p.texto}</b>{p.detalle && <div className="text-slate-600">{p.detalle}</div>}</td>
                <td className={td}>{sobre(p)}</td>
                <td className={td}>{p.accion || <i className="text-amber-800">Sin acción definida</i>}</td>
                <td className={td}>{p.responsable || "—"}</td>
                <td className={td}>{date(p.fecha_compromiso)}</td>
                <td className={td}>{p.estado === "resuelto" ? "Resuelto" : ESTADO[p.estado] || "Abierto"}
                  <div className="text-[9px] text-slate-600">Registró: {p.creado_por_nombre || p.reportado_por_nombre || "—"}{p.estado === "resuelto" ? <><br />Resolvió: {p.resuelto_por_nombre || "—"} {p.resuelto_en ? date(p.resuelto_en) : ""}</> : null}</div>
                  {p.estado === "resuelto" && p.resultado && <div className="text-[9px]">Cierre: {p.resultado}</div>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <Vacio t="No hay riesgos ni problemas registrados." />}

      {KAIZEN && h2("Mejoras (Kaizen)")}
      {!KAIZEN ? null : anot("kaizen").length ? (
        <div className="overflow-x-auto print:overflow-visible"><table className="w-full min-w-[620px] border-collapse text-[10px] print:min-w-0">
          <thead><tr><th className={th}>Folio</th><th className={th}>Idea</th><th className={th}>Actividad</th><th className={th}>Problema → contramedida</th><th className={th}>Responsable</th><th className={th}>Fecha</th><th className={th}>Estado</th><th className={th}>Resultado</th></tr></thead>
          <tbody>
            {anot("kaizen").map((k: N) => (
              <tr key={k.id} className="break-inside-avoid">
                <td className={`${td} whitespace-nowrap font-mono text-[9px]`}>{k.folio || "—"}</td>
                <td className={td}><b>{k.texto}</b></td>
                <td className={td}>{sobre(k)}</td>
                <td className={td}>{k.detalle || "—"}{k.accion && <div className="text-slate-700">→ {k.accion}</div>}</td>
                <td className={td}>{k.responsable || "—"}</td>
                <td className={td}>{date(k.fecha_compromiso)}</td>
                <td className={td}>{({ abierto: "Propuesta", en_proceso: "En acción", resuelto: "Aplicada" } as Record<string, string>)[k.estado] || "Propuesta"}
                  <div className="text-[9px] text-slate-600">Registró: {k.creado_por_nombre || k.reportado_por_nombre || "—"}{k.estado === "resuelto" ? <><br />Aplicó: {k.resuelto_por_nombre || "—"} {k.resuelto_en ? date(k.resuelto_en) : ""}</> : null}</div></td>
                <td className={td}>{k.resultado || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <Vacio t="No hay mejoras (Kaizen) documentadas en el flujo." />}

      {h2("Referencias")}
      {lineas(f.referencias).length ? <ul className="list-disc pl-5">{lineas(f.referencias).map((r, i) => <li key={i}>{r}</li>)}</ul> : <Vacio t="Sin referencias." />}

      {h2("Historial de cambios")}
      <table className="w-full border-collapse text-[10.5px]">
        <thead><tr><th className={th}>Rev.</th><th className={th}>Vigente desde</th><th className={th}>Descripción del cambio</th><th className={th}>Aprobó</th></tr></thead>
        <tbody>
          {historial.length ? historial.map((r) => (
            <tr key={r.id}><td className={td}>{r.numero}</td><td className={td}>{date(r.vigente_desde)}</td><td className={td}>{r.descripcion_cambio}</td><td className={td}>{r.aprobado_por?.nombre || "—"}</td></tr>
          )) : <tr><td className={td} colSpan={4}><i className="text-slate-400">Sin revisiones aprobadas todavía.</i></td></tr>}
        </tbody>
      </table>

    </article>
  );
}

/** Leyenda de símbolos (ISO 5807 / ANSI X3.5 y su equivalente en BPMN 2.0). */
function Leyenda() {
  const S = ({ children }: { children: React.ReactNode }) => <svg width="34" height="20" viewBox="0 0 34 20" className="shrink-0">{children}</svg>;
  const st = { fill: "#fff", stroke: "#1a365d", strokeWidth: 1.4 };
  const items: [React.ReactNode, string][] = [
    [<S><rect x="2" y="4" width="30" height="12" rx="6" {...st} /></S>, "Inicio / fin (terminador · evento BPMN)"],
    [<S><rect x="2" y="3" width="30" height="14" rx="2" {...st} /></S>, "Actividad (proceso · tarea BPMN)"],
    [<S><path d="M17,1 L32,10 L17,19 L2,10 z" {...st} /></S>, "Decisión (compuerta BPMN)"],
    [<S><rect x="2" y="3" width="30" height="14" rx="2" {...st} /><line x1="6" y1="3" x2="6" y2="17" stroke="#1a365d" /><line x1="28" y1="3" x2="28" y2="17" stroke="#1a365d" /></S>, "Subproceso (proceso predefinido)"],
    [<S><rect x="2" y="3" width="30" height="14" rx="2" {...st} strokeDasharray="4 2" /></S>, "Espera (demora)"],
    [<S><rect x="2" y="3" width="30" height="14" rx="2" {...st} /><rect x="4" y="5" width="26" height="10" rx="1" fill="none" stroke="#1a365d" strokeWidth="0.7" /></S>, "Actividad en sistema"],
    [<S><path d="M2,10 H28" stroke="#1a365d" strokeWidth="1.4" strokeDasharray="3 2" /><path d="M26,7 L32,10 L26,13 z" fill="#1a365d" /></S>, "Regreso (retrabajo)"],
  ];
  return (
    <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[9.5px] text-slate-600">
      {items.map(([icono, t], i) => <div key={i} className="flex items-center gap-1.5">{icono}<span>{t}</span></div>)}
      <div className="col-span-2 mt-0.5">Color del borde (clase de valor): verde VA agrega valor · ámbar NNVA necesario sin agregar valor · rojo NVA desperdicio. El círculo dorado es el número de la actividad.</div>
    </div>
  );
}
