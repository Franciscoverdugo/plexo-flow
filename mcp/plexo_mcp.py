"""
Servidor MCP de Plexo Consulting: controla tus flujos desde Claude.

Claude (Desktop o Code) lo ejecuta en tu computadora y habla con la API usando TU token personal,
así que solo ve y cambia las empresas donde eres miembro, con tu rol en cada una.

Variables de entorno:
  PLEXO_URL      dirección de la API (por defecto http://localhost:8095)
  PLEXO_TOKEN    tu token personal (Mi cuenta → Tokens para Claude). Empieza con plx_
  PLEXO_EMPRESA  (opcional) id de la empresa con la que trabajar; si no, tu empresa activa

Agregarlo a Claude Code:
  claude mcp add plexo --env PLEXO_TOKEN=plx_... -- /ruta/a/.venv/bin/python /ruta/a/mcp/plexo_mcp.py
"""
import logging
import os

import httpx
from mcp.server.fastmcp import FastMCP

URL = os.environ.get("PLEXO_URL", "http://localhost:8095").rstrip("/") + "/api/v1"
TOKEN = os.environ.get("PLEXO_TOKEN", "")
EMPRESA = os.environ.get("PLEXO_EMPRESA", "")

logging.getLogger("httpx").setLevel(logging.WARNING)  # sin ruido en la consola de Claude

mcp = FastMCP("plexo-flow", log_level="WARNING", instructions=(
    "Plexo Flow: mapear, analizar y mejorar procesos de negocio. Un flujo tiene carriles (áreas o puestos responsables), "
    "pasos (paso=trabajo, decisión, inicio, fin, espera, sistema, subproceso) unidos por conexiones, y anotaciones "
    "(problema, documento, nota) pegadas sobre un paso. Cada paso puede llevar tiempo_trabajo y tiempo_espera "
    "(en la unidad del flujo), valor (VA | NNVA | NVA, como en LeanFlow) y medio (sistema | papel | ambos). "
    "Para crear o cambiar varias cosas usa editar_flujo (una sola llamada, todo o nada). "
    "Antes de cambiar un flujo existente, léelo con leer_flujo para usar los ids correctos."))

TIPOS_PASO = {"paso", "decision", "inicio", "fin", "espera", "sistema", "subproceso", "transporte", "almacen", "inspeccion"}


class ErrorPlexo(Exception):
    pass


def _api(metodo, ruta, empresa=None, **kw):
    if not TOKEN:
        raise ErrorPlexo("Falta PLEXO_TOKEN. Crea uno en Mi cuenta → Tokens para Claude.")
    h = {"Authorization": f"Bearer {TOKEN}"}
    emp = empresa or EMPRESA
    if emp:
        h["X-Plexo-Empresa"] = str(emp)
    r = httpx.request(metodo, URL + ruta, headers=h, timeout=20, **kw)
    if r.status_code >= 400:
        try:
            d = r.json()
        except Exception:
            d = r.text[:300]
        raise ErrorPlexo(f"{r.status_code}: {d}")
    return r.json() if r.content else None


def _resumen(f):
    por_id = {n["id"]: n for n in f["nodos"]}
    lineas = [f"Flujo «{f['nombre']}» (id {f['id']})" + (f" — {f['descripcion']}" if f.get("descripcion") else "")]
    pasos = [n for n in f["nodos"] if n["tipo"] in TIPOS_PASO]
    notas = [n for n in f["nodos"] if n["tipo"] not in TIPOS_PASO]
    lineas.append(f"\nPasos ({len(pasos)}):")
    for n in sorted(pasos, key=lambda n: (n["x"], n["y"])):
        carril = {c["id"]: c["nombre"] for c in f.get("carriles", [])}.get(n.get("carril"))
        extra = (f" · área: {carril}" if carril else "") + (f" · responsable: {n['responsable']}" if n.get("responsable") else "")
        if n.get("tiempo_trabajo") is not None or n.get("tiempo_espera") is not None:
            extra += f" · trabajo {n.get('tiempo_trabajo') or 0} / espera {n.get('tiempo_espera') or 0}"
        if n.get("valor"):
            extra += " · " + {"va": "VA", "necesario": "NNVA", "desperdicio": "NVA"}.get(n["valor"], n["valor"])
        lineas.append(f"- [{n['tipo']}] {n['texto']}{extra}  (id {n['id']})")
    lineas.append(f"\nConexiones ({len(f['conexiones'])}):")
    for c in f["conexiones"]:
        o, d = por_id.get(c["origen"], {}), por_id.get(c["destino"], {})
        et = f" [{c['etiqueta']}]" if c.get("etiqueta") else ""
        lineas.append(f"- {o.get('texto', '?')} → {d.get('texto', '?')}{et}  (id {c['id']})")
    if notas:
        lineas.append(f"\nAnotaciones ({len(notas)}):")
        for n in notas:
            sobre = f" sobre «{por_id[n['sobre']]['texto']}»" if n.get("sobre") in por_id else ""
            det = f": {n['detalle']}" if n.get("detalle") else ""
            lineas.append(f"- [{n['tipo']}] {n['texto']}{sobre}{det}  (id {n['id']})")
    return "\n".join(lineas)


