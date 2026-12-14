/** Formato de fechas y números según el idioma de la app (lo fija lib/i18n). */
let IDIOMA = "es";
export const fijarIdiomaFormato = (i: string) => { IDIOMA = i; };
const locale = () => (IDIOMA === "en" ? "en-US" : "es-MX");
export const money = (v: any, cur = "USD", compact = false) => {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  return new Intl.NumberFormat(locale(), { style: "currency", currency: cur || "USD", maximumFractionDigits: 0, notation: compact && Math.abs(n) >= 10000 ? "compact" : "standard" }).format(n);
};
export const num = (v: any, d = 1) => (v === null || v === undefined || v === "" ? "—" : Number(v).toLocaleString(locale(), { maximumFractionDigits: d }));
export const pct = (v: any, d = 0) => (v === null || v === undefined ? "—" : `${Number(v).toFixed(d)}%`);
export const date = (v: any) => (v ? new Date(String(v).length === 10 ? v + "T12:00:00" : v).toLocaleDateString(locale(), { year: "numeric", month: "short", day: "numeric" }) : "—");
export const dateTime = (v: any) => (v ? new Date(v).toLocaleString(locale(), { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
export const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export const STAGES: Record<string, string> = { plan: "Planear", do: "Hacer", check: "Verificar", act: "Actuar", closed: "Cerrado", cancelled: "Cancelado" };
export const KINDS: Record<string, string> = { kaizen: "Kaizen", jdi: "Hazlo ya", gb: "Proyecto Green Belt (DMAIC)", bb: "Proyecto Black Belt (DMAIC)" };
export const REVIEW: Record<string, string> = { submitted: "Esperando revisión", returned: "Devuelto", accepted: "Aceptado", rejected: "Rechazado" };
export const SAVINGS: Record<string, string> = { not_claimed: "Sin reportar", claimed: "Reportado", validated: "Validado", rejected: "No validado" };
export const WASTES: Record<string, string> = { waiting: "Espera", transportation: "Transporte", overprocessing: "Sobreproceso", inventory: "Inventario", motion: "Movimiento", defects: "Defectos", overproduction: "Sobreproducción", talent: "Talento no aprovechado" };
export const ECRS: Record<string, string> = { eliminate: "Eliminar", combine: "Combinar", rearrange: "Reordenar", simplify: "Simplificar", standardize: "Estandarizar", automate: "Automatizar" };
export const BELTS: Record<string, string> = { "": "Ninguna", yellow: "Yellow Belt", green: "Green Belt", black: "Black Belt", master: "Master Black Belt" };
export const ROLES: Record<string, string> = { admin: "Administrador", owner: "Dueño de proceso", editor: "Editor", calidad: "Calidad", viewer: "Solo lectura", reporta: "Solo reporta" };
export const ROLES_EN: Record<string, string> = { admin: "Administrator", owner: "Process owner", editor: "Editor", calidad: "Quality", viewer: "Read only", reporta: "Report only" };
export const CATEGORIES: Record<string, string> = { management: "Procesos de gestión", core: "Procesos clave", support: "Procesos de soporte" };
export const REV_STATES: Record<string, string> = { draft: "Borrador", in_review: "En revisión", approved: "Aprobada", superseded: "Reemplazada" };
export const ACTION_STATUS: Record<string, string> = { open: "Abierta", in_progress: "En proceso", done: "Hecha", cancelled: "Cancelada" };
export const UNITS: Record<string, string> = { min: "minutos", h: "horas", days: "días" };

/** Copia al portapapeles. En http dentro de la red (sin HTTPS) el navegador no da navigator.clipboard: usa el método clásico. */
export function copiar(texto: string) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(texto);
  const t = document.createElement("textarea");
  t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
  document.body.appendChild(t); t.select();
  try { document.execCommand("copy"); } finally { t.remove(); }
  return Promise.resolve();
}
