import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Camera, Check, ChevronLeft, Diamond, GripVertical, Pencil, Play, Plus, Timer, Video, X } from "lucide-react";
import { api, del, get, patch, post } from "../lib/api";
import { Asme, simbolo } from "../lib/asme";
import Presencia from "../components/Presencia";
import { ordenar } from "../lib/cuadricula";
import { num } from "../lib/format";
import { reducir } from "../lib/captura";

/**
 * Modo recorrido (fase 1): caminas el piso con el celular o la tableta y armas el flujo en el camino.
 * Cada paso: qué se hace (voz o texto), símbolo ASME, minutos (o cronómetro), VA/NNVA/NVA y hasta 3 fotos.
 * Queda en su área, una columna a la derecha del anterior y conectado a él. Al terminar: hoja de proceso y procedimiento.
 */
const SIMBOLOS = [
  { t: "paso", n: "Operación" }, { t: "transporte", n: "Transporte" }, { t: "inspeccion", n: "Inspección" },
  { t: "espera", n: "Espera" }, { t: "almacen", n: "Almacén" }, { t: "decision", n: "Decisión" },
];
const VALORES = [
  { v: "va", t: "VA", d: "agrega valor", c: "border-green-700 text-green-800", a: "bg-green-700 text-white border-green-700" },
  { v: "necesario", t: "NNVA", d: "necesario", c: "border-amber-700 text-amber-800", a: "bg-amber-700 text-white border-amber-700" },
  { v: "desperdicio", t: "NVA", d: "desperdicio", c: "border-red-700 text-red-800", a: "bg-red-700 text-white border-red-700" },
];
const AMIN: Record<string, number> = { min: 1, h: 60, d: 1440 };

type Form = { id?: string; detalle?: string; texto: string; tipo: string; minutos: string; valor: string; fotos: File[]; existentes: any[]; carril?: number | null; carrilAntes?: number | null; video?: File | null; responsable: string };
const vacio = (): Form => ({ texto: "", tipo: "paso", minutos: "", valor: "", fotos: [], existentes: [], video: null, responsable: "" });
const EXTREMO = (t: string) => t === "inicio" || t === "fin";

