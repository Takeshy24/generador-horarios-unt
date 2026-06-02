"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BookOpen, Loader2 } from "lucide-react";
import type { ComponenteLectivo, DeclaracionCargaHoraria } from "@/types/declaracion-carga";
import { DeclaracionCargaPanel } from "@/components/declaracion-carga/DeclaracionCargaPanel";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export default function DeclaracionCargaPage() {
  const { data: session, status } = useSession();
  const [declaracion, setDeclaracion] = useState<DeclaracionCargaHoraria | null>(null);
  const [cargaLectiva, setCargaLectiva] = useState<ComponenteLectivo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status !== "authenticated") return;
    const token = session?.user.access_token;
    if (!token) return;

    async function load() {
      try {
        const [resumenRes, declRes, cargaRes] = await Promise.all([
          fetch(`${API}/api/semestres/activo`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }),
          fetch(`${API}/api/declaracion-carga/me?semestre_id=1`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }),
          fetch(`${API}/api/declaracion-carga/me/carga-lectiva?semestre_id=1`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: "no-store",
          }),
        ]);
        if (!declRes.ok) {
          const err = await declRes.json().catch(() => ({}));
          throw new Error(err.detail ?? "Error al cargar la declaración");
        }
        const decl: DeclaracionCargaHoraria = await declRes.json();
        setDeclaracion(decl);

        if (cargaRes.ok) {
          const carga: ComponenteLectivo[] = await cargaRes.json();
          setCargaLectiva(carga);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error al cargar");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [status, session?.user.access_token]);

  if (status === "loading" || loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Cargando declaración...
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
    );
  }

  if (!declaracion) return null;

  return (
    <div className="space-y-6 max-w-5xl">
      <DeclaracionCargaPanel declaracion={declaracion} onChange={setDeclaracion} />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-blue-600" />
            Carga Lectiva (Asignada por el Departamento)
          </CardTitle>
          <CardDescription className="text-xs">
            Componentes T/P/L que la Secretaría del Departamento te asignó
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {cargaLectiva.length === 0 ? (
            <div className="text-center py-10 text-sm text-muted-foreground">
              No tienes carga lectiva asignada todavía.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Curso</TableHead>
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
                      <div>
                        <p className="text-sm font-medium">{c.curso_nombre}</p>
                        <p className="text-xs text-muted-foreground font-mono">{c.curso_codigo}</p>
                      </div>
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
                      }>
                        {c.tipo}
                      </Badge>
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
    </div>
  );
}
