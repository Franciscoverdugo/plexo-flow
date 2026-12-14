// Small fetch wrapper: session cookie + CSRF header, JSON in/out, readable error messages.
export class ApiError extends Error {
  status: number;
  data: any;
  constructor(status: number, data: any) {
    super(errorText(data) || `La solicitud falló (${status})`);
    this.status = status;
    this.data = data;
  }
}

function errorText(d: any): string {
  if (!d) return "";
  if (typeof d === "string") return d.slice(0, 300);
  if (d.detail) return String(d.detail);
  if (Array.isArray(d)) return d.map(errorText).join(" ");
  return Object.entries(d)
    .map(([k, v]) => (k === "non_field_errors" ? "" : `${k.replace(/_/g, " ")}: `) + (Array.isArray(v) ? v.join(" ") : typeof v === "object" ? errorText(v) : String(v)))
    .join(" · ");
}

/** Ruta base donde vive la app ("" en la Mac, "/flow" en plexoconsulting.com/flow/). */
export const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");
export const API = `${BASE}/api/v1`;
const CSRF = "plexoflow_csrf";

function cookie(name: string) {
  return document.cookie.split("; ").find((c) => c.startsWith(name + "="))?.split("=")[1] ?? "";
}

export async function ensureCsrf() {
  if (!cookie(CSRF)) await fetch(`${API}/auth/csrf/`, { credentials: "same-origin" });
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; form?: FormData } = {}): Promise<T> {
  const method = opts.method || (opts.body || opts.form ? "POST" : "GET");
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    await ensureCsrf();
    headers["X-CSRFToken"] = decodeURIComponent(cookie(CSRF));
  }
  let body: any;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const url = path.startsWith("/api") ? BASE + path : `${API}${path}`;
  const r = await fetch(url, { method, headers, body, credentials: "same-origin" });
  if (r.status === 204) return undefined as T;
  const ct = r.headers.get("content-type") || "";
  const data = ct.includes("json") ? await r.json() : await r.text();
  if (!r.ok) throw new ApiError(r.status, data);
  return data as T;
}

export const get = <T = any>(p: string) => api<T>(p);
export const post = <T = any>(p: string, body?: any) => api<T>(p, { method: "POST", body: body ?? {} });
export const patch = <T = any>(p: string, body: any) => api<T>(p, { method: "PATCH", body });
export const del = (p: string) => api(p, { method: "DELETE" });

/** Lists may come paginated ({results}) or plain. */
export function rows<T = any>(d: any): T[] {
  return Array.isArray(d) ? d : d?.results ?? [];
}

export function qs(params: Record<string, any>) {
  const u = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== null && v !== "" && u.set(k, String(v)));
  const s = u.toString();
  return s ? `?${s}` : "";
}

/** Descarga un archivo que genera el servidor (POST con formulario), p. ej. el Word del procedimiento. */
export async function descargar(path: string, form: FormData, nombre: string) {
  await ensureCsrf();
  const r = await fetch(`${API}${path}`, { method: "POST", body: form, credentials: "same-origin", headers: { "X-CSRFToken": decodeURIComponent(cookie(CSRF)) } });
  if (!r.ok) {
    const ct = r.headers.get("content-type") || "";
    throw new ApiError(r.status, ct.includes("json") ? await r.json() : await r.text());
  }
  const cd = r.headers.get("content-disposition") || "";
  guardarBlob(await r.blob(), /filename="([^"]+)"/.exec(cd)?.[1] || nombre);
}

export function guardarBlob(b: Blob, nombre: string) {
  const u = URL.createObjectURL(b);
  const a = document.createElement("a");
  a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
}
