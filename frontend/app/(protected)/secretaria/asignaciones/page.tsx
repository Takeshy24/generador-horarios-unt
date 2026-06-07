"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import { useSession } from "next-auth/react";
import {
  CheckCircle2, AlertCircle, User, BookOpen, ChevronRight, Search,
  ClipboardList, Filter, RefreshCcw, X, ChevronDown, Loader2,
  GraduationCap, Clock, Shield, Award,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/* ── Color & label maps ────────────────────────────────────────────────── */

const TIPO_COLORS: Record<string, string> = {
  T: "bg-blue-100 text-blue-700 border-blue-200",
  P: "bg-emerald-100 text-emerald-700 border-emerald-200",
  L: "bg-violet-100 text-violet-700 border-violet-200",
};
const TIPO_LABELS: Record<string, string> = { T: "Teoría", P: "Práctica", L: "Laboratorio" };
const TIPO_ICONS: Record<string, string> = { T: "📘", P: "🧪", L: "🖥️" };

/* ── Types ─────────────────────────────────────────────────────────────── */

type Componente = {
  id: number;
  curso_nombre: string;
  ciclo: number;
  seccion_letra: string;
  tipo: string;
  horas_semanales: number;
  docente_id: number | null;
  docente_nombre: string | null;
  esta_asignado: boolean;
};

type Candidato = {
  docente_id: number;
  nombre: string;
  tipo: string;
  regimen: string;
  categoria: string | null;
  antiguedad_anos: number;
  tope_horas: number;
  horas_asignadas: number;
  horas_libres: number;
  horas_disponibles_total: number;
  disponibilidad_suficiente: boolean;
  es_actual: boolean;
};

type DetalleComponente = {
  componente: {
    id: number;
    curso_nombre: string;
    ciclo: number;
    seccion_letra: string;
    tipo: string;
    horas_semanales: number;
    docente_actual_id: number | null;
    docente_actual_nombre: string | null;
  };
  candidatos: Candidato[];
};

type Toast = {
  id: number;
  tipo: "ok" | "error";
  texto: string;
};

/* ── Toast Component ───────────────────────────────────────────────────── */

function ToastNotification({ toast, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), 4000);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);

  return (
    <div
      className={[
        "flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium animate-slide-in-right",
        toast.tipo === "ok"
          ? "bg-emerald-50 border-emerald-200 text-emerald-800"
          : "bg-red-50 border-red-200 text-red-800",
      ].join(" ")}
    >
      {toast.tipo === "ok" ? (
        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
      ) : (
        <AlertCircle className="h-4 w-4 text-red-500 shrink-0" />
      )}
      <span className="flex-1">{toast.texto}</span>
      <button
        onClick={() => onDismiss(toast.id)}
        className="text-current opacity-40 hover:opacity-100 transition-opacity"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/* ── Stat Card ─────────────────────────────────────────────────────────── */

function StatCard({ label, value, accent }: { label: string; value: number | string; accent: string }) {
  return (
    <div className={`flex flex-col items-center justify-center rounded-xl border px-4 py-3 ${accent}`}>
      <span className="text-2xl font-bold tracking-tight">{value}</span>
      <span className="text-[11px] font-medium uppercase tracking-wider mt-0.5 opacity-70">{label}</span>
    </div>
  );
}

/* ── Skeleton ──────────────────────────────────────────────────────────── */

function SkeletonList({ count = 6 }: { count?: number }) {
  return (
    <div className="divide-y">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="px-4 py-3.5 flex items-center gap-3 animate-pulse">
          <div className="h-6 w-14 rounded bg-gray-200" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-3/4 rounded bg-gray-200" />
            <div className="h-3 w-1/2 rounded bg-gray-100" />
          </div>
          <div className="h-4 w-4 rounded-full bg-gray-200" />
        </div>
      ))}
    </div>
  );
}

/* ── Main Page ─────────────────────────────────────────────────────────── */

