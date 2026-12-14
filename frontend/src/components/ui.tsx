import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";

export function Page({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[1500px] px-4 py-4 sm:px-6 sm:py-5">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-800">{title}</h1>
          {subtitle && <div className="mt-0.5 text-[13px] text-slate-500">{subtitle}</div>}
        </div>
        {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Card({ title, actions, children, className = "", bodyClass = "p-4" }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={`card ${className}`}>
      {title && (
        <div className="card-h">
          <span>{title}</span>
          {actions && <div className="flex items-center gap-2 font-normal">{actions}</div>}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  );
}

const TONES: Record<string, string> = {
  gray: "bg-slate-100 text-slate-700 border-slate-200",
  blue: "bg-blue-50 text-blue-800 border-blue-200",
  green: "bg-green-50 text-green-800 border-green-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  red: "bg-red-50 text-red-700 border-red-200",
  navy: "bg-navy-50 text-navy border-navy-100",
  purple: "bg-violet-50 text-violet-800 border-violet-200",
};
export function Badge({ tone = "gray", children, title }: { tone?: string; children: ReactNode; title?: string }) {
  return <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-semibold ${TONES[tone] || TONES.gray}`}>{children}</span>;
}

export const stageTone: Record<string, string> = { plan: "blue", do: "amber", check: "purple", act: "green", closed: "gray", cancelled: "red" };
export const stateTone: Record<string, string> = { draft: "amber", in_review: "blue", approved: "green", superseded: "gray" };
export const ragTone: Record<string, string> = { green: "green", amber: "amber", red: "red" };

export function Rag({ status, label }: { status?: string | null; label?: ReactNode }) {
  const c = status === "green" ? "bg-green-600" : status === "amber" ? "bg-amber-500" : status === "red" ? "bg-red-600" : "bg-slate-300";
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${c}`} />
      {label}
    </span>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  const caja = useRef<HTMLDivElement>(null);
  const tituloId = useId();
  useEffect(() => {  // el foco entra al diálogo y regresa a quien lo abrió al cerrarlo
    const antes = document.activeElement as HTMLElement | null;
    const primero = caja.current?.querySelector<HTMLElement>("input, textarea, select, button:not([aria-label=Cerrar])");
    (primero || caja.current)?.focus();
    return () => antes?.focus?.();
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={caja} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={tituloId} className={`mt-4 w-full sm:mt-10 ${wide ? "max-w-4xl" : "max-w-lg"} rounded-md bg-white shadow-xl outline-none`}>
        <div className="flex items-center justify-between border-b px-4 py-2">
          <h2 id={tituloId} className="text-[15px] font-semibold">{title}</h2>
          <button className="grid h-10 w-10 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t bg-slate-50 px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint, className = "" }: { label: ReactNode; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: ReactNode }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="no-print mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium ${value === t.id ? "border-navy text-navy" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded border border-dashed border-slate-300 p-6 text-center text-slate-500">{children}</div>;
}

export function ErrorText({ error }: { error: any }) {
  if (!error) return null;
  return <div className="mb-3 rounded border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{String(error.message || error)}</div>;
}

/** Electronic signature: re-enter the password to sign (approve / validate / verify). */
export function SignDialog({ title, meaning, onSign, onClose, children, confirmLabel = "Firmar" }: {
  title: string; meaning: string; onSign: (password: string) => Promise<any>; onClose: () => void; children?: ReactNode; confirmLabel?: string;
}) {
  const [pwd, setPwd] = useState("");
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onSign(pwd);
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!pwd || busy} onClick={go}>{confirmLabel}</button></>}>
      <ErrorText error={err} />
      {children}
      <div className="mt-3 rounded border border-navy-100 bg-navy-50 p-3 text-[13px]">
        <div className="font-semibold text-navy">Firma electrónica</div>
        <div className="text-slate-600">Significado: {meaning}. Tu nombre, la fecha y hora, y una huella del registro se guardan en la bitácora de auditoría.</div>
        <Field label="Contraseña" className="mt-2"><input className="input" type="password" autoFocus value={pwd} onChange={(e) => setPwd(e.target.value)} onKeyDown={(e) => e.key === "Enter" && pwd && go()} /></Field>
      </div>
    </Modal>
  );
}

export function Kpi({ label, value, sub, tone, target }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "green" | "red" | "amber"; target?: ReactNode }) {
  const bar = tone === "green" ? "border-l-green-600" : tone === "red" ? "border-l-red-600" : tone === "amber" ? "border-l-amber-500" : "border-l-navy";
  return (
    <div className={`card border-l-4 ${bar} px-4 py-3`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-800">{value}</div>
      {(sub || target) && <div className="mt-0.5 text-xs text-slate-500">{target}{target && sub ? " · " : ""}{sub}</div>}
    </div>
  );
}

export function Loading() {
  return <div className="p-6 text-slate-500">Cargando…</div>;
}
