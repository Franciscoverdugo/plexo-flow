import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { post } from "../lib/api";
import PublicFrame from "../components/PublicFrame";

export default function Verificar() {
  const { token } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    post("/auth/verify/", { token })
      .then(async () => { await qc.invalidateQueries(); nav("/", { replace: true }); })
      .catch((e) => setError(e.message || "Enlace no válido."));
  }, [token]);
  return (
    <PublicFrame title={error ? "No pudimos activar tu cuenta" : "Activando tu cuenta…"}
      footer={error ? <Link to="/registro" className="font-semibold text-gold hover:underline">Registrarme de nuevo</Link> : undefined}>
      <p className="text-[13px] text-slate-600">{error || "Un momento."}</p>
    </PublicFrame>
  );
}
