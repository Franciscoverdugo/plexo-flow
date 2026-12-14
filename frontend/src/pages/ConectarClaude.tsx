import { Bot } from "lucide-react";
import { TokensClaude } from "./Account";

/** Conectar Claude: tokens personales y cómo agregar el servidor MCP de Plexo Flow. */
export default function ConectarClaude() {
  const ejemplos = [
    "Lista mis flujos y dime cuál tiene más problemas graves.",
    "Crea el flujo «Alta de un cliente» con carriles Ventas, Crédito y Sistemas, y unos 10 pasos con tiempos.",
    "Analiza el flujo de compras: ¿dónde está el cuello de botella y cuánto tiempo es espera?",
    "En la decisión «¿Aprobada?», anota el problema «las aprobaciones esperan al director», severidad 4.",
    "Acomoda el flujo y dame el diagrama en Mermaid para el SOP.",
  ];
  return (
    <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 sm:py-6">
      <h1 className="brand flex items-center gap-2 text-[24px] font-bold text-navy"><Bot size={24} /> Conectar Claude</h1>
      <p className="mb-4 text-[13.5px] text-slate-600">Con el servidor MCP de Plexo Flow, Claude puede leer, crear, analizar y mejorar tus flujos conversando contigo.
        Usa tu token personal: solo ve las empresas donde eres miembro, con tu mismo rol, y puedes revocarlo cuando quieras.</p>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {[
          ["1 · Crea un token", "Ponle un nombre (por ejemplo «Claude en mi laptop»). Se muestra una sola vez: cópialo."],
          ["2 · Agrega el servidor", "Copia el comando que aparece con tu token y pégalo en la terminal donde usas Claude Code."],
          ["3 · Pídele cambios", "En español y con tus palabras. Los cambios aparecen en el lienzo al recargar."],
        ].map(([t, d]) => (
          <div key={t} className="card p-3">
            <div className="text-[13px] font-semibold text-navy">{t}</div>
            <div className="mt-1 text-[12.5px] leading-snug text-slate-500">{d}</div>
          </div>
        ))}
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <div className="card border-emerald-200 p-3">
          <div className="text-[13px] font-semibold text-emerald-800">Lo que un agente sí puede hacer</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12.5px] text-slate-600">
            <li>Leer los flujos de tus empresas (con tu rol)</li><li>Crear y editar flujos donde tú puedes editar (respeta los departamentos)</li>
            <li>Anotar findings, documentos y la ficha del proceso</li><li>Analizar, acomodar y mandar un flujo a revisión</li>
          </ul>
        </div>
        <div className="card border-red-200 p-3">
          <div className="text-[13px] font-semibold text-red-800">Lo que solo haces tú, en la app</div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12.5px] text-slate-600">
            <li>Firmar como revisor, aprobar o publicar la versión oficial</li><li>Invitar o quitar personas, cambiar roles, departamentos y permisos</li>
            <li>Crear empresas, tokens o cambiar contraseñas</li><li>Todo lo que hace un agente queda en la bitácora con su token</li>
          </ul>
        </div>
      </div>
      <TokensClaude />
      <div className="card mt-4 p-4">
        <div className="mb-2 text-[12px] font-bold uppercase tracking-wide text-slate-500">Ideas para pedirle a Claude</div>
        <ul className="space-y-1.5 text-[13px] text-slate-700">{ejemplos.map((e) => <li key={e}>«{e}»</li>)}</ul>
        <div className="mt-3 text-[12px] text-slate-500">Herramientas: listar empresas y flujos, leer, crear (en blanco o desde plantilla), editar en lote (todo o nada, hasta 200 cambios),
          analizar, acomodar, anotar problemas y documentos, Mermaid.</div>
      </div>
    </div>
  );
}
