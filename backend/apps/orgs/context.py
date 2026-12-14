"""
Empresa activa de la petición en curso.

  SIN_CONTEXTO  fuera de una petición web (migraciones, comandos, shell): no se filtra nada.
  None          petición sin empresa (anónima o usuario sin membresía): NO se ve nada.
  Organization  solo los datos de esa empresa.
"""
from contextvars import ContextVar

SIN_CONTEXTO = object()
_actual: ContextVar = ContextVar("empresa_actual", default=SIN_CONTEXTO)


def empresa_actual():
    return _actual.get()


def fijar_empresa(org):
    return _actual.set(org)


def restaurar(token):
    _actual.reset(token)


class usando_empresa:
    """with usando_empresa(org): ...  (comandos y pruebas)"""

    def __init__(self, org):
        self.org = org

    def __enter__(self):
        self._t = fijar_empresa(self.org)
        return self.org

    def __exit__(self, *exc):
        restaurar(self._t)
