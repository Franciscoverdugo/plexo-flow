"""
Cálculos de un flujo, en UN solo lugar (los usa la interfaz y el servidor MCP):
métricas (tiempo total, trabajo real, % valor agregado, traspasos, cuello de botella, pasos sin datos),
acomodo automático por carriles y exportación a Mermaid.
"""
from collections import defaultdict


def _datos(flujo):
    """Siempre desde la base (no de una copia precargada que pudo quedar vieja dentro de un lote)."""
    from .models import Carril, Conexion, Nodo

    return (list(Nodo.objects.filter(flujo=flujo)), list(Conexion.objects.filter(flujo=flujo)),
            list(Carril.objects.filter(flujo=flujo).order_by("orden", "id")))

PASOS = {"paso", "decision", "inicio", "fin", "espera", "sistema", "subproceso", "transporte", "almacen", "inspeccion"}
CON_TIEMPO = {"paso", "espera", "sistema", "subproceso", "transporte", "almacen", "inspeccion"}  # pasos que deberían tener tiempo
# Cuadrícula del lienzo: misma geometría que frontend/src/lib/cuadricula.ts (COL, FILA, MARGEN, X0, CELDA y medidas).
COL, FILA, MARGEN_CARRIL, X0, CELDA = 280, 150, 40, 60, 208


def medida(tipo):
    """Ancho y alto fijos de cada tipo de pieza en el lienzo."""
    if tipo == "decision":
        return 120, 120
    if tipo in ("inicio", "fin"):
        return CELDA, 48
    return CELDA, 88


def _grafo(nodos, conexiones):
    ids = {n.id for n in nodos if n.tipo in PASOS}
    sal = defaultdict(list)
    ent = defaultdict(int)
    for c in conexiones:
        if c.origen_id in ids and c.destino_id in ids:
            sal[c.origen_id].append(c.destino_id)
            ent[c.destino_id] += 1
    return ids, sal, ent


def _orden_sin_ciclos(ids, sal, ent, por_id):
    """DFS desde los inicios: devuelve (orden topológico, aristas que forman ciclo = regresos)."""
    inicios = [i for i in ids if por_id[i].tipo == "inicio"] or [i for i in ids if not ent[i]] or sorted(ids, key=lambda i: por_id[i].x)[:1]
    visto, en_pila, orden, regresos = set(), set(), [], set()

    def dfs(u):
        visto.add(u)
        en_pila.add(u)
        for v in sorted(sal[u], key=lambda v: (por_id[v].y, por_id[v].x)):
            if v in en_pila:
                regresos.add((u, v))
            elif v not in visto:
                dfs(v)
        en_pila.discard(u)
        orden.append(u)

    for i in sorted(inicios, key=lambda i: (por_id[i].x, por_id[i].y)):
        if i not in visto:
            dfs(i)
    for i in sorted(ids - visto, key=lambda i: (por_id[i].x, por_id[i].y)):  # piezas sueltas
        dfs(i)
    orden.reverse()
    return orden, regresos


def metricas(flujo):
    nodos, conexiones, _ = _datos(flujo)
    por_id = {n.id: n for n in nodos}
    ids, sal, ent = _grafo(nodos, conexiones)
    pasos = [por_id[i] for i in ids]
    t = lambda n: (n.tiempo_trabajo or 0) + (n.tiempo_espera or 0)  # noqa: E731

    # Ruta más larga (tiempo de punta a punta), sin contar regresos (retrabajos)
    orden, regresos = _orden_sin_ciclos(ids, sal, ent, por_id)
    mejor, prev = {}, {}
    for u in orden:
        mejor.setdefault(u, t(por_id[u]))
        for v in sal[u]:
            if (u, v) in regresos:
                continue
            if mejor[u] + t(por_id[v]) > mejor.get(v, -1):
                mejor[v] = mejor[u] + t(por_id[v])
                prev[v] = u
    ruta = []
    if mejor:
        fin = max(mejor, key=mejor.get)
        while fin is not None:
            ruta.append(fin)
            fin = prev.get(fin)
        ruta.reverse()
    en_ruta = [por_id[i] for i in ruta]
    total = sum(t(n) for n in en_ruta)
    trabajo = sum(n.tiempo_trabajo or 0 for n in en_ruta)
    va = sum(n.tiempo_trabajo or 0 for n in en_ruta if n.valor == "va")
    # Tiempo de la ruta más larga por clase de valor (como la barra VA / NNVA / NVA de LeanFlow); la espera es NVA.
    por_valor = {"va": 0.0, "necesario": 0.0, "desperdicio": 0.0, "sin": 0.0}
    for n in en_ruta:
        por_valor[n.valor if n.valor in por_valor else "sin"] += n.tiempo_trabajo or 0
        por_valor["desperdicio"] += n.tiempo_espera or 0

    traspasos = [c for c in conexiones if c.origen_id in ids and c.destino_id in ids
                 and por_id[c.origen_id].carril_id and por_id[c.destino_id].carril_id
                 and por_id[c.origen_id].carril_id != por_id[c.destino_id].carril_id]
    con_tiempo = [n for n in pasos if n.tipo in CON_TIEMPO]
    cuello = max(con_tiempo, key=t, default=None)
    sin_datos = [n for n in con_tiempo if n.tiempo_trabajo is None or not n.valor or not n.carril_id]
    todos_problemas = [n for n in nodos if n.tipo == "problema"]
    problemas = [n for n in todos_problemas if n.estado != "resuelto"]  # los resueltos ya no cuentan como pendientes
    return {
        "unidad": flujo.unidad_tiempo,
        "pasos": len(pasos),
        "tiempo_total": round(total, 2),
        "tiempo_trabajo": round(trabajo, 2),
        "tiempo_espera": round(total - trabajo, 2),
        "pct_valor_agregado": round(100 * va / total, 1) if total else None,
        "traspasos": len(traspasos),
        "retrabajos": len(regresos),
        "cuello_botella": {"id": str(cuello.id), "texto": cuello.texto, "tiempo": t(cuello)} if cuello and t(cuello) else None,
        "ruta_critica": [str(i) for i in ruta],
        "sin_datos": [{"id": str(n.id), "texto": n.texto} for n in sin_datos],
        "en_papel": sum(1 for n in pasos if n.medio in ("papel", "ambos")),
        "desperdicio": sum(1 for n in pasos if n.valor == "desperdicio"),
        "tiempo_por_valor": {k: round(v, 2) for k, v in por_valor.items()},
        "sin_clasificar": sum(1 for n in pasos if n.tipo in CON_TIEMPO and not n.valor),
        "problemas": len(problemas),
        "problemas_graves": sum(1 for n in problemas if (n.severidad or 0) >= 4),
        "problemas_resueltos": len(todos_problemas) - len(problemas),
        "kaizen": sum(1 for n in nodos if n.tipo == "kaizen"),
        "cuellos_marcados": [{"id": str(n.id), "texto": n.texto} for n in pasos if n.cuello_botella],
    }


