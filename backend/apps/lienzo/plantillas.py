"""Plantillas para empezar rápido. Todos los datos son genéricos e ilustrativos (sin clientes ni empresas reales)."""


def _cadena(pasos, carril_por_defecto=None):
    """[(ref, texto, tipo, carril, trabajo, espera, valor, medio)] encadenados en orden."""
    ops, previo = [], None
    for ref, texto, tipo, carril, trabajo, espera, valor, medio in pasos:
        op = {"op": "paso", "ref": ref, "texto": texto, "tipo": tipo, "carril": carril or carril_por_defecto}
        if trabajo is not None:
            op["tiempo_trabajo"] = trabajo
        if espera is not None:
            op["tiempo_espera"] = espera
        if valor:
            op["valor"] = valor
        if medio:
            op["medio"] = medio
        if previo:
            op["despues_de"] = previo
        ops.append(op)
        previo = ref
    return ops


PLANTILLAS = {
    "planta-textil": {
        "nombre": "Del pedido al embarque (planta textil)",
        "area": "Producción",
        "descripcion": "Caso del video: planta textil con órdenes en sistema y papel. Regla: solo pasan órdenes listas.",
        "unidad": "h",
        "ops": lambda: [
            *[{"op": "carril", "nombre": c} for c in ("Planeación", "Almacén", "Urdido", "Tejido", "Revisado y acabado", "Embarque")],
            *_cadena([
                ("ini", "Pedido confirmado", "inicio", "Planeación", None, None, "", ""),
                ("lib", "Liberar orden de trabajo", "paso", "Planeación", 1, 8, "necesario", "ambos"),
                ("sur", "Surtir hilo", "transporte", "Almacén", 2, 6, "necesario", "papel"),
                ("urd", "Urdir plegador", "paso", "Urdido", 6, 10, "va", "papel"),
                ("ok", "¿Orden lista para tejer?", "decision", "Tejido", 0.2, None, "necesario", ""),
                ("tej", "Tejer metros de la orden", "paso", "Tejido", 16, 24, "va", "ambos"),
                ("rev", "Revisar y clasificar defectos", "paso", "Revisado y acabado", 4, 12, "necesario", "papel"),
                ("aca", "Aplicar acabado", "paso", "Revisado y acabado", 3, 4, "va", "sistema"),
                ("emp", "Empacar y documentar embarque", "paso", "Embarque", 3, 6, "necesario", "ambos"),
                ("fin", "Tela embarcada", "fin", "Embarque", None, None, "", ""),
            ]),
            {"op": "conectar", "origen": "ok", "destino": "sur", "etiqueta": "No: falta algo"},
            {"op": "problema", "sobre": "ok", "texto": "Órdenes llegan incompletas a tejido", "severidad": 5,
             "accion": "Requisitos por proceso: solo pasan órdenes listas", "detalle": "El telar espera mientras se completa la orden"},
            {"op": "problema", "sobre": "sur", "texto": "Salida de hilo solo en papel", "severidad": 3, "accion": "Registrar salida en sistema"},
            {"op": "documento", "sobre": "lib", "texto": "Instructivo de liberación de órdenes"},
        ],
    },
    "pedido-a-entrega": {
        "nombre": "Del pedido a la entrega",
        "area": "Ventas",
        "descripcion": "Un pedido desde que llega hasta que se entrega y se cobra.",
        "unidad": "h",
        "ops": lambda: [
            *[{"op": "carril", "nombre": c} for c in ("Ventas", "Almacén", "Logística", "Cobranza")],
            *_cadena([
                ("ini", "Llega el pedido", "inicio", "Ventas", None, None, "", ""),
                ("cap", "Capturar pedido", "paso", "Ventas", 0.5, 2, "necesario", "sistema"),
                ("cre", "¿Tiene crédito?", "decision", "Cobranza", 0.2, 4, "necesario", ""),
                ("sur", "Surtir y empacar", "paso", "Almacén", 1, 6, "va", "papel"),
                ("env", "Programar envío", "sistema", "Logística", 0.3, 12, "necesario", "sistema"),
                ("ent", "Entregar al cliente", "paso", "Logística", 2, 0, "va", "papel"),
                ("fac", "Facturar y cobrar", "paso", "Cobranza", 0.5, 48, "necesario", "sistema"),
                ("fin", "Pedido cobrado", "fin", "Cobranza", None, None, "", ""),
            ]),
            {"op": "problema", "sobre": "cre", "texto": "Revisión de crédito tarda medio día", "severidad": 3, "accion": "Límites de crédito precargados"},
        ],
    },
    "compras": {
        "nombre": "Compras",
        "area": "Compras",
        "descripcion": "De la requisición al pago del proveedor.",
        "unidad": "d",
        "ops": lambda: [
            *[{"op": "carril", "nombre": c} for c in ("Solicitante", "Compras", "Proveedor", "Almacén", "Cuentas por pagar")],
            *_cadena([
                ("ini", "Necesidad de material", "inicio", "Solicitante", None, None, "", ""),
                ("req", "Hacer requisición", "paso", "Solicitante", 0.1, 1, "necesario", "papel"),
                ("cot", "Cotizar con 3 proveedores", "paso", "Compras", 0.5, 3, "necesario", "sistema"),
                ("apr", "¿Aprobada?", "decision", "Compras", 0.1, 2, "necesario", ""),
                ("oc", "Emitir orden de compra", "sistema", "Compras", 0.1, 0, "necesario", "sistema"),
                ("sur", "Surtir pedido", "paso", "Proveedor", 1, 5, "va", ""),
                ("rec", "Recibir e inspeccionar", "paso", "Almacén", 0.2, 1, "necesario", "papel"),
                ("pag", "Programar pago", "paso", "Cuentas por pagar", 0.1, 15, "necesario", "sistema"),
                ("fin", "Proveedor pagado", "fin", "Cuentas por pagar", None, None, "", ""),
            ]),
            {"op": "problema", "sobre": "apr", "texto": "Aprobaciones esperan al director", "severidad": 4, "accion": "Montos de aprobación por nivel"},
        ],
    },
    "servicio-al-cliente": {
        "nombre": "Atención de una queja",
        "area": "Servicio al cliente",
        "descripcion": "Desde que el cliente reporta hasta que se cierra el caso.",
        "unidad": "h",
        "ops": lambda: [
            *[{"op": "carril", "nombre": c} for c in ("Cliente", "Atención a clientes", "Soporte técnico", "Calidad")],
            *_cadena([
                ("ini", "Cliente reporta", "inicio", "Cliente", None, None, "", ""),
                ("reg", "Registrar caso", "sistema", "Atención a clientes", 0.2, 1, "necesario", "sistema"),
                ("res", "¿Se resuelve en la llamada?", "decision", "Atención a clientes", 0.3, 0, "va", ""),
                ("dia", "Diagnosticar", "paso", "Soporte técnico", 2, 24, "va", "sistema"),
                ("sol", "Aplicar solución", "paso", "Soporte técnico", 1, 4, "va", ""),
                ("cau", "Analizar causa raíz", "paso", "Calidad", 2, 48, "necesario", "papel"),
                ("cie", "Confirmar con el cliente y cerrar", "paso", "Atención a clientes", 0.3, 8, "va", "sistema"),
                ("fin", "Caso cerrado", "fin", "Cliente", None, None, "", ""),
            ]),
            {"op": "conectar", "origen": "res", "destino": "cie", "etiqueta": "Sí"},
            {"op": "problema", "sobre": "dia", "texto": "El caso espera un día a que lo tome soporte", "severidad": 4, "accion": "Guardias por turno"},
        ],
    },
}


def lista():
    return [{"clave": k, "nombre": v["nombre"], "area": v["area"], "descripcion": v["descripcion"]} for k, v in PLANTILLAS.items()]


def crear(clave, user=None, nombre=None):
    from .lote import aplicar
    from .models import Flujo

    p = PLANTILLAS[clave]
    f = Flujo.objects.create(nombre=nombre or p["nombre"], descripcion=p["descripcion"], area=p["area"],
                             unidad_tiempo=p["unidad"], creado_por=user)
    aplicar(f, p["ops"](), acomodar_al_final=True)
    return f
