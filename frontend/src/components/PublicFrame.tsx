import { ReactNode } from "react";

/** Marco de las páginas públicas (entrar, registrarse, verificar, invitación) con la marca Plexo. */
export default function PublicFrame({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-navy p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center text-white">
          <div className="brand text-3xl font-bold">Plexo <span className="text-gold">Flow</span></div>
          <div className="mt-1 text-[13px] text-navy-100">Mapea tus procesos, encuentra el desperdicio y mejora con tu equipo — por Plexo Consulting</div>
        </div>
        <div className="card p-6">
          <h1 className="brand mb-1 text-lg font-bold text-navy">{title}</h1>
          {subtitle && <p className="mb-4 text-[13px] text-slate-500">{subtitle}</p>}
          {children}
        </div>
        {footer && <div className="mt-4 text-center text-[13px] text-navy-100">{footer}</div>}
      </div>
    </div>
  );
}
