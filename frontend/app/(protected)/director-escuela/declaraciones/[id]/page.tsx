"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  ArrowLeft, Loader2, Download, CheckCircle2, XCircle, BookOpen, FileText, AlertCircle,
} from "lucide-react";
import {
  TIPO_ACTIVIDAD_LABELS,
  type ComponenteLectivo,
  type DeclaracionCargaHoraria,
} from "@/types/declaracion-carga";
import { EstadoDeclaracionBadge } from "@/components/declaracion-carga/EstadoDeclaracionBadge";
import { HorasResumen } from "@/components/declaracion-carga/HorasResumen";
import { descargarPdfAutenticado } from "@/lib/download";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export default function DetalleDeclaracionPage() {
  const { data: session, status } = useSession();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const declaracionId = parseInt(params.id);

  const [declaracion, setDeclaracion] = useState<DeclaracionCargaHoraria | null>(null);
  const [cargaLectiva, setCargaLectiva] = useState<ComponenteLectivo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogRechazar, setDialogRechazar] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const token = session?.user.access_token;

  async function load() {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [declRes, cargaRes] = await Promise.all([
        fetch(`${API}/api/declaracion-carga/escuela/${declaracionId}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }),
        fetch(`${API}/api/declaracion-carga/escuela/${declaracionId}/carga-lectiva`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        }),
      ]);
      if (!declRes.ok) {
        const err = await declRes.json().catch(() => ({}));
        throw new Error(err.detail ?? "Error al cargar");
      }
      setDeclaracion(await declRes.json());
      if (cargaRes.ok) {
        setCargaLectiva(await cargaRes.json());
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (status !== "authenticated") return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, declaracionId]);

  async function aprobar() {
    if (!token) return;
    if (!confirm("¿Aprobar la declaración de este docente?")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/declaracion-carga/escuela/${declaracionId}/aprobar`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.detail ?? "Error al aprobar");
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function rechazar() {
    if (!token) return;
    if (motivoRechazo.trim().length < 5) {
      setError("Indica el motivo del rechazo (mínimo 5 caracteres).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/api/declaracion-carga/escuela/${declaracionId}/rechazar`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ observaciones: motivoRechazo.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.detail ?? "Error al rechazar");
        return;
      }
      setDialogRechazar(false);
      setMotivoRechazo("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function descargarPDF() {
    if (!token || !declaracion) return;
    setDownloading(true);
    setError(null);
    try {
      await descargarPdfAutenticado(
        `${API}/api/horario/pdf/declaracion-carga/${declaracion.id}`,
        token,
        `declaracion_carga_${declaracion.id}.pdf`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al descargar el PDF");
    } finally {
      setDownloading(false);
    }
  }

  if (status === "loading" || loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Cargando declaración...
      </div>
    );
  }

  if (!declaracion) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error ?? "Declaración no encontrada"}</div>
    );
  }

  const puedeAprobar = declaracion.estado === "pendiente_escuela";

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <Link
            href="/director-escuela/declaraciones"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al listado
          </Link>
          <h1 className="text-headline-lg text-foreground">
            Declaración · {declaracion.actividades.length} actividad(es) no lectiva(s)
          </h1>
          <p className="text-muted-foreground text-sm">
            Semestre 2026-I
          </p>
        </div>
        <div className="flex items-center gap-2">
          <EstadoDeclaracionBadge estado={declaracion.estado} />
          <Button variant="outline" size="sm" onClick={descargarPDF} disabled={downloading} className="gap-2">
            {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Descargar PDF
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <HorasResumen
        horasLectivas={declaracion.horas_lectivas}
        horasNoLectivas={declaracion.horas_no_lectivas}
        horasSegunRegimen={declaracion.horas_segun_regimen}
      />

      {declaracion.observaciones_docente && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-medium text-slate-900">Observaciones del docente:</p>
          <p className="text-sm text-slate-700 mt-1">{declaracion.observaciones_docente}</p>
        </div>
      )}
      {declaracion.observaciones_escuela && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-sm font-medium text-red-900">Observaciones de Dirección de Escuela (última revisión):</p>
          <p className="text-sm text-red-800 mt-1">{declaracion.observaciones_escuela}</p>
        </div>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-blue-600" />
            Carga Lectiva del docente
          </CardTitle>
          <CardDescription className="text-xs">{cargaLectiva.length} componente(s) T/P/L</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {cargaLectiva.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted-foreground">
              El docente no tiene carga lectiva asignada.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Asignatura</TableHead>
                  <TableHead className="text-center">Ciclo</TableHead>
                  <TableHead className="text-center">Sección</TableHead>
                  <TableHead className="text-center">Tipo</TableHead>
                  <TableHead className="text-center">Grupo</TableHead>
                  <TableHead className="text-right">Horas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cargaLectiva.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <p className="text-sm font-medium">{c.curso_nombre}</p>
                      <p className="text-xs text-muted-foreground font-mono">{c.curso_codigo}</p>
                    </TableCell>
                    <TableCell className="text-center text-sm">{c.ciclo}</TableCell>
                    <TableCell className="text-center">
                      <Badge variant="outline" className="font-mono">{c.seccion_letra}</Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge className={
                        c.tipo === "T" ? "bg-blue-100 text-blue-700 hover:bg-blue-100"
                        : c.tipo === "P" ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                        : "bg-violet-100 text-violet-700 hover:bg-violet-100"
                      }>{c.tipo}</Badge>
                    </TableCell>
                    <TableCell className="text-center text-sm">
                      {c.grupo_numero ? `G${c.grupo_numero}` : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{c.horas_semanales}h</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <FileText className="h-4 w-4 text-violet-600" />
            Actividades No Lectivas
          </CardTitle>
          <CardDescription className="text-xs">
            {declaracion.actividades.length} actividad(es) declarada(s) por el docente
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {declaracion.actividades.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted-foreground">
              El docente no declaró actividades no lectivas.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Descripción</TableHead>
                  <TableHead className="text-right">Horas/sem</TableHead>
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
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {puedeAprobar && (
        <Card>
          <CardContent className="py-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <p className="text-sm text-muted-foreground">
                Aprobar o rechazar esta declaración
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDialogRechazar(true)}
                  disabled={busy}
                  className="gap-2 text-red-600 border-red-200 hover:bg-red-50"
                >
                  <XCircle className="h-4 w-4" />
                  Rechazar
                </Button>
                <Button onClick={aprobar} disabled={busy} className="gap-2">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Aprobar
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog open={dialogRechazar} onOpenChange={setDialogRechazar}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rechazar declaración</DialogTitle>
            <DialogDescription>
              Indica las observaciones para que el docente pueda corregirla. El docente deberá reabrirla y volver a enviarla.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="motivo">Motivo del rechazo</Label>
            <Textarea
              id="motivo"
              value={motivoRechazo}
              onChange={(e) => setMotivoRechazo(e.target.value)}
              placeholder="Describe qué debe corregir el docente..."
              rows={4}
              maxLength={1000}
            />
            <p className="text-xs text-muted-foreground">
              Mínimo 5 caracteres · {motivoRechazo.length}/1000
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogRechazar(false)} disabled={busy}>
              Cancelar
            </Button>
            <Button
              onClick={rechazar}
              disabled={busy || motivoRechazo.trim().length < 5}
              className="bg-red-600 hover:bg-red-700 gap-2"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirmar rechazo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
