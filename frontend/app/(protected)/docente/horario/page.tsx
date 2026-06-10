"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import {
  Calendar, Loader2, Lock, Clock, CheckCircle2,
  AlertTriangle, XCircle, ChevronRight, X
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const DIAS = ["LUN", "MAR", "MIE", "JUE", "VIE", "SAB"];
const DIAS_LABELS: Record<string, string> = { LUN: "LUNES", MAR: "MARTES", MIE: "MIERCOLES", JUE: "JUEVES", VIE: "VIERNES", SAB: "SABADO" };
const TODAS_HORAS = Array.from({ length: 15 }, (_, i) => i + 7); // 7 a 21
const TIPO_BADGES: Record<string, string> = { T: "bg-blue-100 text-blue-800", P: "bg-green-100 text-green-800", L: "bg-purple-100 text-purple-800" };


type SemestreInfo = { id: number; codigo: string; estado: string };
type TurnoInfo = { id: number; hora_inicio: string; hora_fin: string; estado: string };
type ComponenteCarga = { componente_id: number; curso_nombre: string; seccion: string; tipo_componente: string; horas_totales: number; horas_ubicadas: number; horas_pendientes: number; duracion_bloque: number; ciclo: number; tipo_aula_requerida: string; };
type Ocupacion = { id: number; dia: string; hora_inicio: string; hora_fin: string; aula_id: number; tipo_componente: string; ciclo: number; docente_id: number; curso_nombre: string; };
type Aula = { id: number; codigo: string; tipo: string; capacidad: number; };

