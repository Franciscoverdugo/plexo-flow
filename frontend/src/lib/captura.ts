import { useRef, useState } from "react";

/** Reduce la foto en el teléfono (1600 px, JPEG) antes de subirla: menos datos en el wifi de la planta. */
export async function reducir(f: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: "from-image" } as any);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
    return blob ? new File([blob], "foto.jpg", { type: "image/jpeg" }) : f;
  } catch {
    return f;  // si el navegador no puede, se sube tal cual y el servidor la reduce
  }
}

/** Dictado por voz (Web Speech API, es-MX). Si el navegador no lo tiene, se usa el micrófono del teclado. */
export function useDictado(onTexto: (t: string) => void) {
  const [oyendo, setOyendo] = useState(false);
  const rec = useRef<any>(null);
  const SR = typeof window !== "undefined" ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;
  const iniciar = () => {
    if (!SR) return false;
    const r = new SR();
    r.lang = "es-MX";
    r.interimResults = false;
    r.onresult = (e: any) => onTexto(Array.from(e.results).map((x: any) => x[0].transcript).join(" "));
    r.onend = () => setOyendo(false);
    r.onerror = () => setOyendo(false);
    rec.current = r;
    r.start();
    setOyendo(true);
    return true;
  };
  const parar = () => rec.current?.stop();
  return { disponible: !!SR, oyendo, iniciar, parar };
}