export default function SecretariaAsignacionesPage() {
  const { data: session } = useSession();
  const [semestreId, setSemestreId] = useState<number | null>(null);
  const [semestreCodigo, setSemestreCodigo] = useState("");
  const [componentes, setComponentes] = useState<Componente[]>([]);
  const [mostrarTodas, setMostrarTodas] = useState(true);
  const [filtroCiclo, setFiltroCiclo] = useState<number | "">("");
  const [busqueda, setBusqueda] = useState("");
  const [seleccionado, setSeleccionado] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<DetalleComponente | null>(null);
  const [loadingComp, setLoadingComp] = useState(true);
  const [loadingDet, setLoadingDet] = useState(false);
  const [asignando, setAsignando] = useState<number | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastIdRef = useRef(0);

  const token = session?.user?.access_token;

  // Toast helpers
  const addToast = useCallback((tipo: "ok" | "error", texto: string) => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev, { id, tipo, texto }]);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Load semestre activo
  useEffect(() => {
    if (!token) return;
    fetch(`${API}/api/semestres/activo`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => r.json())
      .then((d) => {
        setSemestreId(d.id);
        setSemestreCodigo(d.codigo || "");
      })
      .catch(() => setSemestreId(1));
  }, [token]);

  // Fetch componentes
  const fetchComponentes = useCallback(async () => {
    if (!token || !semestreId) return;
    setLoadingComp(true);
    try {
      const res = await fetch(
        `${API}/api/asignaciones/componentes?semestre_id=${semestreId}&mostrar_todas=${mostrarTodas}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await res.json();
      setComponentes(data);
    } catch {
      addToast("error", "Error al cargar los componentes.");
    } finally {
      setLoadingComp(false);
    }
  }, [token, semestreId, mostrarTodas, addToast]);

  useEffect(() => {
    fetchComponentes();
  }, [fetchComponentes]);

  // Select a component & load candidates
  async function seleccionar(id: number) {
    if (!token) return;
    setSeleccionado(id);
    setDetalle(null);
    setLoadingDet(true);
    try {
      const res = await fetch(`${API}/api/asignaciones/candidatos/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setDetalle(data);
    } catch {
      addToast("error", "Error al cargar candidatos.");
    } finally {
      setLoadingDet(false);
    }
  }

  // Assign docente
  async function asignar(docenteId: number) {
    if (!token || !seleccionado) return;
    setAsignando(docenteId);
    try {
      const res = await fetch(`${API}/api/asignaciones/asignar`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ componente_id: seleccionado, docente_id: docenteId }),
      });
      if (!res.ok) {
        const err = await res.json();
        addToast("error", err.detail ?? "Error al asignar docente.");
        return;
      }
      addToast("ok", "Docente asignado correctamente.");
      fetchComponentes();
      seleccionar(seleccionado);
    } catch {
      addToast("error", "Error de red al asignar.");
    } finally {
      setAsignando(null);
    }
  }

  // Derived data
  const ciclos = [...new Set(componentes.map((c) => c.ciclo))].sort((a, b) => a - b);
  const compFiltrados = componentes.filter((c) => {
    if (filtroCiclo !== "" && c.ciclo !== filtroCiclo) return false;
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      if (
        !c.curso_nombre.toLowerCase().includes(q) &&
        !c.seccion_letra.toLowerCase().includes(q) &&
        !(c.docente_nombre ?? "").toLowerCase().includes(q)
      )
        return false;
    }
    return true;
  });

  const totalComp = componentes.length;
  const totalAsignados = componentes.filter((c) => c.esta_asignado).length;
  const totalPendientes = totalComp - totalAsignados;
  const porcentaje = totalComp > 0 ? Math.round((totalAsignados / totalComp) * 100) : 0;

  return (
    <>
      {/* Toast Container */}
      <div className="fixed top-6 right-6 z-50 flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <ToastNotification key={t.id} toast={t} onDismiss={dismissToast} />
        ))}
      </div>

      {/* Inline keyframe for toast animation */}
      <style jsx>{`
        @keyframes slide-in-right {
          from {
            opacity: 0;
            transform: translateX(100%);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }
        .animate-slide-in-right {
          animation: slide-in-right 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
      `}</style>

      <div className="space-y-6">
        {/* ── Page Header ──────────────────────────────────────────────── */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <div className="p-2 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 shadow-md shadow-blue-600/20">
                <ClipboardList className="h-5 w-5 text-white" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-gray-900">
                  Asignación de Carga Lectiva
                </h1>
                <p className="text-sm text-gray-500">
                  Semestre {semestreCodigo || "..."} · Prelación: nombrados → contratados por antigüedad
                </p>
              </div>
            </div>
          </div>
          <Button
            onClick={() => fetchComponentes()}
            variant="outline"
            size="sm"
            className="gap-2 h-9 border-gray-200 text-gray-600 hover:text-gray-900 hover:border-gray-300 rounded-lg"
          >
            <RefreshCcw className={`h-3.5 w-3.5 ${loadingComp ? "animate-spin" : ""}`} />
            Refrescar
          </Button>
        </div>

        {/* ── Stats Bar ────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label="Componentes" value={totalComp} accent="bg-white border-gray-200 text-gray-800" />
          <StatCard label="Asignados" value={totalAsignados} accent="bg-emerald-50 border-emerald-200 text-emerald-800" />
          <StatCard label="Pendientes" value={totalPendientes} accent="bg-amber-50 border-amber-200 text-amber-800" />
          <div className="flex flex-col items-center justify-center rounded-xl border bg-white border-gray-200 px-4 py-3">
            <span className="text-2xl font-bold tracking-tight text-blue-700">{porcentaje}%</span>
            <div className="w-full mt-1.5 h-1.5 rounded-full bg-gray-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 transition-all duration-500 ease-out"
                style={{ width: `${porcentaje}%` }}
              />
            </div>
            <span className="text-[11px] font-medium uppercase tracking-wider mt-1 text-gray-500">Progreso</span>
          </div>
        </div>

        {/* ── Main Grid ────────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 min-h-[600px]">
          {/* ── LEFT COLUMN: Component List ─────────────────────────── */}
          <div className="lg:col-span-2 flex flex-col gap-3">
            {/* Search & Filters */}
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar curso, sección o docente..."
                  className="w-full h-9 pl-9 pr-4 rounded-lg border border-gray-200 bg-white text-sm text-gray-700 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 transition-all"
                />
                {busqueda && (
                  <button
                    onClick={() => setBusqueda("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative">
                  <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
                  <select
                    value={filtroCiclo}
                    onChange={(e) =>
                      setFiltroCiclo(e.target.value === "" ? "" : parseInt(e.target.value))
                    }
                    className="h-8 rounded-lg border border-gray-200 bg-white pl-8 pr-7 text-xs font-medium text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 appearance-none cursor-pointer transition-all"
                  >
                    <option value="">Todos los ciclos</option>
                    {ciclos.map((c) => (
                      <option key={c} value={c}>
                        {c}° ciclo
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400 pointer-events-none" />
                </div>
                <button
                  onClick={() => setMostrarTodas((v) => !v)}
                  className={[
                    "h-8 px-3 rounded-lg border text-xs font-medium transition-all duration-200",
                    mostrarTodas
                      ? "bg-white border-gray-200 text-gray-600 hover:border-gray-300"
                      : "bg-blue-600 border-blue-600 text-white shadow-sm shadow-blue-600/20 hover:bg-blue-700",
                  ].join(" ")}
                >
                  {mostrarTodas ? "Todas" : "Solo pendientes"}
                </button>
              </div>
            </div>

            {/* Component List */}
            <div className="border border-gray-200 rounded-xl overflow-hidden bg-white shadow-sm flex-1">
              {loadingComp ? (
                <SkeletonList />
              ) : compFiltrados.length === 0 ? (
                <div className="p-10 text-center text-sm text-gray-400 flex flex-col items-center gap-3">
                  <div className="p-3 rounded-2xl bg-gray-100">
                    <Search className="h-6 w-6 text-gray-300" />
                  </div>
                  <div>
                    <p className="font-medium text-gray-500">Sin resultados</p>
                    <p className="text-xs mt-0.5">
                      No hay componentes{!mostrarTodas ? " sin asignar" : ""} con los filtros
                      actuales.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-gray-100 max-h-[560px] overflow-y-auto">
                  {compFiltrados.map((c) => {
                    const isActive = seleccionado === c.id;
                    return (
                      <button
                        key={c.id}
                        onClick={() => seleccionar(c.id)}
                        className={[
                          "w-full text-left px-4 py-3 flex items-center gap-3 transition-all duration-150 group",
                          isActive
                            ? "bg-blue-50/80 border-l-[3px] border-l-blue-500"
                            : "hover:bg-gray-50/80 border-l-[3px] border-l-transparent",
                        ].join(" ")}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-md font-semibold border ${TIPO_COLORS[c.tipo]}`}
                            >
                              {TIPO_ICONS[c.tipo]} {TIPO_LABELS[c.tipo]}
                            </span>
                            <Badge
                              variant="outline"
                              className="text-[10px] px-1.5 py-0 h-5 border-gray-200 text-gray-500 font-mono"
                            >
                              {c.ciclo}°
                            </Badge>
                            <span className="text-[10px] font-mono text-gray-400">
                              Sec. {c.seccion_letra}
                            </span>
                          </div>
                          <p
                            className={[
                              "text-sm font-medium truncate mt-1",
                              isActive ? "text-blue-900" : "text-gray-800",
                            ].join(" ")}
                          >
                            {c.curso_nombre}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-[11px] text-gray-400 flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {c.horas_semanales}h/sem
                            </span>
                            {c.docente_nombre && (
                              <span className="text-[11px] text-emerald-600 truncate max-w-[160px]">
                                → {c.docente_nombre}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 flex items-center gap-1.5">
                          {c.esta_asignado ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <AlertCircle className="h-4 w-4 text-amber-400" />
                          )}
                          <ChevronRight
                            className={[
                              "h-3.5 w-3.5 transition-transform",
                              isActive
                                ? "text-blue-500 translate-x-0.5"
                                : "text-gray-300 group-hover:text-gray-400",
                            ].join(" ")}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Counter */}
            <p className="text-[11px] text-gray-400 text-right font-medium">
              {compFiltrados.length} componentes ·{" "}
              <span className="text-emerald-600">
                {compFiltrados.filter((c) => c.esta_asignado).length} asignados
              </span>{" "}
              ·{" "}
              <span className="text-amber-600">
                {compFiltrados.filter((c) => !c.esta_asignado).length} pendientes
              </span>
            </p>
          </div>

          {/* ── RIGHT COLUMN: Candidate Detail ──────────────────────── */}
          <div className="lg:col-span-3">
            {!seleccionado ? (
              /* ── Empty state ────────────────────────────────────────── */
              <Card className="h-full flex items-center justify-center border-gray-200 shadow-sm">
                <CardContent className="text-center py-20">
                  <div className="mx-auto w-16 h-16 rounded-2xl bg-gray-100 flex items-center justify-center mb-4">
                    <BookOpen className="h-7 w-7 text-gray-300" />
                  </div>
                  <p className="text-gray-500 font-medium">Selecciona un componente</p>
                  <p className="text-xs text-gray-400 mt-1 max-w-[220px] mx-auto">
                    Haz clic en un componente de la lista para ver los docentes candidatos y realizar
                    la asignación.
                  </p>
                </CardContent>
              </Card>
            ) : loadingDet ? (
              /* ── Loading state ──────────────────────────────────────── */
              <Card className="h-full border-gray-200 shadow-sm">
                <CardContent className="pt-6">
                  <div className="flex items-center justify-center gap-3 py-20 text-gray-400">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span className="text-sm font-medium">Cargando candidatos...</span>
                  </div>
                </CardContent>
              </Card>
            ) : detalle ? (
              /* ── Detail view ────────────────────────────────────────── */
              <div className="space-y-4">
                {/* Component info card */}
                <Card className="border-gray-200 shadow-sm overflow-hidden">
                  <div className="bg-gradient-to-r from-gray-50 to-slate-50 border-b border-gray-100">
                    <CardContent className="py-4">
                      <div className="flex items-start gap-4 flex-wrap">
                        <span
                          className={`text-sm px-2.5 py-1 rounded-lg font-semibold border ${TIPO_COLORS[detalle.componente.tipo]}`}
                        >
                          {TIPO_ICONS[detalle.componente.tipo]}{" "}
                          {TIPO_LABELS[detalle.componente.tipo]}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-gray-900">
                            {detalle.componente.curso_nombre}
                          </p>
                          <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-2 flex-wrap">
                            <span className="flex items-center gap-1">
                              <GraduationCap className="h-3 w-3" /> {detalle.componente.ciclo}° ciclo
                            </span>
                            <span>·</span>
                            <span>Sección {detalle.componente.seccion_letra}</span>
                            <span>·</span>
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3" /> {detalle.componente.horas_semanales}h/sem
                            </span>
                          </p>
                        </div>
                        {detalle.componente.docente_actual_nombre && (
                          <div className="text-right shrink-0">
                            <p className="text-[10px] font-medium text-gray-400 uppercase tracking-wider">
                              Docente actual
                            </p>
                            <p className="text-sm font-semibold text-emerald-700 flex items-center gap-1 justify-end">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {detalle.componente.docente_actual_nombre}
                            </p>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </div>
                </Card>

                {/* Candidates list */}
                <Card className="border-gray-200 shadow-sm">
                  <CardHeader className="pb-3 border-b border-gray-100">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <div className="p-1 rounded-md bg-blue-100">
                        <User className="h-3.5 w-3.5 text-blue-600" />
                      </div>
                      <span className="text-gray-700">
                        Candidatos por prelación
                      </span>
                      <Badge
                        variant="outline"
                        className="ml-auto text-[10px] font-mono border-gray-200 text-gray-500"
                      >
                        {detalle.candidatos.length}
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="divide-y divide-gray-100 max-h-[480px] overflow-y-auto">
                      {detalle.candidatos.map((cand, idx) => (
                        <div
                          key={cand.docente_id}
                          className={[
                            "px-5 py-3.5 flex items-center gap-4 transition-colors",
                            cand.es_actual
                              ? "bg-emerald-50/50"
                              : "hover:bg-gray-50/50",
                          ].join(" ")}
                        >
                          {/* Prelation rank */}
                          <div
                            className={[
                              "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 border",
                              idx === 0
                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                : idx === 1
                                ? "bg-gray-100 text-gray-600 border-gray-200"
                                : idx === 2
                                ? "bg-orange-50 text-orange-600 border-orange-200"
                                : "bg-gray-50 text-gray-400 border-gray-100",
                            ].join(" ")}
                          >
                            {idx + 1}
                          </div>

                          {/* Docente info */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-semibold text-gray-800 truncate">
                                {cand.nombre}
                              </p>
                              {cand.es_actual && (
                                <Badge className="text-[10px] bg-emerald-600 hover:bg-emerald-700 px-1.5 py-0">
                                  Actual
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                              <Badge
                                variant="outline"
                                className="text-[10px] capitalize border-gray-200 text-gray-500 px-1.5 py-0"
                              >
                                <Shield className="h-2.5 w-2.5 mr-0.5" />
                                {cand.tipo}
                              </Badge>
                              <span className="text-[11px] text-gray-400">{cand.regimen}</span>
                              {cand.categoria && (
                                <>
                                  <span className="text-gray-300">·</span>
                                  <span className="text-[11px] text-gray-400 flex items-center gap-0.5">
                                    <Award className="h-3 w-3" /> {cand.categoria}
                                  </span>
                                </>
                              )}
                              <span className="text-gray-300">·</span>
                              <span className="text-[11px] text-gray-400">
                                {cand.antiguedad_anos} años
                              </span>
                            </div>

                            {/* Hour capacity bar */}
                            <div className="flex items-center gap-3 mt-1.5">
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span
                                  className={
                                    cand.horas_libres >= detalle.componente.horas_semanales
                                      ? "text-emerald-600 font-medium"
                                      : "text-red-500 font-medium"
                                  }
                                >
                                  {cand.horas_asignadas}/{cand.tope_horas}h
                                </span>
                                <div className="w-16 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                                  <div
                                    className={[
                                      "h-full rounded-full transition-all",
                                      cand.horas_asignadas / cand.tope_horas > 0.9
                                        ? "bg-red-400"
                                        : cand.horas_asignadas / cand.tope_horas > 0.7
                                        ? "bg-amber-400"
                                        : "bg-emerald-400",
                                    ].join(" ")}
                                    style={{
                                      width: `${Math.min(100, (cand.horas_asignadas / cand.tope_horas) * 100)}%`,
                                    }}
                                  />
                                </div>
                                <span className="text-gray-400">
                                  ({cand.horas_libres >= 0 ? `${cand.horas_libres}h libre` : "excedido"})
                                </span>
                              </div>
                              <span className="text-gray-200">|</span>
                              {cand.disponibilidad_suficiente ? (
                                <span className="text-[11px] text-emerald-600 flex items-center gap-0.5">
                                  <CheckCircle2 className="h-3 w-3" /> Disponible
                                </span>
                              ) : (
                                <span className="text-[11px] text-amber-600 flex items-center gap-0.5">
                                  <AlertCircle className="h-3 w-3" /> Insuficiente
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Action button */}
                          <Button
                            size="sm"
                            variant={cand.es_actual ? "outline" : "default"}
                            disabled={
                              !cand.disponibilidad_suficiente ||
                              asignando === cand.docente_id ||
                              cand.es_actual
                            }
                            onClick={() => asignar(cand.docente_id)}
                            className={[
                              "shrink-0 text-xs h-8 px-3 rounded-lg font-medium transition-all",
                              cand.es_actual
                                ? "border-emerald-200 text-emerald-700"
                                : !cand.disponibilidad_suficiente
                                ? ""
                                : "bg-blue-600 hover:bg-blue-700 shadow-sm shadow-blue-600/15",
                            ].join(" ")}
                          >
                            {asignando === cand.docente_id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : cand.es_actual ? (
                              "Asignado ✓"
                            ) : (
                              "Asignar"
                            )}
                          </Button>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
