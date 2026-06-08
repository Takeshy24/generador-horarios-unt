"use client";

import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { Calendar, Users, Settings, AlertTriangle, RefreshCcw, SkipForward, Play, Wand2, CheckCircle2, Eye } from "lucide-react";
import Link from "next/link";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

type SemestreInfo = { id: number; codigo: string; estado: string };

type Asignacion = {
  docente_id: number;
  nombre_completo: string;
  componentes: Array<{
    componente_id: number;
    curso_nombre: string;
    seccion: string;
    tipo_componente: string;
    horas_semanales: number;
  }>;
};

type Turno = {
  id: number;
  docente_id: number;
  docente_nombre: string;
  condicion: string;
  categoria: string | null;
  orden: number;
  hora_inicio: string;
  hora_fin: string;
  estado: string; // PENDIENTE, EN_CURSO, EXPIRADO, FINALIZADO
};

export default function SecretariaDashboard() {
  const { data: session } = useSession();
  const token = session?.user?.access_token;

  const [semestre, setSemestre] = useState<SemestreInfo | null>(null);
  const [asignaciones, setAsignaciones] = useState<Asignacion[]>([]);
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [showAutoCompletarDialog, setShowAutoCompletarDialog] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isForcing, setIsForcing] = useState(false);
  const [isAutoCompleting, setIsAutoCompleting] = useState(false);
  const [autoCompletarResult, setAutoCompletarResult] = useState<{bloques_nuevos: number; porcentaje: number; infactibles: number} | null>(null);
  
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timerId = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timerId);
  }, []);

  // 1. Obtener Semestre Activo
  useEffect(() => {
    async function fetchSemestre() {
      if (!token) return;
      try {
        const res = await fetch(`${API}/api/semestres/activo`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const data = await res.json();
          setSemestre(data);
        }
      } catch (err) {
        console.error("Error fetching semestre:", err);
      }
    }
    fetchSemestre();
  }, [token]);

  // 2. Obtener Datos
  const fetchData = async (isPolling = false) => {
    if (!token || !semestre) return;
    if (!isPolling) setIsLoading(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      
      // Fetch Asignaciones
      const resAsig = await fetch(`${API}/api/turnos/asignaciones?semestre_id=${semestre.id}`, { headers });
      if (resAsig.ok) {
        const data = await resAsig.json();
        setAsignaciones(data.asignaciones || []);
      }

      // Fetch Turnos
      const resTurnos = await fetch(`${API}/api/turnos/todos?semestre_id=${semestre.id}`, { headers });
      if (resTurnos.ok) {
        const data = await resTurnos.json();
        setTurnos(data.turnos || []);
      }
    } catch (err) {
      console.error("Error fetching data:", err);
    } finally {
      if (!isPolling) setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData(); // carga inicial
    const intervalId = setInterval(() => {
      fetchData(true);
    }, 10000); // polling cada 10s
    return () => clearInterval(intervalId);
  }, [semestre, token]);

  // Handlers
  const handleGenerarTurnos = async () => {
    if (!semestre || !token) return;
    setIsGenerating(true);
    try {
      const res = await fetch(`${API}/api/turnos/generar`, {
        method: "POST",
        headers: { 
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}` 
        },
        body: JSON.stringify({ semestre_id: semestre.id })
      });
      if (res.ok) {
        setShowConfirmDialog(false);
        fetchData();
      } else {
        alert("Ocurrió un error al generar los turnos.");
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAutoCompletar = async () => {
    if (!semestre || !token) return;
    setIsAutoCompleting(true);
    setAutoCompletarResult(null);
    try {
      const res = await fetch(`${API}/api/horario/auto-completar?semestre_id=${semestre.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setAutoCompletarResult({ bloques_nuevos: data.bloques_nuevos, porcentaje: data.porcentaje, infactibles: data.infactibles });
        fetchData();
      } else {
        alert("Error al auto-completar: " + (data.detail || "Error desconocido"));
        setShowAutoCompletarDialog(false);
      }
    } catch (err) {
      console.error(err);
      alert("Error de red al auto-completar.");
      setShowAutoCompletarDialog(false);
    } finally {
      setIsAutoCompleting(false);
    }
  };

  const handleForzarSiguiente = async () => {
    if (!semestre || !token) return;
    if (!confirm("¿Seguro que deseas saltar el turno actual?")) return;
    
    setIsForcing(true);
    try {
      const res = await fetch(`${API}/api/turnos/forzar-siguiente?semestre_id=${semestre.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        fetchData();
      } else {
        const d = await res.json();
        alert(d.mensaje || "Error al forzar el siguiente turno.");
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsForcing(false);
    }
  };

  const formatTime = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleTimeString("es-PE", { hour: '2-digit', minute:'2-digit' });
  };

  const renderLiveTimer = (horaFin: string) => {
    const end = new Date(horaFin);
    const diff = Math.max(0, end.getTime() - now.getTime());
    if (diff === 0) return <span className="text-red-500 font-bold ml-2">00:00</span>;
    const m = Math.floor(diff / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    return <span className="text-blue-600 font-bold ml-2 animate-pulse">({m.toString().padStart(2, '0')}:{s.toString().padStart(2, '0')} min)</span>;
  };

  const getStatusBadge = (status: string) => {
    switch(status) {
      case "EN_CURSO": return <Badge className="bg-green-500 hover:bg-green-600">EN CURSO</Badge>;
      case "PENDIENTE": return <Badge variant="outline" className="text-slate-400 border-slate-200">PENDIENTE</Badge>;
      case "FINALIZADO": return <Badge className="bg-emerald-600 hover:bg-emerald-700">FINALIZADO</Badge>;
      case "EXPIRADO": return <Badge variant="destructive">EXPIRADO</Badge>;
      default: return <Badge>{status}</Badge>;
    }
  };

  const getRowClass = (estado: string) => {
    switch(estado) {
      case "EN_CURSO": return "bg-yellow-50/70 border-l-4 border-blue-500 shadow-sm";
      case "PENDIENTE": return "bg-slate-50/40 text-slate-500 opacity-90";
      case "FINALIZADO": return "bg-emerald-50/50";
      case "EXPIRADO": return "bg-red-50/50";
      default: return "";
    }
  };

  return (
    <div className="p-8 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-gray-900 flex items-center gap-2">
            <Settings className="h-8 w-8 text-blue-600" /> Centro de Comando
          </h1>
          <p className="text-gray-500 mt-1">
            Administración del Bidding System para el semestre {semestre?.codigo || "..."}
          </p>
        </div>
        <Button onClick={() => fetchData()} variant="outline" size="sm" className="gap-2">
          <RefreshCcw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} /> Refrescar Datos
        </Button>
      </div>

      <Tabs defaultValue="control" className="w-full">
        <TabsList className="grid w-full grid-cols-2 max-w-md mb-8">
          <TabsTrigger value="control">Control de Turnos</TabsTrigger>
          <TabsTrigger value="carga">Carga Pre-Asignada</TabsTrigger>
        </TabsList>

        <TabsContent value="carga" className="animate-fade-in space-y-4">
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="p-6 border-b border-gray-200 bg-gray-50/50">
              <h2 className="text-lg font-semibold flex items-center gap-2 text-gray-800">
                <Users className="h-5 w-5 text-indigo-500" /> Resumen de Carga Lectiva
              </h2>
              <p className="text-sm text-gray-500">Verifique que todos los docentes tengan sus cursos antes de iniciar.</p>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Docente</TableHead>
                  <TableHead>Cursos Asignados (T/P/L)</TableHead>
                  <TableHead className="text-right">Total Horas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {asignaciones.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center py-8 text-gray-500">No hay asignaciones para este semestre.</TableCell>
                  </TableRow>
                ) : (
                  asignaciones.map((asig) => {
                    const total = asig.componentes.reduce((acc, c) => acc + c.horas_semanales, 0);
                    return (
                      <TableRow key={asig.docente_id}>
                        <TableCell className="font-medium">{asig.nombre_completo}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-2">
                            {asig.componentes.map((c) => (
                              <Badge key={c.componente_id} variant="secondary" className="font-normal bg-blue-50 text-blue-700 border-blue-100">
                                {c.curso_nombre} ({c.tipo_componente}) - Secc {c.seccion}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-semibold">{total}h</TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="control" className="animate-fade-in space-y-6">
          <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-100 p-6 flex flex-col md:flex-row items-center justify-between gap-6 shadow-sm">
            <div>
              <h2 className="text-xl font-bold text-blue-900">Iniciar Bidding System</h2>
              <p className="text-sm text-blue-700 mt-1">
                Esto generará la cola de espera de 15 minutos por docente basada en la jerarquía (Nombrados &gt; Contratados, Categoría). Todos los turnos anteriores serán eliminados.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 flex-shrink-0">
              <Button size="lg" onClick={() => setShowConfirmDialog(true)} className="bg-blue-600 hover:bg-blue-700 text-white shadow-md gap-2">
                <Play className="h-4 w-4" /> Iniciar Proceso
              </Button>
              <Button size="lg" onClick={() => { setAutoCompletarResult(null); setShowAutoCompletarDialog(true); }} className="bg-orange-500 hover:bg-orange-600 text-white shadow-md gap-2">
                <Wand2 className="h-4 w-4" /> Auto-Completar (Rescate)
              </Button>
              <Link href="/secretaria/vista-global">
                <Button size="lg" variant="outline" className="gap-2 border-slate-300">
                  <Eye className="h-4 w-4" /> Vista Global
                </Button>
              </Link>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
             <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold flex items-center gap-2 text-gray-800">
                  <Calendar className="h-5 w-5 text-gray-500" /> Cola de Espera (En Vivo)
                </h2>
              </div>
            </div>
            
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16 text-center">N°</TableHead>
                  <TableHead>Docente</TableHead>
                  <TableHead>Condición</TableHead>
                  <TableHead>Horario (15m)</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Acciones</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {turnos.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-12 text-gray-500">
                      Aún no se han generado los turnos. Haga clic en "Iniciar Proceso".
                    </TableCell>
                  </TableRow>
                ) : (
                  turnos.map((turno) => (
                    <TableRow key={turno.id} className={getRowClass(turno.estado)}>
                      <TableCell className="text-center font-bold text-gray-400">{turno.orden}</TableCell>
                      <TableCell className="font-medium text-gray-900">{turno.docente_nombre}</TableCell>
                      <TableCell>
                        <div className="text-xs text-gray-500 uppercase">
                          {turno.condicion} {turno.categoria ? `- ${turno.categoria}` : ''}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-sm">
                        {formatTime(turno.hora_inicio)} - {formatTime(turno.hora_fin)}
                        {turno.estado === "EN_CURSO" && renderLiveTimer(turno.hora_fin)}
                      </TableCell>
                      <TableCell>
                        {getStatusBadge(turno.estado)}
                      </TableCell>
                      <TableCell className="text-right">
                        {turno.estado === "EN_CURSO" && (
                          <Button 
                            variant="destructive" 
                            size="sm" 
                            onClick={handleForzarSiguiente}
                            disabled={isForcing}
                            className="gap-1 h-8 text-xs shadow-sm"
                          >
                            <SkipForward className="h-3 w-3" /> Saltar Turno
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      {/* Modal Auto-Completar */}
      <Dialog open={showAutoCompletarDialog} onOpenChange={(o) => { if (!isAutoCompleting) setShowAutoCompletarDialog(o); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wand2 className="h-5 w-5 text-orange-500" />
              Auto-Completar Horarios (Rescate)
            </DialogTitle>
            <DialogDescription className="pt-3">
              {!autoCompletarResult ? (
                <>
                  Esto llenará automáticamente <strong>todos los horarios faltantes</strong> usando el algoritmo del motor.
                  <br /><br />
                  Los bloques ya asignados por los docentes <strong>se conservarán</strong>. Solo se completarán las horas pendientes. Al finalizar, todos los turnos quedarán marcados como <strong>FINALIZADO</strong>.
                  <br /><br />
                  <span className="text-orange-700 font-medium">¿Deseas continuar?</span>
                </>
              ) : (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center gap-2 text-green-700">
                    <CheckCircle2 className="h-5 w-5" />
                    <span className="font-semibold">Auto-completado finalizado</span>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-4 space-y-2 text-sm text-slate-700">
                    <div className="flex justify-between"><span>Bloques nuevos generados:</span><strong>{autoCompletarResult.bloques_nuevos}</strong></div>
                    <div className="flex justify-between"><span>Cobertura total:</span><strong>{autoCompletarResult.porcentaje}%</strong></div>
                    <div className="flex justify-between"><span>Componentes sin colocar:</span><strong className={autoCompletarResult.infactibles > 0 ? "text-red-600" : "text-green-600"}>{autoCompletarResult.infactibles}</strong></div>
                  </div>
                </div>
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            {!autoCompletarResult ? (
              <>
                <Button variant="outline" onClick={() => setShowAutoCompletarDialog(false)} disabled={isAutoCompleting}>Cancelar</Button>
                <Button onClick={handleAutoCompletar} disabled={isAutoCompleting} className="bg-orange-500 hover:bg-orange-600 text-white">
                  {isAutoCompleting ? <><RefreshCcw className="h-4 w-4 animate-spin mr-2" />Generando...</> : <><Wand2 className="h-4 w-4 mr-2" />Sí, auto-completar</>}
                </Button>
              </>
            ) : (
              <Button onClick={() => setShowAutoCompletarDialog(false)} className="bg-slate-700 hover:bg-slate-800 text-white">Cerrar</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Confirmación */}
      <Dialog open={showConfirmDialog} onOpenChange={setShowConfirmDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Confirmar Generación
            </DialogTitle>
            <DialogDescription className="pt-3">
              ¿Está seguro que desea iniciar el proceso de selección de horarios?
              <br/><br/>
              Esta acción <strong>eliminará</strong> cualquier turno existente para este semestre y recalculará toda la cola de espera desde cero. Notifique a los docentes antes de proceder.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-6">
            <Button variant="outline" onClick={() => setShowConfirmDialog(false)}>Cancelar</Button>
            <Button onClick={handleGenerarTurnos} disabled={isGenerating} className="bg-blue-600 hover:bg-blue-700">
              {isGenerating ? "Generando..." : "Sí, generar turnos"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