def acomodar(flujo):
    """Acomodo automático: columnas por orden del flujo, filas dentro del carril de cada paso.
    Ajusta la altura de cada carril a lo que contiene y pega las anotaciones a su paso. Devuelve #piezas movidas."""
    nodos, conexiones, carriles = _datos(flujo)
    por_id = {n.id: n for n in nodos}
    ids, sal, ent = _grafo(nodos, conexiones)
    orden, regresos = _orden_sin_ciclos(ids, sal, ent, por_id)
    rango = {}
    for u in orden:
        rango.setdefault(u, 0)
        for v in sal[u]:
            if (u, v) not in regresos:
                rango[v] = max(rango.get(v, 0), rango[u] + 1)
    # filas: dentro de cada (carril, columna)
    celdas = defaultdict(list)
    for u in orden:
        celdas[(por_id[u].carril_id, rango[u])].append(u)
    filas_por_carril = defaultdict(int)
    fila = {}
    for (cid, _), us in celdas.items():
        for k, u in enumerate(us):
            fila[u] = k
        filas_por_carril[cid] = max(filas_por_carril[cid], len(us))
    # geometría de carriles (los sin carril van en una banda al final)
    y, top = 0.0, {}
    for c in carriles:
        c.y = y
        c.alto = max(1, filas_por_carril.get(c.id, 0) or 1) * FILA + 2 * MARGEN_CARRIL
        top[c.id] = y
        y += c.alto
        c.save(update_fields=["y", "alto"])
    top[None] = y
    movidos = 0
    for u in orden:
        n = por_id[u]
        w, h = medida(n.tipo)  # centrada en su celda: los centros quedan alineados y las flechas salen rectas
        n.x = X0 + rango[u] * COL + CELDA / 2 - w / 2
        n.y = top[n.carril_id if n.carril_id in top else None] + MARGEN_CARRIL + fila[u] * FILA + FILA / 2 - h / 2
        movidos += 1
    apiladas = defaultdict(int)
    for n in nodos:
        if n.tipo not in PASOS and n.sobre_id in por_id:
            s = por_id[n.sobre_id]
            # notas compactas (56 px) arriba (problemas) o abajo (documentos, kaizen, notas); si hay varias, se apilan
            arriba = n.tipo == "problema"
            k = apiladas[(s.id, arriba)]
            apiladas[(s.id, arriba)] += 1
            n.x = s.x + 8  # todas en el mismo lugar, dentro del carril: el lienzo muestra la primera y «+N»
            n.y = s.y - 62 if arriba else s.y + medida(s.tipo)[1] + 6
            del k
    for n in nodos:
        n.save(update_fields=["x", "y"])
    return movidos