def _siguiente_posicion(flujo_id, empresa):
    f = _api("GET", f"/flujos/{flujo_id}/", empresa)
    pasos = [n for n in f["nodos"] if n["tipo"] in TIPOS_PASO]
    if not pasos:
        return 0.0, 0.0
    ultimo = max(pasos, key=lambda n: n["x"])
    return ultimo["x"] + 300, ultimo["y"]


@mcp.tool()
def listar_empresas() -> str:
    """Empresas donde eres miembro, con tu rol en cada una, y cuál está activa."""
    me = _api("GET", "/auth/me/")
    act = (me.get("organization") or {}).get("id")
    return "\n".join(f"- {o['name']} (id {o['id']}) · rol: {o['role']}" + ("  ← activa" if o["id"] == act else "")
                     for o in me.get("organizations", [])) or "No perteneces a ninguna empresa."


@mcp.tool()
def listar_flujos(empresa_id: int | None = None) -> str:
    """Flujos del lienzo de la empresa (la activa si no indicas empresa_id)."""
    fs = _api("GET", "/flujos/", empresa_id)
    if not fs:
        return "Todavía no hay flujos. Crea uno con crear_flujo."
    return "\n".join(f"- {f['nombre']} (id {f['id']}) · problemas: {f['problemas_abiertos']}" for f in fs)


@mcp.tool()
def leer_flujo(flujo_id: int, empresa_id: int | None = None) -> str:
    """Todo un flujo: pasos, conexiones y anotaciones, con sus ids."""
    return _resumen(_api("GET", f"/flujos/{flujo_id}/", empresa_id))


@mcp.tool()
def crear_flujo(nombre: str, descripcion: str = "", empresa_id: int | None = None) -> str:
    """Crea un flujo vacío en el lienzo."""
    f = _api("POST", "/flujos/", empresa_id, json={"nombre": nombre, "descripcion": descripcion})
    return f"Flujo creado: «{f['nombre']}» (id {f['id']})."


@mcp.tool()
def agregar_paso(flujo_id: int, texto: str, tipo: str = "paso", responsable: str = "", detalle: str = "",
                 despues_de: str | None = None, etiqueta: str = "", x: float | None = None, y: float | None = None,
                 valor: str = "", tiempo_trabajo: float | None = None, tiempo_espera: float | None = None,
                 manual: bool = False, empresa_id: int | None = None) -> str:
    """Agrega un paso (tipo: paso, decision, inicio o fin). Si das despues_de (id de otro paso) lo conecta desde ese.
    valor: clase de valor de LeanFlow: VA (agrega valor), NNVA (necesario, no agrega valor) o NVA (desperdicio).
    Cada recuadro es un proceso: clasifícalo siempre que sepas si agrega valor. Sin x/y lo coloca a la derecha del último paso."""
    if tipo not in TIPOS_PASO:
        return f"Tipo no válido: usa uno de {sorted(TIPOS_PASO)}. Para problemas o documentos usa anotar_problema / anotar_documento."
    if x is None or y is None:
        x, y = _siguiente_posicion(flujo_id, empresa_id)
    n = _api("POST", "/nodos/", empresa_id, json={"flujo": flujo_id, "tipo": tipo, "texto": texto, "responsable": responsable,
                                                  "detalle": detalle, "x": x, "y": y,
                                                  **({"valor": valor} if valor else {}), **({"manual": True} if manual else {}),
                                                  **({"tiempo_trabajo": tiempo_trabajo} if tiempo_trabajo is not None else {}),
                                                  **({"tiempo_espera": tiempo_espera} if tiempo_espera is not None else {})})
    msg = f"Paso agregado: «{n['texto']}» (id {n['id']})."
    if despues_de:
        c = _api("POST", "/conexiones/", empresa_id, json={"flujo": flujo_id, "origen": despues_de, "destino": n["id"], "etiqueta": etiqueta})
        msg += f" Conectado desde {despues_de} (conexión {c['id']})."
    return msg


