import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get, qs, rows } from "../../lib/api";
import { dateTime } from "../../lib/format";
import { Loading, Page } from "../../components/ui";

export default function Audit() {
  const [search, setSearch] = useState("");
  const q = useQuery({ queryKey: ["audit", search], queryFn: () => get("/audit/" + qs({ search, limit: 500 })) });
  return (
    <Page title="Bitácora de auditoría" subtitle="Registro de quién hizo qué y cuándo (ISO 9001 7.5.3). Solo se agregan entradas; no se pueden editar ni eliminar."
      actions={<input className="input w-72" placeholder="Buscar usuario, acción o registro" value={search} onChange={(e) => setSearch(e.target.value)} />}>
      {q.isLoading ? <Loading /> : (
        <section className="card overflow-x-auto">
          <table className="tbl text-[12.5px]">
            <thead><tr><th>Cuándo</th><th>Usuario</th><th>Acción</th><th>Registro</th><th>Cambios</th><th>IP</th></tr></thead>
            <tbody>{rows(q.data).map((e: any) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap">{dateTime(e.at)}</td><td>{e.username}</td><td className="font-mono text-xs">{e.action}</td><td>{e.object_type} · {e.object_repr}</td>
                <td className="max-w-[480px] break-words font-mono text-[11px] text-slate-600">{e.changes && Object.keys(e.changes).length ? JSON.stringify(e.changes).slice(0, 400) : ""}</td><td className="text-xs">{e.ip}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </Page>
  );
}
