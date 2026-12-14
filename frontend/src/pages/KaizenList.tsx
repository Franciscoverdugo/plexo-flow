import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API, get, qs, rows } from "../lib/api";
import { KINDS, REVIEW, STAGES } from "../lib/format";
import { Loading, Page } from "../components/ui";
import { KaizenTable } from "../components/kaizen";

export default function KaizenList() {
  const [f, setF] = useState({ stage: "", kind: "", review_status: "", search: "" });
  const q = useQuery({ queryKey: ["kaizens", f], queryFn: () => get("/kaizens/" + qs(f)) });
  const items = rows(q.data);
  const s = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <Page title="Kaizen y proyectos de mejora" subtitle="Todas las mejoras de todos los procesos. Cualquiera puede proponer una; un Black Belt la revisa y valida los ahorros."
      actions={<a className="btn" href={`${API}/kaizens/deck/` + qs({ ...f, title: "Reporte de Kaizen" })}>Descargar reporte (PPT)</a>}>
      <div className="no-print mb-3 flex flex-wrap gap-2">
        <input className="input w-64" placeholder="Buscar por código, título o problema" value={f.search} onChange={s("search")} />
        <select className="input w-auto" value={f.stage} onChange={s("stage")}><option value="">Todas las etapas</option>{Object.entries(STAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="input w-auto" value={f.kind} onChange={s("kind")}><option value="">Todos los tipos</option>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select className="input w-auto" value={f.review_status} onChange={s("review_status")}><option value="">Cualquier estado de revisión</option>{Object.entries(REVIEW).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <span className="self-center text-[13px] text-slate-500">{items.length} registros</span>
      </div>
      <section className="card overflow-x-auto">{q.isLoading ? <Loading /> : <KaizenTable items={items} />}</section>
    </Page>
  );
}
