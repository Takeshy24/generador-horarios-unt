"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { ArrowLeft, RefreshCw, Loader2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { VistaPorCiclo } from "@/components/horario/VistaPorCiclo";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const CICLOS_IMPARES = [1, 3, 5, 7, 9];

type SemestreInfo = { id: number; codigo: string; estado: string };

export default function VistaGlobalSecretariaPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const token = session?.user?.access_token;

  const [semestre, setSemestre] = useState<SemestreInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (status === "loading") return;
    if (!session) { router.replace("/login"); return; }
    if (session.user.role !== "secretaria" && session.user.role !== "admin") {
      router.replace("/");
      return;
    }
  }, [status, session, router]);

  useEffect(() => {
    if (!token) return;
    fetch(`${API}/api/semestres/activo`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => setSemestre(d))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-[1800px] mx-auto">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link href="/secretaria">
            <Button variant="outline" size="sm" className="gap-2">
              <ArrowLeft className="h-4 w-4" /> Volver
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-slate-800">Vista Global del Horario</h1>
            <p className="text-slate-500 text-sm">Semestre {semestre?.codigo} — Ciclos I, III, V, VII, IX</p>
          </div>
        </div>
        <Button variant="outline" size="sm" className="gap-2" onClick={() => setRefreshKey(k => k + 1)}>
          <RefreshCw className="h-4 w-4" /> Refrescar
        </Button>
      </div>

      {semestre ? (
        <div className="space-y-10">
          {CICLOS_IMPARES.map(ciclo => (
            <div key={`${ciclo}-${refreshKey}`}>
              <VistaPorCiclo semestreId={semestre.id} ciclo={ciclo} />
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-16 text-slate-500">
          No hay un semestre activo configurado.
        </div>
      )}
    </div>
  );
}
