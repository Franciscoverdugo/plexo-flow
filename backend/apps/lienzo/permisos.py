"""Quién cambia qué flujo (empresa grande).

- Dueño y administrador de la empresa: todos los flujos.
- Editor: los flujos de los departamentos donde es editor; si un departamento no tiene editores asignados, cualquier editor.
  Los flujos sin departamento los cambia cualquier editor (así una empresa chica no tiene que configurar nada).
- Calidad, lector y reporta: no cambian el diagrama (Calidad registra findings y pasos en piso, aparte).
"""
from rest_framework.exceptions import PermissionDenied

from apps.accounts.models import ROLE_RANK, Role, role_of


def _departamento(flujo):
    return flujo.departamento if flujo is not None and flujo.departamento_id else None


def puede_editar(user, flujo) -> bool:
    r = role_of(user)
    if r is None:
        return False
    if ROLE_RANK[r] >= ROLE_RANK[Role.OWNER]:
        return True
    if ROLE_RANK[r] < ROLE_RANK[Role.EDITOR]:
        return False
    dep = _departamento(flujo)
    if dep is None:
        return True
    eds = getattr(dep, "_editores_ids", None)
    if eds is None:
        eds = dep._editores_ids = {u.pk for u in dep.editores.all()}  # usa el prefetch de la lista
    return not eds or user.pk in eds


def exigir_edicion(user, flujo):
    if not puede_editar(user, flujo):
        dep = _departamento(flujo)
        if dep is not None and ROLE_RANK.get(role_of(user) or "", -1) >= ROLE_RANK[Role.EDITOR]:
            raise PermissionDenied(f"Este flujo es del departamento {dep.nombre}; lo cambian sus editores. Pide acceso a quien lo administra.")
        raise PermissionDenied("Necesitas rol de editor.")


def puede_recorrer(user, flujo) -> bool:
    """Registrar pasos en piso (recorrido): Calidad en cualquier departamento; los demás, si pueden editar el flujo."""
    r = role_of(user)
    return r == Role.CALIDAD or puede_editar(user, flujo)
