"""
Lienzo de flujos (tipo pizarrón): pasos, decisiones y notas de problema / documento en posiciones libres,
unidos por conexiones. Cada flujo pertenece a una empresa; sus piezas se filtran a través del flujo.
"""
import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.models import TimeStamped
from apps.orgs.managers import DeEmpresa, EmpresaManager


def abreviar_area(area):
    """Abreviatura de 3 letras para el código del documento: la inicial y las siguientes consonantes.
    Producción → PRD, Compras → CMP, Ventas → VNT, Mantenimiento → MNT. Sin área → GEN."""
    import unicodedata
    t = unicodedata.normalize("NFKD", area or "").encode("ascii", "ignore").decode().upper()
    letras = [c for c in t if c.isalpha()]
    if not letras:
        return "GEN"
    cons = [c for c in letras[1:] if c not in "AEIOU"]
    return (letras[0] + "".join(cons))[:3].ljust(3, "X")


class Departamento(DeEmpresa, TimeStamped):
    """Departamento de la empresa: agrupa sus flujos, da el código (PRO-PRD-001) y, si tiene editores,
    solo ellos (más dueños y administradores) cambian sus flujos."""

    objects = EmpresaManager("organization")
    all_objects = models.Manager()

    nombre = models.CharField(max_length=80)
    codigo = models.CharField(max_length=6, blank=True, help_text="Abreviatura para los códigos, p. ej. PRD")
    color = models.CharField(max_length=9, default="#1a365d")
    orden = models.PositiveSmallIntegerField(default=0)
    responsable = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    editores = models.ManyToManyField(settings.AUTH_USER_MODEL, blank=True, related_name="departamentos_editor",
                                      help_text="Quién edita los flujos de este departamento (vacío: cualquier editor)")

    class Meta:
        ordering = ["orden", "nombre"]
        constraints = [models.UniqueConstraint(fields=["organization", "nombre"], name="uniq_departamento")]

    def __str__(self):
        return self.nombre

    @property
    def abreviatura(self):
        return (self.codigo or abreviar_area(self.nombre)).upper()


class Flujo(DeEmpresa, TimeStamped):
    class Categoria(models.TextChoices):
        ESTRATEGICO = "estrategico", "Estratégico (dirección)"
        CLAVE = "clave", "Clave (operación)"
        SOPORTE = "soporte", "Soporte"

    objects = EmpresaManager("organization")
    all_objects = models.Manager()

    nombre = models.CharField(max_length=160)
    descripcion = models.TextField(blank=True)
    area = models.CharField(max_length=80, blank=True, help_text="Área del negocio (para filtrar)")
    unidad_tiempo = models.CharField(max_length=6, default="min", help_text="min | h | d")
    creado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    # Ficha del proceso (ISO 9001 4.4 / ISO 10013): lo que el documento controlado necesita además del diagrama.
    codigo = models.CharField(max_length=30, blank=True, help_text="Identificación del documento, p. ej. PRO-PRD-001")
    dueno = models.CharField(max_length=120, blank=True, help_text="Dueño del proceso (puesto)")
    alcance = models.TextField(blank=True, help_text="Dónde empieza y termina, a qué aplica y a qué no")
    proveedores = models.TextField(blank=True)
    entradas = models.TextField(blank=True)
    salidas = models.TextField(blank=True)
    clientes = models.TextField(blank=True)
    recursos = models.TextField(blank=True, help_text="Personal, equipo, sistemas, ambiente")
    definiciones = models.TextField(blank=True, help_text="Términos y abreviaturas, uno por línea: término: significado")
    referencias = models.TextField(blank=True, help_text="Normas, documentos y formatos relacionados, uno por línea")
    retencion = models.CharField(max_length=200, blank=True, help_text="Cuánto se conservan los registros que genera")
    revision_meses = models.PositiveSmallIntegerField(default=12, help_text="Cada cuántos meses se revisa el documento")
    # Instrucción de trabajo (IT) del subproceso: lo que el operador necesita además de los pasos
    it_seguridad = models.TextField(blank=True, help_text="Puntos de seguridad, uno por línea")
    it_calidad = models.TextField(blank=True, help_text="Puntos clave de calidad, uno por línea")
    it_herramientas = models.TextField(blank=True, help_text="Herramientas y equipo, uno por línea")
    it_materiales = models.TextField(blank=True, help_text="Materiales e insumos, uno por línea")
    it_epp = models.TextField(blank=True, help_text="Equipo de protección personal, uno por línea")
    padre = models.ForeignKey("Nodo", null=True, blank=True, on_delete=models.SET_NULL, related_name="subprocesos",
                              help_text="Subproceso: el paso del flujo de arriba que este flujo detalla")
    # Empresa grande: dónde vive el flujo y quién responde por él
    departamento = models.ForeignKey(Departamento, null=True, blank=True, on_delete=models.SET_NULL, related_name="flujos")
    categoria = models.CharField(max_length=12, blank=True, choices=Categoria.choices,
                                 help_text="Mapa de procesos: estratégico, clave u operativo, o de soporte")
    proyecto = models.CharField(max_length=80, blank=True, help_text="Proyecto o macroproceso al que pertenece")
    responsable = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
                                    help_text="Persona dueña del flujo (el puesto va en «dueño del proceso»)")

    FICHA = ["codigo", "dueno", "alcance", "proveedores", "entradas", "salidas", "clientes", "recursos", "definiciones",
             "referencias", "retencion", "revision_meses", "it_seguridad", "it_calidad", "it_herramientas", "it_materiales", "it_epp"]

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return self.nombre

    @property
    def codigo_efectivo(self):
        """Código del procedimiento: PRO-ÁREA-NNN (la hoja de proceso usa el mismo con HP-)."""
        if self.codigo:
            return self.codigo
        area = self.departamento.abreviatura if self.departamento_id and self.departamento else abreviar_area(self.area)
        # consecutivo por empresa y área: el primer flujo de Producción es PRO-PRD-001, el segundo PRO-PRD-002…
        n = Flujo.all_objects.filter(organization_id=self.organization_id, area__iexact=self.area or "", pk__lte=self.pk).count()
        return f"PRO-{area}-{max(n, 1):03d}"


