import { KAIZEN } from "../lib/fase";
import { Asme, NOMBRE_SIMBOLO, simbolo, type Simbolo } from "../lib/asme";
import { ordenar } from "../lib/cuadricula";
import { num } from "../lib/format";

/**
 * Hoja de proceso (formato documental Plexo): cada actividad del flujo numerada, con su símbolo ASME, área, responsable,
 * tiempo, clase de valor y registro; las esperas salen como renglones de demora (NVA). Dos formas: tabla (computadora e
 * impresión) y tarjetas verticales (celular). Todo es texto y forma: se lee igual impreso en blanco y negro.
 */
const VALOR: Record<string, { s: string; c: string }> = { va: { s: "VA", c: "#15803d" }, necesario: { s: "NNVA", c: "#b45309" }, desperdicio: { s: "NVA", c: "#b91c1c" } };
const MEDIO: Record<string, string> = { sistema: "Sistema", papel: "Papel", ambos: "Sistema y papel" };
const COLS: Simbolo[] = ["op", "tr", "in", "de", "al"];

type Renglon = { tipo: "act"; n: any; numero: number } | { tipo: "dem"; n: any; horas: number };

export function renglones(flujo: any): Renglon[] {
  const orden = ordenar<any>(flujo.nodos, flujo.conexiones);
  const out: Renglon[] = [];
  orden.forEach((n, i) => {
    if (n.tiempo_espera) out.push({ tipo: "dem", n, horas: n.tiempo_espera });  // la espera ocurre antes de la actividad
    out.push({ tipo: "act", n, numero: i + 1 });
  });
  return out;
}

function Valor({ v }: { v?: string }) {
  const x = VALOR[v || ""];
  return x
    ? <span className="inline-block min-w-[40px] border px-1 text-center text-[10px] font-bold leading-[15px]" style={{ color: x.c, borderColor: x.c }}>{x.s}</span>
    : <span className="text-slate-400">—</span>;
}

const ESTADO_KZ: Record<string, string> = { abierto: "propuesta", en_proceso: "en acción", resuelto: "aplicada" };

function Marcas({ n, cuello, kaizen = [] }: { n: any; cuello: boolean; kaizen?: any[] }) {
  return (
    <>
      {n.manual && <span className="ml-1 border border-slate-600 px-1 text-[9px] font-bold">MANUAL</span>}
      {(cuello || n.cuello_botella) && <span className="ml-1 border border-slate-900 bg-slate-900 px-1 text-[9px] font-bold text-white">CUELLO DE BOTELLA</span>}
      {kaizen.map((k) => (
        <span key={k.id} className="mt-0.5 block text-[10px] font-normal text-slate-700">
          <span className="mr-1 border border-amber-700 bg-amber-50 px-1 text-[9px] font-bold text-amber-900">✷ KAIZEN</span>
          {k.folio && <span className="font-mono text-slate-500">{k.folio} · </span>}{k.texto} · <i>{ESTADO_KZ[k.estado] || "propuesta"}</i>
        </span>
      ))}
    </>
  );
}

/** Salidas de una decisión con su etiqueta: «Sí → 05 · No → 03». */
function salidasDe(flujo: any, n: any): string {
  if (n.tipo !== "decision") return "";
  const num = new Map(renglones(flujo).filter((r) => r.tipo === "act").map((r: any) => [r.n.id, r.numero]));
  return flujo.conexiones.filter((c: any) => c.origen === n.id && num.has(c.destino))
    .map((c: any) => `${c.etiqueta || "Sigue"} → ${String(num.get(c.destino)).padStart(2, "0")}`).join(" · ");
}

const kaizenDe = (flujo: any) => {
  const m = new Map<string, any[]>();
  if (!KAIZEN) return m;  // Kaizen en pausa: no salen en la hoja
  for (const k of flujo.nodos.filter((x: any) => x.tipo === "kaizen" && x.sobre)) m.set(k.sobre, [...(m.get(k.sobre) || []), k]);
  return m;
};

