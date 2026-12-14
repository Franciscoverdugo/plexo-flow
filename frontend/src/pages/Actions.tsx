import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, patch, qs, rows } from "../lib/api";
import { ACTION_STATUS, date } from "../lib/format";
import { Loading, Page } from "../components/ui";

export default function Actions() {
  const qc = useQueryClient();
  const [f, setF] = useState({ mine: "1", open: "1", overdue: "" });
  const q = useQuery({ queryKey: ["actions", f], queryFn: () => get("/actions/" + qs(f)) });
  const t = (k: keyof typeof f) => <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={f[k] === "1"} onChange={(e) => setF({ ...f, [k]: e.target.checked ? "1" : "" })} /> {k === "mine" ? "Solo mías" : k === "open" ? "Solo abiertas" : "Solo vencidas"}</label>;
  return (
    <Page title="Acciones" subtitle="Acciones de los Kaizens y de los planes PDCA de control de procesos." actions={<div className="flex gap-4">{t("mine")}{t("open")}{t("overdue")}</div>}>
      {q.isLoading ? <Loading /> : (
        <section className="card">
          <table className="tbl">
            <thead><tr><th>Acción</th><th>Kaizen</th><th>Proceso</th><th>Responsable</th><th>Fecha límite</th><th>Estado</th></tr></thead>
            <tbody>
              {rows(q.data).map((a: any) => (
                <tr key={a.id}>
                  <td>{a.description}</td>
                  <td><Link className="link" to={`/kaizen/${a.kaizen}`}>{a.kaizen_code}</Link><div className="text-xs text-slate-500">{a.kaizen_title}</div></td>
                  <td><Link className="link" to={`/processes/${a.process}`}>{a.process_code}</Link></td>
                  <td>{a.owner?.full_name || "—"}</td>
                  <td className={a.is_overdue ? "font-semibold text-red-700" : ""}>{date(a.due_date)}</td>
                  <td>
                    <select className="input w-auto py-0.5" value={a.status} onChange={async (e) => { await patch(`/actions/${a.id}/`, { status: e.target.value }); qc.invalidateQueries({ queryKey: ["actions"] }); }}>
                      {Object.entries(ACTION_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows(q.data).length && <div className="p-6 text-center text-slate-500">No hay acciones con estos filtros. Quita alguno para ver más.</div>}
        </section>
      )}
    </Page>
  );
}