export default function MiHorarioBiddingPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const token = session?.user?.access_token;
  const docenteId = session?.user?.docente_id;

  const [semestre, setSemestre] = useState<SemestreInfo | null>(null);
  const [turno, setTurno] = useState<TurnoInfo | null>(null);
  const [carga, setCarga] = useState<ComponenteCarga[]>([]);
  const [ocupacion, setOcupacion] = useState<Ocupacion[]>([]);
  const [aulas, setAulas] = useState<Aula[]>([]);
  
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(new Date());

  const [selectedComponent, setSelectedComponent] = useState<ComponenteCarga | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [cellClicked, setCellClicked] = useState<{ dia: string; hora: number } | null>(null);
  const [selectedAula, setSelectedAula] = useState<string>("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // 1. Reloj en vivo
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // 2. Carga inicial
  const fetchData = useCallback(async (isPolling = false) => {
    if (!token) return;
    if (!isPolling) setLoading(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const semRes = await fetch(`${API}/api/semestres/activo`, { headers });
      const semData = await semRes.json();
      setSemestre(semData);

      if (semData && semData.id) {
        const [turnoRes, cargaRes, ocupRes, aulasRes] = await Promise.all([
          fetch(`${API}/api/turnos/mi-turno`, { headers }),
          fetch(`${API}/api/horario/mi-carga?semestre_id=${semData.id}`, { headers }),
          fetch(`${API}/api/horario/ocupacion-general?semestre_id=${semData.id}`, { headers }),
          fetch(`${API}/api/horario/aulas-all`, { headers })
        ]);
        
        const turnoData = await turnoRes.json();
        setTurno(turnoData.turno || null);
        
        if (cargaRes.ok) setCarga(await cargaRes.json());
        if (ocupRes.ok) setOcupacion(await ocupRes.json());
        if (aulasRes.ok) setAulas(await aulasRes.json());
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (!isPolling) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (status === "loading") return;
    if (!session) { router.replace("/login"); return; }
    if (session.user.role !== "docente") { router.replace("/"); return; }
    fetchData();
  }, [status, session, router, fetchData]);

  // Polling cada 5 segundos si el semestre está generando (Bidding mode)
  useEffect(() => {
    if (!semestre || semestre.estado !== "generando") return;
    const t = setInterval(() => fetchData(true), 5000);
    return () => clearInterval(t);
  }, [semestre, fetchData]);

  // Modals & Actions
  const handleCellClick = (dia: string, hora: number) => {
    if (turno?.estado !== "en_curso") return;
    if (!selectedComponent) return alert("Primero selecciona un curso de tu carga pendiente (Barra Lateral).");
    if (selectedComponent.horas_pendientes <= 0) return alert("Este curso ya tiene todas sus horas asignadas.");
    setCellClicked({ dia, hora });
    setSaveError(null);
    setSelectedAula("");
    setModalOpen(true);
  };

  const handleSaveBloque = async () => {
    if (!selectedAula || !cellClicked || !selectedComponent || !semestre || !token) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const startH = String(cellClicked.hora).padStart(2, '0') + ":00";
      const endH = String(cellClicked.hora + selectedComponent.duracion_bloque - 1).padStart(2, '0') + ":50";
      
      const payload = {
        semestre_id: semestre.id,
        componente_id: selectedComponent.componente_id,
        dia: cellClicked.dia,
        hora_inicio: startH,
        hora_fin: endH,
        aula_id: parseInt(selectedAula)
      };

      const res = await fetch(`${API}/api/horario/guardar-bloque`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      
      if (data.valido) {
        setModalOpen(false);
        setSelectedAula("");
        fetchData(true);
      } else {
        setSaveError(data.mensaje);
      }
    } catch (e) {
      console.error(e);
      setSaveError("Error de red al comunicarse con el servidor.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteBloque = async (bloqueId: number) => {
    if (!semestre || !token) return;
    if (!confirm("¿Eliminar este bloque?")) return;
    try {
      const res = await fetch(`${API}/api/horario/eliminar-bloque/${bloqueId}?semestre_id=${semestre.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) fetchData(true);
      else alert("Error al eliminar.");
    } catch (e) {
      console.error(e);
    }
  };

  // Render Helpers
  const renderBanner = () => {
    if (!turno) return (
      <div className="bg-slate-100 text-slate-600 p-4 rounded-xl border border-slate-200 flex items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin" />
        <p className="font-medium">La selección de horarios aún no ha iniciado. Espera a que Secretaría comience el proceso.</p>
      </div>
    );
    
    if (turno.estado === "pendiente") {
      const inicio = new Date(turno.hora_inicio);
      const diffStr = inicio > now ? `${Math.ceil((inicio.getTime() - now.getTime()) / 60000)} min` : "Pronto";
      return (
        <div className="bg-blue-50 text-blue-800 p-4 rounded-xl border border-blue-200 flex items-center gap-3 shadow-sm">
          <Clock className="h-5 w-5" />
          <p className="font-medium">Tu turno está PENDIENTE. Iniciará en aproximadamente <strong>{diffStr}</strong> ({inicio.toLocaleTimeString()}).</p>
        </div>
      );
    }
    
    if (turno.estado === "en_curso") {
      const fin = new Date(turno.hora_fin);
      const diff = Math.max(0, fin.getTime() - now.getTime());
      const m = Math.floor(diff / 60000).toString().padStart(2, '0');
      const s = Math.floor((diff % 60000) / 1000).toString().padStart(2, '0');
      return (
        <div className="bg-green-500 text-white p-4 rounded-xl border border-green-600 flex items-center justify-between shadow-md">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-6 w-6 animate-pulse" />
            <div>
              <p className="font-bold text-lg">¡ES TU TURNO!</p>
              <p className="text-sm opacity-90">Selecciona un curso de la izquierda y haz clic en la grilla para agendarlo.</p>
            </div>
          </div>
          <div className="text-3xl font-mono font-bold tracking-wider">{m}:{s}</div>
        </div>
      );
    }

    return (
      <div className="bg-slate-50 text-slate-600 p-4 rounded-xl border border-slate-200 flex items-center gap-3">
        <Lock className="h-5 w-5" />
        <p className="font-medium">Tu turno ha concluido ({turno.estado}). Ya no puedes modificar la grilla.</p>
      </div>
    );
  };

  const getBloquesEnCelda = (dia: string, hora: number) => {
    return ocupacion.filter(o => {
      const hIni = parseInt(o.hora_inicio.split(":")[0]);
      const hFin = parseInt(o.hora_fin.split(":")[0]);
      // hFin es la ÚLTIMA hora ocupada ("09:50" → 9), inclusive
      return o.dia === dia && hora >= hIni && hora <= hFin;
    });
  };

  const checkConflict = (dia: string, hora: number, sc: ComponenteCarga): { hasConflict: boolean, reason: string } => {
    const startH = hora;
    // endH exclusivo: primer hora libre tras el bloque
    const endH = hora + sc.duracion_bloque;
    
    if (endH > 22) return { hasConflict: true, reason: "Fuera de horario" };

    const overlapping = ocupacion.filter(o => {
      const oIni = parseInt(o.hora_inicio.split(":")[0]);
      // oFin es INCLUSIVO ("09:50" → 9), por eso comparamos startH > oFin (no >=)
      const oFin = parseInt(o.hora_fin.split(":")[0]);
      return o.dia === dia && !(endH <= oIni || startH > oFin);
    });

    for (const b of overlapping) {
      if (b.docente_id === docenteId) return { hasConflict: true, reason: `❌ Tu mismo: ${b.curso_nombre}` };
      
      if (b.ciclo === sc.ciclo) {
        if (!(b.tipo_componente === "L" && sc.tipo_componente === "L")) {
          const nombre = b.curso_nombre.length > 28 ? b.curso_nombre.substring(0, 26) + "…" : b.curso_nombre;
          return { hasConflict: true, reason: `⚠ ${nombre} (C${b.ciclo}-${b.tipo_componente})` };
        }
      }
    }
    return { hasConflict: false, reason: "" };
  };

  if (loading) return <div className="p-8 text-center"><Loader2 className="h-8 w-8 animate-spin mx-auto text-blue-500" /></div>;
  if (semestre?.estado === "publicado") return <div className="p-8"><AlertTriangle className="mr-2 inline"/>El horario ya fue publicado. Esta vista interactiva es solo durante la generación.</div>;

  return (
    <div className="p-6 max-w-[1600px] mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Selección de Horarios</h1>
        <p className="text-slate-500 text-sm">Semestre {semestre?.codigo}</p>
      </div>

      {renderBanner()}

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        
        {/* SIDEBAR: Carga Asignada (25%) */}
        <div className="w-full lg:w-1/4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4">
            <h2 className="font-semibold text-slate-800 border-b pb-2 mb-4 flex items-center gap-2">
              Mi Carga Pendiente
            </h2>
            
            <div className="space-y-3">
              {carga.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-4">No tienes carga asignada.</p>
              ) : carga.map(c => {
                const isSelected = selectedComponent?.componente_id === c.componente_id;
                const isComplete = c.horas_pendientes === 0;
                
                return (
                  <div 
                    key={c.componente_id}
                    onClick={() => !isComplete && turno?.estado === "en_curso" && setSelectedComponent(c)}
                    className={`
                      p-3 rounded-lg border transition-all relative overflow-hidden
                      ${isComplete ? 'bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed' : 'cursor-pointer'}
                      ${isSelected && !isComplete ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-200 shadow-sm' : ''}
                      ${!isSelected && !isComplete && turno?.estado === "en_curso" ? 'hover:border-blue-300 hover:bg-slate-50 bg-white border-slate-200 shadow-sm' : ''}
                      ${!isSelected && !isComplete && turno?.estado !== "en_curso" ? 'bg-white border-slate-200 opacity-70' : ''}
                    `}
                  >
                    <div className="flex justify-between items-start mb-1">
                      <span className="font-medium text-sm leading-tight pr-2">{c.curso_nombre} ({c.seccion})</span>
                      <Badge className={`text-[10px] px-1 ${TIPO_BADGES[c.tipo_componente] || 'bg-gray-100 text-gray-800'}`}>
                        {c.tipo_componente}
                      </Badge>
                    </div>
                    
                    <div className="flex items-center justify-between mt-3 text-xs">
                      <span className="text-slate-500">
                        {c.horas_ubicadas} / {c.horas_totales} hrs
                      </span>
                      {isComplete ? (
                        <span className="text-green-600 font-semibold flex items-center gap-1"><CheckCircle2 className="h-3 w-3"/> Listo</span>
                      ) : (
                        <span className="text-blue-600 font-semibold">Faltan {c.horas_pendientes} hrs</span>
                      )}
                    </div>
                    
                    {/* Barra de progreso visual */}
                    <div className="w-full bg-slate-200 h-1.5 mt-2 rounded-full overflow-hidden">
                      <div 
                        className="bg-blue-500 h-full transition-all" 
                        style={{ width: `${(c.horas_ubicadas / c.horas_totales) * 100}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* GRILLA (75%) */}
        <div className="w-full lg:w-3/4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50">
                    <th className="border border-slate-200 px-2 py-3 text-xs font-semibold text-slate-500 w-16 text-center">Hora</th>
                    {DIAS.map(d => (
                      <th key={d} className="border border-slate-200 px-2 py-3 text-xs font-semibold text-slate-700 min-w-[120px] text-center">{DIAS_LABELS[d]}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {TODAS_HORAS.map(hora => (
                    <tr key={hora}>
                      <td className="border border-slate-200 px-1 py-2 text-[11px] text-slate-400 text-center bg-slate-50 font-mono">
                        {hora}:00
                      </td>
                      {DIAS.map(dia => {
                        const cellBloques = getBloquesEnCelda(dia, hora);
                        
                        // Si hay un bloque que empieza justo en esta hora
                        const mainBlock = cellBloques.find(b => parseInt(b.hora_inicio.split(":")[0]) === hora);
                        
                        // Si la celda está en medio de un bloque largo (span)
                        const isSpanned = cellBloques.some(b => parseInt(b.hora_inicio.split(":")[0]) < hora);
                        
                        if (isSpanned && !mainBlock) return null; // Será absorbido por el rowSpan del bloque de arriba

                        if (mainBlock) {
                          const duration = parseInt(mainBlock.hora_fin.split(":")[0]) - parseInt(mainBlock.hora_inicio.split(":")[0]) + 1;
                          const isMine = mainBlock.docente_id === docenteId;
                          
                          if (isMine) {
                            return (
                              <td key={dia} rowSpan={duration} className="border border-slate-200 p-1 align-top bg-blue-50">
                                <div className="h-full border border-blue-200 bg-white rounded flex flex-col p-2 relative shadow-sm group">
                                  <div className="flex justify-between items-start">
                                    <Badge className={`text-[10px] px-1 ${TIPO_BADGES[mainBlock.tipo_componente] || 'bg-gray-100 text-gray-800'}`}>
                                      {mainBlock.tipo_componente}
                                    </Badge>
                                    {turno?.estado === "en_curso" && (
                                      <button 
                                        onClick={() => handleDeleteBloque(mainBlock.id)}
                                        className="text-red-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity"
                                      >
                                        <XCircle className="h-4 w-4" />
                                      </button>
                                    )}
                                  </div>
                                  <span className="text-xs font-semibold mt-1">C-{mainBlock.ciclo}</span>
                                  <span className="text-[10px] text-slate-500 mt-auto">Aula ID: {mainBlock.aula_id}</span>
                                </div>
                              </td>
                            );
                          } else {
                            const nombreCorto = mainBlock.curso_nombre.length > 22
                              ? mainBlock.curso_nombre.substring(0, 20) + "…"
                              : mainBlock.curso_nombre;
                            return (
                              <td key={dia} rowSpan={duration} className="border border-slate-200 p-1 align-top bg-slate-100/50">
                                <div className="h-full border border-slate-200 bg-slate-100 rounded flex flex-col p-2 opacity-75">
                                  <Lock className="h-3 w-3 text-slate-400 mb-1" />
                                  <span className="text-[10px] font-semibold text-slate-600 leading-tight">{nombreCorto}</span>
                                  <span className="text-[9px] text-slate-400 mt-auto">{mainBlock.tipo_componente} · C{mainBlock.ciclo}</span>
                                </div>
                              </td>
                            );
                          }
                        }

                        // Empty cell
                        let conflictMsg = "";
                        let isSelectable = turno?.estado === "en_curso" && !!selectedComponent;
                        
                        if (isSelectable && selectedComponent) {
                           const conflict = checkConflict(dia, hora, selectedComponent);
                           if (conflict.hasConflict) {
                               isSelectable = false;
                               conflictMsg = conflict.reason;
                           }
                        }
                        
                        return (
                          <td 
                            key={dia} 
                            onClick={() => isSelectable ? handleCellClick(dia, hora) : undefined}
                            className={`
                              border border-slate-200 h-14 p-1 transition-colors relative
                              ${isSelectable ? 'hover:bg-blue-50 cursor-pointer group' : ''}
                              ${conflictMsg ? 'bg-red-50/40 cursor-not-allowed group/error' : ''}
                            `}
                          >
                            {isSelectable && (
                              <div className="w-full h-full flex items-center justify-center opacity-0 group-hover:opacity-100">
                                <span className="text-[10px] text-blue-500 font-medium">+ Asignar</span>
                              </div>
                            )}
                            {conflictMsg && (
                              <div className="w-full h-full flex items-center justify-center opacity-0 group-hover/error:opacity-100">
                                <span className="text-[9px] text-red-500 font-semibold text-center leading-tight px-1">{conflictMsg}</span>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

      </div>

      {/* MODAL DE AULA */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Asignar Aula</DialogTitle>
            <DialogDescription>
              Selecciona el aula para <strong>{selectedComponent?.curso_nombre}</strong> el <strong>{cellClicked?.dia}</strong> a las <strong>{cellClicked?.hora}:00</strong>.
            </DialogDescription>
          </DialogHeader>
          
          <div className="py-4">
            <label className="text-sm font-medium mb-2 block">Aula Disponible:</label>
            <select
              className="w-full border border-slate-300 rounded-md p-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={selectedAula}
              onChange={(e) => setSelectedAula(e.target.value)}
            >
              <option value="">-- Seleccionar --</option>
              {aulas
                .filter(a => a.tipo === selectedComponent?.tipo_aula_requerida)
                .map(a => (
                  <option key={a.id} value={a.id}>{a.codigo} (Cap: {a.capacidad})</option>
                ))}
            </select>
            <p className="text-xs text-slate-500 mt-2">
              Solo se muestran aulas compatibles con este componente ({selectedComponent?.tipo_aula_requerida}).
              El Juez de Horarios verificará además que no haya cruces físicos.
            </p>
            {saveError && (
              <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-red-500 shrink-0 mt-0.5" />
                <p className="text-sm text-red-700 font-medium">{saveError}</p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancelar</Button>
            <Button disabled={!selectedAula || isSaving} onClick={handleSaveBloque} className="bg-blue-600 hover:bg-blue-700">
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Guardar Bloque"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