@mcp.tool()
def editar_paso(nodo_id: str, texto: str | None = None, tipo: str | None = None, responsable: str | None = None,
                detalle: str | None = None, x: float | None = None, y: float | None = None, valor: str | None = None,
                tiempo_trabajo: float | None = None, tiempo_espera: float | None = None, manual: bool | None = None,
                cuello_botella: bool | None = None, empresa_id: int | None = None) -> str:
    """Cambia texto, tipo, responsable, detalle, posición, tiempos, clase de valor (VA, NNVA o NVA; "" para quitarla)
    o si es actividad manual."""
    cambios = {k: v for k, v in dict(texto=texto, tipo=tipo, responsable=responsable, detalle=detalle, x=x, y=y, valor=valor,
                                      tiempo_trabajo=tiempo_trabajo, tiempo_espera=tiempo_espera, manual=manual,
                                      cuello_botella=cuello_botella).items() if v is not None}
    if not cambios:
        return "No indicaste nada que cambiar."
    n = _api("PATCH", f"/nodos/{nodo_id}/", empresa_id, json=cambios)
    return f"Actualizado: «{n['texto']}» ({', '.join(cambios)})."


@mcp.tool()
def borrar_paso(nodo_id: str, empresa_id: int | None = None) -> str:
    """Borra un paso o anotación (y sus conexiones)."""
    _api("DELETE", f"/nodos/{nodo_id}/", empresa_id)
    return f"Borrado {nodo_id}."


@mcp.tool()
def conectar(flujo_id: int, origen_id: str, destino_id: str, etiqueta: str = "", empresa_id: int | None = None) -> str:
    """Une dos pasos con una flecha (etiqueta opcional, p. ej. «Sí» / «No» al salir de una decisión)."""
    c = _api("POST", "/conexiones/", empresa_id, json={"flujo": flujo_id, "origen": origen_id, "destino": destino_id, "etiqueta": etiqueta})
    return f"Conexión creada (id {c['id']})."


@mcp.tool()
def desconectar(conexion_id: str, empresa_id: int | None = None) -> str:
    """Quita una flecha."""
    _api("DELETE", f"/conexiones/{conexion_id}/", empresa_id)
    return f"Conexión {conexion_id} quitada."


def _anotar(tipo, flujo_id, texto, sobre_paso_id, detalle, empresa_id):
    x, y = 0.0, -140.0
    if sobre_paso_id:
        p = _api("GET", f"/nodos/{sobre_paso_id}/", empresa_id)
        x, y = p["x"] + 20, p["y"] + (-150 if tipo == "problema" else 150)
    n = _api("POST", "/nodos/", empresa_id, json={"flujo": flujo_id, "tipo": tipo, "texto": texto, "detalle": detalle,
                                                  "sobre": sobre_paso_id, "x": x, "y": y})
    return f"{tipo.capitalize()} anotado: «{n['texto']}» (id {n['id']})."


@mcp.tool()
def anotar_problema(flujo_id: int, texto: str, sobre_paso_id: str | None = None, detalle: str = "", empresa_id: int | None = None) -> str:
    """Pega un problema (post-it rojo) sobre un paso: qué falla, cuánto cuesta, cada cuándo pasa."""
    return _anotar("problema", flujo_id, texto, sobre_paso_id, detalle, empresa_id)


