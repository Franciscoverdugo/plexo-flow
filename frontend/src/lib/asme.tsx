/**
 * Símbolos de diagrama de proceso de ASME (operación, transporte, inspección, demora, almacén) para la hoja de proceso.
 * Cada tipo de pieza del lienzo cae en uno. Trazo negro: se leen igual impresos en blanco y negro.
 */
export type Simbolo = "op" | "tr" | "in" | "de" | "al";

export function simbolo(tipo: string): Simbolo {
  if (tipo === "transporte") return "tr";
  if (tipo === "decision" || tipo === "inspeccion") return "in";
  if (tipo === "espera") return "de";
  if (tipo === "almacen" || tipo === "inicio" || tipo === "fin") return "al";
  return "op"; // trabajo, sistema, subproceso
}

export const NOMBRE_SIMBOLO: Record<Simbolo, string> = { op: "Operación", tr: "Transporte", in: "Inspección", de: "Demora", al: "Almacén" };

export function Asme({ s, size = 16, color = "#1a365d" }: { s: Simbolo; size?: number; color?: string }) {
  const p = { fill: "none", stroke: s === "de" ? "#b91c1c" : color, strokeWidth: 2, strokeLinejoin: "round" as const };
  return (
    <svg width={s === "tr" ? size * 1.2 : size} height={size} viewBox={s === "tr" ? "0 0 22 18" : "0 0 18 18"} aria-label={NOMBRE_SIMBOLO[s]} role="img">
      {s === "op" && <circle cx="9" cy="9" r="7" {...p} />}
      {s === "tr" && <path d="M2 6h11V2l7 7-7 7v-4H2z" {...p} />}
      {s === "in" && <rect x="2" y="2" width="14" height="14" {...p} />}
      {s === "de" && <path d="M3 2h6a7 7 0 0 1 0 14H3z" {...p} />}
      {s === "al" && <path d="M2 3h14L9 16z" {...p} />}
    </svg>
  );
}

/** Código de la hoja de proceso a partir del del procedimiento (PRO-XXX-NNN → HP-XXX-NNN). */
export const codigoHP = (codigo: string) => codigo.replace(/^PRO-/i, "HP-").replace(/^(?!HP-)/, "HP-");
/** Revisión de dos dígitos: «Rev. 01». */
export const rev2 = (n?: number | null) => (n == null ? "Borrador" : `Rev. ${String(n).padStart(2, "0")}`);
