import { I18nProvider, detectar } from "./i18n";
import { createContext, ReactNode, useContext } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post } from "./api";

export type Me = {
  authenticated: boolean;
  id?: number;
  username?: string;
  full_name?: string;
  role: "admin" | "owner" | "editor" | "calidad" | "viewer" | "reporta" | "guest";
  belt?: string;
  is_ci_reviewer?: boolean;
  job_title?: string;
  guest_mode?: boolean;
  privacy?: { controller: string; contact: string };
  organization?: { id: number; name: string; slug: string } | null;
  organizations?: { id: number; name: string; role: string }[];
};

const RANK: Record<string, number> = { guest: -1, reporta: 0, viewer: 1, calidad: 2, editor: 3, owner: 4, admin: 5 };
type Ctx = { me: Me; can: (role: keyof typeof RANK) => boolean; refresh: () => Promise<any>; logout: () => Promise<void> };
const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["me"], queryFn: () => get<Me>("/auth/me/"), staleTime: 60_000 });
  if (q.isLoading) return <div className="p-10 text-slate-500">{detectar() === "en" ? "Loading…" : "Cargando…"}</div>;
  const me: Me = q.data || { authenticated: false, role: "guest" };
  const ctx: Ctx = {
    me,
    can: (role) => RANK[me.role] >= RANK[role],
    refresh: () => qc.invalidateQueries({ queryKey: ["me"] }),
    logout: async () => {
      await post("/auth/logout/");
      sessionStorage.removeItem("guest");
      qc.clear();
      window.location.href = `${import.meta.env.BASE_URL}login`;
    },
  };
  return <AuthCtx.Provider value={ctx}><I18nProvider perfil={(me as any).idioma} autenticado={me.authenticated}>{children}</I18nProvider></AuthCtx.Provider>;
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("AuthProvider missing");
  return c;
}
