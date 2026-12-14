import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { get, post, rows } from "../lib/api";
import { useAuth } from "../lib/auth";
import { CATEGORIES, date } from "../lib/format";
import { Badge, Card, ErrorText, Field, Loading, Modal, Page } from "../components/ui";

type Node = any;

function Status({ p }: { p: Node }) {
  return (
    <span className="flex flex-wrap gap-1">
      {p.approved_revision ? <Badge tone="green">Rev. {p.approved_revision.number} aprobada</Badge> : <Badge tone="amber">Sin aprobar</Badge>}
      {p.working_revision && <Badge tone={p.working_revision.state === "in_review" ? "blue" : "amber"}>Rev. {p.working_revision.number} {p.working_revision.state === "in_review" ? "en revisión" : "borrador"}</Badge>}
    </span>
  );
}

function TreeRow({ p, depth, open, toggle }: { p: Node; depth: number; open: Record<number, boolean>; toggle: (id: number) => void }) {
  const isOpen = open[p.id] ?? depth < 1;
  const overdue = p.next_review_date && p.next_review_date < new Date().toISOString().slice(0, 10);
  return (
    <>
      <tr>
        <td>
          <div className="flex items-center" style={{ paddingLeft: depth * 20 }}>
            {p.children.length ? (
              <button className="mr-1 text-slate-500" onClick={() => toggle(p.id)}>{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
            ) : <span className="mr-1 inline-block w-[15px]" />}
            <Link className="link font-medium" to={`/processes/${p.id}`}>{p.code}</Link>
            <span className="ml-2">{p.name}</span>
          </div>
        </td>
        <td>N{p.level}</td>
        <td>{p.owner?.full_name || "—"}</td>
        <td><Status p={p} /></td>
        <td className={overdue ? "font-semibold text-red-700" : ""}>{date(p.next_review_date)}</td>
        <td className="text-right tabular-nums">{p.open_failures || ""}</td>
        <td className="text-right tabular-nums">{p.open_kaizens || ""}</td>
      </tr>
      {isOpen && p.children.map((c: Node) => <TreeRow key={c.id} p={c} depth={depth + 1} open={open} toggle={toggle} />)}
    </>
  );
}

export function NewProcessModal({ parent, onClose }: { parent?: Node; onClose: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [f, setF] = useState({ name: "", category: parent?.category || "core", purpose: "", area: "" });
  const [err, setErr] = useState<any>(null);
  const save = async () => {
    try {
      const p = await post("/processes/", { ...f, parent: parent?.id ?? null });
      qc.invalidateQueries({ queryKey: ["tree"] });
      onClose();
      nav(`/processes/${p.id}`);
    } catch (e) {
      setErr(e);
    }
  };
  return (
    <Modal title={parent ? `Nuevo subproceso de ${parent.code}` : "Nuevo macroproceso"} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!f.name} onClick={save}>Crear</button></>}>
      <ErrorText error={err} />
      <div className="space-y-3">
        <Field label="Nombre"><input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        {!parent && (
          <Field label="Categoría">
            <select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        )}
        <Field label="Área"><input className="input" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></Field>
        <Field label="Propósito / alcance"><textarea className="input" rows={3} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></Field>
        <p className="text-xs text-slate-500">La revisión 1 se crea como borrador. Edita el SIPOC y el flujo, y luego envíala a aprobación.</p>
      </div>
    </Modal>
  );
}

export default function Processes() {
  const { can, me } = useAuth();
  const q = useQuery({ queryKey: ["tree"], queryFn: () => get<Node[]>("/processes/tree/") });
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [creating, setCreating] = useState(false);
  if (q.isLoading) return <Loading />;
  const roots = rows<Node>(q.data);
  const band = (cat: string) => roots.filter((r) => r.category === cat);
  return (
    <Page title="Catálogo de procesos" subtitle="Mapa de procesos nivel 0 (ISO 9001 4.4). Haz clic en un proceso para ver su SIPOC, diagrama de carriles y subprocesos."
      actions={can("owner") && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={15} /> Nuevo macroproceso</button>}>
      <Card className="mb-4" bodyClass="p-5">
        <div className="flex items-stretch gap-4">
          <div className="hidden w-24 shrink-0 items-center justify-center rounded bg-slate-100 text-center text-xs font-semibold text-slate-600 sm:flex [writing-mode:vertical-rl] rotate-180">Requisitos del cliente</div>
          <div className="flex-1 space-y-4">
            {["management", "core", "support"].map((cat) => (
              <div key={cat}>
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{CATEGORIES[cat]}</div>
                <div className="flex flex-wrap gap-2">
                  {band(cat).map((p) => (
                    <Link key={p.id} to={`/processes/${p.id}`}
                      className={`group min-w-[200px] flex-1 px-5 py-3 text-white transition hover:brightness-110 ${cat === "core" ? "bg-navy [clip-path:polygon(0_0,calc(100%-18px)_0,100%_50%,calc(100%-18px)_100%,0_100%,18px_50%)]" : cat === "management" ? "rounded bg-[#2E6DA4]" : "rounded bg-slate-500"}`}>
                      <div className="text-[11px] opacity-80">{p.code} · {p.children.length} subprocesos</div>
                      <div className="font-semibold">{p.name}</div>
                    </Link>
                  ))}
                  {!band(cat).length && <div className="text-[13px] text-slate-400">Todavía no hay</div>}
                </div>
              </div>
            ))}
          </div>
          <div className="hidden w-24 shrink-0 items-center justify-center rounded bg-slate-100 text-center text-xs font-semibold text-slate-600 sm:flex [writing-mode:vertical-rl]">Satisfacción del cliente</div>
        </div>
      </Card>
      <Card title="Árbol de procesos" bodyClass="p-0 overflow-x-auto">
        <table className="tbl">
          <thead><tr><th>Proceso</th><th>Nivel</th><th>Responsable</th><th>Estado</th><th>Próxima revisión</th><th className="text-right">Fallas abiertas</th><th className="text-right">Kaizens abiertos</th></tr></thead>
          <tbody>{roots.map((p) => <TreeRow key={p.id} p={p} depth={0} open={open} toggle={(id) => setOpen((o) => ({ ...o, [id]: !(o[id] ?? true) }))} />)}</tbody>
        </table>
        {!me.authenticated && <div className="p-3 text-xs text-slate-500">Vista de invitado: solo se muestran los procesos aprobados.</div>}
      </Card>
      {creating && <NewProcessModal onClose={() => setCreating(false)} />}
    </Page>
  );
}
