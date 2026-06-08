"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { FileText, ArrowRight, CheckCircle2, Clock, XCircle, FileEdit } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { ESTADO_DECLARACION_LABELS, type DeclaracionResumen, type EstadoDeclaracion } from "@/types/declaracion-carga";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const CONFIG: Record<EstadoDeclaracion, { icon: React.ReactNode; bg: string; text: string; mensaje: string }> = {
  borrador: {
    icon: <FileEdit className="h-5 w-5 text-slate-600" />,
    bg: "bg-slate-50",
    text: "text-slate-700",
    mensaje: "Pendiente: completa tu declaración",
  },
  pendiente_escuela: {
    icon: <Clock className="h-5 w-5 text-blue-600" />,
    bg: "bg-blue-50",
    text: "text-blue-700",
    mensaje: "En revisión por Dirección de Escuela",
  },
  aprobada: {
    icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" />,
    bg: "bg-emerald-50",
    text: "text-emerald-700",
    mensaje: "Aprobada",
  },
  rechazada: {
    icon: <XCircle className="h-5 w-5 text-red-600" />,
    bg: "bg-red-50",
    text: "text-red-700",
    mensaje: "Rechazada: revisa las observaciones",
  },
};

export function DeclaracionCargaCard() {
  const { data: session, status } = useSession();
  const [resumen, setResumen] = useState<DeclaracionResumen | null>(null);

  useEffect(() => {
    if (status !== "authenticated") return;
    const token = session?.user.access_token;
    if (!token) return;
    fetch(`${API}/api/declaracion-carga/me/resumen?semestre_id=1`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    })
      .then((r) => r.ok ? r.json() : null)
      .then((d) => setResumen(d))
      .catch(() => {});
  }, [status, session?.user.access_token]);

  const estado = resumen?.estado ?? "borrador";
  const cfg = CONFIG[estado];
  const cuadra = resumen ? resumen.horas_totales === resumen.horas_segun_regimen : false;

  return (
    <Link href="/docente/declaracion-carga" className="group">
      <Card className="hover:shadow-lg transition-all duration-300 cursor-pointer border-border/50 hover:border-primary/30 h-full">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="rounded-xl bg-violet-50 p-3">
              <FileText className="h-6 w-6 text-violet-600" />
            </div>
            <div className={`rounded-full p-1.5 ${cfg.bg}`}>
              {cfg.icon}
            </div>
          </div>
          <CardTitle className="text-base mt-3">Declaración de Carga Horaria</CardTitle>
          <CardDescription className="text-xs">
            Declara tu carga lectiva y no lectiva del semestre
          </CardDescription>
        </CardHeader>
        <CardContent>
          {resumen ? (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Total declarado</span>
                <span className="font-mono font-medium tabular-nums">
                  {resumen.horas_totales}h / {resumen.horas_segun_regimen}h
                </span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full transition-all ${cuadra ? "bg-emerald-500" : "bg-amber-500"}`}
                  style={{ width: `${Math.min(100, (resumen.horas_totales / resumen.horas_segun_regimen) * 100)}%` }}
                />
              </div>
              <p className={`text-xs mt-2 ${cfg.text}`}>
                {ESTADO_DECLARACION_LABELS[estado]}: {cfg.mensaje}
              </p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Cargando...</p>
          )}
          <div className="flex items-center gap-1 text-xs text-primary mt-3 font-medium">
            Gestionar declaración
            <ArrowRight className="h-3 w-3 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}
