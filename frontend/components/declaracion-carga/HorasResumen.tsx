"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { CheckCircle2, AlertCircle, BookOpen, Briefcase } from "lucide-react";

export interface HorasResumenProps {
  horasLectivas: number;
  horasNoLectivas: number;
  horasSegunRegimen: number;
  regimenLabel?: string;
}

export function HorasResumen({
  horasLectivas, horasNoLectivas, horasSegunRegimen, regimenLabel,
}: HorasResumenProps) {
  const horasTotales = horasLectivas + horasNoLectivas;
  const cuadra = horasTotales === horasSegunRegimen;
  const diferencia = horasSegunRegimen - horasTotales;
  const pct = horasSegunRegimen > 0 ? Math.min(100, Math.round((horasTotales / horasSegunRegimen) * 100)) : 0;
  const colorBar = cuadra ? "[&>div]:bg-emerald-500" : diferencia < 0 ? "[&>div]:bg-red-500" : "[&>div]:bg-amber-500";

  return (
    <Card className={cuadra ? "border-emerald-200 bg-emerald-50/30" : "border-amber-200 bg-amber-50/30"}>
      <CardContent className="py-5 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            {cuadra ? (
              <div className="rounded-lg bg-emerald-100 p-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              </div>
            ) : (
              <div className="rounded-lg bg-amber-100 p-2">
                <AlertCircle className="h-5 w-5 text-amber-600" />
              </div>
            )}
            <div>
              <p className="text-sm font-medium">
                {cuadra
                  ? "Declaración cuadrada con tu régimen"
                  : diferencia > 0
                    ? `Te faltan ${diferencia}h para completar tu declaración`
                    : `Excedes en ${Math.abs(diferencia)}h tu régimen`}
              </p>
              {regimenLabel && (
                <p className="text-xs text-muted-foreground mt-0.5">{regimenLabel}</p>
              )}
            </div>
          </div>
          <div className="text-right">
            <p className="text-2xl font-bold tabular-nums">
              {horasTotales}<span className="text-base text-muted-foreground font-normal">/{horasSegunRegimen}h</span>
            </p>
            <p className="text-xs text-muted-foreground">total declarado</p>
          </div>
        </div>

        <Progress value={pct} className={`h-2.5 ${colorBar}`} />

        <div className="grid grid-cols-2 gap-3">
          <div className="flex items-center gap-3 p-3 rounded-lg bg-white border">
            <div className="rounded-md bg-blue-100 p-2 shrink-0">
              <BookOpen className="h-4 w-4 text-blue-600" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Carga lectiva</p>
              <p className="text-lg font-bold tabular-nums">{horasLectivas}h</p>
            </div>
          </div>
          <div className="flex items-center gap-3 p-3 rounded-lg bg-white border">
            <div className="rounded-md bg-violet-100 p-2 shrink-0">
              <Briefcase className="h-4 w-4 text-violet-600" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Carga no lectiva</p>
              <p className="text-lg font-bold tabular-nums">{horasNoLectivas}h</p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
