"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { TIPO_ACTIVIDAD_LABELS, type ActividadNoLectiva, type TipoActividadNoLectiva } from "@/types/declaracion-carga";

const HORAS_MAX = 40;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actividad?: ActividadNoLectiva | null;
  horasRestantes: number;
  onGuardar: (data: { tipo: TipoActividadNoLectiva; descripcion: string; horas_semanales: number }) => Promise<void>;
}

export function ActividadDialog({ open, onOpenChange, actividad, horasRestantes, onGuardar }: Props) {
  const [tipo, setTipo] = useState<TipoActividadNoLectiva>(actividad?.tipo ?? "investigacion");
  const [descripcion, setDescripcion] = useState(actividad?.descripcion ?? "");
  const [horas, setHoras] = useState<number>(actividad?.horas_semanales ?? 1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEdit = !!actividad;
  const maxHoras = Math.max(1, isEdit ? horasRestantes + actividad.horas_semanales : horasRestantes);

  const handleGuardar = async () => {
    setError(null);
    if (descripcion.trim().length < 3) {
      setError("La descripción debe tener al menos 3 caracteres");
      return;
    }
    if (horas < 1 || horas > maxHoras) {
      setError(`Las horas deben estar entre 1 y ${maxHoras}`);
      return;
    }
    setSaving(true);
    try {
      await onGuardar({ tipo, descripcion: descripcion.trim(), horas_semanales: horas });
      onOpenChange(false);
      setTipo("investigacion");
      setDescripcion("");
      setHoras(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar" : "Agregar"} actividad no lectiva</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Modifica los datos de la actividad"
              : "Declara una actividad no lectiva (investigación, tutoría, administrativa, etc.)"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="tipo">Tipo de actividad</Label>
            <Select value={tipo} onValueChange={(v) => setTipo(v as TipoActividadNoLectiva)}>
              <SelectTrigger id="tipo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(TIPO_ACTIVIDAD_LABELS).map(([value, label]) => (
                  <SelectItem key={value} value={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="descripcion">Descripción</Label>
            <Input
              id="descripcion"
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Ej. Investigación Proyecto Fondecyt 2026"
              maxLength={300}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="horas">Horas semanales</Label>
            <Input
              id="horas"
              type="number"
              min={1}
              max={maxHoras}
              value={horas}
              onChange={(e) => setHoras(parseInt(e.target.value) || 0)}
            />
            <p className="text-xs text-muted-foreground">
              {isEdit
                ? `Horas restantes disponibles (incluyendo las ${actividad.horas_semanales}h actuales): ${maxHoras}h`
                : `Horas restantes para completar tu declaración: ${horasRestantes}h`}
            </p>
          </div>

          {error && (
            <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-md">{error}</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleGuardar} disabled={saving}>
            {saving ? "Guardando..." : isEdit ? "Guardar cambios" : "Agregar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
