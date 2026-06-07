"use client";

import { useState } from "react";
import { Loader2, CheckCircle2, AlertTriangle, Download, FileCheck2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";

interface DeclaracionCargaPanelProps {
  horasLectivas: number;
  horasNoLectivas: number;
  topeRegimen: number;
  isFinalizado: boolean;
  onFinalizar: () => Promise<void>;
  onDownload: () => void;
  isFinishing: boolean;
}

export function DeclaracionCargaPanel({
  horasLectivas,
  horasNoLectivas,
  topeRegimen,
  isFinalizado,
  onFinalizar,
  onDownload,
  isFinishing
}: DeclaracionCargaPanelProps) {
  const granTotal = horasLectivas + horasNoLectivas;
  const progreso = Math.min((granTotal / topeRegimen) * 100, 100);
  const cuadra = granTotal === topeRegimen;
  const faltan = topeRegimen - granTotal;
  const sobran = granTotal - topeRegimen;

  let progressColor = "bg-blue-600";
  if (cuadra) progressColor = "bg-green-600";
  else if (granTotal > topeRegimen) progressColor = "bg-red-600";
  else if (progreso > 80) progressColor = "bg-yellow-500";

  return (
    <Card className="sticky top-6 shadow-md border-slate-200">
      <CardHeader className="bg-slate-50 border-b pb-4">
        <CardTitle className="text-lg flex items-center gap-2">
          <FileCheck2 className="w-5 h-5 text-blue-600" />
          Resumen de Carga
        </CardTitle>
        <CardDescription>
          Progreso de tu declaración horaria
        </CardDescription>
      </CardHeader>
      <CardContent className="p-5 space-y-6">
        
        {/* Desglose */}
        <div className="space-y-3">
          <div className="flex justify-between items-center text-sm">
            <span className="text-gray-600">Trabajo Lectivo (Aulas)</span>
            <span className="font-semibold">{horasLectivas} h</span>
          </div>
          <div className="flex justify-between items-center text-sm">
            <span className="text-gray-600">Trabajo No Lectivo (Borrador)</span>
            <span className="font-semibold">{horasNoLectivas} h</span>
          </div>
          <div className="h-px bg-slate-200 my-2" />
          <div className="flex justify-between items-center">
            <span className="font-bold text-gray-800">Gran Total</span>
            <Badge variant={cuadra ? "default" : "secondary"} className={`text-sm px-2 ${cuadra ? "bg-green-600" : ""}`}>
              {granTotal} / {topeRegimen} h
            </Badge>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-2">
          <div className="flex justify-between text-xs font-medium">
            <span className={cuadra ? "text-green-700" : "text-gray-500"}>
              {progreso.toFixed(0)}% Completado
            </span>
            <span>Régimen: {topeRegimen}h</span>
          </div>
          {/* Progress bar customized color */}
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full transition-all duration-500 ease-in-out ${progressColor}`}
              style={{ width: \`\${progreso}%\` }}
            />
          </div>

          {/* Mensajes de validación */}
          {!isFinalizado && !cuadra && faltan > 0 && (
            <p className="text-xs text-amber-600 flex items-center gap-1 mt-2">
              <AlertTriangle className="w-3 h-3" /> Faltan declarar {faltan} horas
            </p>
          )}
          {!isFinalizado && !cuadra && sobran > 0 && (
            <p className="text-xs text-red-600 flex items-center gap-1 mt-2">
              <AlertTriangle className="w-3 h-3" /> Sobran {sobran} horas declaradas
            </p>
          )}
          {!isFinalizado && cuadra && (
            <p className="text-xs text-green-700 flex items-center gap-1 mt-2 font-medium">
              <CheckCircle2 className="w-3 h-3" /> ¡Tu carga cuadra perfectamente!
            </p>
          )}
        </div>

        {/* Botones de Acción Finales */}
        <div className="pt-2">
          {isFinalizado ? (
            <div className="space-y-3">
              <div className="bg-green-50 border border-green-200 text-green-800 p-3 rounded-md text-sm flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                <p>Tu declaración ha sido finalizada y cerrada oficialmente.</p>
              </div>
              <Button 
                onClick={onDownload}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white"
              >
                <Download className="w-4 h-4 mr-2" />
                Descargar Formatos Oficiales
              </Button>
            </div>
          ) : (
            <Button
              onClick={onFinalizar}
              disabled={!cuadra || isFinishing}
              className={`w-full font-semibold transition-all ${
                cuadra 
                  ? "bg-green-600 hover:bg-green-700 text-white shadow-md shadow-green-600/20" 
                  : "bg-gray-100 text-gray-400 cursor-not-allowed"
              }`}
            >
              {isFinishing ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Procesando...</>
              ) : (
                <><FileCheck2 className="w-4 h-4 mr-2" /> Finalizar y Generar Declaración</>
              )}
            </Button>
          )}
        </div>
        
      </CardContent>
    </Card>
  );
}
