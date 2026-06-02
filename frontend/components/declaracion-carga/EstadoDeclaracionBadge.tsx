"use client";

import {
  FileEdit, Clock, CheckCircle2, XCircle,
} from "lucide-react";
import { ESTADO_DECLARACION_LABELS, type EstadoDeclaracion } from "@/types/declaracion-carga";
import { cn } from "@/lib/utils";

const CONFIG: Record<EstadoDeclaracion, { icon: React.ReactNode; cls: string }> = {
  borrador: {
    icon: <FileEdit className="h-3.5 w-3.5" />,
    cls: "bg-slate-100 text-slate-700 border-slate-200",
  },
  pendiente_escuela: {
    icon: <Clock className="h-3.5 w-3.5" />,
    cls: "bg-blue-100 text-blue-700 border-blue-200",
  },
  aprobada: {
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    cls: "bg-emerald-100 text-emerald-700 border-emerald-200",
  },
  rechazada: {
    icon: <XCircle className="h-3.5 w-3.5" />,
    cls: "bg-red-100 text-red-700 border-red-200",
  },
};

export function EstadoDeclaracionBadge({ estado, className }: { estado: EstadoDeclaracion; className?: string }) {
  const cfg = CONFIG[estado] ?? CONFIG.borrador;
  return (
    <span className={cn(
      "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border",
      cfg.cls,
      className,
    )}>
      {cfg.icon}
      {ESTADO_DECLARACION_LABELS[estado]}
    </span>
  );
}
