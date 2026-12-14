import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, LayoutTemplate, Plus, Search } from "lucide-react";
import { get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dateTime } from "../lib/format";
import { ErrorText, Loading } from "../components/ui";

const NOTAS = new Set(["problema", "documento", "nota"]);

/** Miniatura SVG del flujo (bandas, flechas y piezas) a partir de los datos mínimos del servidor. */
function Miniatura({ m }: { m: { n: [number, number, string][]; c: [number, number][]; b: [number, number][] } }) {
  if (!m?.n?.length) return <div className="flex h-full items-center justify-center text-[12px] text-slate-400">Vacío</div>;
  const xs = m.n.map((n) => n[0]), ys = m.n.map((n) => n[1]).concat(m.b.flatMap(([y, h]) => [y, y + h]));
  const x0 = Math.min(...xs) - 60, x1 = Math.max(...xs) + 260, y0 = Math.min(...ys) - 40, y1 = Math.max(...ys) + 120;
  const color = (t: string) => (t === "problema" ? "#ef4444" : t === "documento" ? "#38bdf8" : t === "nota" ? "#facc15" : t === "inicio" ? "#059669" : "#1a365d");
  return (
    <svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} className="h-full w-full" preserveAspectRatio="xMidYMid meet" aria-hidden>
      {m.b.map(([y, h], i) => <rect key={i} x={x0} y={y} width={x1 - x0} height={h} fill={i % 2 ? "#ffffff" : "#f1f5f9"} />)}
      {m.c.map(([a, b], i) => <line key={i} x1={m.n[a][0] + 100} y1={m.n[a][1] + 25} x2={m.n[b][0] + 100} y2={m.n[b][1] + 25} stroke="#94a3b8" strokeWidth={6} />)}
      {m.n.map(([x, y, t], i) => (
        <rect key={i} x={x} y={y} width={NOTAS.has(t) ? 180 : t === "decision" ? 110 : 200} height={NOTAS.has(t) ? 60 : t === "decision" ? 110 : 56} rx={t === "inicio" || t === "fin" ? 28 : 8}
          fill={NOTAS.has(t) ? color(t) : "#fff"} stroke={color(t)} strokeWidth={8} opacity={NOTAS.has(t) ? 0.7 : 1} />
      ))}
    </svg>
  );
}

export default function Lienzos() {
  const { me, can } = useAuth();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["flujos", me.organization?.id], queryFn: () => get<any[]>("/flujos/") });
  const tpl = useQuery({ queryKey: ["plantillas"], queryFn: () => get<any[]>("/flujos/plantillas/") });
  const [buscar, setBuscar] = useState("");
  const [area, setArea] = useState("");
  const [nombre, setNombre] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<any>(null);
  const areas = useMemo(() => Array.from(new Set((q.data || []).map((f) => f.area).filter(Boolean))).sort(), [q.data]);
  const lista = (q.data || []).filter((f) => (!area || f.area === area) && (!buscar || `${f.nombre} ${f.descripcion}`.toLowerCase().includes(buscar.toLowerCase())));
  const crear = async (clave?: string) => {
    setErr(null); setBusy(clave || "vacio");
    try {
      const f = clave ? await post("/flujos/plantillas/", { clave }) : await post("/flujos/", { nombre: nombre || "Flujo sin nombre" });
      nav(`/flujo/${f.id}`);
    } catch (e) { setErr(e); } finally { setBusy(null); }
  };
  return (
    <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 sm:py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="brand text-[22px] font-bold text-navy sm:text-[24px]">Tus flujos</h1>
          <p className="text-[13px] text-slate-500">{me.organization?.name} · mapea cómo trabaja tu empresa, encuentra dónde se pierde el tiempo y documéntalo.</p>
        </div>
        {can("editor") && (
          <div className="flex w-full gap-2 sm:w-auto">
            <input className="input min-w-0 flex-1 sm:w-64 sm:flex-none" placeholder="Nombre del flujo nuevo" value={nombre} onChange={(e) => setNombre(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && crear()} />
            <button className="btn btn-gold whitespace-nowrap" disabled={!!busy} onClick={() => crear()}><Plus size={15} /> Flujo en blanco</button>
          </div>
        )}
      </div>
      <ErrorText error={err} />

      {can("editor") && !!tpl.data?.length && (
        <div className="mb-6">
          <div className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-slate-500"><LayoutTemplate size={14} /> Empezar desde una plantilla</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tpl.data.map((t) => (
              <button key={t.clave} disabled={!!busy} onClick={() => crear(t.clave)}
                className="card p-3 text-left transition hover:border-gold hover:shadow disabled:opacity-60">
                <div className="text-[13.5px] font-semibold text-navy">{t.nombre}</div>
                <div className="mt-0.5 text-[11.5px] text-slate-500">{t.area}</div>
                <div className="mt-1 line-clamp-2 text-[12px] text-slate-600">{t.descripcion}</div>
                {busy === t.clave && <div className="mt-1 text-[11.5px] text-gold-600">Creando…</div>}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-72"><Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
          <input className="input pl-8" placeholder="Buscar flujo…" value={buscar} onChange={(e) => setBuscar(e.target.value)} aria-label="Buscar flujo" /></div>
        {!!areas.length && (
          <select className="input w-48" value={area} onChange={(e) => setArea(e.target.value)} aria-label="Filtrar por área">
            <option value="">Todas las áreas</option>{areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
        <span className="text-[12px] text-slate-400">{lista.length} flujo(s)</span>
      </div>

      {q.isLoading ? <Loading /> : !lista.length ? (
        <div className="card p-10 text-center text-[13.5px] text-slate-500">{q.data?.length ? "Ningún flujo coincide con la búsqueda." : "Todavía no hay flujos. Empieza con una plantilla o un flujo en blanco."}</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {lista.map((f) => (
            <Link key={f.id} to={`/flujo/${f.id}`} className="card group block overflow-hidden transition hover:border-navy hover:shadow-md">
              <div className="h-36 border-b border-slate-100 bg-slate-50 p-2"><Miniatura m={f.miniatura} /></div>
              <div className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="brand text-[15px] font-bold leading-tight text-navy group-hover:underline">{f.nombre}</div>
                  {f.problemas_abiertos > 0 && <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700"><AlertTriangle size={11} />{f.problemas_abiertos}</span>}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11.5px] text-slate-400">
                  <span>{f.area || "Sin área"} · {f.pasos} pasos</span><span>{dateTime(f.updated_at)}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
