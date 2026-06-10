"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, Save, FileText, CheckCircle2, AlertTriangle, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { DeclaracionCargaPanel } from "@/components/declaracion-carga/DeclaracionCargaPanel";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const categorySchema = z.object({
  tipo: z.string(),
  descripcion: z.string(),
  horas_semanales: z.coerce.number().min(0, "No negativo"),
}).refine(data => data.horas_semanales === 0 || data.descripcion.trim().length > 0, {
  message: "Descripción requerida si horas > 0",
  path: ["descripcion"],
});

const formSchema = z.object({
  preparacion: categorySchema,
  investigacion: categorySchema,
  capacitacion: categorySchema,
  gobierno: categorySchema,
  asesoria: categorySchema,
  social: categorySchema,
});

type FormValues = z.infer<typeof formSchema>;

export default function DeclaracionCargaPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const token = session?.user?.access_token;

  const [semestre, setSemestre] = useState<{ id: number; estado: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [turnoEstado, setTurnoEstado] = useState<string>("PENDIENTE");
  const [horasLectivas, setHorasLectivas] = useState<number>(0);
  const [topeRegimen, setTopeRegimen] = useState<number>(40);
  const [isDownloading, setIsDownloading] = useState(false);

  // Descarga PDF con Authorization header (window.open no lo envía)
  const downloadPdf = async (url: string, filename: string) => {
    if (!token) return;
    setIsDownloading(true);
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setErrorMsg(err.detail || "Error al generar el PDF");
        return;
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      setErrorMsg("Error de red al descargar el PDF");
    } finally {
      setIsDownloading(false);
    }
  };

  const form = useForm<FormValues>({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resolver: zodResolver(formSchema) as any,
    defaultValues: {
      preparacion: { tipo: "otras", descripcion: "Preparación de Clases y Evaluación", horas_semanales: 0 },
      investigacion: { tipo: "investigacion", descripcion: "", horas_semanales: 0 },
      capacitacion: { tipo: "capacitacion", descripcion: "", horas_semanales: 0 },
      gobierno: { tipo: "administrativa", descripcion: "", horas_semanales: 0 },
      asesoria: { tipo: "otras", descripcion: "Asesoría de tesis, exámenes profesionales", horas_semanales: 0 },
      social: { tipo: "proyeccion_social", descripcion: "", horas_semanales: 0 },
    }
  });

  useEffect(() => {
    if (status === "loading") return;
    if (!session) { router.replace("/login"); return; }

    const init = async () => {
      try {
        const headers = { Authorization: `Bearer ${token}` };
        
        // 1. Semestre activo
        const semRes = await fetch(`${API}/api/semestres/activo`, { headers });
        if (!semRes.ok) throw new Error("No hay semestre activo");
        const semData = await semRes.json();
        setSemestre(semData);

        // 2. Turno (para saber si puede declarar)
        const turnoRes = await fetch(`${API}/api/turnos/mi-turno`, { headers });
        if (turnoRes.ok) {
          const tData = await turnoRes.json();
          if (tData.turno) {
            setTurnoEstado(tData.turno.estado);
          }
        }

        // 3. Cargar datos existentes (borrador)
        const actsRes = await fetch(`${API}/api/docente/carga-no-lectiva?semestre_id=${semData.id}`, { headers });
        if (actsRes.ok) {
          const resData = await actsRes.json();
          setHorasLectivas(resData.horas_lectivas || 0);
          setTopeRegimen(resData.horas_segun_regimen || 40);
          const actividades = resData.actividades || [];
          const newValues = form.getValues();
          actividades.forEach((act: any) => {
            if (act.tipo === "investigacion") { newValues.investigacion = act; }
            else if (act.tipo === "capacitacion") { newValues.capacitacion = act; }
            else if (act.tipo === "administrativa") { newValues.gobierno = act; }
            else if (act.tipo === "proyeccion_social") { newValues.social = act; }
            else if (act.tipo === "otras") {
              if (act.descripcion.toLowerCase().includes("prepara")) {
                newValues.preparacion = act;
              } else {
                newValues.asesoria = act;
              }
            }
          });
          form.reset(newValues);
        }
      } catch (err: any) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [status, session, token, router, form]);

  const onSubmit = async (data: FormValues) => {
    if (!semestre) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsSaving(true);
    try {
      const actividades = Object.values(data).filter(a => a.horas_semanales > 0);
      
      const res = await fetch(`${API}/api/docente/carga-no-lectiva`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ semestre_id: semestre.id, actividades })
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.detail || "Error al guardar el borrador");
      }

      setSuccessMsg("Borrador de carga no lectiva guardado correctamente.");
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleFinalizar = async () => {
    if (!semestre) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsFinishing(true);
    try {
      const res = await fetch(`${API}/api/docente/finalizar-declaracion?semestre_id=${semestre.id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.detail || "Error al finalizar declaración");
      }

      setSuccessMsg("¡Declaración finalizada exitosamente! Ahora puedes descargar tus formatos oficiales.");
      setTurnoEstado("FINALIZADO");
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setIsFinishing(false);
    }
  };

  const totalHoras = Object.values(form.watch()).reduce((acc, curr) => acc + (Number(curr.horas_semanales) || 0), 0);

  if (loading) return <div className="flex justify-center items-center h-64"><Loader2 className="w-8 h-8 animate-spin text-blue-500" /></div>;

  const isFinalizado = turnoEstado === "FINALIZADO";

  return (
    <div className="container mx-auto p-4 max-w-6xl">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900 flex items-center gap-2">
          <FileText className="w-8 h-8 text-blue-600" />
          Carga No Lectiva
        </h1>
        <p className="text-gray-500 mt-1">
          Declara tus horas correspondientes a Preparación, Investigación, Tutoría, etc.
        </p>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border-l-4 border-red-500 p-4 mb-6 rounded-md flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 mt-0.5" />
          <p className="text-red-700 font-medium">{errorMsg}</p>
        </div>
      )}

      {successMsg && (
        <div className="bg-green-50 border-l-4 border-green-500 p-4 mb-6 rounded-md flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-green-600 mt-0.5" />
          <div>
            <p className="text-green-800 font-medium">{successMsg}</p>
            {isFinalizado && (
              <Button 
                variant="outline" 
                className="mt-3 bg-white text-green-700 border-green-600 hover:bg-green-50"
                disabled={isDownloading}
                onClick={() => downloadPdf(
                  `${API}/api/horario/pdf/mis-formatos?semestre_id=${semestre?.id}`,
                  `formatos_oficiales.pdf`
                )}
              >
                {isDownloading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
                {isDownloading ? "Generando PDF..." : "Descargar Formatos Oficiales (PDF)"}
              </Button>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2">
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <Card className={isFinalizado ? "opacity-75 pointer-events-none" : ""}>
          <CardHeader className="bg-slate-50 border-b">
            <div className="flex justify-between items-center">
              <div>
                <CardTitle className="text-lg">Formulario de Actividades</CardTitle>
                <CardDescription>Formatos alineados al Formato 1 UNT</CardDescription>
              </div>
              <Badge variant="secondary" className="text-lg py-1 px-3">
                Total No Lectivo: {totalHoras} h
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              
              {/* Preparacion */}
              <div className="p-4 md:flex gap-4 items-start hover:bg-slate-50 transition-colors">
                <div className="md:w-1/3 mb-2 md:mb-0">
                  <Label className="font-bold text-gray-700 text-sm">2. Preparación y Evaluación</Label>
                  <p className="text-xs text-gray-500 mt-1">Máx 50% del Trabajo Lectivo. (Normalmente autocalculado).</p>
                </div>
                <div className="md:w-2/3 flex gap-3">
                  <div className="flex-1">
                    <Input {...form.register("preparacion.descripcion")} placeholder="Ej. Preparación de Clases y Evaluación" className="text-sm" />
                    {form.formState.errors.preparacion?.descripcion && <span className="text-xs text-red-500">{form.formState.errors.preparacion.descripcion.message}</span>}
                  </div>
                  <div className="w-24">
                    <Input type="number" {...form.register("preparacion.horas_semanales")} className="text-center font-bold" />
                  </div>
                </div>
              </div>

              {/* Investigacion */}
              <div className="p-4 md:flex gap-4 items-start hover:bg-slate-50 transition-colors">
                <div className="md:w-1/3 mb-2 md:mb-0">
                  <Label className="font-bold text-gray-700 text-sm">4. Investigación</Label>
                  <p className="text-xs text-gray-500 mt-1">N° de inscripción, código, nombre y duración del proyecto.</p>
                </div>
                <div className="md:w-2/3 flex gap-3">
                  <div className="flex-1">
                    <Input {...form.register("investigacion.descripcion")} placeholder="PIC12-2023 - Impacto de ..." className="text-sm" />
                    {form.formState.errors.investigacion?.descripcion && <span className="text-xs text-red-500">{form.formState.errors.investigacion.descripcion.message}</span>}
                  </div>
                  <div className="w-24">
                    <Input type="number" {...form.register("investigacion.horas_semanales")} className="text-center font-bold" />
                  </div>
                </div>
              </div>

              {/* Capacitacion */}
              <div className="p-4 md:flex gap-4 items-start hover:bg-slate-50 transition-colors">
                <div className="md:w-1/3 mb-2 md:mb-0">
                  <Label className="font-bold text-gray-700 text-sm">5. Capacitación</Label>
                  <p className="text-xs text-gray-500 mt-1">Marco de los planes de cada Facultad.</p>
                </div>
                <div className="md:w-2/3 flex gap-3">
                  <div className="flex-1">
                    <Input {...form.register("capacitacion.descripcion")} placeholder="Nombre de la capacitación" className="text-sm" />
                    {form.formState.errors.capacitacion?.descripcion && <span className="text-xs text-red-500">{form.formState.errors.capacitacion.descripcion.message}</span>}
                  </div>
                  <div className="w-24">
                    <Input type="number" {...form.register("capacitacion.horas_semanales")} className="text-center font-bold" />
                  </div>
                </div>
              </div>

              {/* Gobierno / Administracion */}
              <div className="p-4 md:flex gap-4 items-start hover:bg-slate-50 transition-colors">
                <div className="md:w-1/3 mb-2 md:mb-0">
                  <Label className="font-bold text-gray-700 text-sm">6 y 7. Actividades de Gobierno / Administración</Label>
                  <p className="text-xs text-gray-500 mt-1">Si desempeña cargo indique (Ej. Director de Escuela).</p>
                </div>
                <div className="md:w-2/3 flex gap-3">
                  <div className="flex-1">
                    <Input {...form.register("gobierno.descripcion")} placeholder="Cargo administrativo o de gobierno" className="text-sm" />
                    {form.formState.errors.gobierno?.descripcion && <span className="text-xs text-red-500">{form.formState.errors.gobierno.descripcion.message}</span>}
                  </div>
                  <div className="w-24">
                    <Input type="number" {...form.register("gobierno.horas_semanales")} className="text-center font-bold" />
                  </div>
                </div>
              </div>

              {/* Asesoria */}
              <div className="p-4 md:flex gap-4 items-start hover:bg-slate-50 transition-colors">
                <div className="md:w-1/3 mb-2 md:mb-0">
                  <Label className="font-bold text-gray-700 text-sm">8. Asesoría de Tesis / Exp. Profesional</Label>
                  <p className="text-xs text-gray-500 mt-1">Indicar el número de Resolución Decanal.</p>
                </div>
                <div className="md:w-2/3 flex gap-3">
                  <div className="flex-1">
                    <Input {...form.register("asesoria.descripcion")} placeholder="Resolución de Asesoría N°..." className="text-sm" />
                    {form.formState.errors.asesoria?.descripcion && <span className="text-xs text-red-500">{form.formState.errors.asesoria.descripcion.message}</span>}
                  </div>
                  <div className="w-24">
                    <Input type="number" {...form.register("asesoria.horas_semanales")} className="text-center font-bold" />
                  </div>
                </div>
              </div>

              {/* Responsabilidad Social */}
              <div className="p-4 md:flex gap-4 items-start hover:bg-slate-50 transition-colors">
                <div className="md:w-1/3 mb-2 md:mb-0">
                  <Label className="font-bold text-gray-700 text-sm">9. Responsabilidad Social Universitaria</Label>
                  <p className="text-xs text-gray-500 mt-1">Programa a ejecutarse en beneficio de la comunidad.</p>
                </div>
                <div className="md:w-2/3 flex gap-3">
                  <div className="flex-1">
                    <Input {...form.register("social.descripcion")} placeholder="Nombre del proyecto de RSU" className="text-sm" />
                    {form.formState.errors.social?.descripcion && <span className="text-xs text-red-500">{form.formState.errors.social.descripcion.message}</span>}
                  </div>
                  <div className="w-24">
                    <Input type="number" {...form.register("social.horas_semanales")} className="text-center font-bold" />
                  </div>
                </div>
              </div>

            </div>
          </CardContent>
          
          {!isFinalizado && (
            <CardFooter className="bg-slate-50 border-t p-4 flex justify-between items-center">
              <p className="text-sm text-gray-500">Recuerda: Si asignas horas, la descripción es obligatoria.</p>
              <Button type="submit" variant="outline" disabled={isSaving || isFinishing}>
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                Guardar Borrador
              </Button>
            </CardFooter>
          )}
        </Card>
      </form>
        </div>

        {/* Panel Lateral de Resumen */}
        <div className="lg:col-span-1">
          <DeclaracionCargaPanel
            horasLectivas={horasLectivas}
            horasNoLectivas={totalHoras}
            topeRegimen={topeRegimen}
            isFinalizado={isFinalizado}
            isFinishing={isFinishing}
            onFinalizar={handleFinalizar}
            onDownload={() => downloadPdf(
              `${API}/api/horario/pdf/mis-formatos?semestre_id=${semestre?.id}`,
              `formatos_oficiales.pdf`
            )}
          />
        </div>
      </div>
    </div>
  );
}