class FlujoRevision(TimeStamped):
    """
    Revisión controlada del documento del flujo (ISO 9001 7.5.2 y 7.5.3): copia congelada del flujo, quién la elaboró,
    revisó y aprobó (firma electrónica: contraseña + huella SHA-256 del contenido), fecha de vigencia y próxima revisión.
    El flujo sigue editándose como borrador; la revisión aprobada es la que vale.
    """

    class Estado(models.TextChoices):
        EN_REVISION = "en_revision", "En revisión"
        APROBADA = "aprobada", "Vigente"
        REEMPLAZADA = "reemplazada", "Reemplazada"
        RECHAZADA = "rechazada", "Rechazada"

    objects = EmpresaManager("flujo__organization")
    all_objects = models.Manager()

    flujo = models.ForeignKey(Flujo, on_delete=models.CASCADE, related_name="revisiones")
    numero = models.PositiveIntegerField()
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.EN_REVISION)
    contenido = models.JSONField(default=dict, help_text="Flujo congelado: ficha, carriles, piezas, conexiones y métricas")
    descripcion_cambio = models.TextField()
    elaborado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    revisado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    revisado_en = models.DateTimeField(null=True, blank=True)
    aprobado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    aprobado_en = models.DateTimeField(null=True, blank=True)
    comentario = models.TextField(blank=True, help_text="Comentario de revisión o motivo de rechazo")
    vigente_desde = models.DateField(null=True, blank=True)
    proxima_revision = models.DateField(null=True, blank=True)
    reemplazada_en = models.DateTimeField(null=True, blank=True)
    huella = models.CharField(max_length=64, blank=True, help_text="SHA-256 del contenido aprobado")

    class Meta:
        ordering = ["flujo", "-numero"]
        constraints = [models.UniqueConstraint(fields=["flujo", "numero"], name="uniq_flujo_revision")]

    def __str__(self):
        return f"{self.flujo.codigo_efectivo} rev. {self.numero}"


class Carril(TimeStamped):
    """Banda horizontal del flujo: un área o puesto responsable (swimlane)."""

    objects = EmpresaManager("flujo__organization")
    all_objects = models.Manager()

    flujo = models.ForeignKey(Flujo, on_delete=models.CASCADE, related_name="carriles")
    nombre = models.CharField(max_length=80)
    orden = models.PositiveIntegerField(default=0)
    y = models.FloatField(default=0, help_text="Borde superior de la banda en el lienzo")
    alto = models.FloatField(default=200)

    class Meta:
        ordering = ["orden", "id"]


