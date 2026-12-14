import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api";
import { fijarIdiomaFormato } from "./format";

/**
 * Idioma de la app (español / inglés). Se elige en este orden:
 * 1) lo que la persona escogió (guardado en su perfil y en este navegador),
 * 2) el idioma del navegador (es-*, en-*),
 * 3) el país, deducido de la zona horaria (América Latina y España → español),
 * 4) español.
 * Las pantallas traducen con pares en línea: t("Flujos", "Flows"), así cada pantalla se traduce sin catálogos aparte.
 */
export type Idioma = "es" | "en";
const LLAVE = "plexo_idioma";
const ZONAS_ES = ["America/Mexico_City", "America/Monterrey", "America/Tijuana", "America/Hermosillo", "America/Chihuahua", "America/Mazatlan",
  "America/Merida", "America/Cancun", "America/Matamoros", "America/Bogota", "America/Lima", "America/Santiago", "America/Argentina", "America/Buenos_Aires",
  "America/Caracas", "America/Guatemala", "America/El_Salvador", "America/Tegucigalpa", "America/Managua", "America/Costa_Rica", "America/Panama",
  "America/Guayaquil", "America/La_Paz", "America/Asuncion", "America/Montevideo", "America/Santo_Domingo", "America/Havana", "America/Puerto_Rico",
  "Europe/Madrid", "Atlantic/Canary", "Africa/Ceuta"];

function leer(): string {
  try { return localStorage.getItem(LLAVE) || ""; } catch { return ""; }
}

export function detectar(perfil?: string): Idioma {
  const guardado = leer();
  if (guardado === "es" || guardado === "en") return guardado;
  if (perfil === "es" || perfil === "en") return perfil;
  for (const l of navigator.languages || [navigator.language]) {
    const k = (l || "").toLowerCase().slice(0, 2);
    if (k === "es" || k === "en") return k;
  }
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    if (ZONAS_ES.some((x) => z.startsWith(x))) return "es";
    if (z) return "en";
  } catch { /* sin zona: español */ }
  return "es";
}

type Ctx = { idioma: Idioma; t: (es: string, en: string) => string; cambiar: (i: Idioma) => Promise<void> };
const I18nCtx = createContext<Ctx>({ idioma: "es", t: (es) => es, cambiar: async () => {} });

export function I18nProvider({ perfil, autenticado, children }: { perfil?: string; autenticado: boolean; children: ReactNode }) {
  const [idioma, setIdioma] = useState<Idioma>(() => detectar(perfil));
  useEffect(() => { if ((perfil === "es" || perfil === "en") && !leer()) setIdioma(perfil); }, [perfil]);
  fijarIdiomaFormato(idioma);  // fechas y números con el idioma elegido, ya en este render
  useEffect(() => { document.documentElement.lang = idioma; }, [idioma]);
  const cambiar = useCallback(async (i: Idioma) => {
    setIdioma(i);
    try { localStorage.setItem(LLAVE, i); } catch { /* modo privado */ }
    if (autenticado) { try { await api("/auth/idioma/", { method: "PATCH", body: { idioma: i } }); } catch { /* se queda en este navegador */ } }
  }, [autenticado]);
  const ctx = useMemo<Ctx>(() => ({ idioma, cambiar, t: (es, en) => (idioma === "en" ? en : es) }), [idioma, cambiar]);
  return <I18nCtx.Provider value={ctx}>{children}</I18nCtx.Provider>;
}

export const useI18n = () => useContext(I18nCtx);

/** Selector ES / EN pequeño (barra lateral, inicio de sesión). */
export function SelectorIdioma({ oscuro = false }: { oscuro?: boolean }) {
  const { idioma, cambiar } = useI18n();
  return (
    <div className={`inline-flex rounded-full border p-0.5 text-[12px] font-semibold ${oscuro ? "border-white/25" : "border-slate-300 bg-white"}`} role="group" aria-label="Idioma / Language">
      {(["es", "en"] as const).map((i) => (
        <button key={i} type="button" onClick={() => cambiar(i)} aria-pressed={idioma === i}
          className={`min-h-[32px] min-w-[40px] rounded-full px-2 ${idioma === i ? (oscuro ? "bg-white text-navy" : "bg-navy text-white") : (oscuro ? "text-white/80" : "text-slate-600")}`}>
          {i.toUpperCase()}</button>
      ))}
    </div>
  );
}
