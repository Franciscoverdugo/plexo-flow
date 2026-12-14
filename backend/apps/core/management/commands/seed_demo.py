"""
Datos de ejemplo: una planta textil (caso del video 1 de Plexo Consulting, anonimizado).
Se puede correr una vez; no hace nada si ya existen procesos.

  L1  Producción (core)
      L2  Planeación · Almacén · Urdido · Tejido (flujo completo) · Revisado y acabado · Empaque y embarque
  L1  Mantenimiento (support)
  L1  Sistema de gestión de calidad (management)

Todos los nombres, cifras y folios son ilustrativos.
"""
import random
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import Profile
from apps.kaizen.models import ActionItem, ImprovementTarget, Kaizen
from apps.metrics.models import Metric, MetricPoint
from apps.processes.flow import map_metrics
from apps.processes.models import (Failure, FailureMode, PfmeaItem, Process, ProcessLink, ProcessRevision, Proposal, RevisionState,
                                   empty_content)


def N(id, type, lane, row, col, text, time=None, vt="", **x):
    return {"id": id, "type": type, "lane": lane, "row": row, "col": col, "text": text, "time": time, "vt": vt,
            "manual": False, "bottleneck": False, "comment": "", **x}


def K(i, a, b, label="", route="auto", type="flow"):
    return {"id": f"k{i}", "from": a, "to": b, "label": label, "route": route, "type": type}


def simple_map(lanes, steps):
    """Mapa lineal: steps = [(índice de carril, texto, tiempo, tipo de valor)]."""
    L = [{"id": f"l{i}", "name": n, "rows": 1} for i, n in enumerate(lanes)]
    nodes = [N("s", "start", "l0", 0, 0, "Inicio")]
    for i, (li, text, t, vt) in enumerate(steps):
        nodes.append(N(f"n{i}", "process", f"l{li}", 0, i + 1, text, t, vt))
    nodes.append(N("e", "end", f"l{steps[-1][0]}", 0, len(steps) + 1, "Fin"))
    ids = [n["id"] for n in nodes]
    return {"lanes": L, "nodes": nodes, "links": [K(i, a, b) for i, (a, b) in enumerate(zip(ids, ids[1:]))]}


def tejido_map():
    """Flujo de Tejido con decisiones: solo pasan órdenes listas."""
    lanes = [{"id": "sup", "name": "Supervisor de tejido", "rows": 2}, {"id": "tej", "name": "Tejedor", "rows": 2},
             {"id": "man", "name": "Mantenimiento", "rows": 1}, {"id": "cal", "name": "Revisado", "rows": 1}]
    nodes = [
        N("i0", "start", "sup", 0, 0, "Inicio"),
        N("a1", "process", "sup", 0, 1, "Recibir orden de trabajo y plegador", 0.5, "NNVA"),
        N("d1", "decision", "sup", 0, 2, "¿La orden está lista (sistema y papel)?", 0.2, "NNVA"),
        N("a2", "process", "sup", 1, 2, "Regresar la orden a urdido", 0.5, "NVA", manual=True),
        N("a3", "process", "sup", 0, 3, "Asignar telar", 0.3, "NNVA"),
        N("a4", "process", "tej", 0, 3, "Montar plegador y pasar hilos", 3, "NNVA", bottleneck=True),
        N("a5", "process", "tej", 0, 4, "Tejer metros de la orden", 16, "VA"),
        N("d2", "decision", "tej", 0, 5, "¿Paro de telar?", 0.1, "NNVA"),
        N("a6", "process", "man", 0, 5, "Reparar telar", 2, "NVA"),
        N("a7", "process", "tej", 1, 6, "Anotar metros y paros en la orden", 0.3, "NNVA", manual=True),
        N("a8", "process", "cal", 0, 7, "Enviar tela cruda a revisado", 0.5, "NNVA"),
        N("f1", "end", "cal", 0, 8, "Fin"),
    ]
    pairs = [("i0", "a1"), ("a1", "d1"), ("d1", "a3", "Sí"), ("d1", "a2", "No"), ("a3", "a4"), ("a4", "a5"), ("a5", "d2"),
             ("d2", "a6", "Sí"), ("a6", "a5", "", "up", "rework"), ("d2", "a7", "No"), ("a7", "a8"), ("a8", "f1")]
    return {"lanes": lanes, "nodes": nodes, "links": [K(i, *p) for i, p in enumerate(pairs)]}


def _dt(d):
    return timezone.make_aware(datetime.combine(d, time(10, 0)))


def _approve(rev, user, when):
    rev.state, rev.submitted_by, rev.submitted_at = RevisionState.APPROVED, user, _dt(when)
    rev.approved_by, rev.approved_at, rev.effective_date = user, _dt(when), when
    rev.next_review_date = rev.compute_next_review()
    c = rev.content or {}
    rev.metrics_snapshot = {"asis": map_metrics(c.get("asis")), "tobe": map_metrics(c.get("tobe")) if c.get("tobe") else None}
    rev.signature_meaning = "Aprobado como dueño del proceso"
    rev.save()


