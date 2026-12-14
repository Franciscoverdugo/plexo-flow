import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./lib/auth";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Registro from "./pages/Registro";
import Verificar from "./pages/Verificar";
import Invitacion from "./pages/Invitacion";
const Equipo = lazy(() => import("./pages/Equipo"));
const Lienzos = lazy(() => import("./pages/Lienzos"));
const Lienzo = lazy(() => import("./pages/Lienzo"));
const Problemas = lazy(() => import("./pages/Problemas"));
const ConectarClaude = lazy(() => import("./pages/ConectarClaude"));
const Unirse = lazy(() => import("./pages/Unirse"));
const Galeria = lazy(() => import("./pages/Galeria"));
const TablaFlujo = lazy(() => import("./pages/TablaFlujo"));
const ImprovementDashboard = lazy(() => import("./pages/ImprovementDashboard"));
const Processes = lazy(() => import("./pages/Processes"));
const ProcessPage = lazy(() => import("./pages/ProcessPage"));
const KaizenList = lazy(() => import("./pages/KaizenList"));
const KaizenDetail = lazy(() => import("./pages/KaizenDetail"));
const ReviewQueue = lazy(() => import("./pages/ReviewQueue"));
const Actions = lazy(() => import("./pages/Actions"));
const Documents = lazy(() => import("./pages/Documents"));
const PrintProcess = lazy(() => import("./pages/PrintProcess"));
const DocumentoFlujo = lazy(() => import("./pages/DocumentoFlujo"));
const HojaProcesoPage = lazy(() => import("./pages/HojaProcesoPage"));
const Users = lazy(() => import("./pages/admin/Users"));
const DataSources = lazy(() => import("./pages/admin/DataSources"));
const Audit = lazy(() => import("./pages/admin/Audit"));
const Targets = lazy(() => import("./pages/admin/Targets"));
const Account = lazy(() => import("./pages/Account"));
const ProcessControl = lazy(() => import("./pages/ProcessControl"));
const IndicatorPage = lazy(() => import("./pages/IndicatorPage"));
const Reportar = lazy(() => import("./pages/Reportar"));
const MisReportes = lazy(() => import("./pages/MisReportes"));
const EtiquetasQR = lazy(() => import("./pages/EtiquetasQR"));
const Recorrido = lazy(() => import("./pages/Recorrido"));
const FichaPaso = lazy(() => import("./pages/FichaPaso"));
const ListaMaestra = lazy(() => import("./pages/ListaMaestra"));
const InstruccionTrabajo = lazy(() => import("./pages/InstruccionTrabajo"));

export default function App() {
  const { me, can } = useAuth();
  const loc = useLocation();
  const guest = false; // servicio con varias empresas: nada se ve sin iniciar sesión
  // Páginas públicas: entrar, registrarse, activar cuenta, aceptar invitación
  if (loc.pathname === "/login") return <Login />;
  if (loc.pathname === "/registro") return <Registro />;
  if (loc.pathname.startsWith("/verificar/") || loc.pathname.startsWith("/invitacion/") || loc.pathname.startsWith("/unirse/"))
    return (
      <Routes>
        <Route path="/verificar/:token" element={<Verificar />} />
        <Route path="/invitacion/:token" element={<Invitacion />} />
        <Route path="/unirse/:codigo" element={<Suspense fallback={null}><Unirse /></Suspense>} />
      </Routes>
    );
  if (!me.authenticated) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (me.role === "reporta")  // solo reporta: el reporte rápido y sus reportes, nada más
    return (
      <Suspense fallback={null}>
        <Routes>
          <Route path="/reportar/:pid" element={<Reportar />} />
          <Route path="*" element={<MisReportes />} />
        </Routes>
      </Suspense>
    );
  return (
    <Routes>
      <Route path="/reportar/:pid" element={<Suspense fallback={null}><Reportar /></Suspense>} />
      <Route path="/flujo/:id/qr" element={<Suspense fallback={null}><EtiquetasQR /></Suspense>} />
      <Route path="/flujo/:id/recorrido" element={<Suspense fallback={null}><Recorrido /></Suspense>} />
      <Route path="/flujo/:id/tabla" element={<Suspense fallback={null}><TablaFlujo /></Suspense>} />
      <Route path="/flujo/:id/paso/:pid" element={<Suspense fallback={null}><FichaPaso /></Suspense>} />
      <Route path="/flujo/:id/it" element={<Suspense fallback={null}><InstruccionTrabajo /></Suspense>} />
      <Route path="/flujo/:id/hoja" element={<Suspense fallback={null}><HojaProcesoPage /></Suspense>} />
      <Route path="/flujo/:id/documento" element={<Suspense fallback={null}><DocumentoFlujo /></Suspense>} />
      <Route path="/print/process/:id" element={<Suspense fallback={null}><PrintProcess /></Suspense>} />
      <Route element={<Layout />}>
        <Route index element={<Lienzos />} />
        <Route path="/tablero" element={<ImprovementDashboard />} />
        <Route path="/processes" element={<Processes />} />
        <Route path="/processes/:id" element={<ProcessPage />} />
        {!guest && (
          <>
            <Route path="/kaizen" element={<KaizenList />} />
            <Route path="/kaizen/:id" element={<KaizenDetail />} />
            <Route path="/review" element={<ReviewQueue />} />
            <Route path="/actions" element={<Actions />} />
            <Route path="/documents" element={<Documents />} />
            <Route path="/account" element={<Account />} />
            <Route path="/equipo" element={<Equipo />} />
            <Route path="/lienzo" element={<Navigate to="/" replace />} />
            <Route path="/lienzo/:id" element={<Lienzo />} />
            <Route path="/flujo/:id" element={<Lienzo />} />
            <Route path="/problemas" element={<Problemas />} />
            <Route path="/mis-reportes" element={<MisReportes />} />
            <Route path="/lista-maestra" element={<ListaMaestra />} />
            <Route path="/claude" element={<ConectarClaude />} />
            <Route path="/comunidad" element={<Galeria />} />
            <Route path="/control" element={<ProcessControl />} />
            <Route path="/indicators/:id" element={<IndicatorPage />} />
          </>
        )}
        {can("admin") && (
          <>
            <Route path="/admin/users" element={<Users />} />
            <Route path="/admin/datasources" element={<DataSources />} />
          </>
        )}
        {can("owner") && <Route path="/admin/audit" element={<Audit />} />}
        {(me.is_ci_reviewer || can("admin")) && <Route path="/admin/targets" element={<Targets />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
