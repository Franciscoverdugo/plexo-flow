import { useEffect, useState } from "react";

/** true cuando la pantalla mide al menos `px` de ancho (escritorio). Se actualiza al girar o cambiar el tamaño. */
export function useAncho(px = 1024) {
  const q = `(min-width: ${px}px)`;
  const [si, setSi] = useState(() => (typeof window !== "undefined" ? window.matchMedia(q).matches : true));
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setSi(m.matches);
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [q]);
  return si;
}

/** Pantalla táctil (dedo como puntero principal). */
export const esTactil = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
