import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Camera, Check, ChevronLeft, CircleAlert, CircleSlash, FileX, Lightbulb, Mic, Package, Pause, ShieldAlert, X } from "lucide-react";
import { api, get } from "../lib/api";
import { useAuth } from "../lib/auth";
import { num } from "../lib/format";
import { reducir, useDictado } from "../lib/captura";

/**
 * Reporte rápido desde el piso (lo abre el QR del paso). Problema: qué pasó → muéstranos → qué tan grave (envía).
 * Mejora: tu idea → qué ganamos (envía). Botones de 56 px o más, texto + ícono, se usa con guantes.
 */
const CATEGORIAS = [
  { k: "paro", t: "Paro", I: Pause }, { k: "defecto", t: "Defecto", I: CircleSlash }, { k: "seguridad", t: "Seguridad", I: ShieldAlert },
  { k: "material", t: "Material", I: Package }, { k: "instruccion", t: "La instrucción está mal", I: FileX }, { k: "otro", t: "Otro", I: CircleAlert },
];
const GRAVEDAD = [
  { k: "alta", t: "Crítica: línea parada o peligro", s: "Avisa ya al responsable", m: "▲▲▲", c: "bg-red-700" },
  { k: "media", t: "Media: sigue, pero necesito ayuda", s: "Avisa al dueño del proceso", m: "▲▲", c: "bg-orange-700" },
  { k: "baja", t: "Baja: puede esperar", s: "Se revisa en la junta diaria", m: "▲", c: "bg-slate-600" },
];
const BENEFICIO = [{ k: "tiempo", t: "Tiempo" }, { k: "calidad", t: "Calidad" }, { k: "seguridad", t: "Seguridad" }];
const VALOR: Record<string, string> = { va: "VA · agrega valor", necesario: "NNVA · necesario", desperdicio: "NVA · desperdicio" };

type Etapa = "inicio" | "que" | "evidencia" | "gravedad" | "idea" | "beneficio" | "listo";

