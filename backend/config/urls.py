from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, Http404
from django.urls import include, path, re_path
from rest_framework.routers import DefaultRouter

from apps.accounts import views as acc
from apps.audit.views import AuditEntryViewSet
from apps.core.dashboard import dashboard
from apps.core.improvement import improvement_dashboard
from apps.core.media import protected_media
from apps.lienzo import calidad, exportar, galeria, presencia, reportes, subprocesos, versiones
from apps.core.views import health
from apps.control.views import IndicatorViewSet, PdcaActionViewSet, scorecard
from apps.documents.views import DocumentViewSet
from apps.kaizen.views import ActionItemViewSet, ImprovementTargetViewSet, KaizenViewSet
from apps.metrics.views import DataSourceViewSet, MetricPointViewSet, MetricViewSet
from apps.lienzo.views import CarrilViewSet, ConexionViewSet, DepartamentoViewSet, FlujoRevisionViewSet, FlujoViewSet, NodoViewSet, ProblemaViewSet
from apps.orgs import views as orgs
from apps.processes.views import (FailureModeViewSet, FailureViewSet, PfmeaItemViewSet, ProcessLinkViewSet, ProcessViewSet,
                                  ProposalViewSet, RevisionViewSet)

router = DefaultRouter()
router.register("flujos", FlujoViewSet, basename="flujo")
router.register("departamentos", DepartamentoViewSet, basename="departamento")
router.register("nodos", NodoViewSet, basename="nodo")
router.register("conexiones", ConexionViewSet, basename="conexion")
router.register("carriles", CarrilViewSet, basename="carril")
router.register("problemas", ProblemaViewSet, basename="problema")
router.register("flujo-revisiones", FlujoRevisionViewSet, basename="flujo-revision")
router.register("processes", ProcessViewSet, basename="process")
router.register("revisions", RevisionViewSet, basename="revision")
router.register("process-links", ProcessLinkViewSet, basename="process-link")
router.register("failures", FailureViewSet, basename="failure")
router.register("proposals", ProposalViewSet, basename="proposal")
router.register("failure-modes", FailureModeViewSet, basename="failure-mode")
router.register("pfmea", PfmeaItemViewSet, basename="pfmea")
router.register("documents", DocumentViewSet, basename="document")
router.register("kaizens", KaizenViewSet, basename="kaizen")
router.register("actions", ActionItemViewSet, basename="action")
router.register("ci-targets", ImprovementTargetViewSet, basename="ci-target")
router.register("indicators", IndicatorViewSet, basename="indicator")
router.register("pdca-actions", PdcaActionViewSet, basename="pdca-action")
router.register("datasources", DataSourceViewSet, basename="datasource")
router.register("metrics", MetricViewSet, basename="metric")
router.register("metric-points", MetricPointViewSet, basename="metric-point")
router.register("audit", AuditEntryViewSet, basename="audit")
router.register("users", acc.UserViewSet, basename="user")
router.register("directory", acc.UserDirectoryViewSet, basename="directory")

api = [
    path("health/", health),
    path("dashboard/", dashboard),
    path("dashboard/improvement/", improvement_dashboard),
    path("control/scorecard/", scorecard),
    path("auth/csrf/", acc.csrf),
    path("auth/me/", acc.me),
    path("auth/login/", acc.login_view),
    path("auth/logout/", acc.logout_view),
    path("auth/password/", acc.change_password),
    path("auth/idioma/", acc.idioma),
    path("auth/signup/", orgs.signup),
    path("auth/google/", orgs.google),
    path("auth/verify/", orgs.verify),
    path("auth/tokens/", orgs.tokens),
    path("auth/tokens/<int:pk>/", orgs.token_revocar),
    path("orgs/", orgs.organizations),
    path("orgs/switch/", orgs.switch),
    path("orgs/current/", orgs.current),
    path("orgs/current/logo/", orgs.logo),
    path("orgs/current/members/<int:user_id>/", orgs.member),
    path("orgs/current/invitations/", orgs.invite),
    path("orgs/current/invitations/<int:pk>/", orgs.revoke),
    path("orgs/current/codigo/", orgs.codigo),
    path("orgs/current/codigo/qr.svg", orgs.codigo_qr),
    path("unirse/<str:texto>/", orgs.unirse),
    path("invitations/<str:token>/", orgs.invitation_info),
    path("invitations/<str:token>/accept/", orgs.invitation_accept),
    path("reportes/", reportes.reportar),
    path("reportes/mios/", reportes.mios),
    path("reportes/paso/<uuid:pid>/", reportes.paso),
    path("reportes/qr/<uuid:pid>.svg", reportes.qr),
    path("avisos/", reportes.avisos),
    path("nodos/<uuid:pid>/fotos/", reportes.fotos_paso),
    path("nodos/<uuid:pid>/video/", reportes.video_paso),
    path("nodos/<uuid:pid>/archivo/", reportes.archivo_documento),
    path("fotos/<int:fid>/", reportes.foto_borrar),
    path("flujos/<int:fid>/recorrido/", reportes.recorrido_paso),
    path("flujos/<int:fid>/word/", exportar.word),
    path("flujos/<int:fid>/presencia/", presencia.presencia),
    path("flujos/<int:fid>/galeria/vista-previa/", galeria.vista_previa),
    path("galeria/", galeria.galeria),
    path("galeria/<int:pk>/", galeria.publicacion),
    path("galeria/<int:pk>/duplicar/", galeria.duplicar),
    path("nodos/<uuid:pid>/subproceso/", subprocesos.detallar),
    path("nodos/<uuid:pid>/reordenar/", reportes.reordenar),
    path("lista-maestra/", subprocesos.lista_maestra),
    path("puestos/", subprocesos.puestos),
    path("flujos/<int:fid>/cambios/", versiones.cambios_borrador),
    path("flujo-revisiones/<int:rid>/cambios/", versiones.cambios_revision),
    path("calidad/bandeja/", calidad.bandeja),
    path("calidad/flujo/<int:fid>/", calidad.conteo_flujo),
    path("calidad/<uuid:nid>/mover/", calidad.mover),
    path("reportes/<uuid:nid>/confirmar/", calidad.confirmar),
    re_path(r"^media/(?P<path>.+)$", protected_media),
    path("", include(router.urls)),
]

urlpatterns = [
    # Panel de Django en /admin-django/: /admin/... son pantallas de la app (usuarios, bitácora, metas, fuentes de datos)
    path("admin-django/", admin.site.urls),
    path("api/v1/", include(api)),
]


def app_spa(request, ruta=""):
    """Cualquier ruta que no sea API ni admin devuelve la app (React decide la pantalla)."""
    index = settings.FRONTEND_DIST / "index.html"
    if settings.DEBUG or not index.exists():
        raise Http404("En desarrollo la app la sirve Vite (puerto 5175).")
    resp = FileResponse(open(index, "rb"), content_type="text/html; charset=utf-8")
    resp["Cache-Control"] = "no-cache"
    return resp


urlpatterns += [re_path(r"^(?!api/|admin-django/|static/)(?P<ruta>.*)$", app_spa)]
