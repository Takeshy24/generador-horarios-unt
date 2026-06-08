export type TipoActividadNoLectiva =
  | "investigacion"
  | "administrativa"
  | "proyeccion_social"
  | "tutoria"
  | "capacitacion"
  | "otras";

export const TIPO_ACTIVIDAD_LABELS: Record<TipoActividadNoLectiva, string> = {
  investigacion: "Investigación",
  administrativa: "Administrativa",
  proyeccion_social: "Proyección Social",
  tutoria: "Tutoría",
  capacitacion: "Capacitación",
  otras: "Otras",
};

export type EstadoDeclaracion =
  | "borrador"
  | "pendiente_escuela"
  | "aprobada"
  | "rechazada";

export const ESTADO_DECLARACION_LABELS: Record<EstadoDeclaracion, string> = {
  borrador: "Borrador",
  pendiente_escuela: "Pendiente de revisión",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
};

export interface ActividadNoLectiva {
  id: number;
  tipo: TipoActividadNoLectiva;
  descripcion: string;
  horas_semanales: number;
}

export interface DeclaracionCargaHoraria {
  id: number;
  docente_id: number;
  semestre_id: number;
  estado: EstadoDeclaracion;
  horas_lectivas: number;
  horas_no_lectivas: number;
  horas_segun_regimen: number;
  horas_totales: number;
  observaciones_docente: string | null;
  observaciones_escuela: string | null;
  fecha_envio: string | null;
  fecha_resolucion: string | null;
  created_at: string;
  updated_at: string;
  actividades: ActividadNoLectiva[];
}

export interface DeclaracionResumen {
  id: number;
  estado: EstadoDeclaracion;
  horas_lectivas: number;
  horas_no_lectivas: number;
  horas_segun_regimen: number;
  horas_totales: number;
  docente_nombre?: string | null;
  docente_regimen?: string | null;
}

export interface ComponenteLectivo {
  id: number;
  curso_codigo: string;
  curso_nombre: string;
  ciclo: number;
  seccion_letra: string;
  tipo: "T" | "P" | "L";
  horas_semanales: number;
  grupo_numero: number | null;
}
