"""Bandeja de calidad: clasificar, asignar, dar seguimiento y cerrar problemas (REG-PA) y mejoras (KZ).

Estados: Nuevo (abierto) → Atendido («Ya voy») → En acción (en_proceso) → Por verificar (verificar) → Cerrado (resuelto).
Escalamiento: un problema crítico o de seguridad sin «Ya voy» sube al supervisor a los N min y a gerencia a los M min
(N y M por empresa); mejoras y reportes que pueden esperar se marcan vencidos a las H horas.
"""
from collections import defaultdict
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import Role, has_role
from apps.audit import service as audit

from . import analisis
from .models import Conexion, Flujo, Nodo
from .reportes import avisar, nivel, resumen

TIPOS = {"problema": Nodo.Tipo.PROBLEMA, "mejora": Nodo.Tipo.KAIZEN}
ESTADOS = ["abierto", "atendido", "en_proceso", "verificar", "resuelto"]
NOMBRE_ESTADO = {"abierto": "Nuevo", "atendido": "Atendido", "en_proceso": "En acción", "verificar": "Por verificar", "resuelto": "Cerrado"}
NIVEL_SEV = {"alta": [4, 5], "media": [3], "baja": [1, 2]}


def _nombre(u):
    return (u.get_full_name() or u.username) if u else None


def _membresia(user, org):
    from apps.orgs.models import Membership

    return Membership.objects.filter(user=user, organization=org).first()


def _puede_atender(request, org):
    """Editores o más, o quien recibe escalamientos (supervisor/gerencia), aunque sea de solo lectura."""
    if has_role(request.user, Role.EDITOR):
        return True
    m = _membresia(request.user, org)
    return bool(m and m.escala > 0)


def _urgente(n):
    return n.tipo == Nodo.Tipo.PROBLEMA and ((n.severidad or 0) >= 4 or n.categoria == "seguridad")


def _vence(n, org, ahora):
    """Cuándo vence la primera respuesta: minutos para lo urgente, horas para lo demás."""
    if _urgente(n):
        return n.created_at + timedelta(minutes=org.escalar_1_min)
    return n.created_at + timedelta(hours=org.respuesta_horas)


