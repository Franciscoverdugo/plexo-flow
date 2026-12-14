import { useEffect, useRef, useState } from "react";
import { getNodesBounds, useReactFlow } from "@xyflow/react";
import { Download, FileImage, FileText, FileType2, Globe2, Printer } from "lucide-react";
import PublicarComunidad from "./PublicarComunidad";
import { descargar, guardarBlob } from "../lib/api";

/**
 * Exportar el flujo: imagen PNG o SVG del lienzo (sin barras ni minimapa), PDF del diagrama en horizontal
 * y Word del procedimiento (el servidor arma el documento y le pega el diagrama).
 */
export default function Exportar({ flujoId, codigo, nombre, puedePublicar = false }: { flujoId: string | number; codigo: string; nombre: string; puedePublicar?: boolean }) {
  const [publicar, setPublicar] = useState(false);
  const rf = useReactFlow();
  const [abierto, setAbierto] = useState(false);
  const [ocupado, setOcupado] = useState("");
  const [error, setError] = useState("");
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [abierto]);

  const archivo = `${codigo} ${nombre}`.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 90);

  /** El lienzo completo a escala 1, sin importar el zoom ni lo que se ve en pantalla. */
  const opciones = () => {
    const nodos = rf.getNodes().filter((n) => !n.hidden);
    const piezas = nodos.filter((n) => n.type !== "carril");
    if (!piezas.length) throw new Error("El flujo está vacío.");
    const b = getNodesBounds(nodos), bp = getNodesBounds(piezas);
    const m = 40;
    const derecha = Math.min(b.x + b.width, bp.x + bp.width + 80);  // los carriles son muy anchos: se corta después de la última figura
    const width = Math.ceil(derecha - b.x + 2 * m), height = Math.ceil(b.height + 2 * m);
    const el = document.querySelector(".react-flow__viewport") as HTMLElement | null;
    if (!el) throw new Error("No encontré el lienzo.");
    const ratio = width * height > 12_000_000 ? 1 : 2;  // flujos enormes: sin duplicar pixeles para no agotar la memoria
    return {
      el, ratio, opts: {
        backgroundColor: "#ffffff", width, height, skipFonts: true, pixelRatio: ratio,
        style: { width: `${width}px`, height: `${height}px`, transform: `translate(${m - b.x}px, ${m - b.y}px) scale(1)` },
        filter: (n: HTMLElement) => !(n.classList?.contains("no-exportar") || n.classList?.contains("react-flow__handle")),
      },
    };
  };
  /** El lienzo solo dibuja lo que está en pantalla: se muestra todo un momento, se captura y se regresa la vista. */
  const conTodo = async <T,>(fn: () => Promise<T>): Promise<T> => {
    const antes = rf.getViewport();
    await rf.fitView({ padding: 0.02, duration: 0 });
    await new Promise((r) => setTimeout(r, 350));
    try { return await fn(); } finally { rf.setViewport(antes); }
  };
  const png = () => conTodo(async () => { const { el, opts } = opciones(); const { toBlob } = await import("html-to-image"); const b = await toBlob(el, opts); if (!b) throw new Error("No se pudo generar la imagen."); return b; });

  const hacer = async (que: string, fn: () => Promise<void>) => {
    setOcupado(que); setError("");
    try { await fn(); setAbierto(false); } catch (e: any) { setError(e?.message || "No se pudo exportar."); } finally { setOcupado(""); }
  };
  const acciones = [
    { id: "png", t: "Imagen PNG", d: "Para presentaciones y correos", I: FileImage, fn: async () => guardarBlob(await png(), `${archivo}.png`) },
    { id: "svg", t: "Imagen SVG", d: "Vectorial, se agranda sin perder nitidez", I: FileImage, fn: async () => {
      const u = await conTodo(async () => { const { el, opts } = opciones(); const { toSvg } = await import("html-to-image"); return toSvg(el, { ...opts, pixelRatio: 1 }); });
      guardarBlob(await (await fetch(u)).blob(), `${archivo}.svg`);
    } },
    { id: "pdf", t: "PDF del diagrama", d: "Hoja horizontal lista para imprimir", I: Printer, fn: async () => {
      const u = URL.createObjectURL(await png());
      const fr = document.createElement("iframe");
      fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
      document.body.appendChild(fr);
      const d = fr.contentDocument!;
      d.open();
      d.write(`<!doctype html><title>${archivo}</title><style>@page{size:landscape;margin:1cm}body{margin:0;font:11px sans-serif;color:#334155}
        img{max-width:100%;max-height:92vh;display:block;margin:0 auto}p{text-align:center}</style>
        <img src="${u}"><p>${archivo.replace(/</g, "&lt;")} · copia no controlada · ${new Date().toLocaleDateString()}</p>`);
      d.close();
      await new Promise<void>((ok) => { const im = d.querySelector("img")!; if (im.complete) ok(); else im.onload = () => ok(); });
      fr.contentWindow!.focus(); fr.contentWindow!.print();
      setTimeout(() => { fr.remove(); URL.revokeObjectURL(u); }, 60_000);
    } },
    { id: "word", t: "Word del procedimiento", d: "Documento .docx editable con el diagrama", I: FileType2, fn: async () => {
      const fd = new FormData();
      try { fd.append("diagrama", await png(), "diagrama.png"); } catch { /* sin diagrama si falla la imagen */ }
      await descargar(`/flujos/${flujoId}/word/`, fd, `${archivo}.docx`);
    } },
  ];

  return (
    <div className="relative" ref={caja}>
      <button className="btn btn-sm" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} aria-haspopup="menu" title="Exportar a PDF, Word o imagen">
        <Download size={14} /><span className="hidden xl:inline"> Exportar</span>
      </button>
      {abierto && (
        <div role="menu" className="absolute right-0 z-50 mt-1 w-72 rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
          {acciones.map(({ id, t, d, I, fn }) => (
            <button key={id} role="menuitem" disabled={!!ocupado} onClick={() => hacer(id, fn)}
              className="flex min-h-[48px] w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-slate-50 disabled:opacity-50">
              <I size={18} className="mt-0.5 shrink-0 text-navy" />
              <span><span className="block text-[13.5px] font-semibold text-slate-800">{ocupado === id ? "Generando…" : t}</span><span className="block text-[11.5px] text-slate-500">{d}</span></span>
            </button>
          ))}
          <a className="flex min-h-[44px] items-center gap-2.5 rounded-md px-2.5 text-[12.5px] text-navy hover:bg-slate-50" href={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/flujo/${flujoId}/documento`}>
            <FileText size={16} /> Procedimiento completo en PDF: ábrelo e imprime</a>
          {puedePublicar && (
            <button role="menuitem" onClick={() => { setAbierto(false); setPublicar(true); }} className="flex min-h-[48px] w-full items-start gap-2.5 rounded-md border-t border-slate-100 px-2.5 py-2 text-left hover:bg-slate-50">
              <Globe2 size={18} className="mt-0.5 shrink-0 text-emerald-700" />
              <span><span className="block text-[13.5px] font-semibold text-slate-800">Compartir en la comunidad</span><span className="block text-[11.5px] text-slate-500">Copia anónima que otras empresas pueden duplicar</span></span>
            </button>
          )}
          {error && <p className="px-2.5 pb-2 text-[12px] text-red-700">{error}</p>}
        </div>
      )}
      {publicar && <PublicarComunidad flujoId={flujoId} onClose={() => setPublicar(false)} />}
    </div>
  );
}