class Nodo(TimeStamped):
    """Una pieza del lienzo. Los tipos 'problema', 'documento' y 'nota' son anotaciones (tipo post-it)."""

    class Tipo(models.TextChoices):
        PASO = "paso", "Trabajo"
        DECISION = "decision", "Decisión"
        INICIO = "inicio", "Inicio"
        FIN = "fin", "Fin"
        ESPERA = "espera", "Espera / inventario"
        SISTEMA = "sistema", "Sistema"
        SUBPROCESO = "subproceso", "Subproceso"
        TRANSPORTE = "transporte", "Transporte"
        ALMACEN = "almacen", "Almacén"
        INSPECCION = "inspeccion", "Inspección"
        DOCUMENTO = "documento", "Documento"
        PROBLEMA = "problema", "Problema"
        KAIZEN = "kaizen", "Kaizen"
        NOTA = "nota", "Nota"

    class Valor(models.TextChoices):
        # Clasificación de valor de LeanFlow: VA, NNVA (no agrega valor pero es necesario) y NVA (desperdicio).
        VA = "va", "VA · Agrega valor"
        NECESARIO = "necesario", "NNVA · No agrega valor pero es necesario"
        DESPERDICIO = "desperdicio", "NVA · Desperdicio"

    class Medio(models.TextChoices):
        SISTEMA = "sistema", "Sistema"
        PAPEL = "papel", "Papel"
        AMBOS = "ambos", "Sistema y papel"

    objects = EmpresaManager("flujo__organization")
    all_objects = models.Manager()

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    flujo = models.ForeignKey(Flujo, on_delete=models.CASCADE, related_name="nodos")
    tipo = models.CharField(max_length=10, choices=Tipo.choices, default=Tipo.PASO)
    texto = models.CharField(max_length=300, blank=True)
    detalle = models.TextField(blank=True, help_text="Descripción larga: qué pasa, quién, cuánto tarda, enlace al documento…")
    responsable = models.CharField(max_length=120, blank=True)
    x = models.FloatField(default=0)
    y = models.FloatField(default=0)
    ancho = models.FloatField(null=True, blank=True)
    alto = models.FloatField(null=True, blank=True)
    color = models.CharField(max_length=20, blank=True)
    sobre = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="anotaciones",
                              help_text="Para problemas y documentos: el paso al que se refieren")
    carril = models.ForeignKey(Carril, null=True, blank=True, on_delete=models.SET_NULL, related_name="nodos")
    tiempo_trabajo = models.FloatField(null=True, blank=True, help_text="Minutos de trabajo real por unidad")
    tiempo_espera = models.FloatField(null=True, blank=True, help_text="Minutos de espera antes de este paso")
    valor = models.CharField(max_length=12, choices=Valor.choices, blank=True)
    medio = models.CharField(max_length=8, choices=Medio.choices, blank=True)
    manual = models.BooleanField(default=False, help_text="Actividad manual (como en LeanFlow: ícono de mano)")
    folio = models.CharField(max_length=24, blank=True, help_text="Problemas: REG-PA-AAAA-NNNN · Kaizen: KZ-AAAA-NNNN")
    cuello_botella = models.BooleanField(default=False, help_text="Marcado a mano como cuello de botella (además del calculado)")
    resultado = models.TextField(blank=True, help_text="Kaizen: resultado antes / después")
    severidad = models.PositiveSmallIntegerField(null=True, blank=True, help_text="Problemas: 1 (baja) a 5 (crítica)")
    accion = models.CharField(max_length=300, blank=True, help_text="Problemas: qué se va a hacer")
    # Bandeja de calidad: Nuevo → Atendido («Ya voy») → En acción → Por verificar → Cerrado
    estado = models.CharField(max_length=10, choices=[("abierto", "Nuevo"), ("atendido", "Atendido"), ("en_proceso", "En acción"),
                                                      ("verificar", "Por verificar"), ("resuelto", "Cerrado")],
                              blank=True, help_text="Problemas y mejoras: seguimiento")
    fecha_compromiso = models.DateField(null=True, blank=True, help_text="Problemas: para cuándo queda la acción")
    resuelto_en = models.DateTimeField(null=True, blank=True)
    # Reporte desde el piso (QR del paso): qué pasó, quién y contra qué revisión vigente
    categoria = models.CharField(max_length=12, blank=True, choices=[
        ("paro", "Paro"), ("defecto", "Defecto"), ("seguridad", "Seguridad"), ("material", "Material"),
        ("instruccion", "La instrucción está mal"), ("otro", "Otro")])
    beneficio = models.CharField(max_length=10, blank=True, choices=[("tiempo", "Tiempo"), ("calidad", "Calidad"), ("seguridad", "Seguridad")],
                                 help_text="Mejoras desde el piso: qué se gana")
    origen = models.CharField(max_length=8, blank=True, choices=[("lienzo", "Lienzo"), ("piso", "Reporte desde el piso")])
    reportado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    revision_reportada = models.PositiveIntegerField(null=True, blank=True, help_text="Revisión vigente del flujo al reportar")
    asignado_a = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
                                   help_text="Quién atiende el reporte (persona con nombre, para escalar y avisar)")
    atendido_en = models.DateTimeField(null=True, blank=True, help_text="Cuándo alguien tocó «Ya voy»")
    escalado = models.PositiveSmallIntegerField(default=0, help_text="0 sin escalar · 1 supervisor · 2 gerencia")
    confirmado = models.BooleanField(null=True, blank=True, help_text="Quien reportó confirma si quedó resuelto")
    creado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
                                   help_text="Quién registró el finding o Kaizen (no cambia al cerrarlo)")
    # posición de la nota automática de la IT (relativa a este paso), para que se pueda arrastrar y la recuerde
    it_dx = models.FloatField(null=True, blank=True)
    it_dy = models.FloatField(null=True, blank=True)
    archivo = models.FileField(upload_to="documentos/%Y/%m/", blank=True, help_text="Nota de documento: PDF adjunto (formato, instructivo externo)")
    resuelto_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
                                     help_text="Quién lo marcó como Resuelto (finding) o Aplicada (Kaizen)")
    subflujo = models.ForeignKey(Flujo, null=True, blank=True, on_delete=models.SET_NULL, related_name="+",
                                 help_text="Subprocesos: el flujo que detalla este paso")

    class Meta:
        ordering = ["created_at"]

    def save(self, *args, **kwargs):
        # Seguimiento de problemas: nacen abiertos; al resolverse guardan cuándo; si se reabren, se borra la fecha.
        if self.tipo in (self.Tipo.PROBLEMA, self.Tipo.KAIZEN):
            self.estado = self.estado or "abierto"
            if not self.folio:  # folio consecutivo por empresa y año: problema REG-PA, kaizen KZ
                anio = timezone.localdate().year
                pre = f"{'REG-PA' if self.tipo == self.Tipo.PROBLEMA else 'KZ'}-{anio}-"
                ult = (Nodo.all_objects.filter(flujo__organization_id=self.flujo.organization_id, folio__startswith=pre)
                       .order_by("-folio").values_list("folio", flat=True).first())
                self.folio = f"{pre}{(int(ult[-4:]) + 1 if ult else 1):04d}"
            if self.estado == "resuelto" and not self.resuelto_en:
                self.resuelto_en = timezone.now()
            elif self.estado != "resuelto":
                self.resuelto_en = None
        else:
            self.estado, self.fecha_compromiso, self.resuelto_en = "", None, None
        uf = kwargs.get("update_fields")
        if uf is not None:  # guardado parcial: agrega solo lo que se deriva de lo que cambió
            uf = set(uf)
            if "tipo" in uf:
                uf |= {"estado", "fecha_compromiso", "resuelto_en"}
            elif "estado" in uf:
                uf.add("resuelto_en")
            kwargs["update_fields"] = uf
        super().save(*args, **kwargs)


