/**
 * Cuadrícula del lienzo y numeración de pasos. Las mismas medidas usa el acomodo automático del servidor
 * (apps/lienzo/analisis.py: COL, FILA, MARGEN_CARRIL, X0 y MEDIDAS): si cambias una, cambia la otra.
 */
export const PASOS = new Set(["paso", "decision", "inicio", "fin", "espera", "sistema", "subproceso", "transporte", "almacen", "inspeccion"]);
export const COL = 280, FILA = 150, MARGEN = 40, X0 = 60, CELDA = 208;

/** Tamaño fijo de cada tipo de pieza (así sus centros se alinean y las flechas salen rectas). */
export function medida(tipo: string) {
  if (tipo === "decision") return { w: 120, h: 120 };
  if (tipo === "inicio" || tipo === "fin") return { w: CELDA, h: 48 };
  return { w: CELDA, h: 88 };
}

type Carril = { id: number; y: number; alto: number };

/** Lleva una pieza (por su esquina superior izquierda) al centro de la celda más cercana: columna y fila de su carril. */
export function ajustarACelda(tipo: string, x: number, y: number, carriles: Carril[], carrilFijo?: number | null) {
  const { w, h } = medida(tipo);
  const cx = x + w / 2, cy = y + h / 2;
  const col = Math.max(0, Math.round((cx - X0 - CELDA / 2) / COL));
  const centroX = X0 + col * COL + CELDA / 2;
  // Con carrilFijo la pieza no sale de su carril (departamento): se queda en la fila más cercana de ese carril.
  const c = (carrilFijo != null && carriles.find((k) => k.id === carrilFijo)) || carriles.find((k) => cy >= k.y && cy < k.y + k.alto);
  let centroY: number;
  if (c) {
    const filas = Math.max(1, Math.floor((c.alto - 2 * MARGEN) / FILA));
    const fila = Math.min(filas - 1, Math.max(0, Math.round((cy - c.y - MARGEN - FILA / 2) / FILA)));
    centroY = c.y + MARGEN + FILA / 2 + fila * FILA;
  } else {
    centroY = Math.round((cy - FILA / 2) / FILA) * FILA + FILA / 2;
  }
  return { x: Math.round(centroX - w / 2), y: Math.round(centroY - h / 2) };
}

/** Orden de lectura: desde el inicio siguiendo las flechas (ramas de arriba a abajo); lo suelto al final por posición.
 *  Es la numeración que se ve en el lienzo y en el documento. */
export function ordenar<T extends { id: string; tipo: string; x: number; y: number }>(nodos: T[], conexiones: { origen: string; destino: string }[]): T[] {
  const pasos = nodos.filter((n) => PASOS.has(n.tipo));
  const por = new Map(pasos.map((n) => [n.id, n]));
  const salidas = new Map<string, T[]>();
  for (const c of conexiones) {
    if (!por.has(c.origen) || !por.has(c.destino)) continue;
    salidas.set(c.origen, [...(salidas.get(c.origen) || []), por.get(c.destino)!]);
  }
  const conEntrada = new Set(conexiones.filter((c) => por.has(c.origen)).map((c) => c.destino));
  const pos = (a: T, b: T) => a.x - b.x || a.y - b.y;
  const raices = pasos.filter((n) => n.tipo === "inicio" || !conEntrada.has(n.id)).sort(pos);
  const visto = new Set<string>();
  const orden: T[] = [];
  const cola = [...raices];
  while (cola.length) {
    const n = cola.shift()!;
    if (visto.has(n.id)) continue;
    visto.add(n.id);
    orden.push(n);
    cola.push(...(salidas.get(n.id) || []).slice().sort((a, b) => a.y - b.y || a.x - b.x));
  }
  return [...orden, ...pasos.filter((n) => !visto.has(n.id)).sort(pos)];
}

export const numerar = (nodos: any[], conexiones: any[]) => new Map(ordenar(nodos, conexiones).map((n, i) => [n.id, i + 1]));
