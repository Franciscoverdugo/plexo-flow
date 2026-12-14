import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Background, BackgroundVariant, Connection, Controls, Edge, Handle, MarkerType, MiniMap, Node, NodeProps, Position, ReactFlow,
  ReactFlowProvider, useEdgesState, useNodesState, useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle, ArrowLeft, BarChart3, Check, Circle, ShieldAlert, SearchCheck, Footprints, Clock, Diamond, FileText, Flag, HelpCircle, Hourglass, LayoutGrid, Monitor,
  ListOrdered, MoreHorizontal, Plus, Redo2, Rows3, Sparkles, Spline, Truck, Warehouse, Square, SquareStack, StickyNote, Trash2, Undo2, X, Table2 } from "lucide-react";
import { esTactil, useAncho } from "../lib/pantalla";
import Evidencia from "../components/Evidencia";
import Exportar from "../components/Exportar";
import Presencia from "../components/Presencia";
import { FASE2, KAIZEN } from "../lib/fase";
import { CELDA, COL, FILA, MARGEN, X0, ajustarACelda, medida, numerar } from "../lib/cuadricula";
import { Asme, codigoHP, rev2, simbolo } from "../lib/asme";
import { HojaTarjetas } from "../components/HojaProceso";
import { api, del, get, patch, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ErrorText, Loading } from "../components/ui";

// ---------------------------------------------------------------- tipos y catálogo
type Pieza = {
  id: string; flujo: number; tipo: string; texto: string; detalle: string; responsable: string; x: number; y: number; color: string;
  sobre: string | null; carril: number | null; tiempo_trabajo: number | null; tiempo_espera: number | null; valor: string; medio: string;
  severidad: number | null; accion: string; subflujo: number | null; estado?: string; fecha_compromiso?: string | null; manual?: boolean;
  cuello_botella?: boolean; resultado?: string; folio?: string;
};
type Con = { id: string; origen: string; destino: string; etiqueta: string; tipo?: string; forma?: string };
const LINEA: Record<string, string | undefined> = { normal: undefined, informacion: "7 5", retrabajo: "2 4" };
type Carril = { id: number; nombre: string; orden: number; y: number; alto: number };

export const PASOS = new Set(["paso", "decision", "inicio", "fin", "espera", "sistema", "subproceso", "transporte", "almacen", "inspeccion"]);
const NOTAS = new Set(["problema", "documento", "nota", "kaizen"]);
const PALETA = [
  { tipo: "inicio", nombre: "Inicio", icono: Circle, texto: "Inicio", tecla: "" },
  { tipo: "paso", nombre: "Operación", icono: Square, texto: "Nuevo paso", tecla: "Tab" },
  { tipo: "inspeccion", nombre: "Inspección", icono: SearchCheck, texto: "Revisar…", tecla: "" },
  { tipo: "decision", nombre: "Decisión", icono: Diamond, texto: "¿Pregunta?", tecla: "" },
  { tipo: "transporte", nombre: "Transporte", icono: Truck, texto: "Mover a…", tecla: "" },
  { tipo: "espera", nombre: "Espera", icono: Hourglass, texto: "Espera / inventario", tecla: "" },
  { tipo: "almacen", nombre: "Almacén", icono: Warehouse, texto: "Guardar en almacén", tecla: "" },
  { tipo: "sistema", nombre: "Sistema", icono: Monitor, texto: "Registro en sistema", tecla: "" },
  { tipo: "subproceso", nombre: "Subproceso", icono: SquareStack, texto: "Subproceso", tecla: "" },
  { tipo: "fin", nombre: "Fin", icono: Flag, texto: "Fin", tecla: "" },
  { tipo: "problema", nombre: "Problema", icono: AlertTriangle, texto: "¿Qué falla aquí?", tecla: "F" },
  { tipo: "documento", nombre: "Documento", icono: FileText, texto: "Instructivo o formato", tecla: "" },
  { tipo: "kaizen", nombre: "Kaizen", icono: Sparkles, texto: "Idea de mejora", tecla: "" },
  { tipo: "nota", nombre: "Nota", icono: StickyNote, texto: "Nota", tecla: "" },
];
const NOMBRE: Record<string, string> = Object.fromEntries(PALETA.map((p) => [p.tipo, p.nombre]));
// Fase 1: a la mano solo los símbolos del proceso (ASME); lo demás en «Más». Problema y Kaizen viven en el panel del paso.
const PRINCIPAL = ["inicio", "paso", "transporte", "inspeccion", "espera", "almacen", "decision", "fin"];
const MAS = ["sistema", "subproceso", "documento", "nota"];
const PALETA_PRINCIPAL = PRINCIPAL.map((t) => PALETA.find((p) => p.tipo === t)!);
const PALETA_MAS = MAS.map((t) => PALETA.find((p) => p.tipo === t)!);
// Clasificación de valor de LeanFlow: VA (agrega valor), NNVA (no agrega valor pero es necesario), NVA (desperdicio).
const VALOR: Record<string, { s: string; n: string; c: string; fondo: string }> = {
  va: { s: "VA", n: "Agrega valor", c: "#16a34a", fondo: "bg-green-600 text-white" },
  necesario: { s: "NNVA", n: "Necesario, no agrega valor", c: "#d97706", fondo: "bg-amber-500 text-white" },
  desperdicio: { s: "NVA", n: "Desperdicio", c: "#dc2626", fondo: "bg-red-600 text-white" },
};
const CLASIFICABLE = new Set(["paso", "decision", "espera", "sistema", "subproceso", "transporte", "almacen", "inspeccion"]);
const MEDIO: Record<string, string> = { sistema: "Sistema", papel: "Papel", ambos: "Sistema y papel" };
const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : Number(v).toLocaleString("es-MX", { maximumFractionDigits: 1 }));
type Cal = { problemas: number; mejoras: number; nivel: "alta" | "media" | "baja" | null };
type Datos = { p: Pieza; unidad: string; problemas: number; critico: boolean; cuello: boolean; numero?: number; conectando?: boolean; cal?: Cal | null; mas?: { current?: (tipo: string) => void }; extra?: number };
const ANILLO_CAL: Record<string, string> = { alta: "0 0 0 4px #b91c1c, 0 0 0 10px rgba(185,28,28,.22)", media: "0 0 0 4px #ea580c", baja: "0 0 0 3px #f59e0b" };

/** Número de la actividad, como en LeanFlow: «02» en un recuadro blanco con borde (se lee en blanco y negro). */
function Numero({ n }: { n?: number }) {
  return n ? <span className="absolute -left-2 -top-2.5 z-10 border border-navy bg-white px-1 font-mono text-[10.5px] font-bold leading-[15px] text-navy">{String(n).padStart(2, "0")}</span> : null;
}

function Manijas() {
  return (
    <>
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-navy" />
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-gold" />
      <Handle type="target" id="arriba" position={Position.Top} isConnectable={false} className="!opacity-0" />
      <Handle type="target" id="abajo" position={Position.Bottom} isConnectable={false} className="!opacity-0" />
    </>
  );
}

// Íconos de LeanFlow: semáforo = cuello de botella, mano = actividad manual (con forma propia: se distinguen en blanco y negro)
const Semaforo = ({ h = 20 }: { h?: number }) => (
  <svg width={h * 0.55} height={h} viewBox="0 0 12 22" aria-label="Cuello de botella"><rect x="1" y="1" width="10" height="20" rx="2" fill="#222" /><circle cx="6" cy="6" r="2.5" fill="#e53935" /><circle cx="6" cy="11" r="2.5" fill="#fdd835" /><circle cx="6" cy="16" r="2.5" fill="#43a047" /></svg>
);
const Mano = ({ h = 19 }: { h?: number }) => (
  <svg width={h * 0.85} height={h} viewBox="0 0 17 20" aria-label="Actividad manual"><g fill="#f57c00" stroke="#7a3d00" strokeWidth=".6"><rect x="2.6" y="3.4" width="2.6" height="9" rx="1.3" /><rect x="5.8" y="1" width="2.6" height="10" rx="1.3" /><rect x="9" y="1.4" width="2.6" height="10" rx="1.3" /><rect x="12.2" y="3.4" width="2.6" height="9" rx="1.3" /><path d="M2.6 9.5h12.2v3.6c0 3.6-2.6 6.2-6 6.2-2.8 0-4.4-1.6-5.6-3.8L.4 11.6c-.5-1 .8-1.9 1.6-1.1l.6.7z" /></g></svg>
);

/** Insignias: semáforo (cuello de botella) y mano (manual) en una columna blanca a la derecha, grandes y legibles en B/N;
 *  los problemas anotados, en una etiqueta sobre la esquina (como el número del paso a la izquierda). */
const conInsignias = (d: Datos) => !!(d.cuello || d.p.cuello_botella || d.p.manual);
function Insignias({ d }: { d: Datos }) {
  const p = d.p;
  const cuello = d.cuello || p.cuello_botella;
  return (
    <>
      {(cuello || p.manual) && (
        <span className="absolute right-1 top-1 z-10 flex flex-col items-center gap-1 rounded-sm border border-slate-700 bg-white px-[3px] py-[3px]">
          {cuello && <span title="Cuello de botella" className="grid place-items-center"><Semaforo h={cuello && p.manual ? 26 : 36} /></span>}
          {p.manual && <span title="Actividad manual" className="grid place-items-center"><Mano h={cuello && p.manual ? 24 : 32} /></span>}
        </span>
      )}
      {d.cal !== undefined ? (
        // Vista de calidad: problemas y mejoras abiertos (con filtros) y anillo por la gravedad más alta
        <>
          {d.cal?.nivel && <span className="pointer-events-none absolute -inset-1.5 z-0 rounded" style={{ boxShadow: ANILLO_CAL[d.cal.nivel] }} />}
          {d.cal && (d.cal.problemas > 0 || d.cal.mejoras > 0) && (
            <span className="absolute -right-3 -top-4 z-10 flex gap-1">
              {d.cal.problemas > 0 && <span className="rounded border-2 border-red-700 bg-white px-1.5 text-[13px] font-extrabold leading-[20px] text-red-700" title="Problemas abiertos">⚠ {d.cal.problemas}</span>}
              {d.cal.mejoras > 0 && <span className="rounded border-2 border-navy bg-white px-1.5 text-[13px] font-extrabold leading-[20px] text-navy" title="Mejoras abiertas">✷ {d.cal.mejoras}</span>}
            </span>
          )}
        </>
      ) : d.problemas > 0 && <span className="absolute -right-2 -top-2.5 z-10 border border-red-700 bg-white px-1 text-[11px] font-bold leading-[16px] text-red-700" title="Problemas anotados">⚠ {d.problemas}</span>}
    </>
  );
}

const tiempoTexto = (p: Pieza, u: string) => {
  if (p.tiempo_trabajo == null && p.tiempo_espera == null) return "—";
  return `${num(p.tiempo_trabajo) || 0}${p.tiempo_espera ? ` + ${num(p.tiempo_espera)}` : ""} ${u}`;
};

/** Franja inferior de LeanFlow: clase de valor | tiempo (trabajo + espera). Texto, no solo color: sirve impreso en B/N. */
function Franja({ d, oscura }: { d: Datos; oscura?: boolean }) {
  const p = d.p, v = VALOR[p.valor];
  return (
    <div className={`grid grid-cols-2 border-t text-center text-[10.5px] font-bold ${oscura ? "border-navy" : "border-slate-500"} bg-white`}>
      <span className={`border-r py-0.5 ${oscura ? "border-navy" : "border-slate-500"}`} style={{ color: v?.c || "#94a3b8" }}>{v ? v.s : "¿VA?"}</span>
      <span className="py-0.5 text-slate-800" title="Trabajo + espera">{tiempoTexto(p, d.unidad)}</span>
    </div>
  );
}

