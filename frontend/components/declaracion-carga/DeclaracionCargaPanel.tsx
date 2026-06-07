"use client";

import { useState } from "react";
import { Plus, Pencil, Trash2, Loader2, FileText, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { TIPO_ACTIVIDAD_LABELS, type ActividadNoLectiva, type DeclaracionCargaHoraria, type TipoActividadNoLectiva } from "@/types/declaracion-carga";
import { ActividadDialog } from "./ActividadDialog";
import { EstadoDeclaracionBadge } from "./EstadoDeclaracionBadge";
import { HorasResumen } from "./HorasResumen";
import { descargarPdfAutenticado } from "@/lib/download";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

interface Props {
  declaracion: DeclaracionCargaHoraria;
  onChange: (next: DeclaracionCargaHoraria) => void;
}

const REGIMEN_LABELS: Record<string, string> = {
  DE: "Dedicación Exclusiva", TC: "Tiempo Completo",
  TP1: "Tiempo Parcial 1", TP2: "Tiempo Parcial 2", TP3: "Tiempo Parcial 3",
  CONTRATO_A1: "Contrato A1", CONTRATO_A2: "Contrato A2", CONTRATO_A3: "Contrato A3",
  CONTRATO_B1: "Contrato B1", CONTRATO_B2: "Contrato B2", CONTRATO_B3: "Contrato B3",
};

export function DeclaracionCargaPanel({ declaracion, onChange }: Props) {
  const { data: session } = useSession();
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<ActividadNoLectiva | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionOk, setActionOk] = useState<string | null>(null);

  const editable = declaracion.estado === "borrador";
  const horasRestantes = Math.max(0, declaracion.horas_segun_regimen - declaracion.horas_lectivas - declaracion.horas_no_lectivas);

  const token = session?.user.access_token;

  async function guardar(data: { tipo: TipoActividadNoLectiva; descripcion: string; horas_semanales: number }) {
    if (!token) return;
    setActionError(null);
    const url = editTarget
      ? `${API}/api/declaracion-carga/me/actividades/${editTarget.id}`
      : `${API}/api/declaracion-carga/me/actividades`;
    const method = editTarget ? "PATCH" : "POST";
    const res = await fetch(`${url}?semestre_id=${declaracion.semestre_id}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail ?? "Error al guardar");
    }
    await refrescar();
  }

  async function eliminarActividad(id: number) {
    if (!token) return;
    if (!confirm("¿Eliminar esta actividad?")) return;
    setActionError(null);
    const res = await fetch(`${API}/api/declaracion-carga/me/actividades/${id}?semestre_id=${declaracion.semestre_id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      setActionError(err.detail ?? "Error al eliminar");
      return;
    }
    await refrescar();
  }

  async function enviar() {
    if (!token) return;
    if (!confirm(
      `Vas a enviar tu declaración a Dirección de Escuela.\n\n` +
      `Total: ${declaracion.horas_totales}h\n` +
      `Régimen: ${declaracion.horas_segun_regimen}h\n\n` +
      `¿Continuar?`
    )) return;
    setBusy(true);
    setActionError(null);
    setActionOk(null);
    try {
      const res = await fetch(`${API}/api/declaracion-carga/me/enviar?semestre_id=${declaracion.semestre_id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionError(err.detail ?? "Error al enviar");
        return;
      }
      setActionOk("Declaración enviada a Dirección de Escuela.");
      await refrescar();
    } finally {
      setBusy(false);
    }
  }

  async function reabrir() {
    if (!token) return;
    if (!confirm("¿Reabrir la declaración para corregirla?")) return;
    setBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`${API}/api/declaracion-carga/me/reabrir?semestre_id=${declaracion.semestre_id}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionError(err.detail ?? "Error al reabrir");
        return;
      }
      setActionOk("Declaración reabierta en modo borrador.");
      await refrescar();
    } finally {
      setBusy(false);
    }
  }

  async function refrescar() {
    if (!token) return;
    const res = await fetch(`${API}/api/declaracion-carga/me?semestre_id=${declaracion.semestre_id}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (res.ok) {
      const next: DeclaracionCargaHoraria = await res.json();
      onChange(next);
    }
  }

  async function descargarPDF() {
    if (!token) return;
    setDownloading(true);
    setActionError(null);
    try {
      await descargarPdfAutenticado(
        `${API}/api/horario/pdf/declaracion-carga/${declaracion.id}`,
        token,
        `declaracion_carga_${declaracion.id}.pdf`,
      );
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Error al descargar el PDF");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-headline-lg text-foreground">Declaración de Carga Horaria</h1>
          <p className="text-muted-foreground text-sm">
            Semestre 2026-I · {REGIMEN_LABELS[declaracion.horas_segun_regimen === 40 ? "DE" : ""] ?? "Régimen del docente"} ({declaracion.horas_segun_regimen}h semanales)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <EstadoDeclaracionBadge estado={declaracion.estado} />
          <Button variant="outline" size="sm" onClick={descargarPDF} disabled={downloading} className="gap-2">
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            PDF
          </Button>
        </div>
      </div>

      <HorasResumen
        horasLectivas={declaracion.horas_lectivas}
        horasNoLectivas={declaracion.horas_no_lectivas}
        horasSegunRegimen={declaracion.horas_segun_regimen}
        regimenLabel={`Régimen: ${declaracion.horas_segun_regimen}h semanales`}
      />

      {declaracion.estado === "rechazada" && declaracion.observaciones_escuela && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-sm font-medium text-red-900">Observaciones de Dirección de Escuela:</p>
          <p className="text-sm text-red-800 mt-1">{declaracion.observaciones_escuela}</p>
        </div>
      )}

      {actionError && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</div>
      )}
      {actionOk && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{actionOk}</div>
      )}

      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <FileText className="h-4 w-4 text-violet-600" />
              Carga No Lectiva
            </CardTitle>
            <CardDescription className="text-xs">
              {editable ? "Agrega las actividades que realizas fuera de la docencia" : "Modo lectura — la declaración no es editable en el estado actual"}
            </CardDescription>
          </div>
          {editable && (
            <Button
              size="sm"
              onClick={() => { setEditTarget(null); setDialogOpen(true); }}
              disabled={horasRestantes <= 0}
              className="gap-2"
            >
              <Plus className="h-4 w-4" />
              Agregar
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {declaracion.actividades.length === 0 ? (
            <div className="text-center py-10 text-sm text-muted-foreground">
              No has declarado actividades no lectivas todavía.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Descripción</TableHead>
                  <TableHead className="text-right">Horas/sem</TableHead>
                  {editable && <TableHead className="w-24 text-right">Acciones</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {declaracion.actividades.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <Badge variant="secondary" className="font-normal">
                        {TIPO_ACTIVIDAD_LABELS[a.tipo]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">{a.descripcion}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{a.horas_semanales}h</TableCell>
                    {editable && (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => { setEditTarget(a); setDialogOpen(true); }}
                            className="h-7 w-7"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => eliminarActividad(a.id)}
                            className="h-7 w-7 text-red-600 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Acciones */}
      {declaracion.estado === "borrador" && (
        <div className="flex justify-end gap-2">
          <Button onClick={enviar} disabled={busy} className="gap-2">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Enviar a Dirección de Escuela
          </Button>
        </div>
      )}
      {declaracion.estado === "rechazada" && (
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={reabrir} disabled={busy} className="gap-2">
            Reabrir para corregir
          </Button>
        </div>
      )}
      {declaracion.estado === "pendiente_escuela" && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
          Tu declaración está en revisión por la Dirección de Escuela. Recibirás una notificación cuando sea aprobada o rechazada.
        </div>
      )}
      {declaracion.estado === "aprobada" && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          Tu declaración fue aprobada. Puedes descargar el formato oficial en PDF cuando lo necesites.
        </div>
      )}

      <ActividadDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        actividad={editTarget}
        horasRestantes={horasRestantes}
        onGuardar={guardar}
      />
    </div>
  );
}