# Acepta los nombres de LeanFlow (VA, NNVA, NVA) además de los internos.
ALIAS_VALOR = {"va": "va", "nnva": "necesario", "nva": "desperdicio", "necesario": "necesario", "desperdicio": "desperdicio"}


def normalizar_valor(v):
    return ALIAS_VALOR.get(str(v or "").strip().lower(), v) if v else v


class Conexion(TimeStamped):
    objects = EmpresaManager("flujo__organization")
    all_objects = models.Manager()

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    flujo = models.ForeignKey(Flujo, on_delete=models.CASCADE, related_name="conexiones")
    origen = models.ForeignKey(Nodo, on_delete=models.CASCADE, related_name="salidas")
    destino = models.ForeignKey(Nodo, on_delete=models.CASCADE, related_name="entradas")
    etiqueta = models.CharField(max_length=80, blank=True, help_text="Ej.: Sí / No en una decisión")
    # Tipo de línea (práctica de diagramas de flujo / ASME): flujo del material o trabajo, flujo de información o
    # documento (punteada) y regreso o retrabajo (punteada corta). Forma: ortogonal (esquinas) o recta.
    tipo = models.CharField(max_length=12, default="normal", choices=[("normal", "Flujo normal"), ("informacion", "Información o documento"),
                                                                      ("retrabajo", "Regreso o retrabajo")])
    forma = models.CharField(max_length=10, default="ortogonal", choices=[("ortogonal", "Ortogonal"), ("recta", "Recta")])

    class Meta:
        ordering = ["created_at"]

    def save(self, *args, **kwargs):
        # Salidas de una decisión: la primera es «Sí» y la segunda «No» (se pueden cambiar tocando la flecha)
        if self._state.adding and not self.etiqueta and self.origen.tipo == Nodo.Tipo.DECISION:
            hechas = list(Conexion.all_objects.filter(origen=self.origen).values_list("etiqueta", flat=True))
            if "Sí" not in hechas:
                self.etiqueta = "Sí"
            elif "No" not in hechas:
                self.etiqueta = "No"
        super().save(*args, **kwargs)


