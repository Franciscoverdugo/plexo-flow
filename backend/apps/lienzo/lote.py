"""
Cambios en lote sobre un flujo: todo o nada, máximo 200 operaciones, con vista previa.
Lo usan el servidor MCP (Claude arma o cambia un flujo en una sola llamada) y las plantillas.

Operaciones (cada una es un dict con "op"):
  carril     {"ref","nombre"}                               crea un carril (área / puesto)
  paso       {"ref","texto","tipo","carril","tiempo_trabajo","tiempo_espera","valor (VA|NNVA|NVA)","medio","responsable","detalle","despues_de","etiqueta"}
  conectar   {"origen","destino","etiqueta"}
  cambiar    {"id", ...campos}                               cambia un paso o anotación
  borrar     {"id"}                                          borra un paso o anotación (y sus flechas)
  problema   {"sobre","texto","severidad","accion","detalle"}
  kaizen     {"sobre","texto"(idea),"detalle"(problema),"accion"(contramedida),"responsable","fecha_compromiso","estado","resultado"}
  documento  {"sobre","texto","detalle"}
"ref" es un nombre temporal para referirse en el mismo lote a lo que se crea; también se aceptan ids existentes.
"""
from django.db import transaction

from .analisis import PASOS
from .models import Carril, Conexion, Nodo, normalizar_valor

MAX_OPS = 200
CAMPOS = {"texto", "tipo", "tiempo_trabajo", "tiempo_espera", "valor", "medio", "responsable", "detalle", "x", "y",
          "severidad", "accion", "color", "estado", "fecha_compromiso", "manual", "cuello_botella", "resultado"}


class ErrorLote(Exception):
    pass


class _Revertir(Exception):
    pass


def aplicar(flujo, ops, preview=False, acomodar_al_final=None):
    if not isinstance(ops, list) or not ops:
        raise ErrorLote("Manda una lista de operaciones.")
    if len(ops) > MAX_OPS:
        raise ErrorLote(f"Máximo {MAX_OPS} operaciones por lote.")
    resumen = {"carriles": 0, "pasos": 0, "conexiones": 0, "cambios": 0, "borrados": 0, "anotaciones": 0}
    refs = {}
    try:
        with transaction.atomic():
            from .models import Carril as _C
            carriles = {c.nombre.lower(): c for c in _C.objects.filter(flujo=flujo)}

            def nodo(ref, campo="paso"):
                if ref in refs and isinstance(refs[ref], Nodo):
                    return refs[ref]
                n = Nodo.objects.filter(flujo=flujo, pk=ref).first() if ref else None
                if not n:
                    raise ErrorLote(f"{campo}: no encuentro «{ref}» en este flujo.")
                return n

            def carril(ref):
                if not ref:
                    return None
                if ref in refs and isinstance(refs[ref], Carril):
                    return refs[ref]
                c = carriles.get(str(ref).lower()) or (Carril.objects.filter(flujo=flujo, pk=ref).first() if str(ref).isdigit() else None)
                if not c:  # se crea al vuelo si se nombra uno nuevo
                    c = Carril.objects.create(flujo=flujo, nombre=str(ref)[:80], orden=len(carriles))
                    carriles[c.nombre.lower()] = c
                    resumen["carriles"] += 1
                return c

            for i, op in enumerate(ops, 1):
                tipo_op = (op or {}).get("op")
                if isinstance(op, dict) and op.get("valor"):
                    op = {**op, "valor": normalizar_valor(op["valor"])}  # acepta VA / NNVA / NVA (LeanFlow)
                try:
                    if tipo_op == "carril":
                        c = carril(op.get("nombre"))
                        if op.get("ref"):
                            refs[op["ref"]] = c
                    elif tipo_op == "paso":
                        t = op.get("tipo", "paso")
                        if t not in PASOS:
                            raise ErrorLote(f"tipo de paso no válido: {t}")
                        datos = {k: op[k] for k in CAMPOS & set(op) if k != "tipo"}
                        n = Nodo.objects.create(flujo=flujo, tipo=t, carril=carril(op.get("carril")), **datos)
                        resumen["pasos"] += 1
                        if op.get("ref"):
                            refs[op["ref"]] = n
                        if op.get("despues_de"):
                            Conexion.objects.create(flujo=flujo, origen=nodo(op["despues_de"], "despues_de"), destino=n,
                                                    etiqueta=op.get("etiqueta", "")[:80])
                            resumen["conexiones"] += 1
                    elif tipo_op == "conectar":
                        o, d = nodo(op.get("origen"), "origen"), nodo(op.get("destino"), "destino")
                        if o == d:
                            raise ErrorLote("una pieza no puede conectarse consigo misma")
                        Conexion.objects.create(flujo=flujo, origen=o, destino=d, etiqueta=(op.get("etiqueta") or "")[:80])
                        resumen["conexiones"] += 1
                    elif tipo_op == "cambiar":
                        n = nodo(op.get("id"), "id")
                        for k in CAMPOS & set(op):
                            setattr(n, k, op[k])
                        if "carril" in op:
                            n.carril = carril(op["carril"])
                        n.save()
                        resumen["cambios"] += 1
                    elif tipo_op == "borrar":
                        nodo(op.get("id"), "id").delete()
                        resumen["borrados"] += 1
                    elif tipo_op in ("problema", "documento", "kaizen"):
                        s = nodo(op["sobre"], "sobre") if op.get("sobre") else None
                        n = Nodo.objects.create(flujo=flujo, tipo=tipo_op, texto=(op.get("texto") or "")[:300], sobre=s,
                                                detalle=op.get("detalle", ""), severidad=op.get("severidad"),
                                                accion=(op.get("accion") or "")[:300], responsable=(op.get("responsable") or "")[:120],
                                                fecha_compromiso=op.get("fecha_compromiso") or None, resultado=op.get("resultado", ""),
                                                estado=op.get("estado", ""),
                                                x=(s.x + 8 if s else 0), y=(s.y + (-62 if tipo_op == "problema" else 94) if s else -150))
                        resumen["anotaciones"] += 1
                        if op.get("ref"):
                            refs[op["ref"]] = n
                    else:
                        raise ErrorLote(f"operación desconocida «{tipo_op}»")
                except ErrorLote as e:
                    raise ErrorLote(f"Operación {i} ({tipo_op}): {e}") from None
                except Exception as e:  # datos inválidos (p. ej. valor fuera de opciones)
                    raise ErrorLote(f"Operación {i} ({tipo_op}): {e}") from None

            if acomodar_al_final if acomodar_al_final is not None else (resumen["pasos"] > 0):
                from .analisis import acomodar

                acomodar(flujo)
            nuevos = {r: str(o.pk) for r, o in refs.items()}
            if preview:
                raise _Revertir()
    except _Revertir:
        return {"preview": True, "resumen": resumen, "ids_nuevos": {}}
    flujo.save(update_fields=["updated_at"])
    return {"preview": False, "resumen": resumen, "ids_nuevos": nuevos}
