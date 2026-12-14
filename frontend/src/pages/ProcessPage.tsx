import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { API, get, rows } from "../lib/api";
import { useAuth } from "../lib/auth";
import { CATEGORIES, date } from "../lib/format";
import { Badge, Loading, Page, Tabs } from "../components/ui";
import { KaizenTable, NewKaizenModal } from "../components/kaizen";
import { DocTable, NewDocModal } from "../components/documents";
import FlowTab from "./process/FlowTab";
import FailuresTab from "./process/FailuresTab";
import MetricsTab from "./process/MetricsTab";
import RevisionsTab from "./process/RevisionsTab";
import DetailsTab from "./process/DetailsTab";
import ScorecardView from "../components/scorecard";
import { useEffect, useState } from "react";

export default function ProcessPage() {
  const { id } = useParams();
  const { me, can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get("tab") || "flow";
  const setTab = (t: string) => setSp({ tab: t });
  const [newKz, setNewKz] = useState(false);
  const [newDoc, setNewDoc] = useState(false);
  useEffect(() => { if (tab === "documents" && sp.get("node")) setNewDoc(true); }, [tab, sp]);
  const q = useQuery({ queryKey: ["process", id], queryFn: () => get(`/processes/${id}/`) });
  const proc = q.data;
  const approved = proc?.revisions?.find((r: any) => r.state === "approved");
  const latest = approved || proc?.revisions?.[0];
  const content = useQuery({ queryKey: ["revision", latest?.id], queryFn: () => get(`/revisions/${latest.id}/`), enabled: !!latest });
  const kaizens = useQuery({ queryKey: ["kaizens", { tree: id }], queryFn: () => get(`/kaizens/?tree=${id}`), enabled: me.authenticated && tab === "kaizen" });
  const docs = useQuery({ queryKey: ["documents", proc?.id], queryFn: () => get(`/documents/?process=${proc.id}`), enabled: !!proc && tab === "documents" });
  if (q.isLoading || !proc) return <Loading />;
  const nodes = (content.data?.content?.asis?.nodes || []).filter((n: any) => ["process", "decision", "inventory", "transport", "inspect"].includes(n.type));
  const authed = me.authenticated;
  const tabs = [
    { id: "flow", label: "SIPOC y flujo" },
    ...(authed ? [{ id: "failures", label: `Fallas y PFMEA${proc.open_failures ? ` (${proc.open_failures})` : ""}` }, { id: "kaizen", label: `Kaizen${proc.open_kaizens ? ` (${proc.open_kaizens})` : ""}` }] : []),
    { id: "documents", label: "SOP / documentos" },
    ...(authed ? [{ id: "control", label: "Control del proceso" }, { id: "metrics", label: "Métricas" }] : []),
    { id: "revisions", label: "Revisiones y evolución" },
    { id: "details", label: "Detalles e interfaces" },
  ];
  return (
    <Page
      title={<span>{proc.code} · {proc.name}</span>}
      subtitle={
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1">
            <Link className="link" to="/processes">Catálogo</Link>
            {proc.ancestors.map((a: any) => <span key={a.id} className="flex items-center gap-1"><ChevronRight size={13} /><Link className="link" to={`/processes/${a.id}`}>{a.code} {a.name}</Link></span>)}
          </span>
          <span>·</span><span>N{proc.level} · {CATEGORIES[proc.category]}</span>
          <span>·</span><span>Responsable: {proc.owner?.full_name || "—"}</span>
          {approved ? <Badge tone="green">Rev. {approved.number} aprobada · próxima revisión {date(approved.next_review_date)}</Badge> : <Badge tone="amber">Sin revisión aprobada</Badge>}
        </div>
      }
    >
      {proc.children.length > 0 && tab === "flow" && (
        <div className="no-print mb-3 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-slate-500">Subprocesos:</span>
          {proc.children.map((c: any) => <Link key={c.id} to={`/processes/${c.id}`} className="rounded border border-navy-100 bg-navy-50 px-2 py-0.5 text-navy hover:bg-navy-100">{c.code} {c.name}</Link>)}
        </div>
      )}
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === "flow" && <FlowTab key={proc.id} proc={proc} />}
      {tab === "failures" && <FailuresTab proc={proc} content={content.data?.content} />}
      {tab === "kaizen" && (
        <section className="card">
          <div className="card-h">
            <span>Kaizens de este proceso y sus subprocesos</span>
            <div className="flex gap-2 font-normal">
              <a className="btn btn-sm" href={`${API}/kaizens/deck/?tree=${proc.id}&title=${encodeURIComponent(`${proc.code} ${proc.name} - Reporte de Kaizen`)}`}>Descargar reporte (PPT)</a>
              <button className="btn btn-primary btn-sm" onClick={() => setNewKz(true)}>Nuevo Kaizen</button>
            </div>
          </div>
          <div className="overflow-x-auto"><KaizenTable items={rows(kaizens.data)} /></div>
        </section>
      )}
      {tab === "documents" && <DocTable docs={rows(docs.data)} canManage={() => can("admin") || proc.owner?.id === me.id } onNew={() => setNewDoc(true)} />}
      {tab === "control" && <ScorecardView key={proc.id} processId={proc.id} title={proc.name} />}
      {tab === "metrics" && <MetricsTab proc={proc} />}
      {tab === "revisions" && <RevisionsTab proc={proc} />}
      {tab === "details" && <DetailsTab key={proc.id + proc.updated_at} proc={proc} />}
      {newKz && <NewKaizenModal process={proc} onClose={() => setNewKz(false)} />}
      {newDoc && <NewDocModal processId={proc.id} nodes={nodes} initialNode={sp.get("node")} onClose={() => setNewDoc(false)} />}
    </Page>
  );
}