export default function Reportar() {
  const { pid } = useParams();
  const { me } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["reporte-paso", pid], queryFn: () => get(`/reportes/paso/${pid}/`), retry: false });
  const [etapa, setEtapa] = useState<Etapa>("inicio");
  const [tipo, setTipo] = useState<"problema" | "mejora">("problema");
  const [categoria, setCategoria] = useState("");
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState<File[]>([]);
  const [verInstr, setVerInstr] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState<any>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const dictado = useDictado((t) => setTexto((x) => (x ? x + " " : "") + t));
  const previas = fotos.map((f) => URL.createObjectURL(f));
  useEffect(() => () => previas.forEach((u) => URL.revokeObjectURL(u)), [fotos]);  // eslint-disable-line react-hooks/exhaustive-deps

  const reiniciar = () => { setEtapa("inicio"); setCategoria(""); setTexto(""); setFotos([]); setError(""); setHecho(null); };

  const enviar = async (extra: Record<string, string>) => {
    setEnviando(true);
    setError("");
    const fd = new FormData();
    fd.append("paso", String(pid));
    fd.append("tipo", tipo);
    fd.append("texto", texto.trim());
    if (tipo === "problema") fd.append("categoria", categoria);
    Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    fotos.forEach((f) => fd.append("fotos", f));
    try {
      const r = await api("/reportes/", { method: "POST", form: fd });
      setHecho(r);
      setEtapa("listo");
      qc.invalidateQueries({ queryKey: ["mis-reportes"] });
      qc.invalidateQueries({ queryKey: ["reporte-paso", pid] });
    } catch (e: any) {
      setError(e?.status ? e.message : "No se pudo enviar. Revisa tu conexión e inténtalo otra vez.");
    } finally {
      setEnviando(false);
    }
  };

  if (q.isError) return (
    <Marco titulo="Plexo Flow">
      <div className="space-y-3 p-4 text-[15px]"><p className="font-semibold">Este código no es de un paso de tu empresa.</p>
        <p className="text-slate-600">Revisa que estés en la empresa correcta o pide al responsable un QR nuevo.</p>
        <Link to="/mis-reportes" className="block rounded-xl border-2 border-navy p-3 text-center font-bold text-navy">Mis reportes</Link></div>
    </Marco>
  );
  if (!q.data) return <Marco titulo="Plexo Flow"><p className="p-4 text-slate-500">Cargando el paso…</p></Marco>;
  const p = q.data;
  const nro = p.numero ? String(p.numero).padStart(2, "0") : "";
  const sub = `Paso ${nro} · ${p.texto}`;
  const atras = (e: Etapa) => <button type="button" onClick={() => setEtapa(e)} className="-ml-1 flex min-h-[44px] items-center gap-1 text-[14px] font-semibold text-slate-600"><ChevronLeft size={20} /> Atrás</button>;

  const evidencia = () => (
    <>
      <textarea ref={area} value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={2000}
        placeholder={tipo === "mejora" ? "¿Qué harías diferente? ¿Qué ganamos?" : "Cuéntanos qué pasó (opcional)"}
        className="w-full rounded-xl border-2 border-slate-400 p-3 text-[16px] focus:border-navy focus:outline-none" />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => (dictado.oyendo ? dictado.parar() : dictado.iniciar() || area.current?.focus())}
          className={`flex min-h-[56px] items-center justify-center gap-2 rounded-xl border-2 text-[15px] font-bold ${dictado.oyendo ? "border-red-700 bg-red-50 text-red-800" : "border-navy bg-white text-navy"}`}>
          <Mic size={20} /> {dictado.oyendo ? "Escuchando… toca para parar" : "Hablar"}
        </button>
        <label className={`flex min-h-[56px] cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-navy bg-white text-[15px] font-bold text-navy ${fotos.length >= 3 ? "pointer-events-none opacity-40" : ""}`}>
          <Camera size={20} /> Foto ({fotos.length}/3)
          <input type="file" accept="image/*" capture="environment" className="hidden"
            onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { const r = await reducir(f); setFotos((x) => [...x, r].slice(0, 3)); } }} />
        </label>
      </div>
      {!dictado.disponible && <p className="text-[12.5px] text-slate-500">Para dictar, toca el micrófono del teclado.</p>}
      {fotos.length > 0 && (
        <div className="flex gap-2">
          {previas.map((u, i) => (
            <div key={u} className="relative">
              <img src={u} alt={`Foto ${i + 1}`} className="h-20 w-20 rounded-lg border border-slate-300 object-cover" />
              <button type="button" aria-label="Quitar foto" onClick={() => setFotos((x) => x.filter((_, j) => j !== i))}
                className="absolute -right-2 -top-2 grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-white"><X size={16} /></button>
            </div>
          ))}
        </div>
      )}
    </>
  );

  return (
    <Marco titulo={etapa === "inicio" || etapa === "listo" ? "Plexo Flow" : tipo === "problema" ? "Problema" : "Mejora"} sub={etapa === "inicio" ? me.organization?.name : sub}>
      <div className="flex flex-1 flex-col gap-3 p-4">
        {etapa === "inicio" && (
          <>
            <div className="rounded-xl border-2 border-navy bg-white p-3">
              <div className="font-mono text-[12.5px] font-bold text-navy">PASO {nro} · {p.flujo.codigo}</div>
              <div className="text-[18px] font-bold leading-snug">{p.texto}</div>
              <div className="text-[13px] text-slate-600">{[p.carril, p.flujo.nombre].filter(Boolean).join(" · ")}</div>
              <div className={`mt-1 text-[12.5px] font-semibold ${p.revision ? "text-emerald-700" : "text-red-700"}`}>
                {p.revision ? `● Rev. ${String(p.revision.numero).padStart(2, "0")} vigente` : "Sin revisión aprobada (borrador)"}
              </div>
              {(p.abiertos.problemas > 0 || p.abiertos.mejoras > 0) && (
                <div className="mt-1 text-[12.5px] text-slate-600">Abiertos en este paso: {p.abiertos.problemas} problemas · {p.abiertos.mejoras} mejoras</div>
              )}
            </div>
            <h1 className="brand text-[22px] font-bold text-navy">¿Qué quieres reportar?</h1>
            <button type="button" onClick={() => { setTipo("problema"); setEtapa("que"); }}
              className="flex min-h-[92px] items-center gap-3 rounded-2xl bg-red-700 px-4 text-left text-white shadow-md active:bg-red-800">
              <AlertTriangle size={36} className="flex-none" /><span><b className="block text-[21px]">Problema</b><span className="text-[13.5px] opacity-90">Algo falla, se paró o está mal</span></span>
            </button>
            <button type="button" onClick={() => { setTipo("mejora"); setEtapa("idea"); }}
              className="flex min-h-[92px] items-center gap-3 rounded-2xl border-[3px] border-navy bg-white px-4 text-left text-navy active:bg-navy-50">
              <Lightbulb size={36} className="flex-none" /><span><b className="block text-[21px]">Mejora</b><span className="text-[13.5px] text-slate-600">Tengo una idea para hacerlo mejor</span></span>
            </button>
            <button type="button" onClick={() => setVerInstr(!verInstr)} className="mt-auto min-h-[52px] rounded-xl border-2 border-navy bg-white font-bold text-navy">
              {verInstr ? "Ocultar la instrucción" : "Ver la instrucción de este paso"}
            </button>
            {verInstr && (
              <div className="rounded-xl border border-slate-300 bg-white p-3 text-[15.5px] leading-relaxed">
                {p.detalle || <span className="text-slate-500">Este paso no tiene instrucción escrita todavía.</span>}
                <div className="mt-2 flex flex-wrap gap-2 text-[12.5px] text-slate-600">
                  {p.valor && <span className="rounded border border-slate-500 px-1.5 font-bold">{VALOR[p.valor]}</span>}
                  {p.tiempo_trabajo != null && <span>{num(p.tiempo_trabajo)} {p.unidad_tiempo}</span>}
                  {p.manual && <span>· manual</span>}{p.responsable && <span>· {p.responsable}</span>}
                </div>
              </div>
            )}
          </>
        )}

        {etapa === "que" && (
          <>
            {atras("inicio")}
            <div className="text-[12px] font-bold uppercase tracking-wider text-slate-500">1 de 3</div>
            <h1 className="brand text-[22px] font-bold text-navy">¿Qué pasó?</h1>
            <div className="grid grid-cols-2 gap-2.5">
              {CATEGORIAS.map(({ k, t, I }) => (
                <button key={k} type="button" onClick={() => { setCategoria(k); setEtapa("evidencia"); }}
                  className={`flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 px-2 text-center text-[15px] font-bold leading-tight ${categoria === k ? "border-navy bg-navy text-white" : "border-slate-400 bg-white text-slate-900 active:bg-slate-100"}`}>
                  <I size={28} />{t}
                </button>
              ))}
            </div>
          </>
        )}

        {etapa === "evidencia" && (
          <>
            {atras("que")}
            <div className="text-[12px] font-bold uppercase tracking-wider text-slate-500">2 de 3 · {CATEGORIAS.find((c) => c.k === categoria)?.t}</div>
            <h1 className="brand text-[22px] font-bold text-navy">Muéstranos</h1>
            {evidencia()}
            <button type="button" onClick={() => setEtapa("gravedad")} className="mt-auto min-h-[56px] rounded-xl bg-navy text-[17px] font-bold text-white">
              {texto.trim() || fotos.length ? "Siguiente" : "Saltar"}
            </button>
          </>
        )}

        {etapa === "gravedad" && (
          <>
            {atras("evidencia")}
            <div className="text-[12px] font-bold uppercase tracking-wider text-slate-500">3 de 3</div>
            <h1 className="brand text-[22px] font-bold text-navy">¿Qué tan grave?</h1>
            {GRAVEDAD.map((g) => (
              <button key={g.k} type="button" disabled={enviando} onClick={() => enviar({ severidad: g.k })}
                className={`grid min-h-[72px] content-center rounded-2xl px-4 text-left text-white ${g.c} disabled:opacity-60`}>
                <b className="text-[17px]">{g.m} {g.t}</b><span className="text-[12.5px] opacity-90">{g.s}</span>
              </button>
            ))}
            <p className="text-[12.5px] text-slate-500">Al tocar uno se envía el reporte.</p>
          </>
        )}

        {etapa === "idea" && (
          <>
            {atras("inicio")}
            <div className="text-[12px] font-bold uppercase tracking-wider text-slate-500">1 de 2</div>
            <h1 className="brand text-[22px] font-bold text-navy">¿Qué mejorarías?</h1>
            {evidencia()}
            <button type="button" disabled={!texto.trim()} onClick={() => setEtapa("beneficio")} className="mt-auto min-h-[56px] rounded-xl bg-navy text-[17px] font-bold text-white disabled:opacity-40">Siguiente</button>
          </>
        )}

        {etapa === "beneficio" && (
          <>
            {atras("idea")}
            <div className="text-[12px] font-bold uppercase tracking-wider text-slate-500">2 de 2</div>
            <h1 className="brand text-[22px] font-bold text-navy">¿Qué ganamos?</h1>
            {BENEFICIO.map((b) => (
              <button key={b.k} type="button" disabled={enviando} onClick={() => enviar({ beneficio: b.k })}
                className="min-h-[64px] rounded-2xl border-2 border-navy bg-white text-[18px] font-bold text-navy active:bg-navy-50 disabled:opacity-60">{b.t}</button>
            ))}
            <button type="button" disabled={enviando} onClick={() => enviar({})} className="min-h-[52px] rounded-xl text-[15px] font-semibold text-slate-600 underline">Enviar sin elegir</button>
          </>
        )}

        {etapa === "listo" && hecho && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <div className="grid h-20 w-20 place-items-center rounded-full bg-emerald-700"><Check size={44} className="text-white" strokeWidth={3} /></div>
            <h1 className="brand text-[24px] font-bold text-navy">Gracias</h1>
            <div className="rounded-lg border-2 border-navy px-3 py-1 font-mono text-[16px] font-bold text-navy">{hecho.folio}</div>
            <p className="max-w-[30ch] text-[15px] text-slate-700">
              {hecho.avisados?.length ? <>Le avisamos a <b>{hecho.avisados.join(", ")}</b>. </> : null}
              Te avisamos cuando {hecho.tipo === "mejora" ? "tengamos respuesta" : "se cierre"}.
            </p>
            <div className="mt-4 grid w-full gap-2">
              <button type="button" onClick={reiniciar} className="min-h-[56px] rounded-xl bg-navy text-[17px] font-bold text-white">Reportar otra cosa aquí</button>
              <Link to="/mis-reportes" className="grid min-h-[52px] place-items-center rounded-xl border-2 border-navy font-bold text-navy">Mis reportes</Link>
            </div>
          </div>
        )}
        {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-[14px] text-red-800">{error}</p>}
      </div>
    </Marco>
  );
}

function Marco({ titulo, sub, children }: { titulo: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[100dvh] flex-col bg-slate-50">
      <div className="flex items-center justify-between gap-2 bg-navy px-4 py-3 text-white" style={{ paddingTop: "max(12px, env(safe-area-inset-top))" }}>
        <b className="brand text-[16px]">{titulo}</b><span className="min-w-0 truncate text-[12.5px] text-navy-100">{sub}</span>
      </div>
      <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col">{children}</div>
    </div>
  );
}