@mcp.tool()
def anotar_documento(flujo_id: int, titulo: str, sobre_paso_id: str | None = None, detalle: str = "", empresa_id: int | None = None) -> str:
    """Pega un documento (instructivo, formato, enlace) sobre un paso."""
    return _anotar("documento", flujo_id, titulo, sobre_paso_id, detalle, empresa_id)


@mcp.tool()
def listar_problemas(flujo_id: int | None = None, solo_pendientes: bool = True, empresa_id: int | None = None) -> str:
    """Problemas anotados con su seguimiento: severidad, acción, responsable, fecha compromiso y estado.
    Sin flujo_id lista los de toda la empresa. Por defecto omite los resueltos."""
    ps = _api("GET", "/problemas/" + ("?estado=pendientes" if solo_pendientes else ""), empresa_id)
    if flujo_id is not None:
        ps = [p for p in ps if p["flujo"] == flujo_id]
    if not ps:
        return "Sin problemas pendientes." if solo_pendientes else "Sin problemas anotados."
    hoy = __import__("datetime").date.today().isoformat()
    def linea(p):
        venc = p.get("fecha_compromiso") and p["estado"] != "resuelto" and p["fecha_compromiso"] < hoy
        return (f"- [{p.get('estado') or 'abierto'}{' · VENCIDO' if venc else ''}] sev {p.get('severidad') or '—'} · {p['texto']}"
                f" — flujo «{p['flujo_nombre']}»" + (f", paso «{p['paso']}»" if p.get("paso") else "")
                + f" · acción: {p.get('accion') or 'SIN ACCIÓN'} · responsable: {p.get('responsable') or '—'}"
                + f" · para: {p.get('fecha_compromiso') or '—'}  (id {p['id']})")
    return "\n".join(linea(p) for p in ps)


@mcp.tool()
def seguimiento_problema(problema_id: str, estado: str | None = None, accion: str | None = None, responsable: str | None = None,
                         fecha_compromiso: str | None = None, severidad: int | None = None, empresa_id: int | None = None) -> str:
    """Actualiza el seguimiento de un problema. estado: abierto | en_proceso | resuelto. fecha_compromiso: AAAA-MM-DD."""
    if estado is not None and estado not in ("abierto", "en_proceso", "resuelto"):
        return "estado debe ser abierto, en_proceso o resuelto."
    cambios = {k: v for k, v in dict(estado=estado, accion=accion, responsable=responsable, fecha_compromiso=fecha_compromiso,
                                     severidad=severidad).items() if v is not None}
    if not cambios:
        return "No indicaste nada que cambiar."
    n = _api("PATCH", f"/nodos/{problema_id}/", empresa_id, json=cambios)
    return f"Problema «{n['texto']}»: {n.get('estado')}" + (f", para {n['fecha_compromiso']}" if n.get("fecha_compromiso") else "") + "."


@mcp.tool()
def editar_ficha(flujo_id: int, objetivo: str | None = None, codigo: str | None = None, dueno: str | None = None,
                 alcance: str | None = None, proveedores: str | None = None, entradas: str | None = None, salidas: str | None = None,
                 clientes: str | None = None, recursos: str | None = None, definiciones: str | None = None,
                 referencias: str | None = None, retencion: str | None = None, revision_meses: int | None = None,
                 empresa_id: int | None = None) -> str:
    """Completa la ficha del proceso que pide el documento controlado (ISO 9001 4.4): objetivo, código, dueño, alcance,
    SIPOC (proveedores, entradas, salidas, clientes), recursos, definiciones («término: significado» por línea),
    referencias (una por línea), conservación de registros y cada cuántos meses se revisa."""
    campos = dict(descripcion=objetivo, codigo=codigo, dueno=dueno, alcance=alcance, proveedores=proveedores, entradas=entradas,
                  salidas=salidas, clientes=clientes, recursos=recursos, definiciones=definiciones, referencias=referencias,
                  retencion=retencion, revision_meses=revision_meses)
    cambios = {k: v for k, v in campos.items() if v is not None}
    if not cambios:
        return "No indicaste nada que cambiar."
    f = _api("PATCH", f"/flujos/{flujo_id}/", empresa_id, json=cambios)
    return f"Ficha de «{f['nombre']}» ({f['codigo_efectivo']}) actualizada: {', '.join(cambios)}."