def _extra(n, org, ahora):
    atendido = n.atendido_en or (n.estado not in ("abierto", "") and n.updated_at)
    vence = _vence(n, org, ahora)
    return {
        "estado_nombre": NOMBRE_ESTADO.get(n.estado or "abierto"),
        "asignado_a": n.asignado_a_id, "asignado_nombre": _nombre(n.asignado_a), "atendido_en": n.atendido_en,
        "escalado": n.escalado, "confirmado": n.confirmado, "urgente": _urgente(n),
        "vencido": n.estado == "abierto" and not n.atendido_en and ahora > vence, "vence": vence if n.estado == "abierto" else None,
        "minutos": int((ahora - n.created_at).total_seconds() // 60), "_atendido": atendido,
    }


def _filtrar(qs, p, ahora):
    tipo = p.get("tipo")
    qs = qs.filter(tipo=TIPOS[tipo]) if tipo in TIPOS else qs.filter(tipo__in=list(TIPOS.values()))
    if p.get("estado") in ESTADOS:
        qs = qs.filter(estado=p["estado"])
    elif p.get("estado") == "abiertos":
        qs = qs.exclude(estado="resuelto")
    if p.get("nivel") in NIVEL_SEV:
        qs = qs.filter(severidad__in=NIVEL_SEV[p["nivel"]])
    if p.get("flujo"):
        qs = qs.filter(flujo_id=p["flujo"])
    if p.get("paso"):
        qs = qs.filter(sobre_id=p["paso"])
    try:
        dias = int(p.get("dias") or 0)
    except ValueError:
        dias = 0
    if dias > 0:
        qs = qs.filter(created_at__gte=ahora - timedelta(days=dias))
    return qs


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def bandeja(request):
    """Reportes de la empresa con filtros (tipo, estado, nivel, flujo, paso, dias), conteo por estado y tablero."""
    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    org = getattr(request, "organization", None)
    if org is None:
        return Response({"detail": "No tienes empresa activa."}, status=404)
    ahora = timezone.now()
    base = (Nodo.objects.select_related("flujo", "sobre", "sobre__carril", "reportado_por", "asignado_a")
            .prefetch_related("fotos"))
    p = request.query_params
    sin_estado = {k: v for k, v in p.items() if k != "estado"}
    conteos = defaultdict(int)
    for e in _filtrar(base, sin_estado, ahora).values_list("estado", flat=True):
        conteos[e or "abierto"] += 1
    qs = list(_filtrar(base, p, ahora).order_by("-created_at")[:300])
    numeros = {}
    for fid in {n.flujo_id for n in qs}:
        numeros.update(analisis.numerar(list(Nodo.objects.filter(flujo_id=fid)), list(Conexion.objects.filter(flujo_id=fid))))
    items = []
    for n in qs:
        e = _extra(n, org, ahora)
        e.pop("_atendido")
        items.append({**resumen(n, numeros), **e})
    # orden de trabajo: vencidos y urgentes primero, luego lo más nuevo
    items.sort(key=lambda x: (x["estado"] == "resuelto", not x["vencido"], not x["urgente"], x["minutos"]))
    return Response({"items": items, "conteos": {k: conteos.get(k, 0) for k in ESTADOS}, "tablero": _tablero(base, org, ahora)})


def _tablero(base, org, ahora):
    desde = ahora - timedelta(days=30)
    todos = list(base.filter(tipo__in=list(TIPOS.values()), created_at__gte=desde))
    abiertos = [n for n in todos if n.estado != "resuelto"]
    a_ya_voy = [(n.atendido_en - n.created_at).total_seconds() / 60 for n in todos if n.atendido_en]
    a_cierre = [(n.resuelto_en - n.created_at).total_seconds() / 3600 for n in todos if n.resuelto_en]
    por_paso = defaultdict(lambda: {"abiertos": 0, "paso": None, "flujo": None, "flujo_nombre": None})
    for n in abiertos:
        if n.sobre_id:
            d = por_paso[n.sobre_id]
            d["abiertos"] += 1
            d["paso"], d["flujo"], d["flujo_nombre"] = n.sobre.texto, n.flujo_id, n.flujo.nombre
    top = sorted(({"id": str(k), **v} for k, v in por_paso.items()), key=lambda x: -x["abiertos"])[:5]
    return {
        "dias": 30, "reportes": len(todos), "abiertos": len(abiertos),
        "vencidos": sum(1 for n in abiertos if n.estado == "abierto" and not n.atendido_en and ahora > _vence(n, org, ahora)),
        "min_a_ya_voy": round(sum(a_ya_voy) / len(a_ya_voy), 1) if a_ya_voy else None,
        "horas_a_cierre": round(sum(a_cierre) / len(a_cierre), 1) if a_cierre else None,
        "problemas": sum(1 for n in todos if n.tipo == Nodo.Tipo.PROBLEMA), "mejoras": sum(1 for n in todos if n.tipo == Nodo.Tipo.KAIZEN),
        "top_pasos": top,
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def conteo_flujo(request, fid):
    """Vista de calidad sobre el flujo: por paso, problemas y mejoras (con filtros) y la gravedad más alta abierta."""
    if not has_role(request.user, Role.VIEWER):
        return Response({"detail": "Necesitas acceso de lectura."}, status=403)
    if not Flujo.objects.filter(pk=fid).exists():
        return Response({"detail": "No existe."}, status=404)
    p = {"estado": "abiertos", **request.query_params.dict(), "flujo": fid}
    out = defaultdict(lambda: {"problemas": 0, "mejoras": 0, "nivel": None})
    orden = {"alta": 3, "media": 2, "baja": 1, None: 0}
    for n in _filtrar(Nodo.objects.filter(sobre__isnull=False), p, timezone.now()):
        d = out[str(n.sobre_id)]
        if n.tipo == Nodo.Tipo.KAIZEN:
            d["mejoras"] += 1
        else:
            d["problemas"] += 1
            nv = nivel(n.severidad)
            if orden[nv] > orden[d["nivel"]]:
                d["nivel"] = nv
    return Response(out)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def mover(request, nid):
    """{"accion": ya_voy | asignar | en_accion | verificar | cerrar | reabrir, ...}: avanza el reporte en la bandeja."""
    try:
        n = Nodo.objects.select_related("flujo", "flujo__organization", "reportado_por", "asignado_a").get(pk=nid, tipo__in=list(TIPOS.values()))
    except (Nodo.DoesNotExist, ValueError, Exception):
        return Response({"detail": "Ese reporte no existe."}, status=404)
    org = n.flujo.organization
    if not _puede_atender(request, org):
        return Response({"detail": "Necesitas rol de editor o recibir escalamientos para atender reportes."}, status=403)
    d, yo, ahora = request.data, request.user, timezone.now()
    accion = d.get("accion")
    campos = {"estado", "updated_at"}
    quien = _nombre(yo)
    aviso_reporta = None
    if accion == "ya_voy":
        n.estado = "atendido" if n.estado == "abierto" else n.estado
        n.atendido_en = n.atendido_en or ahora
        n.asignado_a = n.asignado_a or yo
        campos |= {"atendido_en", "asignado_a"}
        aviso_reporta = f"{quien} ya va a atender tu reporte {n.folio}."
    elif accion == "asignar":
        U = get_user_model()
        u = U.objects.filter(pk=d.get("usuario"), memberships__organization=org).first()
        if not u:
            return Response({"usuario": "Elige a alguien de tu empresa."}, status=400)
        n.asignado_a = u
        campos.add("asignado_a")
        if u != yo:
            avisar(n, f"{quien} te asignó {n.folio}: {n.texto}", [u], f"/problemas?folio={n.folio}")
    elif accion == "en_accion":
        n.estado = "en_proceso"
        if "contramedida" in d:  # «accion» es el nombre del movimiento; el texto de la acción viaja como contramedida
            n.accion = (d.get("contramedida") or "")[:300]
            campos.add("accion")
        if "responsable" in d:
            n.responsable = (d.get("responsable") or "")[:120]
            campos.add("responsable")
        if d.get("fecha_compromiso"):
            n.fecha_compromiso = d["fecha_compromiso"]
            campos.add("fecha_compromiso")
        n.atendido_en = n.atendido_en or ahora
        campos.add("atendido_en")
    elif accion in ("verificar", "cerrar"):
        resultado = (d.get("resultado") or n.resultado or "").strip()
        if accion == "cerrar" and not resultado:
            return Response({"resultado": "Escribe qué se hizo antes de cerrar."}, status=400)
        n.resultado = resultado
        n.estado = "verificar" if accion == "verificar" else "resuelto"
        n.atendido_en = n.atendido_en or ahora
        n.confirmado = None if accion == "cerrar" else n.confirmado
        campos |= {"resultado", "atendido_en", "confirmado", "resuelto_en"}
        if accion == "cerrar":
            aviso_reporta = f"Tu reporte {n.folio} se cerró: {resultado[:160]}. ¿Quedó resuelto?"
    elif accion == "reabrir":
        n.estado = "en_proceso"
        campos.add("resuelto_en")
    else:
        return Response({"accion": "Acción no válida."}, status=400)
    n.save(update_fields=list(campos))
    audit.log(f"reporte_{accion}", n, user=yo, object_repr=f"{n.folio} · {n.texto}")
    if aviso_reporta and n.reportado_por_id and n.reportado_por_id != yo.id:
        avisar(n, aviso_reporta, [n.reportado_por], "/mis-reportes")
    return Response({**resumen(n), **{k: v for k, v in _extra(n, org, ahora).items() if k != "_atendido"}})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def confirmar(request, nid):
    """Quien reportó contesta «¿quedó resuelto?». Un «no» lo reabre y avisa a quien lo atendía."""
    n = Nodo.objects.select_related("flujo", "asignado_a").filter(pk=nid, reportado_por=request.user).first()
    if not n:
        return Response({"detail": "Ese reporte no es tuyo."}, status=404)
    if n.estado != "resuelto":
        return Response({"detail": "El reporte todavía no está cerrado."}, status=400)
    ok = bool(request.data.get("resuelto"))
    n.confirmado = ok
    campos = ["confirmado", "updated_at"]
    if not ok:
        n.estado = "en_proceso"
        campos += ["estado", "resuelto_en"]
        destino = [n.asignado_a] if n.asignado_a else []
        if destino:
            avisar(n, f"{_nombre(request.user)} dice que {n.folio} NO quedó resuelto; se reabrió.", destino, f"/problemas?folio={n.folio}")
    n.save(update_fields=campos)
    audit.log("reporte_confirmado" if ok else "reporte_reabierto", n, user=request.user, object_repr=n.folio)
    return Response(resumen(n))


def _escaladores(org, nivel_min):
    from apps.orgs.models import Membership

    ids = list(Membership.objects.filter(organization=org, escala__gte=nivel_min).values_list("user_id", flat=True))
    if not ids:  # nadie configurado: los administradores
        ids = list(Membership.objects.filter(organization=org, role=Role.ADMIN).values_list("user_id", flat=True))
    return list(get_user_model().objects.filter(id__in=ids, is_active=True))


def escalar(ahora=None):
    """Sube los reportes sin atender. Lo corre el servicio «escalador» cada minuto. Devuelve cuántos escaló."""
    from apps.orgs.models import Organization

    ahora = ahora or timezone.now()
    total = 0
    for org in Organization.objects.all():
        pend = (Nodo.all_objects.filter(flujo__organization=org, tipo__in=list(TIPOS.values()), estado="abierto", atendido_en__isnull=True)
                .select_related("flujo", "flujo__organization", "sobre"))
        for n in pend:
            edad = ahora - n.created_at
            lugar = f"«{n.sobre.texto}» de {n.flujo.nombre}" if n.sobre else n.flujo.nombre
            enlace = f"/problemas?folio={n.folio}"
            if _urgente(n):
                if n.escalado < 2 and edad >= timedelta(minutes=org.escalar_2_min):
                    n.escalado = 2
                    avisar(n, f"ESCALADO a gerencia · {n.folio} sin atender {int(edad.total_seconds() // 60)} min: {n.texto} — {lugar}",
                           _escaladores(org, 2), enlace)
                elif n.escalado < 1 and edad >= timedelta(minutes=org.escalar_1_min):
                    n.escalado = 1
                    avisar(n, f"Sin «Ya voy» · {n.folio} lleva {int(edad.total_seconds() // 60)} min: {n.texto} — {lugar}",
                           _escaladores(org, 1), enlace)
                else:
                    continue
            elif n.escalado < 1 and edad >= timedelta(hours=org.respuesta_horas):
                n.escalado = 1
                que = "Mejora" if n.tipo == Nodo.Tipo.KAIZEN else "Reporte"
                avisar(n, f"Vencido · {que} {n.folio} sin respuesta en {org.respuesta_horas} h: {n.texto} — {lugar}", _escaladores(org, 1), enlace)
            else:
                continue
            Nodo.all_objects.filter(pk=n.pk).update(escalado=n.escalado)
            total += 1
    return total