DEMO_PEOPLE = [
    # usuario, nombre, apellido, rol, cinta, puesto
    ("planeacion", "Sofía", "Rivas", "editor", "", "Planeadora de producción"),
    ("almacen", "Raúl", "Pineda", "editor", "", "Jefe de almacén"),
    ("tejido", "Marta", "Ochoa", "owner", "green", "Supervisora de tejido"),
    ("calidad", "Diego", "Salas", "owner", "green", "Jefe de calidad"),
    ("mantenimiento", "Iván", "Cruz", "editor", "yellow", "Jefe de mantenimiento"),
]


class Command(BaseCommand):
    help = "Carga un caso de ejemplo (planta textil) para conocer el sistema."

    def add_arguments(self, parser):
        parser.add_argument("--owner", default=None, help="Usuario dueño de los procesos")
        parser.add_argument("--empresa", default="Planta textil (ejemplo)", help="Empresa donde se carga el ejemplo")

    @transaction.atomic
    def handle(self, owner=None, empresa="Planta textil (ejemplo)", **kw):
        from apps.orgs.context import usando_empresa
        from apps.orgs.models import Membership, Organization

        User = get_user_model()
        user = User.objects.filter(username=owner).first() if owner else User.objects.filter(is_superuser=True).first()
        org = Organization.objects.filter(name=empresa).first() or Organization.crear(empresa, user)
        if user:
            Membership.objects.get_or_create(organization=org, user=user, defaults={"role": "admin"})
        with usando_empresa(org):
            if Process.objects.exists():
                self.stdout.write(f"La empresa «{org}» ya tiene procesos: no se cargó nada.")
                return
            self._cargar(user, org)

    def _cargar(self, user, org):
        from apps.orgs.models import Membership

        User = get_user_model()
        today = timezone.localdate()
        year = today.year
        rnd = random.Random(2026)

        people = {}
        for username, first, last, role, belt, title in DEMO_PEOPLE:
            u, created = User.objects.get_or_create(username=username, defaults={"first_name": first, "last_name": last})
            if created:
                u.set_unusable_password()  # personas de ejemplo: no pueden entrar hasta que un administrador les ponga contraseña
                u.save()
            Profile.objects.update_or_create(user=u, defaults={"role": role, "belt": belt, "job_title": title, "area": "Producción"})
            Membership.objects.get_or_create(organization=org, user=u, defaults={"role": role, "belt": belt or ""})
            people[username] = u
        if user:
            prof, _ = Profile.objects.get_or_create(user=user)
            if not prof.belt:
                prof.belt, prof.job_title = "black", prof.job_title or "Consultor de mejora"
                prof.save()
            Membership.objects.filter(organization=org, user=user, belt="").update(belt="black")

        def make(name, parent=None, category="core", purpose="", content=None, approved_on=None, order=0, owner=None, volume=None,
                 area="Producción"):
            p = Process.objects.create(name=name, parent=parent, category=category, purpose=purpose, owner=owner or user,
                                       sort_order=order, area=area, monthly_volume=volume)
            c = content or empty_content()
            c["sipoc"]["process"] = c["sipoc"].get("process") or name.upper()
            rev = ProcessRevision.objects.create(process=p, number=1, content=c, created_by=user, change_summary="Versión inicial")
            if approved_on:
                _approve(rev, user, approved_on)
            return p

        lanes = ["Planeación", "Almacén", "Urdido", "Tejido", "Revisado", "Embarque"]
        prod = make("Producción", category="core", order=1, approved_on=date(year, 1, 10),
                    purpose="Convertir pedidos en tela embarcada a tiempo. Regla: solo pasan órdenes listas.",
                    content={**empty_content(), "asis": simple_map(lanes, [
                        (0, "Planeación", 4, "NNVA"), (1, "Almacén", 6, "NNVA"), (2, "Urdido", 8, "VA"),
                        (3, "Tejido", 22, "VA"), (4, "Revisado y acabado", 10, "VA"), (5, "Empaque y embarque", 4, "NNVA")])})

        def hijo(name, order, lanes_, steps, owner, purpose, volume):
            c = empty_content()
            c["asis"] = simple_map(lanes_, steps)
            return make(name, parent=prod, order=order, content=c, approved_on=date(year, 2, 1), owner=owner, purpose=purpose, volume=volume)

        plan = hijo("Planeación", 1, ["Ventas", "Planeación"], [(0, "Pedido confirmado", 1, "NNVA"), (1, "Asignar ficha técnica", 1, "VA"),
                    (1, "Revisar capacidad", 1, "NNVA"), (1, "Liberar orden de trabajo (sistema y papel)", 1, "NNVA")],
                    people["planeacion"], "Liberar solo órdenes completas y con capacidad confirmada.", 60)
        alm = hijo("Almacén", 2, ["Almacén"], [(0, "Surtir hilo", 3, "NNVA"), (0, "Identificar lote", 1, "NNVA"),
                   (0, "Registrar salida", 2, "NVA")], people["almacen"], "Surtir completo y trazable.", 60)
        urd = hijo("Urdido", 3, ["Urdido"], [(0, "Verificar número de hilos", 1, "NNVA"), (0, "Urdir plegador", 6, "VA"),
                   (0, "Llenar hoja de urdido", 1, "NNVA")], people["tejido"], "Plegador correcto a la primera.", 60)
        c = empty_content()
        c["sipoc"] = {"process": "TEJIDO", "rows": [
            {"s": "Urdido", "i": "Plegador y orden lista", "o": "Tela cruda", "c": "Revisado"},
            {"s": "Almacén", "i": "Hilo de trama", "o": "Registro de metros y paros", "c": "Planeación"},
            {"s": "Mantenimiento", "i": "Telar disponible", "o": "Solicitudes de reparación", "c": "Mantenimiento"}]}
        c["asis"] = tejido_map()
        tej = make("Tejido", parent=prod, order=4, content=c, approved_on=date(year, 2, 1), owner=people["tejido"], volume=60,
                   purpose="Tejer los metros de la orden con el menor tiempo de paro.")
        rev = hijo("Revisado y acabado", 5, ["Revisado", "Acabado"], [(0, "Revisar tela", 4, "NNVA"), (0, "Clasificar defectos", 2, "NNVA"),
                   (1, "Aplicar acabado", 3, "VA"), (0, "Liberar calidad", 1, "NNVA")], people["calidad"], "Solo sale tela que cumple.", 60)
        emb = hijo("Empaque y embarque", 6, ["Embarques"], [(0, "Etiquetar rollos", 1, "NNVA"), (0, "Lista de empaque", 1, "NNVA"),
                   (0, "Documentos de embarque", 2, "NNVA")], people["calidad"], "Embarcar completo y documentado.", 55)
        mant = make("Mantenimiento", category="support", order=2, owner=people["mantenimiento"], approved_on=date(year, 1, 20),
                    purpose="Equipo disponible para producción.", content={**empty_content(), "asis": simple_map(
                        ["Producción", "Mantenimiento"], [(0, "Reportar falla", 0.5, "NVA"), (1, "Diagnosticar", 1, "VA"),
                                                          (1, "Esperar refacción", 12, "NVA"), (1, "Reparar y entregar", 2, "VA")])},
                    area="Mantenimiento", volume=40)
        make("Sistema de gestión de calidad", category="management", order=3, owner=people["calidad"], area="Calidad",
             purpose="Política, objetivos, auditorías internas y revisión por la dirección.")

        for a, b, item in ((plan, alm, "Orden de trabajo liberada"), (alm, urd, "Hilo surtido"), (urd, tej, "Plegador urdido"),
                           (tej, rev, "Tela cruda"), (rev, emb, "Tela liberada"), (mant, tej, "Telar disponible")):
            ProcessLink.objects.create(supplier=a, customer=b, item=item)
        mrev = prod.revisions.first()
        for n in mrev.content["asis"]["nodes"]:
            n["subprocess"] = {"Planeación": plan.id, "Almacén": alm.id, "Urdido": urd.id, "Tejido": tej.id,
                               "Revisado y acabado": rev.id, "Empaque y embarque": emb.id}.get(n["text"])
        mrev.save()

        # Fallas y PFMEA en Tejido
        fm1 = FailureMode.objects.create(process=tej, name="Orden llega incompleta a tejido")
        fm2 = FailureMode.objects.create(process=tej, name="Paro de telar no registrado")
        fm3 = FailureMode.objects.create(process=tej, name="Plegador con hilos de más o de menos")
        for back in range(5, 150, 6):
            mode = rnd.choice([fm1, fm1, fm2, fm3])
            node, label = {fm1.id: ("d1", "¿La orden está lista (sistema y papel)?"), fm2.id: ("a7", "Anotar metros y paros en la orden"),
                           fm3.id: ("a4", "Montar plegador y pasar hilos")}[mode.id]
            Failure.objects.create(process=tej, node_id=node, node_label=label, mode=mode, created_by=user,
                                   description=rnd.choice(["Orden sin ficha técnica", "Orden solo en papel, no en sistema",
                                                           "Paro anotado al final del turno", "Plegador regresado a urdido"]),
                                   occurred_on=today - timedelta(days=back), status="open" if back < 15 else "closed",
                                   reference=f"OT-{1000 + back}")
        PfmeaItem.objects.create(process=tej, node_id="d1", node_label="¿La orden está lista (sistema y papel)?",
                                 function="Aceptar solo órdenes completas", mode=fm1, effect="Telar parado esperando información",
                                 severity=7, cause="La orden se libera sin todos los requisitos", prevention_controls="Ninguno",
                                 occurrence=7, detection_controls="El supervisor revisa al recibir", detection=4,
                                 recommended_action="Lista de requisitos por proceso: solo pasan órdenes listas", sort_order=1,
                                 severity_after=7, occurrence_after=3, detection_after=3)
        Proposal.objects.create(process=tej, node_id="a7", node_label="Anotar metros y paros en la orden", created_by=people["tejido"],
                                text="Registrar paros al momento en una tablet junto al telar en lugar de al final del turno.", changes_flow=True)

        # Kaizen con ahorro validado y uno en curso
        bb = user or people["calidad"]
        k = Kaizen.objects.create(process=tej, node_id="d1", node_label="¿La orden está lista (sistema y papel)?",
                                  title="Solo pasan órdenes listas", owner=people["planeacion"], created_by=people["planeacion"],
                                  problem="Los telares se paraban esperando órdenes incompletas.",
                                  root_cause="Planeación liberaba órdenes sin ficha técnica ni capacidad revisada.",
                                  countermeasure="Requisitos por proceso; la orden no pasa hasta estar completa en sistema y papel.",
                                  waste="waiting", ecrs="eliminate", changes_flow=True, stage="closed", time_before=6, time_after=1,
                                  time_unit="h", annual_volume=720, labor_rate=Decimal("8"), currency="USD", savings_type="hard",
                                  planned_start=date(year, 3, 1), due_date=date(year, 4, 30), actual_finish=date(year, 4, 20),
                                  implemented_on=date(year, 4, 20), budget=Decimal("1500"), actual_cost=Decimal("1200"),
                                  scope_planned="Requisitos por proceso\nRegistro en sistema y papel\nCapacitación", scope_delivered_pct=100,
                                  review_status="accepted", reviewed_by=bb, reviewed_at=_dt(date(year, 2, 25)),
                                  effectiveness="effective", effectiveness_notes="Horas de telar parado por orden incompleta: 6 -> 1",
                                  verified_by=bb, verified_at=_dt(date(year, 6, 1)), standardization="Instructivo de liberación de órdenes",
                                  savings_status="validated", validated_hours_annual=3600, validated_savings_annual=Decimal("28800"),
                                  savings_validated_by=bb, savings_validated_at=_dt(date(year, 6, 3)),
                                  savings_notes="720 órdenes x 5 h de telar a 8 USD/h (datos de ejemplo).")
        Kaizen.objects.filter(pk=k.pk).update(closed_at=_dt(date(year, 6, 5)))
        ActionItem.objects.create(kaizen=k, description="Definir requisitos de cada proceso", owner=people["planeacion"],
                                  due_date=date(year, 3, 15), status="done")
        k2 = Kaizen.objects.create(process=mant, title="Kit de refacciones críticas", owner=people["mantenimiento"],
                                   created_by=people["mantenimiento"], problem="Telares parados 12 h esperando refacción.",
                                   countermeasure="Mínimos y máximos de las 10 refacciones más usadas.", waste="waiting", ecrs="eliminate",
                                   stage="do", currency="USD", time_before=12, time_after=3, annual_volume=120,
                                   planned_start=date(year, 9, 1), due_date=today + timedelta(days=30), review_status="accepted",
                                   reviewed_by=bb, budget=Decimal("4000"))
        ActionItem.objects.create(kaizen=k2, description="Lista de las 10 refacciones más usadas", owner=people["mantenimiento"],
                                  due_date=today - timedelta(days=10), status="done")

        m = Metric.objects.create(process=tej, name="Horas de telar parado por orden incompleta", unit="h", direction="lower",
                                  target=1, aggregation="week", description="Datos de ejemplo capturados a mano.")
        k.metric = m
        k.save(update_fields=["metric"])
        start = date(year, 1, 5)
        for d in range((today - start).days):
            day = start + timedelta(days=d)
            if day.weekday() >= 5:
                continue
            base = 6 if day < k.implemented_on else 1.2
            MetricPoint.objects.create(metric=m, date=day, value=round(max(0, base + rnd.uniform(-1, 1)), 2))

        ImprovementTarget.objects.update_or_create(year=year, defaults={"savings_target": Decimal("50000"), "hours_target": 5000,
                                                                         "kaizen_target": 6, "currency": "USD"})
        self.stdout.write(self.style.SUCCESS(f"Caso de ejemplo cargado: {Process.objects.count()} procesos, {Kaizen.objects.count()} kaizens."))
