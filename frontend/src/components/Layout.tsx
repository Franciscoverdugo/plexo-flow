import { createContext, Suspense, useContext, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, AlertTriangle, Bot, Globe2, BarChart3, Shapes, Building2, ClipboardCheck, FileText, GitBranch, History, ListChecks, LogIn, LogOut, PanelLeftClose, PanelLeftOpen, Database, Menu, X, Target, Users, UsersRound, Zap, UserCircle, Bell, Inbox } from "lucide-react";
import { useAuth } from "../lib/auth";
import { get, post } from "../lib/api";
import { BELTS, ROLES, ROLES_EN } from "../lib/format";
import { SelectorIdioma, useI18n } from "../lib/i18n";
import { useAncho } from "../lib/pantalla";
import { FASE2, MEJORA_CONTINUA } from "../lib/fase";

const Collapsed = createContext(false);

function Item({ to, icon: Icon, children, badge }: { to: string; icon: any; children: any; badge?: number }) {
  const collapsed = useContext(Collapsed);
  return (
    <NavLink to={to} end={to === "/"} title={collapsed ? String(children) : undefined}
      className={({ isActive }) => `relative flex items-center gap-2.5 rounded py-2 text-[13px] ${collapsed ? "justify-center px-0" : "px-3"} ${isActive ? "bg-white/15 font-semibold text-white" : "text-navy-100 hover:bg-white/10 hover:text-white"}`}>
      <Icon size={16} className="shrink-0" />
      {!collapsed && <span className="flex-1">{children}</span>}
      {!!badge && (collapsed
        ? <span className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-amberx" />
        : <span className="rounded-full bg-amberx px-1.5 text-[11px] font-bold text-slate-900">{badge}</span>)}
    </NavLink>
  );
}