@mcp.tool()
def revisiones_documento(flujo_id: int, enviar_con_cambio: str | None = None, empresa_id: int | None = None) -> str:
    """Historial de revisiones del documento del flujo. Con enviar_con_cambio («qué cambió») congela el flujo actual y lo
    manda a revisión. Revisar y aprobar lo hacen personas en Plexo Flow con su contraseña (firma electrónica), no Claude."""
    if enviar_con_cambio:
        r = _api("POST", f"/flujos/{flujo_id}/revisiones/", empresa_id, json={"descripcion_cambio": enviar_con_cambio})
        return f"Rev. {r['numero']} enviada a revisión. Falta que una persona la revise y el dueño de proceso la apruebe en Plexo Flow."
    rs = _api("GET", f"/flujos/{flujo_id}/revisiones/", empresa_id)
    if not rs:
        return "Sin revisiones: el documento solo existe como borrador."
    return "\n".join(f"- Rev. {r['numero']} · {r['estado_nombre']} · {r['descripcion_cambio']}"
                     + (f" · aprobó {r['aprobado_por']['nombre']} el {r['vigente_desde']}" if r.get("aprobado_por") else "") for r in rs)


@mcp.tool()
def anotar_kaizen(flujo_id: int, sobre_paso_id: str, idea: str, problema: str = "", contramedida: str = "", responsable: str = "",
                  fecha: str | None = None, estado: str = "abierto", resultado: str = "", empresa_id: int | None = None) -> str:
    """Documenta un Kaizen (explosión de mejora, como en el VSM de LeanFlow) sobre un paso: idea, problema que ataca,
    contramedida, responsable, fecha compromiso (AAAA-MM-DD), estado (abierto = propuesto, en_proceso, resuelto = implementado)
    y resultado antes/después. Recibe un folio KZ-AAAA-NNNN."""
    if estado not in ("abierto", "en_proceso", "resuelto"):
        return "estado debe ser abierto, en_proceso o resuelto."
    op = {"op": "kaizen", "sobre": sobre_paso_id, "texto": idea, "detalle": problema, "accion": contramedida,
          "responsable": responsable, "fecha_compromiso": fecha, "estado": estado, "resultado": resultado}
    _api("POST", f"/flujos/{flujo_id}/lote/", empresa_id, json={"ops": [op]})
    f = _api("GET", f"/flujos/{flujo_id}/", empresa_id)
    kz = [n for n in f["nodos"] if n["tipo"] == "kaizen" and n.get("sobre") == sobre_paso_id]
    folio = kz[-1]["folio"] if kz else "—"
    return f"Kaizen {folio} anotado: «{idea}». Se ve en el lienzo junto al paso, en la hoja de proceso y en el procedimiento."


@mcp.tool()
def listar_plantillas() -> str:
    """Plantillas para empezar un flujo (planta textil, pedido a entrega, compras, atención de queja)."""
    return "\n".join(f"- {p['clave']}: {p['nombre']} ({p['area']}) — {p['descripcion']}" for p in _api("GET", "/flujos/plantillas/"))


@mcp.tool()
def crear_desde_plantilla(clave: str, nombre: str = "", empresa_id: int | None = None) -> str:
    """Crea un flujo completo desde una plantilla (ver listar_plantillas)."""
    f = _api("POST", "/flujos/plantillas/", empresa_id, json={"clave": clave, "nombre": nombre})
    return f"Flujo creado desde plantilla: «{f['nombre']}» (id {f['id']}) con {len(f['nodos'])} piezas."