def mermaid(flujo):
    """El flujo en Mermaid (para documentos o para pegar en otras herramientas)."""
    todos, conexiones, carriles = _datos(flujo)
    nodos = [n for n in todos if n.tipo in PASOS]
    cid = {n.id: f"n{i}" for i, n in enumerate(nodos)}
    forma = {"decision": ("{", "}"), "inicio": ("([", "])"), "fin": ("([", "])"), "espera": ("[(", ")]"),
             "sistema": ("[[", "]]"), "subproceso": ("[[", "]]")}
    lineas = ["flowchart LR"]
    for c in carriles:
        miembros = [n for n in nodos if n.carril_id == c.id]
        if miembros:
            lineas.append(f'  subgraph c{c.id}["{c.nombre}"]')
            lineas += [f'    {cid[n.id]}{forma.get(n.tipo, ("[", "]"))[0]}"{n.texto}"{forma.get(n.tipo, ("[", "]"))[1]}' for n in miembros]
            lineas.append("  end")
    for n in nodos:
        if not n.carril_id:
            a, b = forma.get(n.tipo, ("[", "]"))
            lineas.append(f'  {cid[n.id]}{a}"{n.texto}"{b}')
    for c in conexiones:
        if c.origen_id in cid and c.destino_id in cid:
            et = f'|"{c.etiqueta}"|' if c.etiqueta else ""
            lineas.append(f"  {cid[c.origen_id]} -->{et} {cid[c.destino_id]}")
    return "\n".join(lineas)


def numerar(nodos, conexiones):
    """Número de cada paso (01, 02…) igual que la hoja de proceso: recorrido en anchura desde los inicios.
    Misma regla que ordenar() en frontend/src/lib/cuadricula.ts."""
    pasos = [n for n in nodos if n.tipo in PASOS]
    por = {n.id: n for n in pasos}
    salidas = defaultdict(list)
    for c in conexiones:
        if c.origen_id in por and c.destino_id in por:
            salidas[c.origen_id].append(por[c.destino_id])
    con_entrada = {c.destino_id for c in conexiones if c.origen_id in por}
    pos = lambda n: (n.x, n.y)  # noqa: E731
    cola = sorted([n for n in pasos if n.tipo == "inicio" or n.id not in con_entrada], key=pos)
    visto, orden = set(), []
    while cola:
        n = cola.pop(0)
        if n.id in visto:
            continue
        visto.add(n.id)
        orden.append(n)
        cola.extend(sorted(salidas[n.id], key=lambda m: (m.y, m.x)))
    orden += sorted([n for n in pasos if n.id not in visto], key=pos)
    return {n.id: i + 1 for i, n in enumerate(orden)}


def encarrilar(flujo):
    """Ninguna figura fuera de su carril: cada paso se centra en la celda más cercana de SU carril (columna y fila);
    las notas sobre un paso se pegan a él (la primera arriba o abajo, dentro del carril) y las notas sueltas caen dentro
    del carril más cercano. No reordena el flujo (eso es «Acomodar»). Devuelve cuántas piezas movió."""
    nodos, _, carriles = _datos(flujo)
    if not carriles:
        return 0
    por_id = {n.id: n for n in nodos}
    car = {c.id: c for c in carriles}

    def carril_de(n):
        if n.carril_id in car:
            return car[n.carril_id]
        cy = n.y + medida(n.tipo)[1] / 2
        return min(carriles, key=lambda c: 0 if c.y <= cy <= c.y + c.alto else min(abs(cy - c.y), abs(cy - c.y - c.alto)))

    movidos = []
    for n in nodos:
        if n.tipo not in PASOS:
            continue
        c = carril_de(n)
        w, h = medida(n.tipo)
        filas = max(1, int(round((c.alto - 2 * MARGEN_CARRIL) / FILA)))
        fila = min(filas - 1, max(0, int((n.y + h / 2 - c.y - MARGEN_CARRIL) // FILA)))
        col = max(0, int(round((n.x + w / 2 - X0 - CELDA / 2) / COL)))
        x = X0 + col * COL + CELDA / 2 - w / 2
        y = c.y + MARGEN_CARRIL + fila * FILA + FILA / 2 - h / 2
        if abs(n.x - x) > 0.5 or abs(n.y - y) > 0.5 or n.carril_id != c.id:
            n.x, n.y, n.carril_id = x, y, c.id
            movidos.append(n)
    apiladas = defaultdict(int)
    for n in sorted(nodos, key=lambda n: (str(n.created_at), str(n.id))):
        if n.tipo in PASOS:
            continue
        s = por_id.get(n.sobre_id)
        if s is not None:
            arriba = n.tipo == "problema"
            k = apiladas[(s.id, arriba)]
            apiladas[(s.id, arriba)] += 1
            # todas en el mismo lugar: el lienzo muestra la primera y un «+N»; la ficha del paso las lista todas
            x, y = s.x + 8, (s.y - 62 if arriba else s.y + medida(s.tipo)[1] + 6)
            del k
        else:
            c = carril_de(n)
            x, y = n.x, min(max(n.y, c.y + 8), c.y + c.alto - 64)
        if abs(n.x - x) > 0.5 or abs(n.y - y) > 0.5:
            n.x, n.y = x, y
            movidos.append(n)
    for n in movidos:
        n.save(update_fields=["x", "y", "carril"])
    return len(movidos)
