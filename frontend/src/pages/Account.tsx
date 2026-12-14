import { SelectorIdioma, useI18n } from "../lib/i18n";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BASE, del, get, post } from "../lib/api";
import { useAuth } from "../lib/auth";
import { BELTS, copiar, dateTime, ROLES } from "../lib/format";
import { Card, ErrorText, Field, Page } from "../components/ui";

export default function Account() {
  const { t } = useI18n();
  const { me } = useAuth();
  const [f, setF] = useState({ current_password: "", new_password: "", confirm: "" });
  const [err, setErr] = useState<any>(null);
  const [ok, setOk] = useState(false);
  const save = async () => {
    setErr(null); setOk(false);
    if (f.new_password !== f.confirm) return setErr(new Error("Las contraseñas nuevas no coinciden."));
    try { await post("/auth/password/", f); setOk(true); setF({ current_password: "", new_password: "", confirm: "" }); } catch (e) { setErr(e); }
  };
  return (
    <Page title="Mi cuenta">
      <div className="grid max-w-4xl gap-4 md:grid-cols-2">
        <Card title="Perfil">
          <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-[13px]">
            <dt className="text-slate-500">Correo</dt><dd>{me.username}</dd>
            <dt className="text-slate-500">Empresa</dt><dd>{me.organization?.name}</dd>
            <dt className="text-slate-500">Nombre</dt><dd>{me.full_name}</dd>
            <dt className="text-slate-500">Rol</dt><dd>{ROLES[me.role]}</dd>
            <dt className="text-slate-500">Cinta</dt><dd>{BELTS[me.belt || ""]}{me.is_ci_reviewer && " (revisa mejoras)"}</dd>
          </dl>
        </Card>
        <Card title="Cambiar contraseña">
          <ErrorText error={err} />
          {ok && <div className="mb-3 text-[13px] text-green-700">Contraseña cambiada.</div>}
          <div className="space-y-3">
            <Field label="Contraseña actual"><input className="input" type="password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} /></Field>
            <Field label="Contraseña nueva" hint="Mínimo 15 caracteres. Una frase de varias palabras es fácil de recordar y difícil de adivinar."><input className="input" type="password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} /></Field>
            <Field label="Repite la contraseña nueva"><input className="input" type="password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
            <button className="btn btn-primary" disabled={!f.current_password || !f.new_password} onClick={save}>Cambiar contraseña</button>
          </div>
        </Card>
      </div>
      <Card title="Idioma · Language" className="mt-4">
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-600">
          <SelectorIdioma />
          <span>{t("La app y los documentos que generes (procedimientos, hojas de proceso, IT) en tu idioma.", "The app and the documents you generate (procedures, process sheets, work instructions) in your language.")}</span>
        </div>
      </Card>
      <Card title="Conectar Claude" className="mt-4">
        <p className="text-[13px] text-slate-600">Usa Claude para crear y analizar flujos con lenguaje natural (servidor MCP de Plexo Flow).</p>
        <Link to="/claude" className="btn btn-sm mt-2">Configurar Conectar Claude</Link>
      </Card>
    </Page>
  );
}

/** Tokens personales para conectar Claude (MCP) o usar la API. */
export function TokensClaude() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["tokens"], queryFn: () => get<any[]>("/auth/tokens/") });
  const [nombre, setNombre] = useState("Claude en mi computadora");
  const [nuevo, setNuevo] = useState<string | null>(null);
  const [err, setErr] = useState<any>(null);
  const crear = async () => {
    setErr(null);
    try { const r = await post("/auth/tokens/", { nombre }); setNuevo(r.token); qc.invalidateQueries({ queryKey: ["tokens"] }); } catch (e) { setErr(e); }
  };
  const revocar = async (id: number) => { await del(`/auth/tokens/${id}/`); qc.invalidateQueries({ queryKey: ["tokens"] }); };
  const comando = `claude mcp add plexo --env PLEXO_TOKEN=${nuevo || "plx_…"} --env PLEXO_URL=${window.location.origin}${BASE} -- <ruta>/.venv/bin/python <ruta>/mcp/plexo_mcp.py`;
  return (
    <div className="mt-4 max-w-4xl">
      <Card title="Tokens para Claude">
        <p className="mb-3 text-[13px] text-slate-600">
          Con un token, Claude puede leer y editar tus flujos del lienzo (listar, crear pasos, conectar, anotar problemas y documentos).
          Solo accede a las empresas donde eres miembro y con tu mismo rol. Puedes revocarlo cuando quieras.
        </p>
        <ErrorText error={err} />
        <div className="flex gap-2">
          <input className="input min-w-0 flex-1 sm:max-w-sm" value={nombre} onChange={(e) => setNombre(e.target.value)} />
          <button className="btn btn-gold" disabled={!nombre} onClick={crear}>Crear token</button>
        </div>
        {nuevo && (
          <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-[13px]">
            <b>Cópialo ahora: no se vuelve a mostrar.</b>
            <div className="mt-2 flex gap-2"><code className="flex-1 break-all rounded bg-white px-2 py-1">{nuevo}</code>
              <button className="btn btn-sm" onClick={() => copiar(nuevo)}>Copiar</button></div>
            <div className="mt-3 text-slate-600">Para agregarlo a Claude Code:</div>
            <div className="mt-1 flex gap-2"><code className="flex-1 break-all rounded bg-white px-2 py-1 text-[12px]">{comando}</code>
              <button className="btn btn-sm" onClick={() => copiar(comando)}>Copiar</button></div>
            <div className="mt-1 text-[12px] text-slate-500">Cambia &lt;ruta&gt; por la carpeta donde está Plexo Flow en tu computadora (ver docs/MCP.md).</div>
          </div>
        )}
        {!!q.data?.length && (
          <div className="mt-4 overflow-x-auto"><table className="tbl">
            <thead><tr><th>Nombre</th><th>Empieza con</th><th>Creado</th><th>Último uso</th><th /></tr></thead>
            <tbody>{q.data.map((t) => (
              <tr key={t.id}><td>{t.nombre}</td><td><code>{t.inicio}…</code></td><td>{dateTime(t.creado)}</td><td>{t.ultimo_uso ? dateTime(t.ultimo_uso) : "—"}</td>
                <td><button className="btn btn-sm btn-danger" onClick={() => confirm(`¿Revocar «${t.nombre}»? Claude dejará de tener acceso.`) && revocar(t.id)}>Revocar</button></td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </div>
  );
}
