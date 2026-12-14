from django.db import models

from .context import SIN_CONTEXTO, empresa_actual


class EmpresaQuerySet(models.QuerySet):
    """
    QuerySet que filtra por la empresa activa EN EL MOMENTO DE LEER, no al construirse.

    Importa porque muchas vistas definen `queryset = Modelo.objects...` una sola vez al cargar el programa:
    si el filtro se aplicara al construir, quedaría congelado con la empresa de la primera petición
    y otra empresa vería esos datos. Aquí cada lectura (iterar, contar, existe, agregar, actualizar, borrar)
    aplica la empresa de la petición en curso.
    """

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._filtrar_empresa = False

    def _clone(self):
        c = super()._clone()
        c._filtrar_empresa = self._filtrar_empresa
        return c

    def _con_empresa(self):
        """Copia de esta consulta con el filtro de la empresa activa ya aplicado."""
        q = super()._clone()
        q._filtrar_empresa = False
        org = empresa_actual()
        if org is SIN_CONTEXTO:
            return q
        if org is None:
            return q.none()
        ruta = self.model._ruta_empresa
        if q.query.is_sliced:
            low, high = q.query.low_mark, q.query.high_mark
            q.query.clear_limits()
            q = q.filter(**{ruta: org})
            q.query.set_limits(low, high)
            return q
        return q.filter(**{ruta: org})

    # --- todas las formas de leer o escribir pasan por la empresa activa ---
    def _fetch_all(self):
        if self._result_cache is None and self._filtrar_empresa:
            f = self._con_empresa()
            f._fetch_all()
            self._result_cache = f._result_cache
            self._prefetch_done = f._prefetch_done
            return
        super()._fetch_all()

    def _envolver(nombre):
        def metodo(self, *args, **kwargs):
            if self._filtrar_empresa:
                return getattr(self._con_empresa(), nombre)(*args, **kwargs)
            return getattr(super(EmpresaQuerySet, self), nombre)(*args, **kwargs)

        metodo.__name__ = nombre
        return metodo

    count = _envolver("count")
    exists = _envolver("exists")
    aggregate = _envolver("aggregate")
    update = _envolver("update")
    delete = _envolver("delete")
    iterator = _envolver("iterator")
    in_bulk = _envolver("in_bulk")
    contains = _envolver("contains")
    explain = _envolver("explain")
    del _envolver


class EmpresaManager(models.Manager.from_queryset(EmpresaQuerySet)):
    """
    Manager por defecto de los modelos de empresa. Sin empresa activa en una petición no devuelve nada.
    Django lo usa también para validar referencias en la API (no se puede apuntar a un registro de otra empresa)
    y como base de los managers de relaciones.
    """

    use_in_migrations = False

    def __init__(self, ruta=None):
        super().__init__()
        self._ruta = ruta

    def contribute_to_class(self, cls, name):
        super().contribute_to_class(cls, name)
        if self._ruta and not cls._meta.abstract:
            cls._ruta_empresa = self._ruta  # la ruta vive en el modelo: los managers de relaciones la heredan

    def get_queryset(self):
        qs = super().get_queryset()
        qs._filtrar_empresa = True
        return qs


class DeEmpresa(models.Model):
    """Modelo raíz de una empresa: guarda su empresa y la toma sola de la petición al crearse."""

    organization = models.ForeignKey("orgs.Organization", on_delete=models.CASCADE, null=True, blank=True,
                                     related_name="+", db_index=True)

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if self.organization_id is None:
            org = empresa_actual()
            if org is not None and org is not SIN_CONTEXTO:
                self.organization = org
        super().save(*args, **kwargs)