export default function Recorrido() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["flujo", id], queryFn: () => get(`/flujos/${id}/`) });
  const [area, setArea] = useState<number | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [ultimo, setUltimo] = useState<string | null>(null);
  const f = q.data;
  const carriles: any[] = f?.carriles || [];
  const pasos = useMemo(() => (f ? ordenar<any>(f.nodos, f.conexiones) : []), [f]);
  // Subproceso = los pasos de trabajo de un paso (lo que después redacta la IT); proceso = recorrido por área
  const esSub = !!f?.padre;
  const numero = new Map(pasos.map((n, i) => [n.id, i + 1]));
  const reales = pasos.filter((n) => n.tipo !== "inicio" && n.tipo !== "fin");
  const conPasos = carriles.filter((c) => reales.some((n) => n.carril === c.id));
  // solo las áreas por las que pasa el flujo, más la que está elegida (p. ej. un área nueva que todavía no tiene pasos)
  const areasVis = esSub ? [] : conPasos.length ? carriles.filter((c) => conPasos.includes(c) || c.id === area) : carriles;
  useEffect(() => {
    if (!f) return;
    if (carriles.some((c) => c.id === area)) return;  // el área elegida sigue existiendo: no se cambia
    const opciones = esSub ? carriles : (conPasos.length ? conPasos : carriles);
    if (opciones.length) setArea(opciones[0].id);
  }, [f]);  // eslint-disable-line react-hooks/exhaustive-deps
  const lista = esSub ? reales : reales.filter((n) => n.carril === area);
  const padre = esSub ? (f.ruta || [])[(f.ruta || []).length - 1] : null;
  const editar = (n: any) => setForm({ id: n.id, detalle: n.detalle || "", texto: n.texto, tipo: n.tipo, valor: n.valor || "", fotos: [], existentes: n.fotos || [], video: null,
    carril: n.carril, carrilAntes: n.carril, responsable: n.responsable || "",
    minutos: n.tiempo_trabajo != null ? String(+(n.tiempo_trabajo * (AMIN[f.unidad_tiempo] || 1)).toFixed(1)) : "" });
  const abrirDetalle = async (n: any) => {
    try {
      const sid = n.subflujo || (await post(`/nodos/${n.id}/subproceso/`)).id;
      nav(`/flujo/${sid}/recorrido`);
    } catch (e: any) { setError(e?.message || "No se pudo abrir el detalle del paso."); }
  };
  const nombreArea = (cid: number | null) => carriles.find((c) => c.id === cid)?.nombre;
  const refrescar = () => qc.invalidateQueries({ queryKey: ["flujo", id] });

  const nuevaArea = async () => {
    const n = prompt("Nombre del área o puesto (por ejemplo: Almacén, Corte, Calidad):");
    if (!n?.trim()) return;
    try {
      const c = await post("/carriles/", { flujo: Number(id), nombre: n.trim() });
      setArea(c.id);
      await refrescar();
    } catch (e: any) { setError(e?.message || "No se pudo agregar el área."); }
  };

  const guardar = async () => {
    if (!form) return;
    setError("");
    if (!form.texto.trim()) { setError("Escribe o dicta qué se hace en este paso."); return; }
    setGuardando(true);
    let pid: string | undefined = form.id;
    try {
      const unidad = AMIN[f.unidad_tiempo] || 1;
      const minutos = form.minutos.trim() === "" ? null : Number(form.minutos.replace(",", "."));
      if (minutos != null && Number.isNaN(minutos)) throw new Error("Escribe los minutos con número.");
      if (pid) {
        const cambios: any = EXTREMO(form.tipo) ? { texto: form.texto.trim() }
          : { texto: form.texto.trim(), tipo: form.tipo, valor: form.valor, responsable: form.responsable.trim(), detalle: (form.detalle || "").trim(), tiempo_trabajo: minutos == null ? null : +(minutos / unidad).toFixed(3) };
        if (form.carril && form.carril !== form.carrilAntes) cambios.carril = form.carril;
        await patch(`/nodos/${pid}/`, cambios);
        if (cambios.carril) await post(`/flujos/${id}/encarrilar/`);  // pasa a su nueva área, en su celda
      } else {
        let anterior: string | undefined = ultimo || undefined;
        if (!f.nodos.some((n: any) => n.tipo === "inicio")) {  // flujo nuevo: primero su inicio
          const ini = await post(`/flujos/${id}/recorrido/`, { carril: area, texto: "Inicio", tipo: "inicio", primero: true });
          anterior = ini.id;
        }
        const n = await post(`/flujos/${id}/recorrido/`, {
          carril: area, texto: form.texto.trim(), tipo: form.tipo, valor: form.valor, tiempo_min: minutos, anterior, responsable: form.responsable.trim(), detalle: (form.detalle || "").trim(),
        });
        pid = n.id;
        setUltimo(n.id);
        // ya existe: si la foto o el video fallan (wifi débil), «Guardar» otra vez reintenta solo lo que faltó, sin duplicar el paso
        setForm((x: any) => (x ? { ...x, id: n.id, carrilAntes: area, carril: area } : x));
      }
      if (form.fotos.length) {
        const fd = new FormData();
        form.fotos.forEach((x) => fd.append("fotos", x));
        await api(`/nodos/${pid}/fotos/`, { method: "POST", form: fd });
        setForm((x: any) => (x ? { ...x, fotos: [] } : x));
      }
      if (form.video) {
        const fd = new FormData();
        fd.append("video", form.video);
        await api(`/nodos/${pid}/video/`, { method: "POST", form: fd });
      }
      setForm(null);
      qc.invalidateQueries({ queryKey: ["puestos"] });
      await refrescar();
      setTimeout(() => document.getElementById(`p-${pid}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 200);
    } catch (e: any) {
      setError((e?.message || "No se pudo guardar. Revisa tu conexión.") + (pid ? " El paso sí quedó guardado: toca «Guardar paso» para reintentar la foto o el video." : ""));
    } finally {
      setGuardando(false);
    }
  };

  // Arrastrar un paso (asa ⋮⋮) para cambiarlo de lugar: se inserta después del paso donde lo sueltas; las flechas se reacomodan
  const [arrastre, setArrastre] = useState<{ id: string; despues: string | null } | null>(null);
  const iniciarArrastre = (e: React.PointerEvent, pid: string) => {
    e.preventDefault();
    let despues: string | null = null;
    setArrastre({ id: pid, despues: null });
    const mover = (ev: PointerEvent) => {
      if (ev.clientY < 90) window.scrollBy(0, -12); else if (ev.clientY > window.innerHeight - 110) window.scrollBy(0, 12);
      const filas = [...document.querySelectorAll<HTMLElement>("[data-paso]")];
      let elegido: string | null = null;
      for (const el of filas) {
        const r = el.getBoundingClientRect();
        if (ev.clientY > r.top + r.height / 2) elegido = el.dataset.paso || null;  // el último cuyo centro quedó arriba del dedo
      }
      despues = elegido;
      setArrastre({ id: pid, despues });
    };
    const soltar = async () => {
      document.removeEventListener("pointermove", mover);
      document.removeEventListener("pointerup", soltar);
      setArrastre(null);
      const i = pasos.findIndex((x) => x.id === pid);
      const antes = i > 0 ? pasos[i - 1].id : null;
      if (!despues || despues === pid || despues === antes) return;
      const destino = pasos.find((x) => x.id === despues);
      if (destino?.tipo === "fin") return;
      try { await post(`/nodos/${pid}/reordenar/`, { despues_de: despues }); await refrescar(); }
      catch (err: any) { setError(err?.message || "No se pudo mover."); }
    };
    document.addEventListener("pointermove", mover);
    document.addEventListener("pointerup", soltar);
  };

  const terminar = async () => {
    if (esSub && padre) { nav(`/flujo/${padre.id}/recorrido`); return; }
    try {
      if (pasos.length && !pasos.some((n) => n.tipo === "fin")) {
        // solo si de verdad terminó: si no, se ve la hoja sin agregar un «Fin» a la mitad del flujo
        if (confirm("¿Terminaste el recorrido completo? Se agrega el paso «Fin» y se abre la hoja de proceso.\n\nCancelar: solo ver la hoja, sin agregar el Fin.")) {
          await post(`/flujos/${id}/recorrido/`, { carril: area, texto: "Fin", tipo: "fin", anterior: ultimo || undefined });
          await refrescar();
        }
      }
      nav(`/flujo/${id}/hoja?rev=borrador`);
    } catch (e: any) { setError(e?.message || "No se pudo terminar. Revisa tu conexión."); }
  };

  if (!f) return <div className="p-6 text-slate-500">Cargando…</div>;
  const unidad = f.unidad_tiempo;
  return (
    <div className="flex min-h-[100dvh] flex-col bg-slate-50">
      <div className="sticky top-0 z-20 bg-navy text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="flex items-center gap-2 px-3 py-2.5">
          <Link to={padre ? `/flujo/${padre.id}/recorrido` : `/flujo/${id}`} className="grid h-10 w-10 place-items-center rounded hover:bg-white/10" aria-label="Volver"><ChevronLeft size={22} /></Link>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-wider text-navy-100">{esSub ? `Pasos de trabajo · ${padre?.nombre || ""}` : "Recorrido"}</div>
            <b className="block truncate text-[15px]">{esSub ? `${padre?.paso || f.nombre}` : f.nombre}</b>
          </div>
          {esSub && reales.length > 0 && <Link to={`/flujo/${id}/it?rev=borrador`} className="min-h-[40px] rounded-lg border-2 border-white/50 px-3 text-[14px] font-bold leading-[36px] text-white">IT</Link>}
          <Presencia flujoId={id!} modo="recorrido" />
          <button type="button" onClick={terminar} className="min-h-[40px] rounded-lg bg-gold px-3 text-[14px] font-bold text-slate-900">{esSub ? "Listo" : "Terminar"}</button>
        </div>
        {!esSub && <div className="flex gap-2 overflow-x-auto px-3 pb-2.5">
          {areasVis.map((c) => (
            <button key={c.id} type="button" onClick={() => setArea(c.id)}
              className={`min-h-[40px] shrink-0 rounded-full border-2 px-3.5 text-[14px] font-semibold ${area === c.id ? "border-gold bg-gold text-slate-900" : "border-white/40 text-white"}`}>{c.nombre}</button>
          ))}
          <button type="button" onClick={nuevaArea} className="min-h-[40px] shrink-0 rounded-full border-2 border-dashed border-white/50 px-3.5 text-[14px] font-semibold text-white">+ Área</button>
        </div>}
      </div>

      <div className="mx-auto w-full max-w-[720px] flex-1 space-y-2 p-3 pb-32">
        {error && !form && (
          <div role="alert" className="flex items-start justify-between gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-[14px] text-red-800">
            <span>{error}</span><button type="button" className="font-semibold underline" onClick={() => setError("")}>OK</button>
          </div>
        )}
        {lista.length === 0 && (
          <div className="rounded-xl border-2 border-dashed border-slate-300 bg-white p-4 text-[15px] text-slate-600">
            {esSub ? <>Registra lo que se hace en este paso, en orden: por ejemplo <i>«Colocar la tela en la mesa»</i>, <i>«Ejecutar el corte en la máquina 2»</i>. Cada uno con su tiempo, foto o video y si agrega valor. Con esto se redacta la instrucción de trabajo.</>
              : <>Esta área todavía no tiene pasos. Toca <b>+ Paso</b> para agregar uno, conectado al anterior.</>}
          </div>
        )}
        {!esSub && lista.length > 0 && <p className="px-1 text-[13px] text-slate-600">Toca un paso para documentar sus pasos de trabajo: qué se hace, tiempo, foto o video y valor.</p>}
        {lista.map((n) => (
          <div key={n.id} id={`p-${n.id}`} data-paso={n.id}
            className={`flex items-stretch gap-1 rounded-xl border bg-white ${arrastre?.id === n.id ? "opacity-40" : ""} ${arrastre && arrastre.despues === n.id ? "border-b-4 border-b-gold" : ""} ${n.id === ultimo ? "border-gold ring-2 ring-gold/40" : "border-slate-300"}`}>
            <span role="button" aria-label={`Mover ${n.texto}`} title="Arrastra para cambiar el orden"
              onPointerDown={(e) => iniciarArrastre(e, n.id)} className="grid w-9 flex-none cursor-grab touch-none place-items-center rounded-l-xl text-slate-400 active:bg-slate-100"><GripVertical size={20} /></span>

          <button type="button"
            onClick={() => esSub ? editar(n) : abrirDetalle(n)}
            className="grid min-w-0 flex-1 grid-cols-[34px_1fr_auto] items-center gap-2 p-2.5 pl-0 text-left">
            <span className="border border-navy text-center font-mono text-[12px] font-bold leading-[22px] text-navy">{esSub ? String(lista.indexOf(n) + 1) : String(numero.get(n.id)).padStart(2, "0")}</span>
            <span className="min-w-0">
              <span className="flex items-start gap-1.5 text-[15px] font-semibold leading-snug">{n.tipo === "decision" ? <Diamond size={15} /> : <Asme s={simbolo(n.tipo)} size={15} color="#111" />} <span className="line-clamp-2 break-words">{n.texto}</span></span>
              <span className="flex flex-wrap gap-x-2 text-[12.5px] text-slate-600">
                {!esSub && n.subflujo && <span className="font-semibold text-navy">▸ pasos de trabajo</span>}
                {n.responsable && <span>{n.responsable}</span>}
                {n.tiempo_trabajo != null && <span>· {num(n.tiempo_trabajo)} {unidad}</span>}
                {n.valor && <span className="font-bold">· {VALORES.find((v) => v.v === n.valor)?.t}</span>}
                {n.tipo !== "inicio" && n.tipo !== "fin" && !n.valor && <span className="text-amber-700">· falta VA/NNVA/NVA</span>}
              </span>
            </span>
            {n.fotos?.find((x: any) => x.tipo !== "video") ? <img src={n.fotos.find((x: any) => x.tipo !== "video").url} alt="" className="h-12 w-12 rounded object-cover" />
              : n.fotos?.length ? <span className="grid h-12 w-12 place-items-center rounded bg-slate-800 text-white"><Play size={16} /></span> : esSub ? <Pencil size={16} className="text-slate-400" /> : <ChevronLeft size={18} className="rotate-180 text-slate-400" />}
          </button>
          {!esSub && n.tipo !== "inicio" && n.tipo !== "fin" && (() => {
            const abiertos = f.nodos.filter((x: any) => x.sobre === n.id && x.tipo === "problema" && x.estado !== "resuelto").length;
            return (
              <Link to={`/flujo/${id}/paso/${n.id}?tab=findings&nuevo=1`} aria-label={`Reportar un finding en ${n.texto}`} title="Reportar un finding (foto, qué está mal y gravedad)"
                className={`relative grid w-12 flex-none place-items-center border-l border-slate-200 ${abiertos ? "bg-red-50 text-red-700" : "text-red-600"} active:bg-red-100`}>
                <AlertTriangle size={19} />
                {abiertos > 0 && <span className="absolute right-1 top-1 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-[18px] text-white">{abiertos}</span>}
              </Link>
            );
          })()}
          {!esSub && (
            <button type="button" onClick={() => editar(n)} aria-label={`Editar ${n.texto}`} title="Editar el paso"
              className="grid w-11 flex-none place-items-center rounded-r-xl border-l border-slate-200 text-slate-500 active:bg-slate-100"><Pencil size={17} /></button>
          )}
          </div>
        ))}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <button type="button" disabled={!area} onClick={() => { setError(""); setForm(vacio()); }}
          className="mx-auto flex min-h-[60px] w-full max-w-[720px] items-center justify-center gap-2 rounded-2xl bg-navy text-[18px] font-bold text-white shadow-lg disabled:opacity-50">
          <Plus size={24} /> {esSub ? "Paso de trabajo" : `Paso${area && nombreArea(area) ? ` en ${nombreArea(area)}` : ""}`}
        </button>
        {!area && <p className="mt-1 text-center text-[12.5px] text-slate-500">Primero agrega un área (+ Área).</p>}
      </div>

      {form && <Hoja areas={[]} form={form} setForm={setForm} guardar={guardar} guardando={guardando} error={error} unidad={unidad} area={nombreArea(area)}
        onQuitarFoto={async (fid) => { await del(`/fotos/${fid}/`); setForm({ ...form, existentes: form.existentes.filter((x) => x.id !== fid) }); refrescar(); }} />}
    </div>
  );
}

function Cronometro({ onMinutos }: { onMinutos: (m: string) => void }) {
  const [inicio, setInicio] = useState<number | null>(null);
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => {
    if (inicio == null) return;
    const t = setInterval(() => setAhora(Date.now()), 250);
    let lock: any = null;
    (navigator as any).wakeLock?.request?.("screen").then((l: any) => (lock = l)).catch(() => {});  // que no se apague la pantalla
    return () => { clearInterval(t); lock?.release?.(); };
  }, [inicio]);
  const seg = inicio != null ? Math.floor((ahora - inicio) / 1000) : 0;
  return inicio == null ? (
    <button type="button" onClick={() => { setInicio(Date.now()); setAhora(Date.now()); }} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border-2 border-navy bg-white px-3 font-bold text-navy">
      <Timer size={20} /> Cronómetro
    </button>
  ) : (
    <button type="button" onClick={() => { onMinutos(String(+(seg / 60).toFixed(1))); setInicio(null); }} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-red-700 px-3 font-mono text-[18px] font-bold text-white">
      ■ {String(Math.floor(seg / 60)).padStart(2, "0")}:{String(seg % 60).padStart(2, "0")}
    </button>
  );
}

function Hoja({ form, setForm, guardar, guardando, error, unidad, area, onQuitarFoto, areas }: {
  form: Form; setForm: (f: Form | null) => void; guardar: () => void; guardando: boolean; error: string; unidad: string; area?: string; onQuitarFoto: (id: number) => void; areas: any[];
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const extremo = EXTREMO(form.tipo);
  const puestos = useQuery({ queryKey: ["puestos"], queryFn: () => get<string[]>("/puestos/"), staleTime: 60_000 });
  const tieneVideo = form.existentes.some((x) => x.tipo === "video") || !!form.video;
  const previas = useMemo(() => form.fotos.map((x) => URL.createObjectURL(x)), [form.fotos]);
  useEffect(() => () => previas.forEach((u) => URL.revokeObjectURL(u)), [previas]);
  const total = form.existentes.filter((x) => x.tipo !== "video").length + form.fotos.length;
  const [avisoVideo, setAvisoVideo] = useState("");
  const elegirVideo = async (file?: File) => {
    if (!file) return;
    setAvisoVideo("");
    const dur = await new Promise<number>((res) => { const v = document.createElement("video"); v.preload = "metadata"; v.onloadedmetadata = () => { res(v.duration); URL.revokeObjectURL(v.src); }; v.onerror = () => res(0); v.src = URL.createObjectURL(file); });
    if (dur > 61) return setAvisoVideo(`El video dura ${Math.round(dur)} s; el máximo es 60 s.`);
    if (file.size > 50 * 1024 * 1024) return setAvisoVideo("El video pesa más de 50 MB; grábalo más corto.");
    setForm({ ...form, video: file });
  };
  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-slate-900/40">
      <div className="mt-auto max-h-[94dvh] overflow-y-auto rounded-t-2xl bg-white sm:mx-auto sm:mb-6 sm:w-full sm:max-w-[640px] sm:rounded-2xl" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <b className="text-[16px]">{form.id ? "Editar paso" : `Paso nuevo${area ? ` · ${area}` : ""}`}</b>
          {form.id && <Link to={`../paso/${form.id}`} relative="path" className="ml-auto mr-2 text-[13px] font-semibold text-navy underline">Findings</Link>}
          <button type="button" onClick={() => setForm(null)} aria-label="Cerrar" className="grid h-10 w-10 place-items-center rounded-full hover:bg-slate-100"><X size={20} /></button>
        </div>
        <div className="space-y-4 p-4">
          <div>
            <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">¿Qué se hace aquí?</div>
            <textarea ref={ref} rows={2} value={form.texto} onChange={(e) => setForm({ ...form, texto: e.target.value })} maxLength={300}
              placeholder="Ej.: Revisar el certificado de calidad del proveedor" className="w-full rounded-xl border-2 border-slate-400 p-3 text-[16px] focus:border-navy focus:outline-none" />
          </div>
          {form.id && areas.length > 1 && (
            <div>
              <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">Área</div>
              <div className="flex flex-wrap gap-2">
                {areas.map((c) => (
                  <button key={c.id} type="button" onClick={() => setForm({ ...form, carril: c.id })}
                    className={`min-h-[44px] rounded-full border-2 px-3.5 text-[14px] font-semibold ${form.carril === c.id ? "border-navy bg-navy text-white" : "border-slate-300 bg-white"}`}>{c.nombre}</button>
                ))}
              </div>
            </div>
          )}
          {!extremo && (<>
          <div>
            <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">Punto clave (opcional)</div>
            <input value={form.detalle || ""} onChange={(e) => setForm({ ...form, detalle: e.target.value })} maxLength={300}
              placeholder="Ej.: alinear la tela con la marca roja" className="min-h-[52px] w-full rounded-xl border-2 border-slate-400 px-3 text-[16px] focus:border-navy focus:outline-none" />
            <p className="mt-1 text-[12px] text-slate-500">Sale en la instrucción de trabajo debajo del paso.</p>
          </div>
          <div>
            <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">¿Quién lo hace? (puesto)</div>
            <input list="lista-puestos" value={form.responsable} onChange={(e) => setForm({ ...form, responsable: e.target.value })} maxLength={120}
              placeholder="Ej.: Almacenista, Operador de telar, Área de finanzas" className="min-h-[52px] w-full rounded-xl border-2 border-slate-400 px-3 text-[16px] focus:border-navy focus:outline-none" />
            <datalist id="lista-puestos">{(puestos.data || []).map((x) => <option key={x} value={x} />)}</datalist>
            <p className="mt-1 text-[12px] text-slate-500">Elige uno de la lista o escribe uno nuevo; queda para los siguientes pasos.</p>
          </div>
          <div>
            <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">Símbolo</div>
            <div className="grid grid-cols-3 gap-2">
              {SIMBOLOS.map((s) => (
                <button key={s.t} type="button" onClick={() => setForm({ ...form, tipo: s.t })}
                  className={`flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border-2 text-[13.5px] font-bold ${form.tipo === s.t ? "border-navy bg-navy text-white" : "border-slate-300 bg-white text-slate-800"}`}>
                  {s.t === "decision" ? <Diamond size={20} /> : <span aria-hidden><Asme s={simbolo(s.t)} size={20} color={form.tipo === s.t ? "#fff" : "#111"} /></span>}{s.n}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">Tiempo de trabajo (minutos)</div>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <input inputMode="decimal" value={form.minutos} onChange={(e) => setForm({ ...form, minutos: e.target.value })} placeholder="Ej.: 12"
                className="min-h-[52px] rounded-xl border-2 border-slate-400 px-3 text-[18px] focus:border-navy focus:outline-none" />
              <Cronometro onMinutos={(m) => setForm({ ...form, minutos: m })} />
            </div>
            {unidad !== "min" && <p className="mt-1 text-[12px] text-slate-500">El flujo está en {unidad === "h" ? "horas" : "días"}; se convierte solo.</p>}
          </div>
          <div>
            <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">¿Agrega valor?</div>
            <div className="grid grid-cols-3 gap-2">
              {VALORES.map((v) => (
                <button key={v.v} type="button" onClick={() => setForm({ ...form, valor: form.valor === v.v ? "" : v.v })}
                  className={`min-h-[60px] rounded-xl border-2 text-center font-bold ${form.valor === v.v ? v.a : `bg-white ${v.c}`}`}>
                  <span className="block text-[17px]">{v.t}</span><span className="text-[11.5px] font-semibold opacity-90">{v.d}</span>
                </button>
              ))}
            </div>
          </div>
          </>)}
          <div>
            <div className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">Fotos ({total}/3) y video · la primera foto sale en la hoja de proceso</div>
            <div className="flex flex-wrap gap-2">
              {form.existentes.map((x) => (
                <div key={x.id} className="relative">{x.tipo === "video" ? <span className="grid h-20 w-20 place-items-center rounded-lg bg-slate-800 text-white"><Play size={22} /></span> : <img src={x.url} alt="" className="h-20 w-20 rounded-lg object-cover" />}
                  <button type="button" aria-label="Quitar foto" onClick={() => onQuitarFoto(x.id)} className="absolute -right-2 -top-2 grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-white"><X size={15} /></button></div>
              ))}
              {previas.map((u, i) => (
                <div key={u} className="relative"><img src={u} alt="" className="h-20 w-20 rounded-lg object-cover" />
                  <button type="button" aria-label="Quitar foto" onClick={() => setForm({ ...form, fotos: form.fotos.filter((_, j) => j !== i) })} className="absolute -right-2 -top-2 grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-white"><X size={15} /></button></div>
              ))}
              {total < 3 && (
                <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-navy text-navy">
                  <Camera size={26} />
                  <input type="file" accept="image/*" capture="environment" className="hidden"
                    onChange={async (e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) { const r = await reducir(x); setForm({ ...form, fotos: [...form.fotos, r].slice(0, 3 - form.existentes.filter((y) => y.tipo !== "video").length) }); } }} />
                </label>
              )}
              {form.video && (
                <div className="relative"><span className="grid h-20 w-20 place-items-center rounded-lg bg-slate-800 text-center text-[11px] text-white"><Play size={20} />nuevo</span>
                  <button type="button" aria-label="Quitar video" onClick={() => setForm({ ...form, video: null })} className="absolute -right-2 -top-2 grid h-8 w-8 place-items-center rounded-full bg-slate-900 text-white"><X size={15} /></button></div>
              )}
              {!tieneVideo && (
                <label className="grid h-20 w-20 cursor-pointer place-items-center rounded-lg border-2 border-dashed border-navy text-center text-[11px] font-semibold text-navy">
                  <span><Video size={24} className="mx-auto" />60 s</span>
                  <input type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; elegirVideo(x); }} />
                </label>
              )}
            </div>
            {avisoVideo && <p className="mt-1 text-[13px] text-red-700">{avisoVideo}</p>}
          </div>
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-[14px] text-red-800">{error}</p>}
          <button type="button" disabled={guardando} onClick={guardar} className="flex min-h-[58px] w-full items-center justify-center gap-2 rounded-2xl bg-navy text-[18px] font-bold text-white disabled:opacity-60">
            <Check size={22} /> {guardando ? "Guardando…" : form.id ? "Guardar cambios" : "Guardar paso"}
          </button>
        </div>
      </div>
    </div>
  );
}
