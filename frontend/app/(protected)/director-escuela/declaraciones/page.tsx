"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Search, FileText, ChevronRight, AlertCircle } from "lucide-react";
import { ESTADO_DECLARACION_LABELS, type DeclaracionResumen, type EstadoDeclaracion } from "@/types/declaracion-carga";
import { EstadoDeclaracionBadge } from "@/components/declaracion-carga/EstadoDeclaracionBadge";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const ESTADO_FILTERS: { value: EstadoDeclaracion | "all"; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "borrador", label: ESTADO_DECLARACION_LABELS.borrador },
  { value: "pendiente_escuela", label: ESTADO_DECLARACION_LABELS.pendiente_escuela },
  { value: "aprobada", label: ESTADO_DECLARACION_LABELS.aprobada },
  { value: "rechazada", label: ESTADO_DECLARACION_LABELS.rechazada },
];

export default function DeclaracionesEscuelaPage() {
  const { data: session, status } = useSession();
  const [data, setData] = useState<DeclaracionResumen[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroEstado, setFiltroEstado] = useState<EstadoDeclaracion | "all">("all");
  const [busqueda, setBusqueda] = useState("");

  useEffect(() => {
    if (status !== "authenticated") return;
    const token = session?.user.access_token;
    if (!token) return;

    async function load() {
      try {
        const res = await fetch(`${API}/api/declaracion-carga/escuela?semestre_id=1`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail ?? "Error al cargar las declaraciones");
        }
        setData(await res.json());
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error al cargar");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [status, session?.user.access_token]);

  const filtered = useMemo(() => {
    return data.filter((d) => {
      if (filtroEstado !== "all" && d.estado !== filtroEstado) return false;
      if (busqueda) {
        const q = busqueda.toLowerCase();
        if (!d.docente_nombre?.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [data, filtroEstado, busqueda]);

  const counts = useMemo(() => ({
    pendiente: data.filter((d) => d.estado === "pendiente_escuela").length,
    aprobada: data.filter((d) => d.estado === "aprobada").length,
    rechazada: data.filter((d) => d.estado === "rechazada").length,
    borrador: data.filter((d) => d.estado === "borrador").length,
  }), [data]);

  if (status === "loading" || loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Cargando declaraciones...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-headline-lg text-foreground">Declaraciones de Carga Horaria</h1>
        <p className="text-muted-foreground text-sm">
          Revisión y aprobación de declaraciones del Semestre 2026-I
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">Pendientes</p>
            <p className="text-3xl font-bold text-blue-600">{counts.pendiente}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">Aprobadas</p>
            <p className="text-3xl font-bold text-emerald-600">{counts.aprobada}</p>
          </CardContent>
        </Card>
        <Card className={counts.rechazada > 0 ? "border-red-200" : ""}>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">Rechazadas</p>
            <p className={`text-3xl font-bold ${counts.rechazada > 0 ? "text-red-600" : "text-gray-400"}`}>
              {counts.rechazada}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="py-4">
            <p className="text-xs text-muted-foreground">En borrador</p>
            <p className="text-3xl font-bold text-slate-600">{counts.borrador}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <FileText className="h-4 w-4 text-blue-600" />
                Listado de declaraciones
              </CardTitle>
              <CardDescription className="text-xs">
                {filtered.length} de {data.length} declaraciones
              </CardDescription>
            </div>
            <div className="flex gap-2 flex-wrap">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  className="pl-8 w-64 h-9"
                  placeholder="Buscar docente..."
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                />
              </div>
              <Select value={filtroEstado} onValueChange={(v) => setFiltroEstado(v as EstadoDeclaracion | "all")}>
                <SelectTrigger className="w-44 h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ESTADO_FILTERS.map((f) => (
                    <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-sm text-muted-foreground">
              <AlertCircle className="h-8 w-8 mx-auto mb-2 opacity-30" />
              No hay declaraciones que coincidan con los filtros.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Docente</TableHead>
                  <TableHead className="text-center">Régimen</TableHead>
                  <TableHead className="text-right">Lectiva</TableHead>
                  <TableHead className="text-right">No lectiva</TableHead>
                  <TableHead className="text-right">Total / Régimen</TableHead>
                  <TableHead className="text-center">Estado</TableHead>
                  <TableHead className="w-10"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <p className="text-sm font-medium">{d.docente_nombre}</p>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant="outline" className="font-mono text-xs">{d.docente_regimen}</Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{d.horas_lectivas}h</TableCell>
                    <TableCell className="text-right tabular-nums">{d.horas_no_lectivas}h</TableCell>
                    <TableCell className="text-right">
                      <span className="tabular-nums font-medium">
                        {d.horas_totales}h <span className="text-muted-foreground">/ {d.horas_segun_regimen}h</span>
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <EstadoDeclaracionBadge estado={d.estado} />
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/director-escuela/declaraciones/${d.id}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-slate-100"
                      >
                        <ChevronRight className="h-4 w-4 text-muted-foreground" />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
