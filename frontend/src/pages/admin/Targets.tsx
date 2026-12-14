import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, patch, post, rows } from "../../lib/api";
import { money } from "../../lib/format";
import { ErrorText, Field, Modal, Page } from "../../components/ui";

export default function Targets() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["ci-targets"], queryFn: () => get("/ci-targets/") });
  const [edit, setEdit] = useState<any>(null);
  const [err, setErr] = useState<any>(null);
  return (
    <Page title="Metas de mejora" subtitle="Metas anuales de mejora continua; el tablero las muestra como plan contra real."
      actions={<button className="btn btn-primary" onClick={() => setEdit({ year: new Date().getFullYear() + 1, savings_target: 0, hours_target: 0, kaizen_target: 0, currency: "USD" })}>Nuevo año</button>}>
      <section className="card">
        <table className="tbl">
          <thead><tr><th>Año</th><th className="text-right">Meta de ahorro</th><th className="text-right">Meta de horas</th><th className="text-right">Kaizens por cerrar</th></tr></thead>
          <tbody>{rows(q.data).map((t: any) => (
            <tr key={t.id} className="cursor-pointer" onClick={() => setEdit(t)}><td className="font-semibold">{t.year}</td><td className="text-right">{money(t.savings_target, t.currency)}</td><td className="text-right">{t.hours_target}</td><td className="text-right">{t.kaizen_target}</td></tr>
          ))}</tbody>
        </table>
      </section>
      {edit && (
        <Modal title={`Metas ${edit.year}`} onClose={() => setEdit(null)} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancelar</button><button className="btn btn-primary" onClick={async () => { try { edit.id ? await patch(`/ci-targets/${edit.id}/`, edit) : await post("/ci-targets/", edit); qc.invalidateQueries({ queryKey: ["ci-targets"] }); qc.invalidateQueries({ queryKey: ["dash-imp"] }); setEdit(null); } catch (e) { setErr(e); } }}>Guardar</button></>}>
          <ErrorText error={err} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Año"><input className="input" type="number" disabled={!!edit.id} value={edit.year} onChange={(e) => setEdit({ ...edit, year: +e.target.value })} /></Field>
            <Field label="Moneda"><select className="input" value={edit.currency} onChange={(e) => setEdit({ ...edit, currency: e.target.value })}><option>USD</option><option>MXN</option></select></Field>
            <Field label="Meta de ahorro"><input className="input" type="number" value={edit.savings_target} onChange={(e) => setEdit({ ...edit, savings_target: e.target.value })} /></Field>
            <Field label="Meta de horas liberadas"><input className="input" type="number" value={edit.hours_target} onChange={(e) => setEdit({ ...edit, hours_target: e.target.value })} /></Field>
            <Field label="Kaizens por cerrar"><input className="input" type="number" value={edit.kaizen_target} onChange={(e) => setEdit({ ...edit, kaizen_target: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </Page>
  );
}
