import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get, rows } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Page } from "../components/ui";
import ScorecardView from "../components/scorecard";
import { IndicatorSettings } from "./IndicatorPage";
import { useQueryClient } from "@tanstack/react-query";

/** Global process-control page: pick any process level; the scorecard rolls up everything below it. */
export default function ProcessControl() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const procs = useQuery({ queryKey: ["process-list"], queryFn: () => get("/processes/") });
  const list = rows(procs.data).sort((a: any, b: any) => a.level - b.level || a.code.localeCompare(b.code));
  const [pid, setPid] = useState<number | "">("");
  const [adding, setAdding] = useState(false);
  const def = list[0];
  const cur = pid || def?.id;
  const proc = list.find((p: any) => p.id === cur);
  return (
    <Page title="Control de procesos" subtitle="Tablero de indicadores por nivel de proceso (ISO 9001 9.1): ¿cada proceso está bajo control y en meta? Elige un nivel; incluye todos los subprocesos que tiene abajo."
      actions={<>
        <select className="input w-80" value={cur || ""} onChange={(e) => setPid(+e.target.value)}>
          {list.map((p: any) => <option key={p.id} value={p.id}>{"  ".repeat(p.level - 1)}{p.code} {p.name}</option>)}
        </select>
        {(me.is_ci_reviewer || me.role === "admin" || me.role === "owner") && cur && <button className="btn btn-primary" onClick={() => setAdding(true)}>Nuevo indicador</button>}
      </>}>
      {cur && <ScorecardView key={cur} processId={cur} title={proc?.name} />}
      {adding && proc && <IndicatorSettings initial={{ process: proc.id, name: "", code: "", area: "", sub_area: "", unit: "", direction: "up", kind: "monthly", lead_lag: "lagging", green_at: 100, amber_at: 90, first_judged_month: 1, decimals: 1, definition: "", limits_from: "" }} onClose={() => setAdding(false)} onSaved={() => qc.invalidateQueries({ queryKey: ["scorecard"] })} />}
    </Page>
  );
}