/** Campana de avisos: reportes nuevos en los pasos, cierres y escalamientos. */
function Campana({ claro = false }: { claro?: boolean }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [abierta, setAbierta] = useState(false);
  const q = useQuery({ queryKey: ["avisos"], queryFn: () => get("/avisos/"), refetchInterval: 60_000, staleTime: 30_000 });
  const n = q.data?.sin_leer || 0;
  const ir = async (a: any) => {
    setAbierta(false);
    if (!a.leido) { await post("/avisos/", { ids: [a.id] }); qc.invalidateQueries({ queryKey: ["avisos"] }); }
    if (a.enlace) nav(a.enlace);
  };
  return (
    <div className="relative">
      <button type="button" onClick={() => setAbierta(!abierta)} aria-label={n ? `Avisos: ${n} sin leer` : "Avisos"} title="Avisos"
        className={`relative grid h-10 w-10 place-items-center rounded ${claro ? "text-navy-100 hover:bg-white/10 hover:text-white" : "text-white hover:bg-white/10"}`}>
        <Bell size={18} />
        {n > 0 && <span className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10.5px] font-bold leading-[18px] text-white">{n > 9 ? "9+" : n}</span>}
      </button>
      {abierta && (
        <>
          <div className="fixed inset-0 z-[60]" onClick={() => setAbierta(false)} aria-hidden />
          <div className="fixed left-2 right-2 top-14 z-[61] max-h-[70vh] overflow-y-auto rounded-lg border border-slate-200 bg-white text-slate-800 shadow-xl sm:absolute sm:left-0 sm:right-auto sm:top-11 sm:w-[340px]">
            <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
              <b className="text-[13px]">Avisos</b>
              {n > 0 && <button type="button" className="text-[12px] font-semibold text-navy" onClick={async () => { await post("/avisos/", { todos: true }); qc.invalidateQueries({ queryKey: ["avisos"] }); }}>Marcar todo leído</button>}
            </div>
            {(q.data?.avisos || []).length === 0 && <p className="p-3 text-[13px] text-slate-500">Sin avisos.</p>}
            {(q.data?.avisos || []).map((a: any) => (
              <button key={a.id} type="button" onClick={() => ir(a)} className={`block w-full border-b border-slate-100 px-3 py-2.5 text-left text-[13px] leading-snug hover:bg-slate-50 ${a.leido ? "text-slate-500" : "font-medium"}`}>
                {!a.leido && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-red-600" />}{a.texto}
                <span className="mt-0.5 block text-[11px] font-normal text-slate-400">{new Date(a.created_at).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" })}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Empresa con la que se trabaja ahora; si la persona está en varias, aquí cambia. */
function EmpresaActiva() {
  const { me } = useAuth();
  const { t } = useI18n();
  const qc = useQueryClient();
  const nav = useNavigate();
  const orgs = me.organizations || [];
  if (!me.organization) return null;
  const cambiar = async (id: string) => {
    await post("/orgs/switch/", { organization: Number(id) });
    qc.clear();
    nav("/");
    window.location.reload();
  };
  return (
    <div className="border-b border-white/10 px-3 py-2.5">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-navy-100/70"><Building2 size={12} /> {t("Empresa", "Company")}</div>
      {orgs.length > 1 ? (
        <select className="w-full rounded bg-white/10 px-2 py-1 text-[13px] font-semibold text-white outline-none" value={me.organization.id} onChange={(e) => cambiar(e.target.value)}>
          {orgs.map((o) => <option key={o.id} value={o.id} className="text-slate-800">{o.name}</option>)}
        </select>
      ) : <div className="truncate text-[13px] font-semibold text-white" title={me.organization.name}>{me.organization.name}</div>}
    </div>
  );
}

export default function Layout() {
  const { me, can, logout } = useAuth();
  const { t, idioma } = useI18n();
  const nav = useNavigate();
  const reviewer = me.is_ci_reviewer || can("owner");
  const queue = useQuery({ queryKey: ["dash-imp", "queue"], queryFn: () => get("/dashboard/improvement/"), enabled: !!me.authenticated && reviewer, staleTime: 60_000 });
  const q = queue.data?.queue;
  const pending = q ? q.kaizen_submissions + q.savings_to_validate + q.proposals_open + q.revisions_in_review : 0;
  const ancho = useAncho(1024); // escritorio: menú fijo a la izquierda; celular y tablet: menú que se desliza
  const [abierto, setAbierto] = useState(false);
  const loc = useLocation();
  useEffect(() => setAbierto(false), [loc.pathname]); // al elegir una opción se cierra el menú
  const [plegadoPref, setCollapsed] = useState(() => { try { return localStorage.getItem("sidebar-collapsed") === "1"; } catch { return false; } });
  const collapsed = ancho && plegadoPref;
  const toggle = () => {
    if (!ancho) return setAbierto(false);
    setCollapsed((c) => { try { localStorage.setItem("sidebar-collapsed", c ? "0" : "1"); } catch { /* sin almacenamiento */ } return !c; });
  };
  useEffect(() => {
    // Ctrl+B (Cmd+B) toggles the sidebar, unless typing in a field
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && !t.closest("input, textarea, [contenteditable=true]")) { e.preventDefault(); toggle(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const ToggleIcon = !ancho ? X : collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <Collapsed.Provider value={collapsed}>
    <div className="flex min-h-full flex-col lg:flex-row">
      {/* Barra superior en celular y tablet */}
      <header className="no-print sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 bg-navy px-2 text-white lg:hidden">
        <button onClick={() => setAbierto(true)} aria-label={t("Abrir menú", "Open menu")} className="rounded p-2 hover:bg-white/10"><Menu size={20} /></button>
        <div className="brand text-[15px] font-bold">Plexo <span className="text-gold">Flow</span></div>
        {me.organization && <div className="ml-auto max-w-[40%] truncate text-[12px] text-navy-100">{me.organization.name}</div>}
        {FASE2 && me.authenticated && <div className={me.organization ? "" : "ml-auto"}><Campana /></div>}
      </header>
      {!ancho && abierto && <div className="no-print fixed inset-0 z-40 bg-slate-900/50" onClick={() => setAbierto(false)} aria-hidden />}
      <aside className={`no-print fixed inset-y-0 left-0 z-50 flex ${collapsed ? "w-14" : "w-64 lg:w-56"} flex-col bg-navy text-white transition-[width,transform] duration-150 ${ancho || abierto ? "translate-x-0" : "-translate-x-full"}`}>
        <div className={`flex items-start border-b border-white/10 py-4 ${collapsed ? "justify-center px-0" : "gap-2 px-4"}`}>
          {!collapsed && (
            <div className="flex-1">
              <div className="brand text-[16px] font-bold">Plexo <span className="text-gold">Flow</span></div>
              <div className="text-[11px] text-navy-100">{t("por Plexo Consulting", "by Plexo Consulting")}</div>
            </div>
          )}
          {FASE2 && ancho && !collapsed && me.authenticated && <Campana claro />}
          <button onClick={toggle} title={collapsed ? t("Mostrar menú (Ctrl+B)", "Show menu (Ctrl+B)") : t("Ocultar menú (Ctrl+B)", "Hide menu (Ctrl+B)")} aria-label={collapsed ? t("Mostrar menú", "Show menu") : t("Ocultar menú", "Hide menu")}
            className="rounded p-1 text-navy-100 hover:bg-white/10 hover:text-white"><ToggleIcon size={18} /></button>
        </div>
        {!collapsed && me.authenticated && <EmpresaActiva />}
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" onClick={(e) => (e.target as HTMLElement).closest("a") && setAbierto(false)}>
          {me.authenticated && (
            <>
              <Item to="/" icon={Shapes}>{t("Flujos", "Flows")}</Item>
              <Item to="/lista-maestra" icon={FileText}>{t("Documentos oficiales", "Official documents")}</Item>
              {FASE2 && <Item to="/problemas" icon={AlertTriangle}>Bandeja de calidad</Item>}
              {FASE2 && <Item to="/mis-reportes" icon={Inbox}>Mis reportes</Item>}
              <Item to="/equipo" icon={UsersRound}>{t("Equipo", "Team")}</Item>
              <Item to="/comunidad" icon={Globe2}>{t("Comunidad", "Community")}</Item>
            </>
          )}
          {MEJORA_CONTINUA && (<>
          {collapsed ? <div className="mx-2 my-3 border-t border-white/15" /> : <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-navy-100/70">Mejora continua</div>}
          {me.authenticated && <Item to="/tablero" icon={BarChart3}>Tablero de mejora</Item>}
          <Item to="/processes" icon={GitBranch}>Procesos (ISO)</Item>
          {me.authenticated && <Item to="/control" icon={Activity}>Indicadores</Item>}
          {me.authenticated && (
            <>
              <Item to="/kaizen" icon={Zap}>Mejoras (kaizen)</Item>
              <Item to="/review" icon={ClipboardCheck} badge={reviewer ? pending : 0}>{reviewer ? "Por revisar" : "Mis propuestas"}</Item>
              <Item to="/actions" icon={ListChecks}>Acciones</Item>
              <Item to="/documents" icon={FileText}>Documentos (SOP)</Item>
            </>
          )}
          </>)}
          {(can("admin") || (MEJORA_CONTINUA && (can("owner") || me.is_ci_reviewer))) && (collapsed ? <div className="mx-2 my-3 border-t border-white/15" /> : <div className="px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-wider text-navy-100/70">{t("Administración", "Administration")}</div>)}
          {MEJORA_CONTINUA && (me.is_ci_reviewer || can("admin")) && <Item to="/admin/targets" icon={Target}>Metas de mejora</Item>}
          {can("admin") && <Item to="/admin/users" icon={Users}>{t("Usuarios", "Users")}</Item>}
          {MEJORA_CONTINUA && can("admin") && <Item to="/admin/datasources" icon={Database}>Fuentes de datos</Item>}
          {can("owner") && <Item to="/admin/audit" icon={History}>{t("Bitácora", "Audit log")}</Item>}
          {me.authenticated && <Item to="/claude" icon={Bot}>{t("Conectar Claude", "Connect Claude")}</Item>}
        </nav>
        <div className="border-t border-white/10 p-3 text-[12px]">
          {collapsed ? (
            me.authenticated ? (
              <div className="flex flex-col items-center gap-3">
                <button title={me.full_name} onClick={() => nav("/account")} className="text-navy-100 hover:text-white"><UserCircle size={18} /></button>
                <button title={t("Salir", "Sign out")} onClick={logout} className="text-navy-100 hover:text-white"><LogOut size={16} /></button>
              </div>
            ) : (
              <div className="flex justify-center"><button title={t("Entrar", "Sign in")} onClick={() => { sessionStorage.removeItem("guest"); nav("/login"); }} className="text-navy-100 hover:text-white"><LogIn size={16} /></button></div>
            )
          ) : me.authenticated ? (
            <>
              <button className="flex w-full items-center gap-2 text-left hover:underline" onClick={() => nav("/account")}><UserCircle size={16} /><span className="truncate font-semibold">{me.full_name}</span></button>
              <div className="mt-0.5 text-navy-100">{(idioma === "en" ? ROLES_EN : ROLES)[me.role]}{me.belt ? ` · ${BELTS[me.belt]}` : ""}</div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <button className="flex items-center gap-1.5 text-navy-100 hover:text-white" onClick={logout}><LogOut size={14} /> {t("Salir", "Sign out")}</button>
                <SelectorIdioma oscuro />
              </div>
            </>
          ) : (
            <>
              <div className="font-semibold">{t("Invitado", "Guest")}</div>
              <div className="text-navy-100">{t("Solo lectura", "Read only")}</div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <button className="flex items-center gap-1.5 text-navy-100 hover:text-white" onClick={() => { sessionStorage.removeItem("guest"); nav("/login"); }}><LogIn size={14} /> {t("Entrar", "Sign in")}</button>
                <SelectorIdioma oscuro />
              </div>
            </>
          )}
        </div>
      </aside>
      <main className={`${!ancho ? "" : collapsed ? "ml-14" : "ml-56"} min-w-0 flex-1 transition-[margin] duration-150 print:ml-0`}>
        <Suspense fallback={<div className="p-8 text-[13px] text-slate-400">{t("Cargando…", "Loading…")}</div>}><Outlet /></Suspense>
      </main>
    </div>
    </Collapsed.Provider>
  );
}