class ReporteFoto(TimeStamped):
    """Evidencia de un problema o mejora (hasta 3 por reporte). Se guarda re-codificada en JPEG, sin metadatos."""

    objects = EmpresaManager("nodo__flujo__organization")
    all_objects = models.Manager()

    nodo = models.ForeignKey(Nodo, on_delete=models.CASCADE, related_name="fotos")
    imagen = models.ImageField(upload_to="reportes/%Y/%m/", blank=True)
    video = models.FileField(upload_to="reportes/videos/%Y/%m/", blank=True, help_text="Hasta 60 s y 50 MB (MP4, MOV o WebM)")
    despues = models.BooleanField(default=False, help_text="Evidencia del DESPUÉS (cierre); la del reporte no cuenta para cerrar")

    class Meta:
        ordering = ["created_at"]


class Aviso(TimeStamped):
    """Aviso dentro de la app (campana): un reporte nuevo en un paso, un cierre, un escalamiento."""

    objects = EmpresaManager("organization")
    all_objects = models.Manager()

    organization = models.ForeignKey("orgs.Organization", on_delete=models.CASCADE, related_name="+")
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="avisos")
    texto = models.CharField(max_length=300)
    enlace = models.CharField(max_length=200, blank=True)
    nodo = models.ForeignKey(Nodo, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    leido = models.BooleanField(default=False)

    class Meta:
        ordering = ["-created_at"]


class Publicacion(TimeStamped):
    """Flujo compartido en la galería de la comunidad: una copia ANONIMIZADA (sin empresa, personas, correos, teléfonos,
    findings ni fotos) que cualquier empresa puede ver y duplicar. La empresa que lo publicó puede retirarlo."""

    organization = models.ForeignKey("orgs.Organization", on_delete=models.CASCADE, related_name="+")
    flujo_origen = models.ForeignKey(Flujo, null=True, blank=True, on_delete=models.SET_NULL, related_name="publicaciones")
    publicado_por = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    titulo = models.CharField(max_length=160)
    descripcion = models.TextField(blank=True)
    industria = models.CharField(max_length=60, blank=True)
    autor = models.CharField(max_length=120, blank=True, help_text="Cómo aparece quien lo publicó; vacío = anónimo")
    contenido = models.JSONField(default=dict)
    pasos = models.PositiveIntegerField(default=0)
    duplicados = models.PositiveIntegerField(default=0)
    retirada = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return self.titulo