export function HojaTabla({ flujo, metricas }: { flujo: any; metricas: any }) {
  const u = flujo.unidad_tiempo === "d" ? "d" : flujo.unidad_tiempo;
  const carril = new Map<number, string>((flujo.carriles || []).map((c: any) => [c.id, c.nombre]));
  const filas = renglones(flujo);
  const kz = kaizenDe(flujo);
  const cuenta: Record<Simbolo, number> = { op: 0, tr: 0, in: 0, de: 0, al: 0 };
  let total = 0;
  for (const r of filas) { cuenta[r.tipo === "dem" ? "de" : simbolo(r.n.tipo)]++; total += r.tipo === "dem" ? r.horas : r.n.tiempo_trabajo || 0; }
  const tv = metricas?.tiempo_por_valor;
  const th = "border border-slate-500 bg-slate-100 px-1.5 py-1 text-left text-[10px] font-semibold";
  const td = "border border-slate-400 px-1.5 py-1 align-middle";
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full min-w-[660px] border-collapse text-[11px] tabular-nums print:min-w-0">
        <thead>
          <tr>
            <th className={`${th} w-8 text-center`}>#</th>
            {COLS.map((c) => <th key={c} className={`${th} w-7 text-center`} title={NOMBRE_SIMBOLO[c]}><Asme s={c} size={13} color="#111" /></th>)}
            <th className={th}>Actividad</th><th className={th}>Área · responsable</th><th className={`${th} text-right`}>Tiempo ({u})</th><th className={th}>Valor</th><th className={th}>Registro</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((r, i) => r.tipo === "dem" ? (
            <tr key={`d${i}`} className="bg-red-50/60 print:bg-transparent">
              <td className={td} />{COLS.map((c) => <td key={c} className={`${td} text-center`}>{c === "de" && <Asme s="de" size={13} />}</td>)}
              <td className={`${td} italic text-red-900`}>Espera antes de «{r.n.texto}»</td><td className={td}>—</td>
              <td className={`${td} text-right`}>{num(r.horas)}</td><td className={td}><Valor v="desperdicio" /></td><td className={td}>—</td>
            </tr>
          ) : (
            <tr key={r.n.id}>
              <td className={`${td} text-center font-mono font-bold text-navy`}>{String(r.numero).padStart(2, "0")}</td>
              {COLS.map((c) => <td key={c} className={`${td} text-center`}>{simbolo(r.n.tipo) === c && <Asme s={c} size={13} color="#111" />}</td>)}
              <td className={td}>
                <div className="flex items-start gap-2">
                  {r.n.fotos?.[0] && <img src={r.n.fotos[0].url} alt="" className="h-12 w-16 flex-none rounded-sm border border-slate-300 object-cover print:h-[1.6cm] print:w-[2.1cm]" />}
                  <div className="min-w-0"><b>{r.n.texto}</b><Marcas n={r.n} cuello={metricas?.cuello_botella?.id === r.n.id} kaizen={kz.get(r.n.id)} />
                    {salidasDe(flujo, r.n) && <div className="text-[10.5px] font-semibold text-slate-700">{salidasDe(flujo, r.n)}</div>}
                    {r.n.subflujo_codigo && <div className="text-[10.5px] text-slate-700">Detalle en el subproceso <b className="font-mono">{r.n.subflujo_codigo}</b></div>}</div>
                </div>
              </td>
              <td className={td}>{[carril.get(r.n.carril), r.n.responsable].filter(Boolean).join(" · ") || "—"}</td>
              <td className={`${td} text-right`}>{r.n.tiempo_trabajo != null ? num(r.n.tiempo_trabajo) : "—"}</td>
              <td className={td}>{r.n.tipo === "inicio" || r.n.tipo === "fin" ? "—" : <Valor v={r.n.valor} />}</td>
              <td className={td}>{MEDIO[r.n.medio] || "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className={`${td} bg-slate-50`} colSpan={6}>Totales</td>
            <td className={`${td} bg-slate-50 text-[10.5px]`} colSpan={2}>
              {cuenta.op} operaciones · {cuenta.tr} transportes · {cuenta.in} inspecciones · {cuenta.de} demoras · {cuenta.al} almacén
            </td>
            <td className={`${td} bg-slate-50 text-right`}>{num(total)}</td>
            <td className={`${td} bg-slate-50 text-[10px]`} colSpan={2}>
              {tv ? <>VA {num(tv.va)} · NNVA {num(tv.necesario)} · NVA {num(tv.desperdicio)}{tv.sin ? ` · sin clasificar ${num(tv.sin)}` : ""}</> : "—"}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Versión para celular: tarjetas verticales que se leen con el pulgar; tocar una abre esa pieza en el lienzo. */
export function HojaTarjetas({ flujo, metricas, onAbrir }: { flujo: any; metricas: any; onAbrir?: (id: string) => void }) {
  const carril = new Map<number, string>((flujo.carriles || []).map((c: any) => [c.id, c.nombre]));
  const u = flujo.unidad_tiempo;
  const kz = kaizenDe(flujo);
  return (
    <ol className="space-y-2">
      {renglones(flujo).map((r, i) => r.tipo === "dem" ? (
        <li key={`d${i}`} className="ml-9 flex items-center gap-2 text-[12px] text-red-800">
          <Asme s="de" size={14} /> Espera {num(r.horas)} {u} <Valor v="desperdicio" />
        </li>
      ) : (
        <li key={r.n.id}>
          <button type="button" onClick={() => onAbrir?.(r.n.id)} disabled={!onAbrir}
            className="grid w-full grid-cols-[30px_1fr_auto] items-center gap-x-2 gap-y-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-left active:bg-slate-50">
            {r.n.fotos?.[0] && <img src={r.n.fotos[0].url} alt="" className="col-span-3 mb-1 h-32 w-full rounded object-cover" />}
            <span className="border border-navy bg-white text-center font-mono text-[11px] font-bold leading-[20px] text-navy">{String(r.numero).padStart(2, "0")}</span>
            <span className="text-[13.5px] font-semibold leading-snug text-slate-900">{r.n.texto}</span>
            {r.n.tipo === "inicio" || r.n.tipo === "fin" ? <span /> : <Valor v={r.n.valor} />}
            <span className="col-start-2 col-end-4 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-slate-600">
              <Asme s={simbolo(r.n.tipo)} size={13} color="#111" /> {NOMBRE_SIMBOLO[simbolo(r.n.tipo)]}
              {carril.get(r.n.carril) && <span>· {carril.get(r.n.carril)}</span>}
              {r.n.tiempo_trabajo != null && <span>· {num(r.n.tiempo_trabajo)} {u}</span>}
              {r.n.medio && <span>· {MEDIO[r.n.medio]}</span>}
              {salidasDe(flujo, r.n) && <span className="font-semibold text-slate-800">· {salidasDe(flujo, r.n)}</span>}
              <Marcas n={r.n} cuello={metricas?.cuello_botella?.id === r.n.id} kaizen={kz.get(r.n.id)} />
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Resumen de la hoja: punta a punta, % VA con barra, tiempo por clase y cuello de botella. */
export function ResumenHoja({ metricas, unidad }: { metricas: any; unidad: string }) {
  const m = metricas, tv = m?.tiempo_por_valor;
  if (!m) return null;
  const T = m.tiempo_total || 0;
  const pct = (x: number) => (T ? `${(100 * x) / T}%` : "0%");
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <div className="border border-slate-400 px-2 py-1.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">De punta a punta</div><b>{num(T)} {unidad}</b></div>
      <div className="border border-slate-400 px-2 py-1.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">Valor agregado</div>
        <b>{m.pct_valor_agregado != null ? `${num(m.pct_valor_agregado)} % del tiempo` : "—"}</b>
        {tv && T > 0 && (
          <div className="mt-1 flex h-2.5 overflow-hidden rounded-sm border border-slate-400">
            <div style={{ width: pct(tv.va), background: "#15803d" }} title="VA" />
            <div style={{ width: pct(tv.necesario), background: "repeating-linear-gradient(45deg,#d97706 0 2px,#fde68a 2px 5px)" }} title="NNVA" />
            <div style={{ width: pct(tv.desperdicio), background: "radial-gradient(#dc2626 0.8px, #fee2e2 1px) 0 0 / 4px 4px" }} title="NVA" />
          </div>
        )}
      </div>
      <div className="border border-slate-400 px-2 py-1.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">Tiempo VA / NNVA / NVA</div>
        <b>{tv ? `${num(tv.va)} / ${num(tv.necesario)} / ${num(tv.desperdicio)} ${unidad}` : "—"}</b></div>
      <div className="border border-slate-400 px-2 py-1.5"><div className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">Cuello de botella</div>
        <b>{m.cuello_botella ? `${m.cuello_botella.texto} (${num(m.cuello_botella.tiempo)} ${unidad})` : "—"}</b></div>
    </div>
  );
}