@mcp.tool()
def editar_flujo(flujo_id: int, operaciones: list[dict], vista_previa: bool = False, acomodar: bool | None = None,
                 empresa_id: int | None = None) -> str:
    """Varios cambios a la vez sobre un flujo, TODO O NADA (máximo 200). Cada operación es un objeto con "op":
    - {"op":"carril","ref":"L1","nombre":"Ventas"}
    - {"op":"paso","ref":"p1","texto":"Capturar pedido","tipo":"paso","carril":"Ventas","tiempo_trabajo":10,"tiempo_espera":30,
       "valor":"VA|NNVA|NVA","medio":"sistema|papel|ambos","responsable":"","despues_de":"p0","etiqueta":"Sí"}
    - {"op":"conectar","origen":"p1","destino":"p2","etiqueta":"No"}
    - {"op":"cambiar","id":"<id o ref>", ...campos a cambiar..., "carril":"Almacén"}
    - {"op":"borrar","id":"<id>"}
    - {"op":"problema","sobre":"p2","texto":"…","severidad":1-5,"accion":"…"}
    - {"op":"documento","sobre":"p1","texto":"Formato de pedido"}
    "ref" es un nombre temporal para usar dentro del mismo lote; también puedes usar ids existentes.
    Un carril que no existe se crea al nombrarlo. Si agregas pasos, el flujo se acomoda solo (acomodar=false lo evita).
    vista_previa=true valida y cuenta sin guardar."""
    r = _api("POST", f"/flujos/{flujo_id}/lote/", empresa_id, json={"ops": operaciones, "preview": vista_previa, "acomodar": acomodar})
    res = r["resumen"]
    partes = ", ".join(f"{v} {k}" for k, v in res.items() if v)
    if r["preview"]:
        return f"Vista previa (no se guardó): {partes or 'sin cambios'}."
    ids = "; ".join(f"{k}={v}" for k, v in r["ids_nuevos"].items())
    return f"Hecho: {partes or 'sin cambios'}." + (f" Ids nuevos: {ids}" if ids else "")


@mcp.tool()
def analizar_flujo(flujo_id: int, empresa_id: int | None = None) -> str:
    """Métricas del flujo: tiempo de punta a punta, trabajo real, % valor agregado, traspasos entre áreas,
    retrabajos, cuello de botella, pasos sin datos y problemas."""
    m = _api("GET", f"/flujos/{flujo_id}/metricas/", empresa_id)
    u = m["unidad"]
    lineas = [f"Pasos: {m['pasos']}",
              f"Tiempo de punta a punta: {m['tiempo_total']} {u} (trabajo {m['tiempo_trabajo']} {u}, espera {m['tiempo_espera']} {u})",
              f"% valor agregado: {m['pct_valor_agregado'] if m['pct_valor_agregado'] is not None else 's/d'}",
              (lambda tv: f"Tiempo VA / NNVA / NVA (espera cuenta como NVA): {tv['va']} / {tv['necesario']} / {tv['desperdicio']}"
               + (f" · sin clasificar {tv['sin']}" if tv.get("sin") else "") + f" · pasos sin clasificar: {m.get('sin_clasificar', 0)}")(m.get("tiempo_por_valor") or {"va": 0, "necesario": 0, "desperdicio": 0}),
              f"Traspasos entre áreas: {m['traspasos']} · retrabajos: {m['retrabajos']}",
              f"Pasos en papel: {m['en_papel']} · marcados como desperdicio: {m['desperdicio']}",
              f"Problemas: {m['problemas']} ({m['problemas_graves']} graves)"]
    if m["cuello_botella"]:
        lineas.append(f"Cuello de botella: «{m['cuello_botella']['texto']}» ({m['cuello_botella']['tiempo']} {u})")
    if m["sin_datos"]:
        lineas.append("Pasos sin tiempo, valor o área: " + ", ".join(f"«{x['texto']}»" for x in m["sin_datos"][:15]))
    return "\n".join(lineas)


@mcp.tool()
def acomodar_flujo(flujo_id: int, empresa_id: int | None = None) -> str:
    """Acomoda el flujo automáticamente: columnas en orden, cada paso en la banda de su área, notas junto a su paso."""
    r = _api("POST", f"/flujos/{flujo_id}/acomodar/", empresa_id)
    return f"Acomodado ({r['movidos']} pasos)."


@mcp.tool()
def flujo_en_mermaid(flujo_id: int, empresa_id: int | None = None) -> str:
    """El flujo como diagrama Mermaid (para documentos, SOP o para mostrarlo en otras herramientas)."""
    return _api("GET", f"/flujos/{flujo_id}/mermaid/", empresa_id)["mermaid"]


if __name__ == "__main__":
    mcp.run()