/** «+» en el borde derecho del paso seleccionado: crea el siguiente paso ya conectado (práctica rápida de lienzo). */
const SIGUIENTE = [
  { t: "paso", n: "Operación" }, { t: "transporte", n: "Transporte" }, { t: "inspeccion", n: "Inspección" },
  { t: "espera", n: "Espera" }, { t: "almacen", n: "Almacén" }, { t: "decision", n: "Decisión" }, { t: "fin", n: "Fin" },
];
function Mas({ data, selected }: { data: Datos; selected?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  useEffect(() => { if (!selected) setAbierto(false); }, [selected]);
  if (!selected || !data.mas || data.p.tipo === "fin") return null;
  const elegir = (t: string) => { setAbierto(false); data.mas?.current?.(t); };
  return (
    <div className="nodrag nopan no-exportar absolute -right-12 top-1/2 z-30 -translate-y-1/2" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Agregar el siguiente paso" aria-expanded={abierto} title="Agregar el siguiente paso: elige la figura"
        onClick={(e) => { e.stopPropagation(); setAbierto((v) => !v); }}
        className="grid h-10 w-10 place-items-center rounded-full border-2 border-white bg-gold text-[22px] font-bold leading-none text-slate-900 shadow-md">+</button>
      {abierto && (
        <div className="absolute left-12 top-1/2 grid w-[220px] -translate-y-1/2 grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl" role="menu">
          {SIGUIENTE.map((x) => (
            <button key={x.t} type="button" role="menuitem" onClick={(e) => { e.stopPropagation(); elegir(x.t); }}
              className="flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-left text-[13px] font-semibold text-slate-800 hover:bg-slate-100 active:bg-slate-200">
              {x.t === "decision" ? <Diamond size={16} /> : x.t === "fin" ? <Flag size={16} /> : <Asme s={simbolo(x.t)} size={16} color="#111" />}{x.n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PiezaNodo({ data, selected }: NodeProps<Node<Datos>>) {
  const p = data.p;
  const anillo = selected ? "ring-2 ring-gold ring-offset-2" : data.conectando ? "ring-2 ring-dashed ring-gold ring-offset-4" : data.critico ? "ring-1 ring-gold/70 ring-offset-1" : "";
  const medio = p.medio ? (p.medio === "papel" ? "Papel" : p.medio === "sistema" ? "Sistema" : "Sist. + papel") : "";
  if (p.tipo === "decision")
    return (
      <div className={`relative flex h-[120px] w-[120px] items-center justify-center ${anillo}`}>
        <div className="absolute left-[14px] top-[6px] h-[92px] w-[92px] rotate-45 border-[1.5px] border-[#8a6400] bg-[#FFC000]" />
        <div className="relative -mt-3 line-clamp-3 px-6 text-center text-[11px] font-semibold leading-tight text-black">{p.texto}</div>
        <span className="absolute inset-x-1 bottom-0 border border-slate-600 bg-white text-center text-[10px] font-bold leading-[14px] text-slate-800">
          <span style={{ color: VALOR[p.valor]?.c || "#94a3b8" }}>{VALOR[p.valor]?.s || "¿VA?"}</span> · {tiempoTexto(p, data.unidad)}
        </span>
        <Numero n={data.numero} /><Insignias d={data} /><Manijas /><Mas data={data} selected={selected} />
      </div>
    );
  if (p.tipo === "inicio" || p.tipo === "fin")
    return (
      <div className={`relative flex h-12 w-52 items-center justify-center rounded-full border-[1.5px] px-4 text-center text-[12.5px] font-semibold leading-tight ${p.tipo === "fin" ? "border-black bg-white text-black" : "border-black bg-white text-black"} ${anillo}`}>
        <span className="line-clamp-2">{p.texto}</span><span className="absolute -left-2 -top-2.5 border border-black bg-white px-1 text-[9.5px] font-bold leading-[14px]">{p.tipo === "inicio" ? "INICIO" : "FIN"}</span><Manijas /><Mas data={data} selected={selected} />
      </div>
    );
  if (PASOS.has(p.tipo)) {
    // Trabajo / subproceso: caja azul marino con texto blanco (LeanFlow «Proceso»); espera y sistema: caja clara con borde e ícono.
    const oscura = p.tipo === "paso" || p.tipo === "subproceso";
    const cuerpo = oscura ? "bg-navy text-white" : p.tipo === "sistema" ? "bg-[#eef4fb] text-slate-900" : "bg-white text-slate-900";
    const borde = p.tipo === "espera" ? "border-dashed border-slate-700" : oscura ? "border-navy" : p.tipo === "sistema" ? "border-[#1F4E79]" : "border-slate-800";
    const Icono = p.tipo === "espera" ? Hourglass : p.tipo === "sistema" ? Monitor : p.tipo === "transporte" ? Truck : p.tipo === "almacen" ? Warehouse : p.tipo === "inspeccion" ? SearchCheck : null;
    return (
      <div className={`relative flex h-[88px] w-52 flex-col border-[1.5px] ${borde} ${anillo}`} title={p.texto}>
        <div className={`relative flex flex-1 flex-col items-center justify-center text-center ${conInsignias(data) ? "pl-2.5 pr-11" : "px-2.5"} ${cuerpo}`}>
          {p.tipo === "subproceso" && <><span className="absolute inset-y-0 left-1.5 w-px bg-white/70" /><span className="absolute inset-y-0 right-1.5 w-px bg-white/70" /></>}
          {p.subflujo && <span className="absolute bottom-0.5 left-3 rounded-sm bg-white/90 px-1 font-mono text-[9px] font-bold leading-[13px] text-navy">▸ {(p as any).subflujo_codigo}</span>}
          <div className="flex items-center gap-1">
            {Icono && <Icono size={12} className="shrink-0 text-slate-600" />}
            <span className="line-clamp-2 text-[12px] font-semibold leading-tight">{p.texto}</span>
          </div>
          {(p.responsable || medio) && <div className={`mt-0.5 truncate text-[9.5px] ${oscura ? "text-white/75" : "text-slate-500"}`}>{[p.responsable, medio].filter(Boolean).join(" · ")}</div>}
        </div>
        <Franja d={data} oscura={oscura} />
        <Numero n={data.numero} /><Insignias d={data} /><Manijas /><Mas data={data} selected={selected} />
      </div>
    );
  }
  if (p.tipo === "kaizen") {
    // «Explosión Kaizen» de LeanFlow: estrella amarilla con borde rojo, idea y estado (se lee en blanco y negro por la forma)
    let pts = ""; for (let i = 0; i < 28; i++) { const a = (Math.PI * i) / 14, r = i % 2 ? 0.8 : 1; pts += `${(96 + Math.cos(a) * 95 * r).toFixed(1)},${(28 + Math.sin(a) * 27 * r).toFixed(1)} `; }
    const est = p.estado === "resuelto" ? "aplicada" : p.estado && p.estado !== "abierto" ? "en acción" : "propuesta";
    return (
      <div className={`relative flex h-14 w-48 flex-col items-center justify-center px-7 text-center ${anillo}`} title={p.texto}>
        {!!data.extra && <span className="absolute -right-2 -top-2 z-10 rounded-full border border-slate-700 bg-white px-1.5 text-[10.5px] font-bold leading-[16px] text-slate-800" title="Más en la ficha del paso">+{data.extra}</span>}
        <svg className="absolute inset-0" viewBox="0 0 192 56" preserveAspectRatio="none" aria-hidden><polygon points={pts} fill="#FFE082" stroke="#b91c1c" strokeWidth="1.6" /></svg>
        <span className="relative text-[8.5px] font-bold uppercase tracking-wide text-red-800">Kaizen · {est}</span>
        <span className="relative line-clamp-2 text-[10.5px] font-semibold leading-tight text-slate-900">{p.texto}</span>
        <Handle type="source" position={Position.Top} isConnectable={false} className="!opacity-0" />
      </div>
    );
  }
  // Notas compactas (problema, documento, nota): caben arriba o abajo de su paso sin invadir el carril vecino
  const estilo = p.tipo === "problema" ? "border-red-700 bg-red-50 text-red-950" : p.tipo === "documento" ? "border-sky-800 bg-sky-50 text-sky-950" : "border-amber-700 bg-yellow-50 text-yellow-950";
  const Icono = p.tipo === "problema" ? AlertTriangle : p.tipo === "documento" ? FileText : StickyNote;
  const est = p.tipo === "problema" && p.estado && p.estado !== "abierto" ? (p.estado === "resuelto" ? " · resuelto" : " · en acción") : "";
  return (
    <div className={`relative h-14 w-48 border px-2 py-1 shadow-sm ${p.tipo === "problema" ? "border-l-4" : "border-dashed"} ${estilo} ${anillo}`}>
      <div className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-wide opacity-80">
        <Icono size={10} />{NOMBRE[p.tipo]}{p.tipo === "problema" && p.severidad ? ` · ${p.severidad >= 4 ? "▲▲▲" : p.severidad === 3 ? "▲▲" : "▲"}` : ""}{est}
      </div>
      <div className="line-clamp-2 text-[11.5px] leading-snug">{p.texto}</div>
      {!!data.extra && <span className="absolute -right-2 -top-2 rounded-full border border-slate-700 bg-white px-1.5 text-[10.5px] font-bold leading-[16px] text-slate-800" title="Más en la ficha del paso (doble clic en el paso)">+{data.extra}</span>}
      <Handle type="source" position={p.tipo === "problema" ? Position.Bottom : Position.Top} isConnectable={false} className="!opacity-0" />
    </div>
  );
}

const ETQ = 72; // ancho de la columna del nombre del carril (vertical, letra grande para leerse con zoom alejado)
function BandaCarril({ data }: NodeProps<Node<{ c: Carril; ancho: number; par: boolean; editable: boolean; minX: number; onRenombrar: (c: Carril) => void; onFilas: (c: Carril, cambio: number) => void; ultimo?: boolean; primero?: boolean; onNuevo?: () => void; onMover?: (c: Carril, d: number) => void }>>) {
  // Cuadrícula visible y continua: líneas de columna de arriba a abajo en todo el carril; líneas de fila dentro de él.
  const filas = Math.max(1, Math.floor((data.c.alto - 2 * MARGEN) / FILA));
  const bordeCol = X0 + CELDA / 2 - COL / 2;
  const desfase = (((bordeCol - data.minX) % COL) + COL) % COL;
  const linea = "rgba(26,54,93,0.14)";
  return (
    <div className={`relative h-full border-b border-slate-300 ${data.par ? "bg-slate-50" : "bg-white"}`} style={{ width: data.ancho }}>
      <div className="pointer-events-none absolute inset-y-0 right-0" style={{ left: ETQ,
        backgroundImage: `linear-gradient(to right, ${linea} 1px, transparent 1px)`, backgroundSize: `${COL}px 100%`, backgroundPosition: `${desfase - ETQ}px 0` }} />
      {filas > 1 && Array.from({ length: filas - 1 }, (_, i) => (
        <div key={i} className="pointer-events-none absolute right-0" style={{ left: ETQ, top: MARGEN + (i + 1) * FILA, borderTop: `1px dashed ${linea}` }} />
      ))}
      {/* Nombre del carril en vertical (como en los swimlanes estándar); los nombres largos pasan a una segunda columna, no se cortan */}
      <div className="absolute inset-y-0 left-0 flex flex-col items-center justify-between gap-1 border-r-2 border-navy/30 bg-navy-50 py-2" style={{ width: ETQ }}>
        <button disabled={!data.editable} onDoubleClick={() => data.onRenombrar(data.c)} title={data.editable ? `${data.c.nombre} · doble clic para renombrar` : data.c.nombre}
          className="flex min-h-0 flex-1 items-center justify-center overflow-hidden text-[17px] font-bold uppercase leading-[1.1] tracking-wide text-navy"
          style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", maxHeight: "100%" }}>{data.c.nombre}</button>
        {data.editable && (
          <div className="nodrag no-exportar flex flex-col items-center gap-1 text-[10px] text-slate-500">
            <span className="sr-only">{filas} {filas === 1 ? "fila" : "filas"}</span>
            {!data.primero && <button className="grid h-7 w-7 place-items-center rounded border border-slate-300 bg-white font-bold leading-none text-navy active:bg-slate-100" title="Subir el departamento (con sus pasos)"
              aria-label={`Subir ${data.c.nombre}`} onClick={() => data.onMover?.(data.c, -1)}>▲</button>}
            {!data.ultimo && <button className="grid h-7 w-7 place-items-center rounded border border-slate-300 bg-white font-bold leading-none text-navy active:bg-slate-100" title="Bajar el departamento (con sus pasos)"
              aria-label={`Bajar ${data.c.nombre}`} onClick={() => data.onMover?.(data.c, 1)}>▼</button>}
            <button className="h-6 w-6 rounded border border-slate-300 bg-white font-bold leading-none text-navy active:bg-slate-100" title="Agregar una fila al carril"
              aria-label={`Agregar fila a ${data.c.nombre}`} onClick={() => data.onFilas(data.c, 1)}>+</button>
            {filas > 1 && <button className="h-6 w-6 rounded border border-slate-300 bg-white font-bold leading-none text-navy active:bg-slate-100" title="Quitar la última fila (si está vacía)"
              aria-label={`Quitar fila de ${data.c.nombre}`} onClick={() => data.onFilas(data.c, -1)}>−</button>}
          </div>
        )}
      </div>
      {data.editable && data.ultimo && (
        <button type="button" onClick={() => data.onNuevo?.()} aria-label="Agregar un departamento (carril) abajo"
          className="nodrag nopan no-exportar absolute left-0 top-full mt-2 flex h-11 w-40 items-center justify-center gap-1 rounded-md border-2 border-dashed border-navy/60 bg-white text-[13px] font-bold text-navy shadow-sm active:bg-navy-50">
          + Departamento
        </button>
      )}
    </div>
  );
}
const nodeTypes = { pieza: PiezaNodo, carril: BandaCarril };

/** Nota de documento: adjuntar un PDF y abrirlo (también con doble clic en el lienzo). */
function DocAdjunto({ p }: { p: any }) {
  const qc = useQueryClient();
  const [err, setErr] = useState<any>(null);
  const url = p.archivo_url || String(p.detalle || "").match(/https?:\/\/\S+/)?.[0];
  const subir = async (file?: File) => {
    if (!file) return;
    setErr(null);
    try { const fd = new FormData(); fd.append("archivo", file); await api(`/nodos/${p.id}/archivo/`, { method: "POST", form: fd }); qc.invalidateQueries({ queryKey: ["flujo"] }); }
    catch (e) { setErr(e); }
  };
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-2">
        {url && <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-sm"><FileText size={14} /> Abrir documento</a>}
        <label className="btn btn-sm cursor-pointer">{p.archivo_url ? "Cambiar PDF" : "Adjuntar PDF"}
          <input type="file" accept="application/pdf" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; subir(x); }} /></label>
      </div>
      <p className="text-[11.5px] text-slate-500">Doble clic en la nota la abre. También puedes pegar un enlace en la descripción.</p>
      <ErrorText error={err} />
    </div>
  );
}

/** Estado oficial del flujo: «Oficial Rev. 02», «N cambios sin publicar», «Rev. 03 en revisión» y el botón para publicar. */
function EstadoOficial({ o, editable, onPublicar, documento }: { o: any; editable: boolean; onPublicar: () => void; documento: string }) {
  const r2 = (n: number) => `Rev. ${String(n).padStart(2, "0")}`;
  const pendientes = o.vigente ? o.total : null;
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Link to={documento} title="Documento oficial y su historial"
        className={`hidden rounded-full border px-2 py-0.5 text-[12px] font-bold sm:inline ${o.vigente ? "border-emerald-700 text-emerald-800" : "border-slate-400 text-slate-600"}`}>
        {o.vigente ? `Oficial ${r2(o.vigente)}` : "Borrador"}{o.en_revision ? ` · ${r2(o.en_revision)} en revisión` : ""}
        {pendientes ? <span className="ml-1 font-semibold text-amber-700">· {pendientes} sin publicar</span> : null}
      </Link>
      {editable && !o.en_revision && (pendientes || !o.vigente) ? (
        <button type="button" className="btn btn-sm border-emerald-700 text-emerald-800" onClick={onPublicar} title="Mandar los cambios a revisión y aprobación (Black Belt)">
          <Check size={14} /><span className="hidden md:inline"> {o.vigente ? "Publicar cambios" : "Publicar versión oficial"}</span>
        </button>
      ) : null}
    </span>
  );
}

function Publicar({ o, onCerrar, onEnviar }: { o: any; onCerrar: () => void; onEnviar: (t: string) => void }) {
  const [t, setT] = useState(() => (o.vigente ? o.cambios.map((c: any) => `• ${c.texto}`).join("\n") : "Emisión inicial"));
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/40 p-2 sm:items-center" onClick={onCerrar}>
      <div className="max-h-[90dvh] w-full max-w-[560px] overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-start justify-between gap-2">
          <div><b className="text-[16px]">{o.vigente ? "Publicar cambios" : "Publicar la versión oficial"}</b>
            <p className="text-[13px] text-slate-600">Se crea la siguiente revisión y va a firma: la revisa un editor y la aprueba un Black Belt. Mientras tanto sigue vigente la versión actual.</p></div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="grid h-10 w-10 place-items-center rounded-full hover:bg-slate-100"><X size={18} /></button>
        </div>
        {o.vigente && (
          <ul className="mb-3 max-h-48 space-y-1 overflow-y-auto rounded-lg bg-slate-50 p-2 text-[13px]">
            {o.cambios.map((c: any, i: number) => <li key={i}>• {c.texto}</li>)}
          </ul>
        )}
        <label className="block"><span className="label">Qué cambió (va en el historial del documento)</span>
          <textarea className="input" rows={4} value={t} onChange={(e) => setT(e.target.value)} /></label>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="btn min-h-[44px] justify-center" onClick={onCerrar}>Cancelar</button>
          <button type="button" disabled={!t.trim()} className="btn btn-primary min-h-[44px] justify-center" onClick={() => onEnviar(t.trim())}>Enviar a revisión</button>
        </div>
      </div>
    </div>
  );
}

/** Panel de la flecha: etiqueta (Sí / No en decisiones), tipo de línea y forma. Sirve con dedo, ratón o pluma. */
function PanelFlecha({ c, piezas, editable, onCambiar, onCerrar, onBorrar }: {
  c: Con; piezas: Pieza[]; editable: boolean; onCambiar: (x: Partial<Con>) => void; onCerrar: () => void; onBorrar: () => void;
}) {
  const [et, setEt] = useState(c.etiqueta || "");
  useEffect(() => setEt(c.etiqueta || ""), [c.id, c.etiqueta]);
  const o = piezas.find((p) => p.id === c.origen), d = piezas.find((p) => p.id === c.destino);
  const btn = (activo: boolean) => `min-h-[44px] rounded-lg border-2 px-3 text-[13.5px] font-bold ${activo ? "border-navy bg-navy text-white" : "border-slate-300 bg-white text-slate-700"}`;
  const TIPOS = [["normal", "Flujo normal", "───"], ["informacion", "Información / documento", "─ ─ ─"], ["retrabajo", "Regreso / retrabajo", "· · · ·"]];
  return (
    <div className="absolute inset-x-2 bottom-2 z-40 mx-auto max-w-[520px] rounded-xl border border-slate-200 bg-white p-3 shadow-2xl lg:bottom-4">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0 text-[13px]"><b className="block text-[14px]">Flecha</b><span className="text-slate-600">{o?.texto} → {d?.texto}</span></div>
        <button type="button" onClick={onCerrar} aria-label="Cerrar" className="grid h-10 w-10 place-items-center rounded-full hover:bg-slate-100"><X size={18} /></button>
      </div>
      {editable ? (
        <div className="space-y-2.5">
          <div>
            <span className="label">Etiqueta</span>
            <div className="flex flex-wrap gap-1.5">
              {o?.tipo === "decision" && ["Sí", "No"].map((x) => <button key={x} type="button" className={btn(c.etiqueta === x)} onClick={() => { setEt(x); onCambiar({ etiqueta: x }); }}>{x}</button>)}
              <input className="input min-h-[44px] min-w-[140px] flex-1" value={et} placeholder="Texto en la flecha" maxLength={80}
                onChange={(e) => setEt(e.target.value)} onBlur={() => et !== (c.etiqueta || "") && onCambiar({ etiqueta: et.trim() })}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
            </div>
          </div>
          <div>
            <span className="label">Tipo de línea</span>
            <div className="grid grid-cols-3 gap-1.5">
              {TIPOS.map(([k, n, m]) => (
                <button key={k} type="button" className={`${btn((c.tipo || "normal") === k)} flex flex-col items-center justify-center py-1 leading-tight`} onClick={() => onCambiar({ tipo: k })}>
                  <span className="font-mono text-[12px] tracking-tighter">{m}</span><span className="text-[11.5px]">{n}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="label mb-0 mr-1">Forma</span>
            <button type="button" className={btn((c.forma || "ortogonal") === "ortogonal")} onClick={() => onCambiar({ forma: "ortogonal" })}>Ortogonal ⌐</button>
            <button type="button" className={btn(c.forma === "recta")} onClick={() => onCambiar({ forma: "recta" })}>Recta ╱</button>
            <button type="button" className="btn btn-danger ml-auto min-h-[44px]" onClick={onBorrar}><Trash2 size={14} /> Borrar flecha</button>
          </div>
        </div>
      ) : <p className="text-[13px] text-slate-600">{c.etiqueta || "Sin etiqueta"}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- tablero
function Tablero({ id }: { id: string }) {
  const { can } = useAuth();
  const qc = useQueryClient();
  const rf = useReactFlow();
  const [params, setParams] = useSearchParams();
  const q = useQuery({ queryKey: ["flujo", id], queryFn: () => get(`/flujos/${id}/`), refetchInterval: 6000 });
  // editor de la empresa y, si el departamento tiene editores asignados, uno de ellos
  const editable = can("editor") && (q.data as any)?.puede_editar !== false;
  const recorre = editable || (can("calidad") && !can("editor"));  // Calidad documenta en piso en cualquier departamento
  // placeholderData: mientras se recalculan las métricas se queda la versión anterior (si no, el panel derecho parpadea)
  const met = useQuery({ queryKey: ["metricas", id, (q.data as any)?.updated_at], queryFn: () => get(`/flujos/${id}/metricas/`), enabled: !!q.data, placeholderData: (x) => x });
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<any>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  // Vista inicial: todo el flujo si cabe legible; si no, el arranque (izquierda arriba) a un zoom que se lee.
  // Al abrir: si alguna figura quedó fuera de su carril o celda (flujos viejos), se acomoda sola, sin reordenar
  const encarrilado = useRef<string | null>(null);
  useEffect(() => {
    if (!q.data || !editable || encarrilado.current === id) return;
    encarrilado.current = id || null;
    post(`/flujos/${id}/encarrilar/`).then((r: any) => { if (r?.movidos) qc.invalidateQueries({ queryKey: ["flujo", id] }); }).catch(() => {});
  }, [q.data, editable, id]);  // eslint-disable-line react-hooks/exhaustive-deps
  const vistaHecha = useRef(false);
  useEffect(() => {
    if (vistaHecha.current || nodes.length === 0) return;
    vistaHecha.current = true;
    setTimeout(() => {
      rf.fitView({ padding: 0.12, maxZoom: 1 });  // con pocas piezas no acercar de más
      { // que siempre se vea el borde izquierdo (nombres de los carriles)
        const vp = rf.getViewport();
        const xMin = Math.min(...rf.getNodes().map((n) => n.position.x));
        if (xMin * vp.zoom + vp.x < 0) rf.setViewport({ ...vp, x: -xMin * vp.zoom + 8 });
      }
      const zLegible = window.innerWidth < 640 ? 0.45 : 0.85; // en celular se ve más flujo con letra aún legible
      if (rf.getZoom() < zLegible - 0.1) {
        const ns = rf.getNodes();
        const x0 = Math.min(...ns.map((n) => n.position.x));
        const y0 = Math.min(...ns.map((n) => n.position.y));
        rf.setViewport({ x: -x0 * zLegible + 16, y: -y0 * zLegible + 16, zoom: zLegible }, { duration: 300 });
      }
    }, 80);
  }, [nodes.length]);
  const [selId, setSelId] = useState<string | null>(params.get("paso"));
  // En celular el panel de edición se puede bajar (solo título y acciones) para ver el flujo alrededor del paso
  const [panelBajo, setPanelBajo] = useState(false);
  // Modo «conectar»: se eligió el origen; el siguiente toque/clic en otra figura crea la flecha
  const [conectando, setConectando] = useState<string | null>(null);
  const ancho = useAncho(1024);
  // En celular y tablet se abre primero la hoja de proceso (documento); el lienzo es el modo de edición.
  const vista = params.get("vista") || (ancho ? "lienzo" : "hoja");
  const cambiarVista = (v: string, paso?: string) => setParams((p) => { const n = new URLSearchParams(p); n.set("vista", v); if (paso) n.set("paso", paso); return n; }, { replace: true });
  const tactil = useMemo(esTactil, []);
  // En celular y tablet el análisis empieza cerrado para no tapar el lienzo
  const [verAnalisis, setVerAnalisis] = useState(() => window.matchMedia("(min-width: 1024px)").matches);
  const masRef = useRef<(tipo: string) => void>();
  // Flujo oficial: versión vigente, revisión pendiente y cambios del borrador (diagrama) sin publicar
  const oficial = useQuery({ queryKey: ["cambios", id, (q.data as any)?.updated_at], queryFn: () => get(`/flujos/${id}/cambios/`), enabled: !!q.data, placeholderData: (x) => x });
  const [publicar, setPublicar] = useState(false);
  const [flechaSel, setFlechaSel] = useState<string | null>(null);
  const ultimoToque = useRef<{ id: string | null; t: number }>({ id: null, t: 0 });
  const enfoqueT = useRef<any>(null);
  // Vista de calidad: conteo de problemas y mejoras por paso, con filtros; tocar un paso abre su bandeja
  const nav = useNavigate();
  const [calidad, setCalidad] = useState(params.get("calidad") === "1");
  const [fCal, setFCal] = useState({ estado: "abiertos", tipo: "", nivel: "", dias: "" });
  const calQ = useQuery({
    queryKey: ["calidad-flujo", id, fCal, (q.data as any)?.updated_at], enabled: calidad, placeholderData: (x) => x,
    queryFn: () => get(`/calidad/flujo/${id}/?${new URLSearchParams(Object.entries(fCal).filter(([, v]) => v))}`),
  });
  const [ayuda, setAyuda] = useState(false);
  const [err, setErr] = useState<any>(null);
  const arrastrando = useRef(false);
  const historia = useRef<{ atras: { hacer: () => Promise<any>; deshacer: () => Promise<any> }[]; adelante: { hacer: () => Promise<any>; deshacer: () => Promise<any> }[] }>({ atras: [], adelante: [] });
  const [, setTick] = useState(0);

  const flujo = q.data;
  const piezas: Pieza[] = flujo?.nodos || [];
  const carriles: Carril[] = flujo?.carriles || [];
  const piezasRef = useRef<Pieza[]>([]); piezasRef.current = piezas;
  const carrilesRef = useRef<Carril[]>([]); carrilesRef.current = carriles;
  const sel = piezas.find((x) => x.id === selId) || null;
  const m = met.data;

  const recargar = () => qc.invalidateQueries({ queryKey: ["flujo", id] });
  const intenta = async (fn: () => Promise<any>) => { setErr(null); try { return await fn(); } catch (e) { setErr(e); } finally { recargar(); } };
  /** Ejecuta una acción y la guarda para deshacer (Cmd+Z) / rehacer (Cmd+Shift+Z). */
  const accion = (hacer: () => Promise<any>, deshacer: () => Promise<any>) => intenta(async () => {
    const r = await hacer();
    historia.current.atras.push({ hacer, deshacer });
    if (historia.current.atras.length > 150) historia.current.atras.shift();
    historia.current.adelante = [];
    setTick((t) => t + 1);
    return r;
  });
  const deshacer = () => { const a = historia.current.atras.pop(); if (!a) return; historia.current.adelante.push(a); setTick((t) => t + 1); intenta(a.deshacer); };
  const rehacer = () => { const a = historia.current.adelante.pop(); if (!a) return; historia.current.atras.push(a); setTick((t) => t + 1); intenta(a.hacer); };

  // Agregar o quitar una fila a un carril (departamento); los carriles de abajo se recorren. Se puede deshacer.
  const filasCarril = (c: Carril, cambio: number) =>
    accion(() => post(`/carriles/${c.id}/filas/`, { cambio }), () => post(`/carriles/${c.id}/filas/`, { cambio: -cambio }));
  const renombrarCarril = (c: Carril) => {
    const n = prompt("Nombre del carril (área o puesto):", c.nombre);
    if (n && n.trim() && n !== c.nombre) intenta(() => patch(`/carriles/${c.id}/`, { nombre: n.trim() }));
  };

  // ---- pintar desde el servidor (incluye cambios del equipo), salvo mientras se arrastra
  useEffect(() => {
    if (!flujo || arrastrando.current) return;
    const xs = piezas.map((p) => p.x);
    const minX = Math.min(0, ...xs) - 90, ancho = Math.max(1600, Math.max(0, ...xs) - minX + 500); // la columna del nombre (vertical) queda junto a la cuadrícula
    const problemasPor: Record<string, number> = {};
    piezas.forEach((p) => { if (p.tipo === "problema" && p.sobre) problemasPor[p.sobre] = (problemasPor[p.sobre] || 0) + 1; });
    const critica = new Set<string>(m?.ruta_critica || []);
    const numero = numerar(piezas, flujo.conexiones);
    const bandas: Node<any>[] = carriles.map((c, i) => ({
      id: `carril-${c.id}`, type: "carril", position: { x: minX, y: c.y }, draggable: false, selectable: false, focusable: false, zIndex: -1,
      style: { width: ancho, height: c.alto }, data: { c, ancho, minX, par: i % 2 === 0, editable, onRenombrar: renombrarCarril, onFilas: filasCarril, ultimo: i === carriles.length - 1, primero: i === 0, onNuevo: nuevoCarril, onMover: moverCarril },
    }));
    // Notas sobre un paso: el lienzo muestra solo la más reciente de cada lado (arriba problemas, abajo el resto) con «+N»,
    // para que nada se salga del carril; la ficha del paso (doble clic) las lista todas.
    const grupo = new Map<string, Pieza[]>();
    const vis = (p: Pieza) => KAIZEN || p.tipo !== "kaizen";
    // La IT de cada paso con pasos de trabajo aparece sola como nota de documento (no se guarda; doble clic la abre)
    const notasIT: Pieza[] = piezas.filter((p) => PASOS.has(p.tipo) && (p as any).subflujo).map((p) => ({
      ...p, id: `it-${p.id}`, tipo: "documento", texto: `${String((p as any).subflujo_codigo || "").replace(/^PRO-/, "IT-")} · Instrucción de trabajo`,
      sobre: p.id, x: p.x + ((p as any).it_dx ?? 8), y: p.y + medida(p.tipo).h + 6 + ((p as any).it_dy ?? 0), fotos: [], subflujo: (p as any).subflujo, created_at: "9999", virtual: true,
    } as any));
    for (const p of notasIT) grupo.set(`${p.sobre}|b`, [p]);
    for (const p of piezas) if (p.sobre && NOTAS.has(p.tipo) && vis(p)) {
      const k = `${p.sobre}|${p.tipo === "problema" ? "a" : "b"}`;
      grupo.set(k, [...(grupo.get(k) || []), p]);
    }
    const ocultas = new Set<string>(), extra = new Map<string, number>();
    for (const g of grupo.values()) {
      const orden = [...g].sort((a: any, b: any) => (b.virtual ? 1 : 0) - (a.virtual ? 1 : 0) || (a.estado === "resuelto" ? 1 : 0) - (b.estado === "resuelto" ? 1 : 0) || String(b.created_at).localeCompare(String(a.created_at)));
      orden.slice(1).forEach((x) => ocultas.add(x.id));
      if (orden.length > 1) extra.set(orden[0].id, orden.length - 1);
    }
    setNodes((prev) => {
      const selIds = new Set(prev.filter((n) => n.selected).map((n) => n.id));
      return [...bandas, ...[...piezas, ...notasIT].filter((p) => !ocultas.has(p.id) && vis(p)).map((p) => ({
        id: p.id, type: "pieza", position: { x: p.x, y: p.y }, selected: selIds.has(p.id) || p.id === selId, draggable: editable,
        data: { p, unidad: flujo.unidad_tiempo, problemas: problemasPor[p.id] || 0, critico: critica.has(p.id), cuello: m?.cuello_botella?.id === p.id, numero: numero.get(p.id), conectando: conectando === p.id,
          cal: calidad && PASOS.has(p.tipo) ? ((calQ.data as any)?.[p.id] || null) : undefined, mas: editable ? masRef : undefined, extra: extra.get(p.id) || 0 },
      }))];
    });
    const enRuta = (c: Con) => critica.has(c.origen) && critica.has(c.destino);
    setEdges([
      ...flujo.conexiones.map((c: Con) => ({
        id: c.id, source: c.origen, target: c.destino, label: c.etiqueta || undefined, type: c.forma === "recta" ? "straight" : "smoothstep",
        selected: c.id === flechaSel, interactionWidth: 24,
        markerEnd: { type: MarkerType.ArrowClosed, color: enRuta(c) ? "#c8a84e" : "#1a365d" },
        style: { stroke: c.id === flechaSel ? "#b08f36" : enRuta(c) ? "#c8a84e" : "#1a365d", strokeWidth: c.id === flechaSel ? 3.2 : enRuta(c) ? 2.6 : 1.6, strokeDasharray: LINEA[c.tipo || "normal"] },
        labelStyle: { fontWeight: 800, fontSize: 13, fill: "#1a365d" }, labelBgStyle: { fill: "#fff", stroke: "#1a365d", strokeWidth: 1 }, labelBgPadding: [6, 3] as [number, number], labelBgBorderRadius: 3,
      })),
      ...[...piezas, ...notasIT].filter((p) => p.sobre && NOTAS.has(p.tipo) && !ocultas.has(p.id) && vis(p)).map((p) => ({
        id: `sobre-${p.id}`, source: p.id, target: p.sobre!, targetHandle: p.tipo === "problema" ? "arriba" : "abajo",
        selectable: false, deletable: false, focusable: false, type: "straight",
        style: { stroke: p.tipo === "problema" ? "#dc2626" : "#0284c7", strokeDasharray: "4 4", strokeWidth: 1.2 },
      })),
    ]);
  }, [flujo, m, conectando, calidad, calQ.data, flechaSel]);

  // ---- utilidades de posición
  const carrilEn = (y: number) => carrilesRef.current.find((c) => y >= c.y && y < c.y + c.alto) || null;
  const centro = () => rf.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

  // ---- crear piezas
  const recienCreada = useRef<string | null>(null); // al crear una pieza, el cursor queda listo para escribir su nombre
  const crearPieza = (datos: Partial<Pieza>, conectarDesde?: string | null) => {
    let creada: string | null = null;
    return accion(
      async () => {
        const n = await post("/nodos/", { flujo: Number(id), ...datos });
        creada = n.id;
        if (conectarDesde) await post("/conexiones/", { flujo: Number(id), origen: conectarDesde, destino: n.id });
        recienCreada.current = n.id;
        setSelId(n.id);
        // si la pieza nueva cae fuera de lo que se ve, la vista se mueve hacia ella (sin cambiar el zoom)
        const caja = document.querySelector(".react-flow")?.getBoundingClientRect();
        const pt = rf.flowToScreenPosition({ x: n.x, y: n.y });
        const chica = window.innerWidth < 1024; // en celular/tablet el panel tapa la mitad de abajo: la pieza va arriba
        if (caja && (chica || pt.x < caja.left + 20 || pt.x + 240 > caja.right - 20 || pt.y < caja.top + 20 || pt.y + 80 > caja.bottom - 20)) {
          const z = rf.getZoom();
          setTimeout(() => rf.setCenter(n.x + 110, n.y + 30 + (chica ? (caja.height * 0.22) / z : 0), { zoom: z, duration: 300 }), 50);
        }
        return n;
      },
      async () => { if (creada) await del(`/nodos/${creada}/`); setSelId(null); });
  };

  const agregar = (tipo: string, texto: string, abajo = false) => {
    const paso = sel && PASOS.has(sel.tipo) ? sel : null;
    if (NOTAS.has(tipo)) {
      const c = centro();
      // notas del mismo paso se apilan: problemas arriba; documentos, kaizen y notas abajo
      const mismas = paso ? piezas.filter((x) => x.sobre === paso.id && (x.tipo === "problema") === (tipo === "problema")).length : 0;
      const pos = paso ? { x: paso.x + 8, y: tipo === "problema" ? paso.y - 62 - 60 * mismas : paso.y + medida(paso.tipo).h + 6 + 60 * mismas } : { x: c.x - 96, y: c.y - 28 };
      return crearPieza({ tipo, texto, ...pos, sobre: paso?.id || null, severidad: tipo === "problema" ? 3 : null } as any);
    }
    const pasos = piezas.filter((x) => PASOS.has(x.tipo));
    const base = paso || pasos.reduce<Pieza | null>((mx, x) => (!mx || x.x > mx.x ? x : mx), null);
    const c = centro();
    const tam = medida(tipo);
    let pos;
    if (base) {
      const mb = medida(base.tipo);
      let cx = base.x + mb.w / 2 + (abajo ? 0 : COL), cy = base.y + mb.h / 2 + (abajo ? FILA : 0); // una columna a la derecha (o una fila abajo)
      pos = ajustarACelda(tipo, cx - tam.w / 2, cy - tam.h / 2, carriles);
      // si la celda ya tiene un paso (p. ej. el Fin), se recorre hasta la siguiente libre
      const ocupada = (q: { x: number; y: number }) => pasos.some((x) => Math.abs(x.x + medida(x.tipo).w / 2 - (q.x + tam.w / 2)) < COL / 2 && Math.abs(x.y + medida(x.tipo).h / 2 - (q.y + tam.h / 2)) < FILA / 2);
      for (let k = 0; k < 30 && ocupada(pos); k++) {
        if (abajo) cy += FILA; else cx += COL;
        pos = ajustarACelda(tipo, cx - tam.w / 2, cy - tam.h / 2, carriles);
      }
    } else pos = ajustarACelda(tipo, c.x - tam.w / 2, c.y - tam.h / 2, carriles);
    const carril = carrilEn(pos.y + 30)?.id ?? base?.carril ?? null;
    // sin selección, el paso nuevo se conecta desde el último (el de más a la derecha)
    return crearPieza({ tipo, texto, ...pos, carril } as any, abajo ? null : paso?.id || (tipo !== "inicio" ? base?.id : null) || null);
  };
  masRef.current = (tipo: string) => { const p = PALETA.find((x) => x.tipo === tipo); agregar(tipo, p?.texto || "Nuevo paso"); };

  const moverCarril = (c: Carril, d: number) => accion(() => post(`/carriles/${c.id}/mover/`, { direccion: d }), () => post(`/carriles/${c.id}/mover/`, { direccion: -d }));
  const nuevoCarril = () => {
    const n = prompt("Nombre del nuevo carril (área o puesto responsable):");
    if (n && n.trim()) intenta(() => post("/carriles/", { flujo: Number(id), nombre: n.trim() }));
  };
  const acomodar = () => {
    const antes = piezasRef.current.map((p) => ({ id: p.id, x: p.x, y: p.y }));
    accion(() => post(`/flujos/${id}/acomodar/`), async () => { for (const p of antes) await patch(`/nodos/${p.id}/`, { x: p.x, y: p.y }); })
      .then(() => setTimeout(() => rf.fitView({ padding: 0.12, duration: 400, maxZoom: 1 }), 400));
  };

  // ---- conexiones
  const conectar = (origen: string, destino: string) => {
    let nueva: string | null = null;
    accion(async () => { nueva = (await post("/conexiones/", { flujo: Number(id), origen, destino })).id; },
      async () => { if (nueva) await del(`/conexiones/${nueva}/`); });
  };
  const onConnect = useCallback((c: Connection) => { if (c.source && c.target) conectar(c.source, c.target); }, [id]);
  const onConnectEnd = useCallback((ev: MouseEvent | TouchEvent, estado: any) => {
    if (estado?.isValid || !estado?.fromNode) return;
    const pt = "changedTouches" in ev ? ev.changedTouches[0] : ev;
    const el = document.elementFromPoint(pt.clientX, pt.clientY)?.closest(".react-flow__node") as HTMLElement | null;
    const destino = el?.dataset.id;
    const d = piezasRef.current.find((x) => x.id === destino);
    if (destino && destino !== estado.fromNode.id && d && PASOS.has(d.tipo)) conectar(estado.fromNode.id, destino);
  }, [id]);

  // ---- mover (y cambiar de área si cae en otra banda)
  const onNodeDragStart = () => { arrastrando.current = true; };
  const onNodeDragStop = (_: any, _n: Node, movidos: Node[]) => {
    arrastrando.current = false;
    const todas = piezasRef.current;
    const carrilDe = (p: Pieza | undefined) => (p ? carriles.find((c) => c.id === p.carril) || carrilEn(p.y + 30) : undefined);
    // una nota (documento, IT o finding) se queda donde se suelta, pero dentro del carril de su paso
    const enCarril = (y: number, c?: Carril | null) => (c ? Math.min(Math.max(y, c.y + 4), c.y + c.alto - 60) : y);
    const cambios: { id: string; antes: any; nuevo: any }[] = [];
    const movidosIds = new Set(movidos.map((m) => m.id));
    for (const mv of movidos.filter((m) => m.type === "pieza")) {
      if (mv.id.startsWith("it-")) {  // nota automática de la IT: se guarda su posición relativa al paso
        const paso = todas.find((x) => x.id === mv.id.slice(3));
        if (!paso) continue;
        const y = enCarril(mv.position.y, carrilDe(paso));
        cambios.push({ id: paso.id, antes: { it_dx: (paso as any).it_dx ?? null, it_dy: (paso as any).it_dy ?? null },
          nuevo: { it_dx: Math.round(mv.position.x - paso.x), it_dy: Math.round(y - (paso.y + medida(paso.tipo).h + 6)) } });
        continue;
      }
      const p = todas.find((x) => x.id === mv.id);
      if (!p) continue;
      if (PASOS.has(p.tipo)) {
        // Los pasos caen en el centro de la celda más cercana de su carril; uno sin carril toma el carril donde cae
        const nuevo: any = ajustarACelda(p.tipo, mv.position.x, mv.position.y, carriles, p.carril);
        if (p.carril == null) { const c = carrilEn(nuevo.y + 30); if (c) nuevo.carril = c.id; }
        cambios.push({ id: p.id, antes: { x: p.x, y: p.y, carril: p.carril }, nuevo });
        // sus notas se mueven con él (las que no se arrastraron a la vez)
        const dx = nuevo.x - p.x, dy = nuevo.y - p.y;
        if (dx || dy) for (const n of todas) if (n.sobre === p.id && !PASOS.has(n.tipo) && !movidosIds.has(n.id))
          cambios.push({ id: n.id, antes: { x: n.x, y: n.y }, nuevo: { x: Math.round(n.x + dx), y: Math.round(n.y + dy) } });
      } else {
        const paso = p.sobre ? todas.find((x) => x.id === p.sobre) : undefined;
        const c = paso ? carrilDe(paso) : carrilEn(mv.position.y + 30);
        cambios.push({ id: p.id, antes: { x: p.x, y: p.y }, nuevo: { x: Math.round(mv.position.x), y: Math.round(enCarril(mv.position.y, c)) } });
      }
    }
    if (!cambios.length) return;
    accion(() => Promise.all(cambios.map((c) => patch(`/nodos/${c.id}/`, c.nuevo))),
      () => Promise.all(cambios.map((c) => patch(`/nodos/${c.id}/`, c.antes))));
  };

  // ---- borrar (deshacer las vuelve a crear con sus flechas)
  const borrar = (ids: string[]) => {
    const copia = piezasRef.current.filter((p) => ids.includes(p.id));
    const flechas: Con[] = (flujo?.conexiones || []).filter((c: Con) => ids.includes(c.origen) || ids.includes(c.destino));
    accion(async () => { for (const i of ids) await del(`/nodos/${i}/`); setSelId(null); }, async () => {
      const mapa: Record<string, string> = {};
      for (const p of copia) {
        const { id: viejo, flujo: _f, ...resto } = p as any;
        mapa[viejo] = (await post("/nodos/", { ...resto, flujo: Number(id), sobre: resto.sobre && mapa[resto.sobre] ? mapa[resto.sobre] : resto.sobre })).id;
      }
      for (const c of flechas) await post("/conexiones/", { flujo: Number(id), origen: mapa[c.origen] || c.origen, destino: mapa[c.destino] || c.destino, etiqueta: c.etiqueta }).catch(() => null);
    });
  };
  const onNodesDelete = (ns: Node[]) => borrar(ns.filter((n) => n.type === "pieza").map((n) => n.id));
  const onEdgesDelete = (es: Edge[]) => es.filter((e) => !e.id.startsWith("sobre-")).forEach((e) => {
    const c = (flujo?.conexiones || []).find((x: Con) => x.id === e.id);
    if (!c) return;
    let actual = c.id;
    accion(() => del(`/conexiones/${actual}/`), async () => { actual = (await post("/conexiones/", { flujo: Number(id), origen: c.origen, destino: c.destino, etiqueta: c.etiqueta })).id; });
  });
  /** Tocar el fondo o Esc: nada queda seleccionado (si eliges varias a propósito, se mueven juntas hasta que sueltes la selección). */
  /** Nota de documento: la IT (virtual) abre su instrucción; si tiene PDF lo abre; si el detalle es un enlace, lo abre. */
  const abrirDocumento = (d: any) => {
    if (d.virtual) return nav(`/flujo/${d.subflujo}/it`);
    if (d.archivo_url) return window.open(d.archivo_url, "_blank", "noopener");
    const url = String(d.detalle || "").trim().match(/https?:\/\/\S+/)?.[0];
    if (url) return window.open(url, "_blank", "noopener");
    setSelId(d.id);
  };
  const deseleccionar = () => {
    setSelId(null); setConectando(null); setFlechaSel(null);
    setNodes((ns) => (ns.some((n) => n.selected) ? ns.map((n) => (n.selected ? { ...n, selected: false } : n)) : ns));
    setEdges((es) => (es.some((e) => e.selected) ? es.map((e) => (e.selected ? { ...e, selected: false } : e)) : es));
  };
  const cambiarFlecha = (cid: string, cambios: Partial<Con>) => {
    const c = flujo?.conexiones.find((x: Con) => x.id === cid);
    if (!c) return;
    const antes: any = Object.fromEntries(Object.keys(cambios).map((k) => [k, (c as any)[k]]));
    accion(() => patch(`/conexiones/${cid}/`, cambios), () => patch(`/conexiones/${cid}/`, antes));
  };
  const onEdgeDoubleClick = (_: any, e: Edge) => {
    if (!editable || e.id.startsWith("sobre-")) return;
    const antes = String(e.label || "");
    const et = prompt("Etiqueta de la flecha (p. ej. Sí / No):", antes);
    if (et !== null) accion(() => patch(`/conexiones/${e.id}/`, { etiqueta: et }), () => patch(`/conexiones/${e.id}/`, { etiqueta: antes }));
  };
  const guardar = (cambios: Partial<Pieza>) => {
    if (!sel) return;
    const antes: any = Object.fromEntries(Object.keys(cambios).map((k) => [k, (sel as any)[k]]));
    const pid = sel.id;
    accion(() => patch(`/nodos/${pid}/`, cambios), () => patch(`/nodos/${pid}/`, antes));
  };

  // ---- teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true]")) return;
      const k = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && k === "z") { e.preventDefault(); if (editable) (e.shiftKey ? rehacer() : deshacer()); return; }
      if (e.key === "?") { e.preventDefault(); setAyuda((a) => !a); return; }
      if (e.key === "Escape") { setAyuda(false); deseleccionar(); return; }
      if (!editable || e.metaKey || e.ctrlKey || e.altKey) return;
      // Tab y Enter crean pasos solo con el foco en el lienzo: en un botón o enlace siguen navegando con el teclado
      if ((e.key === "Tab" || e.key === "Enter") && !(t === document.body || t.closest(".react-flow"))) return;
      if (t.closest("button, a, [role=button]") && !t.closest(".react-flow__node") && (e.key === "Tab" || e.key === "Enter")) return;
      if (e.key === "Tab") { e.preventDefault(); agregar("paso", "Nuevo paso"); }
      else if (e.key === "Enter" && sel) { e.preventDefault(); agregar("paso", "Nuevo paso", true); }
      else if (k === "f" && !e.shiftKey && sel) { e.preventDefault(); agregar("problema", "¿Qué falla aquí?"); }
      else if (k === "a" && e.shiftKey) { e.preventDefault(); acomodar(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- enfocar un paso: centrado en la parte que NO tapa el panel inferior, con zoom legible y sus vecinos alrededor
  const enfocar = (pid: string, bajo: boolean | null, espera = 120) => setTimeout(() => {
    const n = piezasRef.current.find((x) => x.id === pid);
    const caja = document.querySelector(".react-flow")?.getBoundingClientRect();
    if (!n || !caja) return;
    const chica = window.innerWidth < 1024;
    const z = chica ? 0.8 : 1;
    // bajo = null: sin panel (al cerrarlo); se deja libre arriba el selector Hoja/Lienzo
    const tapado = !chica ? 0 : bajo === null ? -70 : Math.max(0, caja.bottom - (window.innerHeight - (bajo ? 150 : window.innerHeight * 0.55)));
    const dy = tapado / 2 / z; // subir el centro la mitad de lo que tapa el panel
    const { w, h } = medida(n.tipo);
    rf.setCenter(n.x + w / 2, n.y + h / 2 + dy, { zoom: z, duration: 350 });
  }, espera);
  // paso pedido por la URL (desde Problemas o desde la hoja de proceso)
  useEffect(() => {
    const p = params.get("paso");
    if (!p || !flujo) return;
    const chica = window.innerWidth < 1024;
    if (chica) setPanelBajo(true);
    vistaHecha.current = true; // que la vista inicial no mueva el lienzo a otro lado
    enfocar(p, chica, 400);
  }, [!!flujo]);

  if (q.isLoading) return <Loading />;
  if (q.isError) return <div className="p-6"><ErrorText error={q.error} /><Link className="link" to="/">Volver</Link></div>;
  const pasos = piezas.filter((p) => PASOS.has(p.tipo));
  const numeros = numerar(piezas, flujo?.conexiones || []);
  const h = historia.current;

  return (
    <div className="flex h-[calc(100dvh-3rem)] flex-col lg:h-screen">
      {(flujo.ruta || []).length > 0 && (
        <nav aria-label="Nivel" className="flex flex-wrap items-center gap-1 border-b border-navy/20 bg-navy-50 px-3 py-1 text-[12.5px]">
          <Link to="/" className="text-slate-600 hover:underline">Flujos</Link>
          {flujo.ruta.map((x: any) => (
            <span key={x.id} className="flex items-center gap-1"><span className="text-slate-400">›</span>
              <Link to={`/flujo/${x.id}?vista=lienzo&paso=${x.paso_id}`} className="font-semibold text-navy hover:underline">{x.nombre}</Link>
              <span className="text-slate-400">›</span><span className="text-slate-700">{x.paso}</span></span>
          ))}
          <span className="ml-auto rounded bg-navy px-1.5 font-mono text-[11px] font-bold text-white">SUBPROCESO · {flujo.codigo_efectivo}</span>
        </nav>
      )}
      <div className="flex items-center gap-1.5 border-b border-slate-200 bg-white px-2 py-1.5 sm:gap-2 sm:px-3 sm:py-2 lg:flex-wrap">
        <Link to={(flujo.ruta || []).length ? `/flujo/${flujo.ruta[flujo.ruta.length - 1].id}?vista=lienzo&paso=${flujo.ruta[flujo.ruta.length - 1].paso_id}` : "/"} className="btn btn-sm"
          title={(flujo.ruta || []).length ? "Subir al proceso de arriba" : "Volver a mis flujos"}><ArrowLeft size={14} /></Link>
        <input className="brand min-w-0 flex-1 border-0 bg-transparent text-[16px] font-bold text-navy outline-none sm:text-[17px]" disabled={!editable}
          defaultValue={flujo.nombre} key={flujo.nombre} aria-label="Nombre del flujo"
          onBlur={(e) => e.target.value.trim() && e.target.value !== flujo.nombre && intenta(() => patch(`/flujos/${id}/`, { nombre: e.target.value.trim() }))} />
        {editable && (
          <>
            <button className="btn btn-sm" disabled={!h.atras.length} onClick={deshacer} title="Deshacer (⌘Z)" aria-label="Deshacer"><Undo2 size={14} /></button>
            <button className="btn btn-sm" disabled={!h.adelante.length} onClick={rehacer} title="Rehacer (⌘⇧Z)" aria-label="Rehacer"><Redo2 size={14} /></button>
            <button className="btn btn-sm hidden lg:inline-flex" onClick={nuevoCarril} title="Agregar un carril (área o puesto responsable)" aria-label="Agregar carril"><Rows3 size={14} /> Carril</button>
            <button className="btn btn-sm hidden lg:inline-flex" onClick={acomodar} title="Acomodar automáticamente (Shift+A)" aria-label="Acomodar"><LayoutGrid size={14} /> Acomodar</button>
          </>
        )}
        {oficial.data && <EstadoOficial o={oficial.data} editable={editable} onPublicar={() => setPublicar(true)} documento={`/flujo/${id}/documento`} />}
        <Link className="btn btn-sm" to={`/flujo/${id}/tabla`} title="Vista tabla: escribir y editar el flujo fila por fila, con las salidas de cada decisión" aria-label="Tabla"><Table2 size={14} /><span className="hidden sm:inline"> Tabla</span></Link>
        <Link className="btn btn-sm hidden lg:inline-flex" to={`/flujo/${id}/hoja`} title="Hoja de proceso (símbolos ASME, VA/NNVA/NVA)" aria-label="Hoja de proceso"><ListOrdered size={14} /> Hoja de proceso</Link>
        <Link className="btn btn-sm hidden lg:inline-flex" to={`/flujo/${id}/documento`} title="Procedimiento listo para imprimir o guardar en PDF" aria-label="Documento"><FileText size={14} /> Procedimiento</Link>
        <Presencia flujoId={id} modo={editable ? "editando" : "viendo"} />
        <Exportar flujoId={id} codigo={flujo.codigo_efectivo} nombre={flujo.nombre} puedePublicar={can("owner") && editable && !(flujo.ruta || []).length} />
        {recorre && <Link className="btn btn-sm btn-primary" to={`/flujo/${id}/recorrido`} title="Armar el flujo recorriendo el piso: paso, símbolo, tiempo, valor y fotos" aria-label="Recorrido"><Footprints size={14} /><span className="hidden sm:inline"> Recorrido</span></Link>}
        {FASE2 && <button className={`btn btn-sm ${calidad ? "border-red-700 bg-red-50 text-red-800" : ""}`} onClick={() => setCalidad((v) => !v)}
          title="Vista de calidad: problemas y mejoras por paso" aria-label="Calidad" aria-pressed={calidad}><ShieldAlert size={14} /><span className="hidden sm:inline"> Calidad</span></button>}
        <button className={`btn btn-sm hidden lg:inline-flex ${verAnalisis ? "border-navy text-navy" : ""}`} onClick={() => setVerAnalisis((v) => !v)} title="Métricas del flujo" aria-label="Análisis"><BarChart3 size={14} /> Análisis</button>
        {!tactil && <button className="btn btn-sm" onClick={() => setAyuda(true)} title="Atajos de teclado (?)" aria-label="Ayuda"><HelpCircle size={14} /></button>}
      </div>
      {editable && (
        <div className="hidden flex-wrap items-center gap-1 border-b border-slate-200 bg-slate-50 px-3 py-1.5 lg:flex">
          {PALETA_PRINCIPAL.map((p) => (
            <button key={p.tipo} className={`btn btn-sm shrink-0 ${NOTAS.has(p.tipo) ? "bg-white" : ""}`}
              title={sel && PASOS.has(sel.tipo) ? (PASOS.has(p.tipo) ? `Agregar después de «${sel.texto}» (conectado)` : `Pegar sobre «${sel.texto}»`) : `Agregar ${p.nombre.toLowerCase()}`}
              onClick={() => agregar(p.tipo, p.texto)}>
              <p.icono size={13} className={p.tipo === "problema" ? "text-red-600" : p.tipo === "documento" ? "text-sky-600" : ""} /> {p.nombre}
              {p.tecla && !tactil && <kbd className="ml-1 rounded border border-slate-300 px-1 text-[10px] text-slate-400">{p.tecla}</kbd>}
            </button>
          ))}
          <select className="input w-auto py-1 text-[12.5px]" value="" aria-label="Más figuras"
            onChange={(e) => { const p = PALETA_MAS.find((x) => x.tipo === e.target.value); if (p) agregar(p.tipo, p.texto); }}>
            <option value="">Más…</option>{PALETA_MAS.map((p) => <option key={p.tipo} value={p.tipo}>{p.nombre}</option>)}
          </select>
          {!tactil && <span className="ml-2 hidden text-[11.5px] text-slate-400 xl:inline">Selecciona un paso: <b>Tab</b> = siguiente, <b>F</b> = problema, <b>?</b> = ayuda.</span>}
        </div>
      )}
      {err && <div className="px-4 pt-2"><ErrorText error={err} /></div>}

      {calidad && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-red-200 bg-red-50/60 px-3 py-1.5 text-[12.5px]">
          <b className="mr-1 text-red-800">Calidad</b>
          {([["abiertos", "Abiertos"], ["", "Todos"]] as const).map(([v, t]) => (
            <button key={t} type="button" onClick={() => setFCal({ ...fCal, estado: v })} className={`min-h-[32px] rounded-full border px-2.5 font-semibold ${fCal.estado === v ? "border-navy bg-navy text-white" : "border-slate-300 bg-white"}`}>{t}</button>
          ))}
          <select className="input w-auto py-1 text-[12.5px]" value={fCal.tipo} onChange={(e) => setFCal({ ...fCal, tipo: e.target.value })} aria-label="Tipo"><option value="">Problemas y mejoras</option><option value="problema">Problemas</option><option value="mejora">Mejoras</option></select>
          <select className="input w-auto py-1 text-[12.5px]" value={fCal.nivel} onChange={(e) => setFCal({ ...fCal, nivel: e.target.value })} aria-label="Gravedad"><option value="">Toda gravedad</option><option value="alta">▲▲▲ Crítica</option><option value="media">▲▲ Media</option><option value="baja">▲ Baja</option></select>
          <select className="input w-auto py-1 text-[12.5px]" value={fCal.dias} onChange={(e) => setFCal({ ...fCal, dias: e.target.value })} aria-label="Periodo"><option value="">Cualquier fecha</option><option value="7">7 días</option><option value="30">30 días</option></select>
          <span className="text-slate-600">Toca un paso para ver sus reportes.</span>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <div className="relative flex-1">
          {!ancho && !(sel && vista !== "hoja") && (
            <div className="absolute inset-x-0 top-0 z-30 flex justify-center p-2">
              <div className="flex rounded-full border border-slate-300 bg-white p-0.5 text-[12.5px] font-semibold shadow">
                <button className={`rounded-full px-4 py-1.5 ${vista === "hoja" ? "bg-navy text-white" : "text-slate-600"}`} onClick={() => cambiarVista("hoja")}>Hoja de proceso</button>
                <button className={`rounded-full px-4 py-1.5 ${vista !== "hoja" ? "bg-navy text-white" : "text-slate-600"}`} onClick={() => cambiarVista("lienzo")}>Lienzo (editar)</button>
              </div>
            </div>
          )}
          {!ancho && vista === "hoja" && (
            <div className="absolute inset-0 z-20 overflow-y-auto bg-slate-50 px-3 pb-24 pt-14">
              <div className="mb-2 flex items-center justify-between gap-2 text-[11.5px] text-slate-500">
                <span className="font-mono">{codigoHP(flujo.codigo_efectivo)} · {flujo.revision_vigente ? rev2(flujo.revision_vigente.numero) : "Borrador"}</span>
                <Link to={`/flujo/${id}/hoja`} className="font-semibold text-navy underline">Documento completo</Link>
              </div>
              <HojaTarjetas flujo={flujo} metricas={m} onAbrir={(pid) => {
                cambiarVista("lienzo", pid); setSelId(pid); setPanelBajo(true); enfocar(pid, true);
              }} />
            </div>
          )}
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
            onConnect={editable ? onConnect : undefined} onConnectEnd={editable ? onConnectEnd : undefined} connectionRadius={30}
            onNodeDragStart={onNodeDragStart} onNodeDragStop={editable ? onNodeDragStop : undefined}
            onNodesDelete={editable ? onNodesDelete : undefined} onEdgesDelete={editable ? onEdgesDelete : undefined}
            onEdgeDoubleClick={onEdgeDoubleClick} onNodeClick={(_, n) => {
              if (n.type !== "pieza") { if (!conectando) deseleccionar(); return; }  // el fondo de un carril cuenta como «afuera»
              if (conectando) { if (n.id !== conectando) conectar(conectando, n.id); setConectando(null); return; }
              if (calidad && PASOS.has((n.data as any).p.tipo)) { nav(`/problemas?paso=${n.id}&flujo=${id}`); return; }
              // doble clic o doble toque (dedo, ratón o pluma) en un paso: su ficha con findings, Kaizen y evidencia
              const ahora = Date.now(), previo = ultimoToque.current;
              ultimoToque.current = { id: n.id, t: ahora };
              if (previo.id === n.id && ahora - previo.t < 450 && PASOS.has((n.data as any).p.tipo)) { clearTimeout(enfoqueT.current); nav(`/flujo/${id}/paso/${n.id}`); return; }
              if (previo.id === n.id && ahora - previo.t < 450 && (n.data as any).p.tipo === "documento") { abrirDocumento((n.data as any).p); return; }
              if ((n.data as any).p.virtual) return;  // la nota de la IT solo se abre (doble clic), no se edita
              setSelId(n.id);
              // en celular y tableta se centra el paso después de un momento, para no mover el lienzo entre los dos toques
              if (!ancho) { const nid = n.id; clearTimeout(enfoqueT.current); enfoqueT.current = setTimeout(() => { setPanelBajo(false); enfocar(nid, false, 60); }, 460); }
            }} onPaneClick={deseleccionar}
            onEdgeClick={(_, e) => { if (e.id.startsWith("sobre-")) return; setSelId(null); setFlechaSel(e.id); }}
            nodesDraggable={editable} nodesConnectable={editable} elementsSelectable deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
            snapToGrid snapGrid={[10, 10]} minZoom={0.1} maxZoom={2} onlyRenderVisibleElements
            multiSelectionKeyCode="Shift">
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.1} color="#cbd5e1" />
            <Controls showInteractive={false} />
            {ancho && <MiniMap pannable zoomable nodeColor={(n: any) => n.type === "carril" ? "#f1f5f9" : ({ problema: "#fca5a5", documento: "#7dd3fc", nota: "#fde68a" } as any)[n.data?.p?.tipo] || "#1a365d"} />}
          </ReactFlow>
          {conectando && (
            <div className="absolute inset-x-2 top-2 z-20 mx-auto flex max-w-md items-center gap-2 rounded-lg border border-gold bg-white px-3 py-2 text-[13px] shadow-lg">
              <Spline size={16} className="shrink-0 text-gold" />
              <span className="flex-1">Ahora toca la figura a la que va la flecha desde <b>{piezas.find((x) => x.id === conectando)?.texto}</b>.</span>
              <button className="btn btn-sm" onClick={() => setConectando(null)}>Cancelar</button>
            </div>
          )}
          {!piezas.length && editable && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="max-w-md rounded-lg bg-white/95 p-5 text-center text-[13px] text-slate-600 shadow">
                <div className="brand mb-1 text-[15px] font-bold text-navy">Empieza tu flujo</div>
                {tactil || !ancho ? <>Toca <b>Inicio</b> abajo y luego <b>Paso</b> para cada paso: se conectan solos. Las áreas se agregan en
                  <b> Agregar → Carril</b>. Para mover el lienzo arrastra con un dedo; para acercar, pellizca.</>
                  : <>Agrega un <b>Carril</b> por cada área, pulsa <b>Inicio</b> y luego <b>Tab</b> para cada paso: se conectan solos.
                  Selecciona un paso y pulsa <b>F</b> para anotar un problema.</>}
              </div>
            </div>
          )}
        </div>
        {publicar && oficial.data && <Publicar o={oficial.data} onCerrar={() => setPublicar(false)}
          onEnviar={(t) => intenta(async () => { await post(`/flujos/${id}/revisiones/`, { descripcion_cambio: t }); setPublicar(false); nav(`/flujo/${id}/documento`); })} />}
        {flechaSel && !sel && flujo.conexiones.some((c: Con) => c.id === flechaSel) && (
          <PanelFlecha c={flujo.conexiones.find((c: Con) => c.id === flechaSel)} piezas={piezas} editable={editable}
            onCambiar={(cambios) => cambiarFlecha(flechaSel, cambios)} onCerrar={() => setFlechaSel(null)}
            onBorrar={() => { const c = flujo.conexiones.find((x: Con) => x.id === flechaSel); setFlechaSel(null);
              accion(() => del(`/conexiones/${c.id}/`), () => post("/conexiones/", { flujo: Number(id), origen: c.origen, destino: c.destino, etiqueta: c.etiqueta, tipo: c.tipo, forma: c.forma })); }} />
        )}
        {sel ? (
          <PanelPieza key={sel.id} p={sel} nueva={recienCreada.current === sel.id}
            bajo={!ancho && panelBajo} onBajo={(v) => { setPanelBajo(v); enfocar(sel.id, v); }}
            contexto={[numeros.get(sel.id) ? String(numeros.get(sel.id)).padStart(2, "0") : null, carriles.find((c) => c.id === sel.carril)?.nombre].filter(Boolean).join(" · ")}
            onSiguiente={editable && PASOS.has(sel.tipo) ? () => agregar("paso", "Nuevo paso") : undefined}
            onConectar={editable && PASOS.has(sel.tipo) ? () => { setConectando(sel.id); setSelId(null); } : undefined}
            onProblema={editable && PASOS.has(sel.tipo) ? () => agregar("problema", "¿Qué falla aquí?") : undefined}
            onKaizen={editable && PASOS.has(sel.tipo) ? () => agregar("kaizen", "Idea de mejora") : undefined} anotaciones={piezas.filter((x) => x.sobre === sel.id)} esSub={!!flujo.padre}
            onDetallar={() => intenta(async () => { const r = await post(`/nodos/${sel.id}/subproceso/`); nav(`/flujo/${r.id}?vista=lienzo`); })} pasos={pasos} carriles={carriles} unidad={flujo.unidad_tiempo} editable={editable}
            onCerrar={() => { if (!ancho) enfocar(sel.id, null, 60); setSelId(null); }} onGuardar={guardar} onBorrar={() => borrar([sel.id])} />
        ) : verAnalisis && m ? (
          <PanelAnalisis m={m} onIr={(pid) => { setSelId(pid); const n = piezas.find((x) => x.id === pid); if (n) rf.setCenter(n.x + 100, n.y + 40, { zoom: 1.1, duration: 400 }); }} />
        ) : null}
      </div>
      {!ancho && vista !== "hoja" && !sel && !(verAnalisis && m) && (
        <BarraInferior editable={editable} hayPiezas={piezas.some((x) => PASOS.has(x.tipo))} pasoSel={!!(sel && PASOS.has((sel as any).tipo))}
          onPaso={() => (piezas.some((x) => PASOS.has(x.tipo)) ? agregar("paso", "Nuevo paso") : agregar("inicio", "Inicio"))}
          onTipo={(t, txt) => agregar(t, txt)} onAnalisis={() => setVerAnalisis(true)} onCarril={nuevoCarril} onAcomodar={acomodar}
          documento={`/flujo/${id}/documento`} />
      )}
      {ayuda && <Ayuda onCerrar={() => setAyuda(false)} />}
    </div>
  );
}

/** Barra de herramientas para celular y tablet: botones grandes abajo, al alcance del pulgar; el resto en menús. */
function BarraInferior({ editable, hayPiezas, onPaso, onTipo, onAnalisis, onCarril, onAcomodar, documento }: {
  editable: boolean; hayPiezas: boolean; pasoSel: boolean; onPaso: () => void; onTipo: (t: string, texto: string) => void;
  onAnalisis: () => void; onCarril: () => void; onAcomodar: () => void; documento: string;
}) {
  const [menu, setMenu] = useState<"agregar" | "mas" | null>(null);
  const B = ({ icono: I, txt, onClick, activo }: { icono: any; txt: string; onClick: () => void; activo?: boolean }) => (
    <button onClick={onClick} className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-semibold ${activo ? "text-navy" : "text-slate-600"} active:bg-slate-100`}>
      <I size={20} />{txt}
    </button>
  );
  const elegir = (f: () => void) => { setMenu(null); f(); };
  return (
    <>
      {menu && <div className="fixed inset-0 z-30 bg-slate-900/30" onClick={() => setMenu(null)} />}
      {menu === "agregar" && (
        <div className="fixed inset-x-2 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 grid max-h-[70vh] grid-cols-3 gap-2 overflow-y-auto rounded-xl bg-white p-3 shadow-2xl">
          {[...PALETA_PRINCIPAL, ...PALETA_MAS].map((p) => (
            <button key={p.tipo} onClick={() => elegir(() => onTipo(p.tipo, p.texto))}
              className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 px-1 py-2.5 text-[12px] font-semibold text-slate-700 active:bg-slate-100">
              <p.icono size={20} className={p.tipo === "problema" ? "text-red-600" : p.tipo === "documento" ? "text-sky-600" : "text-navy"} />{p.nombre}
            </button>
          ))}
          <button onClick={() => elegir(onCarril)} className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 px-1 py-2.5 text-[12px] font-semibold text-slate-700 active:bg-slate-100">
            <Rows3 size={20} className="text-navy" />Carril (área)
          </button>
        </div>
      )}
      {menu === "mas" && (
        <div className="fixed inset-x-2 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 space-y-1 rounded-xl bg-white p-2 shadow-2xl">
          <Link to={documento.replace(/documento$/, "hoja")} className="flex items-center gap-3 rounded-lg px-3 py-3 text-[14px] font-semibold text-slate-700 active:bg-slate-100"><ListOrdered size={18} /> Hoja de proceso (imprimir)</Link>
          <Link to={documento} className="flex items-center gap-3 rounded-lg px-3 py-3 text-[14px] font-semibold text-slate-700 active:bg-slate-100"><FileText size={18} /> Procedimiento</Link>
          {editable && <button onClick={() => elegir(onAcomodar)} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-[14px] font-semibold text-slate-700 active:bg-slate-100"><LayoutGrid size={18} /> Acomodar en la cuadrícula</button>}
          {editable && <button onClick={() => elegir(onCarril)} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-[14px] font-semibold text-slate-700 active:bg-slate-100"><Rows3 size={18} /> Agregar carril (área)</button>}
        </div>
      )}
      <nav className="z-40 flex shrink-0 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-2px_8px_rgba(0,0,0,0.05)]">
        {editable && <B icono={Plus} txt={hayPiezas ? "Paso" : "Inicio"} onClick={onPaso} />}
        {editable && <B icono={Square} txt="Agregar" onClick={() => setMenu(menu === "agregar" ? null : "agregar")} activo={menu === "agregar"} />}
        <B icono={BarChart3} txt="Análisis" onClick={onAnalisis} />
        <B icono={MoreHorizontal} txt="Más" onClick={() => setMenu(menu === "mas" ? null : "mas")} activo={menu === "mas"} />
      </nav>
    </>
  );
}

// ---------------------------------------------------------------- paneles
function Kpi({ t, v, s, tono }: { t: string; v: any; s?: string; tono?: string }) {
  return (
    <div className="rounded border border-slate-200 bg-white p-2.5">
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{t}</div>
      <div className={`brand text-[19px] font-bold ${tono || "text-navy"}`}>{v}</div>
      {s && <div className="text-[11px] text-slate-500">{s}</div>}
    </div>
  );
}

function PanelAnalisis({ m, onIr }: { m: any; onIr: (id: string) => void }) {
  const u = m.unidad;
  const pva = m.pct_valor_agregado;
  return (
    <aside className="fixed inset-x-0 bottom-0 z-30 max-h-[55dvh] rounded-t-2xl border-t shadow-2xl lg:static lg:z-auto lg:max-h-none lg:w-80 lg:shrink-0 lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-none overflow-y-auto border-slate-200 bg-slate-50 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="brand mb-2 flex items-center gap-1.5 text-[15px] font-bold text-navy"><BarChart3 size={16} /> Análisis del flujo</div>
      <div className="grid grid-cols-2 gap-2">
        <Kpi t="De punta a punta" v={`${num(m.tiempo_total) || 0} ${u}`} s="ruta más larga" />
        <Kpi t="Trabajo real" v={`${num(m.tiempo_trabajo) || 0} ${u}`} s={`espera ${num(m.tiempo_espera) || 0} ${u}`} />
        <Kpi t="Valor agregado" v={pva === null ? "—" : `${pva}%`} tono={pva === null ? "" : pva < 15 ? "text-red-600" : pva < 35 ? "text-amber-600" : "text-green-700"} s="del tiempo total" />
        <Kpi t="Traspasos" v={m.traspasos} s="flechas entre áreas" tono={m.traspasos > 6 ? "text-amber-600" : ""} />
        <Kpi t="Problemas" v={m.problemas} s={`${m.problemas_graves} graves`} tono={m.problemas_graves ? "text-red-600" : ""} />
        <Kpi t="En papel" v={m.en_papel} s={`${m.retrabajos} retrabajo(s)`} />
      </div>
      {m.tiempo_por_valor && m.tiempo_total > 0 && (
        <div className="mt-3 rounded border border-slate-200 bg-white p-2.5">
          <div className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wide text-slate-500">Tiempo por clase de valor</div>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
            {([["va", "#16a34a"], ["necesario", "#d97706"], ["desperdicio", "#dc2626"], ["sin", "#cbd5e1"]] as const).map(([k, c]) =>
              m.tiempo_por_valor[k] > 0 ? <div key={k} style={{ width: `${(100 * m.tiempo_por_valor[k]) / m.tiempo_total}%`, background: c }} title={`${k}: ${num(m.tiempo_por_valor[k])} ${u}`} /> : null)}
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-x-2 text-[11px] text-slate-600">
            <span><b className="text-green-700">VA</b> {num(m.tiempo_por_valor.va)} {u}</span>
            <span><b className="text-amber-600">NNVA</b> {num(m.tiempo_por_valor.necesario)} {u}</span>
            <span><b className="text-red-600">NVA</b> {num(m.tiempo_por_valor.desperdicio)} {u} <span className="text-slate-400">(incluye esperas)</span></span>
            {m.tiempo_por_valor.sin > 0 && <span><b className="text-slate-500">Sin clasificar</b> {num(m.tiempo_por_valor.sin)} {u}</span>}
          </div>
          {m.sin_clasificar > 0 && <div className="mt-1.5 text-[11.5px] text-amber-700">{m.sin_clasificar} {m.sin_clasificar === 1 ? "paso sin clasificar" : "pasos sin clasificar"}: tócalo y elige VA, NNVA o NVA.</div>}
        </div>
      )}
      {m.cuello_botella && (
        <button className="mt-3 w-full rounded border border-red-200 bg-red-50 p-2.5 text-left text-[12.5px] hover:border-red-400" onClick={() => onIr(m.cuello_botella.id)}>
          <div className="text-[10.5px] font-bold uppercase tracking-wide text-red-700">Cuello de botella</div>
          <b>{m.cuello_botella.texto}</b> · {num(m.cuello_botella.tiempo)} {u}
        </button>
      )}
      <div className="mt-3 rounded border border-slate-200 bg-white p-2.5 text-[12px] text-slate-600">
        <div className="mb-1 text-[10.5px] font-bold uppercase tracking-wide text-slate-500">Cómo leerlo</div>
        La línea <b className="text-gold-600">dorada</b> es la ruta que más tarda. Cada recuadro lleva su número y su clase de valor:
        <b className="ml-1 text-green-700">VA</b> agrega valor, <b className="text-amber-600">NNVA</b> necesario sin agregar valor,
        <b className="text-red-600"> NVA</b> desperdicio.
      </div>
      {!!m.sin_datos.length && (
        <div className="mt-3">
          <div className="mb-1 text-[10.5px] font-bold uppercase tracking-wide text-amber-700">Faltan datos ({m.sin_datos.length})</div>
          <div className="space-y-1">{m.sin_datos.slice(0, 12).map((x: any) => (
            <button key={x.id} className="block w-full truncate rounded bg-white px-2 py-1 text-left text-[12px] hover:bg-amber-50" onClick={() => onIr(x.id)}>{x.texto}</button>
          ))}</div>
          <div className="mt-1 text-[11px] text-slate-500">Falta tiempo de trabajo, clase de valor o área.</div>
        </div>
      )}
    </aside>
  );
}

function PanelPieza({ p, nueva, pasos, carriles, unidad, editable, onCerrar, onGuardar, onBorrar, onSiguiente, onProblema, onConectar, onKaizen, bajo, onBajo, contexto, anotaciones, esSub, onDetallar }: {
  p: Pieza; nueva?: boolean; anotaciones?: Pieza[]; esSub?: boolean; onDetallar?: () => void; onKaizen?: () => void; bajo?: boolean; onBajo?: (v: boolean) => void; contexto?: string; onSiguiente?: () => void; onProblema?: () => void; onConectar?: () => void; pasos: Pieza[]; carriles: Carril[]; unidad: string; editable: boolean; onCerrar: () => void; onGuardar: (c: Partial<Pieza>) => void; onBorrar: () => void;
}) {
  // Panel simple: lo básico para editar la pieza. Para cambiar de figura se borra y se agrega otra desde la barra de arriba.
  const ini = { texto: p.texto, detalle: p.detalle, responsable: p.responsable, sobre: p.sobre || "", carril: p.carril ?? "",
    tiempo_trabajo: p.tiempo_trabajo ?? "", tiempo_espera: p.tiempo_espera ?? "", medio: p.medio, severidad: p.severidad ?? "", accion: p.accion,
    fecha_compromiso: p.fecha_compromiso || "" };
  const [f, setF] = useState<any>(ini);
  const cambiado = useMemo(() => JSON.stringify(f) !== JSON.stringify(ini), [f, p]);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const esPaso = PASOS.has(p.tipo);
  const extremo = p.tipo === "inicio" || p.tipo === "fin";
  const textoRef = useRef<HTMLTextAreaElement>(null);
  const tactil = esTactil();
  const puestos = useQuery({ queryKey: ["puestos"], queryFn: () => get<string[]>("/puestos/"), staleTime: 60_000, enabled: editable && esPaso });
  useEffect(() => { if (nueva && editable && textoRef.current) { textoRef.current.focus(); textoRef.current.select(); } }, []);
  const guardar = () => {
    const n = (v: any) => (v === "" || v === null ? null : Number(v));
    onGuardar({ ...f, sobre: f.sobre || null, carril: n(f.carril), tiempo_trabajo: n(f.tiempo_trabajo), tiempo_espera: n(f.tiempo_espera), severidad: n(f.severidad),
      fecha_compromiso: p.tipo === "problema" ? f.fecha_compromiso || null : undefined } as any);
  };
  const anot = anotaciones || [];
  const nf = anot.filter((x: any) => x.tipo === "problema").length;
  const bloque = "space-y-2.5 border-t border-slate-100 pt-3";
  return (
    <aside className={`fixed inset-x-0 bottom-0 z-30 ${bajo ? "max-h-[150px] overflow-hidden" : "max-h-[60dvh] overflow-y-auto"} rounded-t-2xl border-t shadow-2xl lg:static lg:z-auto lg:max-h-none lg:w-80 lg:shrink-0 lg:overflow-y-auto lg:rounded-none lg:border-l lg:border-t-0 lg:shadow-none border-slate-200 bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1 lg:pt-4`}
      onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && cambiado) guardar(); if (e.key === "Escape") onCerrar(); }}>
      {onBajo && (
        <button type="button" className="mx-auto mb-1 flex w-full flex-col items-center py-1 lg:hidden" onClick={() => onBajo(!bajo)}
          aria-label={bajo ? "Subir el panel para editar" : "Bajar el panel para ver el flujo"}>
          <span className="h-1.5 w-12 rounded-full bg-slate-300" />
          <span className="mt-0.5 text-[10.5px] font-semibold text-slate-500">{bajo ? "Toca para editar" : "Toca para ver el flujo"}</span>
        </button>
      )}
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{NOMBRE[p.tipo]}{contexto ? ` · ${contexto}` : ""}</div>
          <div className="brand text-[16px] font-bold leading-snug text-navy">{p.texto}</div>
        </div>
        <button className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={onCerrar} title="Cerrar (Esc)" aria-label="Cerrar"><X size={18} /></button>
      </div>

      <fieldset disabled={!editable} className="space-y-3">
        <label className="block"><span className="label">{esPaso ? "Qué se hace" : "Texto"}</span>
          <textarea ref={textoRef} className="input min-h-[52px]" value={f.texto} onChange={set("texto")}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); if (cambiado) guardar(); (e.target as HTMLElement).blur(); } }} />
          {nueva && editable && <span className="mt-1 block text-[11.5px] text-slate-500">{tactil ? <>Escribe el nombre y toca <b>Guardar</b>.</> : <>Escribe el nombre y pulsa <b>Enter</b>; <b>Tab</b> agrega el siguiente paso.</>}</span>}
        </label>

        {esPaso && !extremo && (
          <>
            <label className="block"><span className="label">Quién lo hace (puesto)</span>
              <input className="input" list="puestos-panel" placeholder="Ej.: Almacenista" value={f.responsable} onChange={set("responsable")} />
              <datalist id="puestos-panel">{(puestos.data || []).map((x) => <option key={x} value={x} />)}</datalist>
            </label>
            <label className="block"><span className="label">Área</span>
              <select className="input" value={f.carril} onChange={set("carril")}><option value="">— Sin área —</option>{carriles.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="label">Trabajo ({unidad})</span><input className="input" type="number" min={0} step="any" value={f.tiempo_trabajo} onChange={set("tiempo_trabajo")} disabled={!!p.subflujo} title={p.subflujo ? "Se calcula de los pasos de trabajo del subproceso" : undefined} /></label>
              <label className="block"><span className="label">Espera ({unidad})</span><input className="input" type="number" min={0} step="any" value={f.tiempo_espera} onChange={set("tiempo_espera")} /></label>
            </div>
            {CLASIFICABLE.has(p.tipo) && (
              <div>
                <span className="label">¿Agrega valor?</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {Object.entries(VALOR).map(([k, v]) => (
                    <button key={k} type="button" title={v.n}
                      className={`rounded border-2 px-1 py-1.5 text-center leading-tight ${p.valor === k ? `${v.fondo} border-transparent` : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"}`}
                      onClick={() => onGuardar({ valor: p.valor === k ? "" : k } as any)}>
                      <div className="text-[12px] font-bold">{v.s}</div>
                      <div className="text-[10px] opacity-80">{k === "va" ? "agrega valor" : k === "necesario" ? "necesario" : "desperdicio"}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label className="block"><span className="label">Se registra en</span>
              <select className="input" value={f.medio} onChange={set("medio")}><option value="">—</option>{Object.entries(MEDIO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            {CLASIFICABLE.has(p.tipo) && (
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
                  <input type="checkbox" className="h-4 w-4" checked={!!p.manual} onChange={(e) => onGuardar({ manual: e.target.checked } as any)} /><Mano /> Manual
                </label>
                <label className="flex items-center gap-2 text-[13px] font-medium text-slate-700">
                  <input type="checkbox" className="h-4 w-4" checked={!!p.cuello_botella} onChange={(e) => onGuardar({ cuello_botella: e.target.checked } as any)} /><Semaforo /> Cuello de botella
                </label>
              </div>
            )}
            <label className="block"><span className="label">Descripción (opcional)</span><textarea className="input min-h-[52px]" value={f.detalle} onChange={set("detalle")} /></label>
          </>
        )}

        {!esPaso && (
          <>
            <label className="block"><span className="label">Sobre el paso</span>
              <select className="input" value={f.sobre} onChange={set("sobre")}><option value="">— Ninguno —</option>{pasos.map((x) => <option key={x.id} value={x.id}>{x.texto}</option>)}</select>
            </label>
            {p.tipo === "problema" && (
              <>
                <label className="block"><span className="label">Gravedad</span>
                  <select className="input" value={f.severidad} onChange={set("severidad")}>
                    <option value="">—</option><option value={5}>▲▲▲ Crítica</option><option value={3}>▲▲ Media</option><option value={1}>▲ Baja</option>
                    {f.severidad && ![1, 3, 5].includes(Number(f.severidad)) && <option value={f.severidad}>{f.severidad} (escala anterior)</option>}
                  </select>
                </label>
                <label className="block"><span className="label">Acción</span><input className="input" placeholder="Qué se va a hacer" value={f.accion} onChange={set("accion")} /></label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block"><span className="label">Responsable</span><input className="input" value={f.responsable} onChange={set("responsable")} /></label>
                  <label className="block"><span className="label">Para cuándo</span><input className="input" type="date" value={f.fecha_compromiso} onChange={set("fecha_compromiso")} /></label>
                </div>
                {p.sobre && <Link to={`/flujo/${p.flujo}/paso/${p.sobre}`} className="block text-[12.5px] font-semibold text-navy underline">Evidencia y cierre en la ficha del paso ›</Link>}
              </>
            )}
            <label className="block"><span className="label">{p.tipo === "problema" ? "Qué pasa, cada cuándo, cuánto cuesta" : p.tipo === "documento" ? "Enlace o descripción" : "Detalle"}</span>
              <textarea className="input min-h-[64px]" value={f.detalle} onChange={set("detalle")} />
            </label>
            {p.tipo === "documento" && <DocAdjunto p={p} />}
          </>
        )}

        {editable && (
          <div className="sticky bottom-0 -mx-1 flex gap-2 bg-white px-1 py-1">
            <button className="btn btn-primary flex-1 justify-center" disabled={!cambiado || !String(f.texto).trim()} onClick={guardar}>Guardar {!tactil && <span className="text-[10px] opacity-70">⌘↵</span>}</button>
            <button className="btn btn-danger" title="Borrar (Supr). Para cambiar de figura, bórrala y agrega otra desde la barra." aria-label="Borrar" onClick={() => onBorrar()}><Trash2 size={14} /></button>
          </div>
        )}
      </fieldset>
      {!editable && <p className="mt-2 text-[12px] text-slate-500">Tienes acceso de solo lectura en esta empresa.</p>}

      {esPaso && !extremo && (
        <div className={`${bloque} mt-3`}>
          <Link to={`/flujo/${p.flujo}/paso/${p.id}`} className="flex min-h-[44px] items-center justify-between rounded-lg border-2 border-navy/30 bg-navy-50 px-3 text-[13.5px] font-semibold text-navy">
            <span>Ficha del paso</span><span className="text-[12px] font-normal">pasos de trabajo · ⚠ {nf} ›</span>
          </Link>
          {p.subflujo ? (
            <Link to={`/flujo/${p.subflujo}?vista=lienzo`} className="flex min-h-[44px] items-center justify-between rounded-lg bg-navy px-3 text-[13.5px] font-bold text-white">
              <span><SquareStack size={15} className="mr-1.5 inline" />Entrar al subproceso</span><span className="font-mono text-[11.5px] opacity-80">{(p as any).subflujo_codigo} ›</span>
            </Link>
          ) : editable && !esSub && (
            <button type="button" onClick={onDetallar} className="flex min-h-[44px] w-full items-center gap-1.5 rounded-lg border-2 border-dashed border-navy/40 px-3 text-left text-[13.5px] font-semibold text-navy">
              <SquareStack size={15} /> Detallar como subproceso
            </button>
          )}
          {editable && (
            <div className="grid grid-cols-3 gap-1.5">
              {onSiguiente && <button className="btn btn-sm justify-center" onClick={onSiguiente} title="Agregar el siguiente paso, conectado (Tab)"><Plus size={14} /> Siguiente</button>}
              {onProblema && <button className="btn btn-sm justify-center" onClick={onProblema} title="Anotar un problema en este paso (F)"><AlertTriangle size={14} className="text-red-600" /> Finding</button>}
              {onConectar && <button className="btn btn-sm justify-center" onClick={onConectar} title="Unir con otra figura"><Spline size={14} /> Conectar</button>}
              {KAIZEN && onKaizen && <button className="btn btn-sm justify-center" onClick={onKaizen}><Sparkles size={14} className="text-amber-600" /> Kaizen</button>}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

function Ayuda({ onCerrar }: { onCerrar: () => void }) {
  const filas = [
    ["Tab", "Siguiente paso, a la derecha y conectado"], ["Enter", "Paso debajo del seleccionado"], ["F", "Anotar un problema en el paso"],
    ["Shift + A", "Acomodar el flujo automáticamente"], ["Supr / ⌫", "Borrar la selección"], ["⌘Z / ⌘⇧Z", "Deshacer / rehacer"],
    ["Shift + clic", "Seleccionar varias piezas"], ["Arrastrar el punto dorado", "Conectar con otra pieza"], ["Doble clic en una flecha", "Ponerle etiqueta (Sí / No)"],
    ["Doble clic en un carril", "Renombrarlo"], ["Esc", "Cerrar panel / deseleccionar"], ["?", "Esta ayuda"],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onCerrar}>
      <div className="card w-[460px] p-5" role="dialog" aria-label="Atajos de teclado" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between"><div className="brand text-[16px] font-bold text-navy">Atajos de teclado</div>
          <button onClick={onCerrar} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="Cerrar"><X size={16} /></button></div>
        <table className="w-full text-[13px]"><tbody>{filas.map(([k, v]) => (
          <tr key={k} className="border-b border-slate-100"><td className="py-1.5 pr-3"><kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[11.5px]">{k}</kbd></td><td>{v}</td></tr>
        ))}</tbody></table>
      </div>
    </div>
  );
}

export default function Lienzo() {
  const { id } = useParams();
  return (
    <ReactFlowProvider>
      <Tablero id={id!} />
    </ReactFlowProvider>
  );
}
