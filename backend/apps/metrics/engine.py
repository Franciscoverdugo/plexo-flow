"""Read-only metric queries and before/after statistics (no external stats package needed)."""
import math
import os
import re
import sqlite3
from datetime import date, datetime
from statistics import mean, stdev

from django.conf import settings

FORBIDDEN = re.compile(
    r"\b(insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|exec|execute|call|copy|attach|detach|pragma|vacuum|replace|into)\b",
    re.I,
)


class QueryError(Exception):
    pass


def validate_query(sql: str) -> str:
    q = (sql or "").strip().rstrip(";").strip()
    if not q:
        raise QueryError("La consulta está vacía.")
    if ";" in q:
        raise QueryError("Solo se permite una instrucción.")
    if not re.match(r"^(select|with)\b", q, re.I):
        raise QueryError("Solo se permiten consultas SELECT (o WITH ... SELECT).")
    stripped = re.sub(r"'([^']|'')*'", "''", q)  # ignore words inside string literals
    if FORBIDDEN.search(stripped):
        raise QueryError("La consulta contiene una palabra clave que no se permite en una consulta de métrica de solo lectura.")
    return q


def _as_date(v):
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    s = str(v).strip()
    for fmt in ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%m/%d/%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(s[:19], fmt).date()
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(s).date()
    except ValueError as e:
        raise QueryError(f"La primera columna debe ser una fecha; se recibió {s!r}") from e


def run_query(source, sql: str):
    """Return [(date, float)] from the external data source, read-only, with a timeout and row cap."""
    if not settings.EXTERNAL_DATASOURCES_ENABLED:
        raise QueryError("Las conexiones a bases de datos externas están desactivadas en este servicio.")
    q = validate_query(sql)
    url = os.environ.get(source.env_var or "", "")
    if not url:
        raise QueryError(f"La variable de entorno {source.env_var} no está definida en el servidor.")
    limit = settings.METRIC_QUERY_MAX_ROWS
    timeout = settings.METRIC_QUERY_TIMEOUT_SECONDS
    rows = []
    if source.kind == "postgresql":
        import psycopg2

        conn = psycopg2.connect(url, connect_timeout=8, options=f"-c statement_timeout={timeout * 1000} -c default_transaction_read_only=on")
        try:
            conn.set_session(readonly=True, autocommit=False)
            with conn.cursor() as cur:
                cur.execute(q)
                rows = cur.fetchmany(limit + 1)
        finally:
            conn.rollback()
            conn.close()
    elif source.kind == "sqlite":
        conn = sqlite3.connect(f"file:{url}?mode=ro", uri=True, timeout=timeout)
        try:
            rows = conn.execute(q).fetchmany(limit + 1)
        finally:
            conn.close()
    elif source.kind == "mssql":
        try:
            import pyodbc  # optional dependency
        except ImportError as e:
            raise QueryError("pyodbc no está instalado en el servidor (pip install pyodbc).") from e
        conn = pyodbc.connect(url, timeout=8, readonly=True)
        conn.timeout = timeout
        try:
            rows = conn.cursor().execute(q).fetchmany(limit + 1)
        finally:
            conn.close()
    else:
        raise QueryError("Tipo de fuente de datos desconocido.")
    if len(rows) > limit:
        raise QueryError(f"La consulta devolvió más de {limit} filas; agrúpala en SQL.")
    out = []
    for r in rows:
        if len(r) < 2:
            raise QueryError("La consulta debe devolver dos columnas: fecha y valor.")
        if r[1] is None:
            continue
        out.append((_as_date(r[0]), float(r[1])))
    out.sort(key=lambda x: x[0])
    return out


def aggregate(points, mode):
    if mode in (None, "", "none"):
        return points
    buckets = {}
    for d, v in points:
        if mode == "day":
            k = d
        elif mode == "week":
            k = date.fromisocalendar(*d.isocalendar()[:2], 1)
        else:
            k = d.replace(day=1)
        buckets.setdefault(k, []).append(v)
    return sorted((k, mean(vs)) for k, vs in buckets.items())


# ---- statistics --------------------------------------------------------------------------

def _betacf(a, b, x):
    m_max, eps, fpmin = 200, 3e-12, 1e-300
    qab, qap, qam = a + b, a + 1, a - 1
    c, d = 1.0, 1 - qab * x / qap
    d = 1 / (d if abs(d) > fpmin else fpmin)
    h = d
    for m in range(1, m_max + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1 + aa * d
        d = 1 / (d if abs(d) > fpmin else fpmin)
        c = 1 + aa / c
        c = c if abs(c) > fpmin else fpmin
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1 + aa * d
        d = 1 / (d if abs(d) > fpmin else fpmin)
        c = 1 + aa / c
        c = c if abs(c) > fpmin else fpmin
        de = d * c
        h *= de
        if abs(de - 1) < eps:
            break
    return h


def _betai(a, b, x):
    if x <= 0:
        return 0.0
    if x >= 1:
        return 1.0
    bt = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1 - x))
    if x < (a + 1) / (a + b + 2):
        return bt * _betacf(a, b, x) / a
    return 1 - bt * _betacf(b, a, 1 - x) / b


def t_two_sided_p(t, df):
    return _betai(df / 2, 0.5, df / (df + t * t))


def before_after(points, split: date, direction: str, alpha=0.05):
    """Compare values before and after ``split`` with Welch's t-test."""
    before = [v for d, v in points if d < split]
    after = [v for d, v in points if d >= split]
    res = {
        "split_date": split.isoformat(),
        "n_before": len(before),
        "n_after": len(after),
        "mean_before": round(mean(before), 4) if before else None,
        "mean_after": round(mean(after), 4) if after else None,
        "change": None,
        "change_pct": None,
        "p_value": None,
        "verdict": "insufficient_data",
        "message": "Se necesitan al menos 3 datos antes y 3 después del cambio.",
    }
    if len(before) < 3 or len(after) < 3:
        return res
    mb, ma = mean(before), mean(after)
    sb, sa = stdev(before), stdev(after)
    change = ma - mb
    res["change"] = round(change, 4)
    res["change_pct"] = round(change / mb * 100, 2) if mb else None
    vb, va = sb * sb / len(before), sa * sa / len(after)
    se = math.sqrt(vb + va)
    if se == 0:
        p = 0.0 if change != 0 else 1.0
    else:
        t = change / se
        df = (vb + va) ** 2 / ((vb * vb) / (len(before) - 1 if len(before) > 1 else 1) + (va * va) / (len(after) - 1 if len(after) > 1 else 1)) if (vb + va) else 1
        p = t_two_sided_p(t, max(df, 1))
    res["p_value"] = round(p, 5)
    better = change < 0 if direction == "lower" else change > 0
    if p < alpha and better:
        res["verdict"] = "improved"
        res["message"] = f"Mejora estadísticamente significativa (p = {p:.3f})."
    elif p < alpha and not better:
        res["verdict"] = "worse"
        res["message"] = f"Cambio estadísticamente significativo en la dirección contraria (p = {p:.3f})."
    else:
        res["verdict"] = "no_significant_change"
        res["message"] = f"Todavía no hay una diferencia significativa (p = {p:.3f}); sigue capturando datos."
    return res
