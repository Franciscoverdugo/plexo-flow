import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get, rows } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Loading, Page } from "../components/ui";
import { DocTable, NewDocModal } from "../components/documents";

export default function Documents() {
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ["documents", "all", search], queryFn: () => get(`/documents/${search ? `?search=${encodeURIComponent(search)}` : ""}`) });
  return (
    <Page title="Documentos controlados" subtitle="SOPs, instrucciones de trabajo y formatos (ISO 9001 7.5). Solo las versiones aprobadas están vigentes; las anteriores se guardan como obsoletas."
      actions={<input className="input w-64" placeholder="Buscar por código o título" value={search} onChange={(e) => setSearch(e.target.value)} />}>
      {q.isLoading ? <Loading /> : <DocTable docs={rows(q.data)} showProcess canManage={() => can("owner")} onNew={() => setCreating(true)} />}
      {creating && <NewDocModal onClose={() => setCreating(false)} />}
    </Page>
  );
}
