"""
Generación de PDFs del horario con ReportLab.

GET /api/horario/pdf/ciclo/{ciclo_num}?semestre_id=X   — grilla + tabla de carga del ciclo
GET /api/horario/pdf/docente/{docente_id}?semestre_id=X — horario personal del docente
GET /api/horario/pdf/completo?semestre_id=X             — una página por ciclo (todos)
"""

from io import BytesIO
from datetime import date as date_type

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from reportlab.lib.pagesizes import landscape, A4
from reportlab.pdfgen import canvas as rl_canvas

from app.core.db import get_db
from app.api.auth_routes import get_current_user
from app.models import Docente, Semestre
from app.api.horario import _get_bloques_db

router = APIRouter(prefix="/horario/pdf", tags=["pdf"])

# ── Layout grilla (A4 landscape = 841.89 × 595.28 pt) ────────────────────────
_W, _H = landscape(A4)

_ML = 28.0
_MR = 23.0
_HEADER_H = 66.0
_MB = 18.0

_HORA_COL = 44.0
_GRID_X = _ML
_GRID_W = _W - _ML - _MR
_DAY_COL = (_GRID_W - _HORA_COL) / 6

_GRID_TOP = _H - _HEADER_H - 4.0
_GRID_BOT = _MB
_GRID_H = _GRID_TOP - _GRID_BOT

_HDR_ROW = 21.0
_BODY_H = _GRID_H - _HDR_ROW
_ROW_H = _BODY_H / 14

# ── Layout carga docente (A4 portrait = 595.28 × 841.89 pt) ──────────────────
_PW, _PH = A4

DIAS = ["LUN", "MAR", "MIE", "JUE", "VIE", "SAB"]
DIA_LABELS = {
    "LUN": "Lunes", "MAR": "Martes", "MIE": "Miércoles",
    "JUE": "Jueves", "VIE": "Viernes", "SAB": "Sábado",
}
HORAS = list(range(7, 21))
CICLO_ROMANO = {
    1: "I", 2: "II", 3: "III", 4: "IV", 5: "V",
    6: "VI", 7: "VII", 8: "VIII", 9: "IX", 10: "X",
}

_BG = [
    (0.86, 0.93, 1.0), (0.82, 0.95, 0.88), (0.93, 0.88, 1.0),
    (1.0,  0.95, 0.78), (0.99, 0.90, 0.95), (0.88, 0.90, 1.0),
    (1.0,  0.93, 0.88), (0.80, 0.98, 0.97), (0.99, 0.89, 0.89),
    (0.88, 0.95, 0.99),
]
_TIPO_RGB = {
    "T": (0.24, 0.46, 1.0),
    "P": (0.13, 0.62, 0.38),
    "L": (0.50, 0.20, 0.80),
}

_DEPT_PALETTE = [
    (1.00, 1.00, 0.84), (0.84, 0.95, 1.00), (0.87, 1.00, 0.87),
    (1.00, 0.87, 0.87), (0.94, 0.84, 1.00), (1.00, 0.93, 0.80),
    (0.84, 1.00, 0.95), (0.95, 0.95, 0.80),
]


def _trunc(text: str, max_w: float, font_size: float) -> str:
    chars = int(max_w / max(font_size * 0.52, 1))
    return text if len(text) <= chars else text[: chars - 1] + "…"


def _day_x(i: int) -> float:
    return _GRID_X + _HORA_COL + i * _DAY_COL


def _cell(hora_idx: int, span: int) -> tuple[float, float]:
    PAD = 1.5
    y_bot = _GRID_TOP - _HDR_ROW - (hora_idx + span) * _ROW_H + PAD
    h = span * _ROW_H - 2 * PAD
    return y_bot, h


def _draw_page(
    c: rl_canvas.Canvas,
    bloques: list[dict],
    title: str,
    subtitle: str,
    semestre_codigo: str,
) -> None:
    """Dibuja una página del horario en el canvas. No llama showPage()."""

    # ── Encabezado azul ───────────────────────────────────────────────────────
    c.setFillColorRGB(0.09, 0.30, 0.62)
    c.rect(0, _H - _HEADER_H, _W, _HEADER_H, fill=1, stroke=0)

    c.setFillColorRGB(1, 1, 1)
    c.setFont("Helvetica-Bold", 13)
    c.drawString(_ML, _H - 21, title)
    c.setFont("Helvetica", 10)
    c.drawString(_ML, _H - 38, subtitle)
    c.setFont("Helvetica", 8)
    c.drawString(_ML, _H - 52, f"Semestre {semestre_codigo}  ·  {date_type.today().strftime('%d/%m/%Y')}")

    c.setFont("Helvetica-Bold", 9)
    c.drawRightString(_W - _MR, _H - 24, "Universidad Nacional de Trujillo")
    c.setFont("Helvetica", 8)
    c.drawRightString(_W - _MR, _H - 38, "Escuela de Ingeniería de Sistemas")

    # ── Fila de encabezados de días ───────────────────────────────────────────
    hdr_y = _GRID_TOP - _HDR_ROW
    c.setFillColorRGB(0.93, 0.96, 1.0)
    c.rect(_GRID_X, hdr_y, _GRID_W, _HDR_ROW, fill=1, stroke=0)

    c.setFillColorRGB(0.09, 0.30, 0.62)
    c.setFont("Helvetica-Bold", 8.5)
    c.drawCentredString(_GRID_X + _HORA_COL / 2, hdr_y + 6, "Hora")
    for i, dia in enumerate(DIAS):
        c.drawCentredString(_day_x(i) + _DAY_COL / 2, hdr_y + 6, DIA_LABELS[dia])

    # ── Filas de horas ────────────────────────────────────────────────────────
    for i, hora in enumerate(HORAS):
        y_row = _GRID_TOP - _HDR_ROW - (i + 1) * _ROW_H
        if i % 2 == 0:
            c.setFillColorRGB(0.972, 0.972, 0.972)
        else:
            c.setFillColorRGB(1.0, 1.0, 1.0)
        c.rect(_GRID_X, y_row, _GRID_W, _ROW_H, fill=1, stroke=0)

        c.setFillColorRGB(0.40, 0.40, 0.40)
        c.setFont("Helvetica", 7.5)
        c.drawCentredString(
            _GRID_X + _HORA_COL / 2,
            y_row + _ROW_H / 2 - 3.5,
            f"{hora:02d}:00",
        )

    # ── Bloques del horario ───────────────────────────────────────────────────
    for bloque in bloques:
        dia = bloque["dia"]
        if dia not in DIAS:
            continue

        start_h = int(bloque["hora_inicio"][:2])
        end_h = int(bloque["hora_fin"][:2])
        if start_h not in HORAS:
            continue

        hora_idx = HORAS.index(start_h)
        span = max(1, end_h - start_h + 1)
        span = min(span, len(HORAS) - hora_idx)

        dia_idx = DIAS.index(dia)
        PAD_X = 2.0
        x = _day_x(dia_idx) + PAD_X
        w = _DAY_COL - 2 * PAD_X
        y_bot, h = _cell(hora_idx, span)

        curso_id = bloque["componente"]["seccion"]["curso"]["id"]
        tipo = bloque["componente"]["tipo"]
        stroke = _TIPO_RGB.get(tipo, (0.5, 0.5, 0.5))

        c.setFillColorRGB(*_BG[curso_id % len(_BG)])
        c.roundRect(x, y_bot, w, h, radius=2.5, fill=1, stroke=0)

        c.setStrokeColorRGB(*stroke)
        c.setLineWidth(1.2)
        c.roundRect(x, y_bot, w, h, radius=2.5, fill=0, stroke=1)

        bw, bh = 18, 9
        bx, by = x + 3, y_bot + h - bh - 2
        c.setFillColorRGB(*stroke)
        c.roundRect(bx, by, bw, bh, radius=1.5, fill=1, stroke=0)
        c.setFillColorRGB(1, 1, 1)
        c.setFont("Helvetica-Bold", 5.5)
        c.drawCentredString(bx + bw / 2, by + 2, tipo)

        curso_nombre = bloque["componente"]["seccion"]["curso"]["nombre"]
        c.setFillColorRGB(0.07, 0.12, 0.30)
        c.setFont("Helvetica-Bold", 6.5)
        name_y = by - 9.5
        c.drawString(x + 3, name_y, _trunc(curso_nombre, w - 6, 6.5))

        if h >= 44:
            docente = bloque["componente"]["docente"]
            if docente:
                doc_ape = docente["nombre"].split(",")[0].strip()
                c.setFillColorRGB(0.25, 0.28, 0.50)
                c.setFont("Helvetica", 5.5)
                c.drawString(x + 3, name_y - 9, _trunc(doc_ape, w - 6, 5.5))

        if h >= 58:
            sec = bloque["componente"]["seccion"]["letra"]
            aula = bloque["aula"]["codigo"]
            c.setFillColorRGB(0.30, 0.30, 0.50)
            c.setFont("Helvetica", 5.0)
            c.drawString(x + 3, y_bot + 4, f"Sec.{sec}  {aula}")

    # ── Líneas de la grilla ───────────────────────────────────────────────────
    c.setLineWidth(0.35)
    c.setStrokeColorRGB(0.75, 0.75, 0.82)

    for i in range(6):
        xv = _GRID_X + _HORA_COL + i * _DAY_COL
        c.line(xv, _GRID_BOT, xv, _GRID_TOP)
    c.line(_GRID_X, _GRID_BOT, _GRID_X, _GRID_TOP)

    for i in range(len(HORAS) + 1):
        y = _GRID_TOP - _HDR_ROW - i * _ROW_H
        c.line(_GRID_X, y, _GRID_X + _GRID_W, y)

    c.setLineWidth(0.9)
    c.setStrokeColorRGB(0.50, 0.55, 0.72)
    c.line(_GRID_X, _GRID_TOP - _HDR_ROW, _GRID_X + _GRID_W, _GRID_TOP - _HDR_ROW)

    c.setLineWidth(0.7)
    c.setStrokeColorRGB(0.40, 0.45, 0.62)
    c.rect(_GRID_X, _GRID_BOT, _GRID_W, _GRID_H, fill=0, stroke=1)

    c.setFont("Helvetica", 6.0)
    c.setFillColorRGB(0.55, 0.55, 0.55)
    c.drawCentredString(
        _W / 2, 7.0,
        "Sistema de Generación de Horarios  ·  Escuela de Ingeniería de Sistemas  ·  Universidad Nacional de Trujillo",
    )


def _draw_carga_page(
    c: rl_canvas.Canvas,
    bloques: list[dict],
    ciclo_num: int,
    semestre: Semestre,
) -> None:
    """Dibuja la tabla oficial de carga docente en portrait A4. No llama showPage()."""
    c.setPageSize(A4)

    ML, MR = 28.0, 23.0
    AW = _PW - ML - MR  # ≈ 544.28 pt

    # ── Agregar filas por (docente, curso), deduplicando por componente ───────
    seen: set[int] = set()
    carga: dict = {}

    for b in bloques:
        comp = b["componente"]
        cid = comp["id"]
        if cid in seen:
            continue
        seen.add(cid)
        doc = comp["docente"]
        if not doc:
            continue
        curso = comp["seccion"]["curso"]
        key = (doc["nombre"], doc.get("departamento", "—"), curso["nombre"])
        if key not in carga:
            carga[key] = {"T": 0, "P": 0, "L": 0, "G": 0}
        carga[key][comp["tipo"]] = comp["horas_semanales"]

    data_rows: list = sorted(
        [
            {
                "docente": k[0], "dpto": k[1], "curso": k[2],
                "T": v["T"], "P": v["P"], "L": v["L"], "G": v["G"],
                "total": v["T"] + v["P"] + v["L"] + v["G"],
            }
            for k, v in carga.items()
        ],
        key=lambda r: r["docente"],
    )

    # Filas en blanco para completar el formato oficial (mínimo 13)
    while len(data_rows) < 13:
        data_rows.append(None)

    # Asignar un color pastel por departamento
    depts = sorted({r["dpto"] for r in data_rows if r})
    dept_color = {d: _DEPT_PALETTE[i % len(_DEPT_PALETTE)] for i, d in enumerate(depts)}

    # ── Meta del semestre ─────────────────────────────────────────────────────
    parts = semestre.codigo.split("-")
    año, sem_num = (parts[0], parts[1]) if len(parts) == 2 else (semestre.codigo, "")
    ciclo_romano = CICLO_ROMANO.get(ciclo_num, str(ciclo_num))
    secciones_str = (
        ", ".join(sorted({b["componente"]["seccion"]["letra"] for b in bloques})) or "—"
    )

    # ── Encabezado institucional ──────────────────────────────────────────────
    y = _PH - 22

    c.setFillColorRGB(0, 0, 0)
    c.setFont("Helvetica-Bold", 10)
    c.drawCentredString(_PW / 2, y, "UNIVERSIDAD NACIONAL DE TRUJILLO")
    y -= 14
    c.setFont("Helvetica-Bold", 9)
    c.drawCentredString(_PW / 2, y, "FACULTAD DE INGENIERÍA")
    y -= 12
    c.setFont("Helvetica", 8)
    c.drawCentredString(_PW / 2, y, "TRUJILLO")
    y -= 10

    c.setStrokeColorRGB(0.20, 0.20, 0.20)
    c.setLineWidth(0.8)
    c.line(ML, y, _PW - MR, y)
    y -= 12

    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(ML, y, "ESCUELA: INGENIERÍA DE SISTEMAS")
    y -= 11
    c.drawString(ML, y, f"CICLO: {ciclo_romano}")
    c.drawString(ML + 180, y, f"SECCIÓN: {secciones_str}")
    y -= 11
    c.drawString(ML, y, f"AÑO ACADÉMICO: {año}")
    c.drawString(ML + 180, y, f"SEMESTRE: {sem_num}")
    y -= 11
    c.drawString(ML, y, f"Inicio del Ciclo: {semestre.fecha_inicio.strftime('%d/%m/%Y')}")
    c.drawString(ML + 230, y, f"Término Ciclo: {semestre.fecha_fin.strftime('%d/%m/%Y')}")
    y -= 16

    c.setFont("Helvetica-Bold", 9)
    c.drawCentredString(_PW / 2, y, "DISTRIBUCIÓN DE CARGA DOCENTE")
    y -= 14

    # ── Tabla ─────────────────────────────────────────────────────────────────
    # Anchos de columna; el último (DEPARTAMENTO) toma el espacio restante
    CW = [20, 133, 137, 22, 22, 22, 22, 40, 0]
    CW[8] = AW - sum(CW[:8])

    COLS = ["Nº", "PROFESOR", "ASIGNATURA", "T", "P", "L", "G", "T. HORAS", "DEPARTAMENTO"]
    HDR_H, ROW_H = 22, 15

    YELLOW = (0.97, 0.95, 0.74)
    NAVY   = (0.13, 0.22, 0.46)

    # ── Encabezado de columnas ────────────────────────────────────────────────
    hdr_top = y
    x = ML
    for ci, (label, cw) in enumerate(zip(COLS, CW)):
        is_text_col = ci in (1, 2)
        bg = YELLOW if is_text_col else NAVY
        fc = (0.10, 0.10, 0.10) if is_text_col else (1.0, 1.0, 1.0)
        c.setFillColorRGB(*bg)
        c.rect(x, hdr_top - HDR_H, cw, HDR_H, fill=1, stroke=0)
        c.setFillColorRGB(*fc)
        c.setFont("Helvetica-Bold", 6.5 if ci == 7 else 7.5)
        c.drawCentredString(x + cw / 2, hdr_top - HDR_H / 2 - 3.5, label)
        x += cw

    # Borde exterior del header
    c.setStrokeColorRGB(0.20, 0.26, 0.48)
    c.setLineWidth(0.9)
    c.rect(ML, hdr_top - HDR_H, AW, HDR_H, fill=0, stroke=1)

    # Líneas internas verticales del header
    x = ML
    for cw in CW[:-1]:
        x += cw
        c.setStrokeColorRGB(0.55, 0.58, 0.68)
        c.setLineWidth(0.4)
        c.line(x, hdr_top, x, hdr_top - HDR_H)

    # ── Filas de datos ────────────────────────────────────────────────────────
    def _fmt(v: int) -> str:
        return str(v) if v else "—"

    row_y = hdr_top - HDR_H

    for i, row in enumerate(data_rows):
        bg = dept_color.get(row["dpto"], (1, 1, 1)) if row else (1.0, 1.0, 1.0)
        c.setFillColorRGB(*bg)
        c.rect(ML, row_y - ROW_H, AW, ROW_H, fill=1, stroke=0)

        if row:
            ty = row_y - ROW_H / 2 - 3
            c.setFillColorRGB(0.07, 0.07, 0.10)

            # Nº
            c.setFont("Helvetica-Bold", 7.5)
            c.drawCentredString(ML + CW[0] / 2, ty, str(i + 1))

            # PROFESOR
            c.setFont("Helvetica", 7)
            px = ML + CW[0]
            c.drawString(px + 2, ty, _trunc(row["docente"], CW[1] - 4, 7))

            # ASIGNATURA
            px += CW[1]
            c.drawString(px + 2, ty, _trunc(row["curso"], CW[2] - 4, 7))

            # T P L G T.HORAS (centrados)
            px += CW[2]
            for key, cw in zip(["T", "P", "L", "G", "total"], CW[3:8]):
                c.drawCentredString(px + cw / 2, ty, _fmt(row[key]))
                px += cw

            # DEPARTAMENTO
            c.drawString(px + 2, ty, _trunc(row["dpto"], CW[8] - 4, 7))

        # Borde de la fila y líneas internas verticales
        c.setStrokeColorRGB(0.55, 0.55, 0.65)
        c.setLineWidth(0.3)
        c.rect(ML, row_y - ROW_H, AW, ROW_H, fill=0, stroke=1)
        x = ML
        for cw in CW[:-1]:
            x += cw
            c.line(x, row_y, x, row_y - ROW_H)

        row_y -= ROW_H

    # Borde exterior de toda la tabla (más grueso)
    total_h = HDR_H + ROW_H * len(data_rows)
    c.setStrokeColorRGB(0.18, 0.23, 0.44)
    c.setLineWidth(1.0)
    c.rect(ML, hdr_top - total_h, AW, total_h, fill=0, stroke=1)

    # ── Pie de página ─────────────────────────────────────────────────────────
    c.setFont("Helvetica", 6)
    c.setFillColorRGB(0.50, 0.50, 0.50)
    c.drawCentredString(
        _PW / 2, 12,
        "Sistema de Generación de Horarios  ·  Escuela de Ingeniería de Sistemas  ·  Universidad Nacional de Trujillo",
    )


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/ciclo/{ciclo_num}")
async def pdf_ciclo(
    ciclo_num: int,
    semestre_id: int = Query(...),
    user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """PDF con la grilla del ciclo + tabla de carga docente."""
    sem_res = await db.execute(select(Semestre).where(Semestre.id == semestre_id))
    semestre = sem_res.scalar_one_or_none()
    if not semestre:
        raise HTTPException(status_code=404, detail="Semestre no encontrado")

    bloques = await _get_bloques_db(db, semestre_id, ciclo=ciclo_num)
    if not bloques:
        raise HTTPException(status_code=404, detail=f"No hay bloques para el ciclo {ciclo_num}")

    num_romano = CICLO_ROMANO.get(ciclo_num, str(ciclo_num))
    title = f"Horario de Clases — Ciclo {num_romano}"
    subtitle = "Ingeniería de Sistemas  ·  Facultad de Ingeniería"

    buf = BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=landscape(A4))

    # Página 1: grilla del horario
    _draw_page(c, bloques, title, subtitle, semestre.codigo)
    c.showPage()

    # Página 2: tabla de carga docente
    _draw_carga_page(c, bloques, ciclo_num, semestre)
    c.showPage()

    c.save()
    buf.seek(0)

    filename = f"horario_ciclo{ciclo_num}_{semestre.codigo}.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/docente/{docente_id}")
async def pdf_docente(
    docente_id: int,
    semestre_id: int = Query(...),
    user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """PDF con el horario personal del docente."""
    sem_res = await db.execute(select(Semestre).where(Semestre.id == semestre_id))
    semestre = sem_res.scalar_one_or_none()
    if not semestre:
        raise HTTPException(status_code=404, detail="Semestre no encontrado")

    doc_res = await db.execute(select(Docente).where(Docente.id == docente_id))
    docente = doc_res.scalar_one_or_none()
    if not docente:
        raise HTTPException(status_code=404, detail="Docente no encontrado")

    bloques = await _get_bloques_db(db, semestre_id, docente_id=docente_id)
    if not bloques:
        raise HTTPException(status_code=404, detail="No hay bloques para este docente")

    title = f"Horario Personal — {docente.nombre_completo}"
    subtitle = "Ingeniería de Sistemas  ·  Facultad de Ingeniería"

    buf = BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=landscape(A4))
    _draw_page(c, bloques, title, subtitle, semestre.codigo)
    c.showPage()
    c.save()
    buf.seek(0)

    safe_name = docente.nombre_completo.replace(",", "").replace(" ", "_")[:30]
    filename = f"horario_{safe_name}_{semestre.codigo}.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/completo")
async def pdf_completo(
    semestre_id: int = Query(...),
    user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """PDF completo: grilla + tabla de carga por cada ciclo con bloques."""
    sem_res = await db.execute(select(Semestre).where(Semestre.id == semestre_id))
    semestre = sem_res.scalar_one_or_none()
    if not semestre:
        raise HTTPException(status_code=404, detail="Semestre no encontrado")

    buf = BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=landscape(A4))

    pages_drawn = 0
    for ciclo_num in range(1, 11):
        bloques = await _get_bloques_db(db, semestre_id, ciclo=ciclo_num)
        if not bloques:
            continue
        num_romano = CICLO_ROMANO.get(ciclo_num, str(ciclo_num))

        # Grilla del ciclo
        c.setPageSize(landscape(A4))
        _draw_page(
            c,
            bloques,
            f"Horario de Clases — Ciclo {num_romano}",
            "Ingeniería de Sistemas  ·  Facultad de Ingeniería",
            semestre.codigo,
        )
        c.showPage()

        # Tabla de carga docente del ciclo
        _draw_carga_page(c, bloques, ciclo_num, semestre)
        c.showPage()

        pages_drawn += 1

    if pages_drawn == 0:
        raise HTTPException(status_code=404, detail="No hay horario generado para este semestre")

    c.save()
    buf.seek(0)

    filename = f"horario_completo_{semestre.codigo}.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ── PDF Declaración de Carga Horaria ──────────────────────────────────────
# Se importa aquí (al final) para evitar import circular con declaracion_carga_routes.

from app.models import (
    ActividadNoLectiva, ComponenteAProgramar, Curso, DeclaracionCargaHoraria,
    GrupoLab, Seccion,
)
from app.models.enums import EstadoDeclaracionEnum, RoleEnum  # noqa: E402


def _draw_declaracion_carga(
    c: rl_canvas.Canvas,
    declaracion: DeclaracionCargaHoraria,
    docente: Docente,
    componentes: list,
    actividades: list,
) -> None:
    """Dibuja el Formato N° 1 de la UNT: Declaración de Carga Horaria."""
    from datetime import date as _date
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph
    from reportlab.lib.enums import TA_JUSTIFY, TA_LEFT

    c.setPageSize(A4)
    ML, MR = 35.0, 35.0
    AW = _PW - ML - MR

    y = _PH - 40

    c.setFillColorRGB(0, 0, 0)
    c.setFont("Helvetica-Bold", 12)
    c.drawCentredString(_PW / 2, y, "FORMATO N° 1")
    y -= 14
    c.drawCentredString(_PW / 2, y, "DECLARACION DE CARGA HORARIA ASIGNADA")
    y -= 25

    # ── Datos del docente ─────────────────────────────────────────────────
    c.setFont("Helvetica", 10)
    c.drawString(ML, y, "I. DATOS SOBRE LA SITUACION DEL PROFESOR:")
    y -= 15
    
    # Cuadro datos
    c.setFont("Helvetica", 9)
    c.drawString(ML + 10, y, "FACULTAD:")
    c.setFillColorRGB(0.92, 0.92, 0.92)
    c.rect(ML + 90, y - 3, AW - 90, 12, fill=1, stroke=0)
    c.setFillColorRGB(0, 0, 0)
    c.drawCentredString(ML + 90 + (AW - 90) / 2, y, "Ingeniería")
    y -= 15
    
    c.drawString(ML + 10, y, "DPTO. ACADEMICO:")
    c.setFillColorRGB(0.92, 0.92, 0.92)
    c.rect(ML + 110, y - 3, AW - 110, 12, fill=1, stroke=0)
    c.setFillColorRGB(0, 0, 0)
    c.drawCentredString(ML + 110 + (AW - 110) / 2, y, "Dpto. de Ingeniería de Sistemas")
    y -= 20

    # Tabla cabecera
    c.setLineWidth(0.8)
    col_w = [AW * 0.45, AW * 0.15, AW * 0.15, AW * 0.25]
    c.rect(ML, y - 24, AW, 24, stroke=1, fill=0)
    c.line(ML, y - 12, ML + AW, y - 12)
    x = ML
    for cw in col_w[:-1]:
        x += cw
        c.line(x, y, x, y - 24)
        
    c.setFont("Helvetica-Bold", 8)
    c.drawString(ML + 5, y - 10, "NOMBRE COMPLETO")
    c.drawCentredString(ML + col_w[0] + col_w[1]/2, y - 10, "CONDICION")
    c.drawCentredString(ML + col_w[0] + col_w[1] + col_w[2]/2, y - 10, "CATEGORIA")
    c.drawCentredString(ML + col_w[0] + col_w[1] + col_w[2] + col_w[3]/2, y - 10, "MODALIDAD")
    
    c.setFont("Helvetica", 8)
    c.drawString(ML + 5, y - 22, docente.nombre_completo.upper())
    c.drawCentredString(ML + col_w[0] + col_w[1]/2, y - 22, docente.tipo.value.capitalize())
    c.drawCentredString(ML + col_w[0] + col_w[1] + col_w[2]/2, y - 22, docente.categoria.value.capitalize() if docente.categoria else "—")
    c.drawCentredString(ML + col_w[0] + col_w[1] + col_w[2] + col_w[3]/2, y - 22, f"{docente.regimen.value} {declaracion.horas_segun_regimen} H")
    y -= 24
    
    # Fila Año académico
    c.rect(ML, y - 16, AW, 16, stroke=1, fill=0)
    c.drawString(ML + 5, y - 11, f"AÑO ACADEMICO:   2026")
    c.drawString(ML + 120, y - 11, f"CICLO(SEM):   I")
    c.drawString(ML + 300, y - 11, f"INICIO: 06/07/2026  -  FINAL: 23/10/2026")
    y -= 25

    # ── 1. TRABAJO LECTIVO ────────────────────────────────────────────────
    c.rect(ML, y - 14, AW, 14, stroke=1, fill=0)
    c.drawString(ML + 5, y - 10, "1. TRABAJO LECTIVO.- Datos completos y con claridad")
    y -= 14

    cols_lect = [35, 150, 25, 65, 20, 20, 25, 30, 30, 30, 0]
    cols_lect[10] = AW - sum(cols_lect[:10])
    col_labels_lect = ["CODIGO", "NOMBRE DEL CURSO", "CUR.", "ESCUELA PROF.", "CIC.", "SEC.", "N° AL.", "H.T.", "H.P.", "H.L.", "Total"]
    HDR_H = 14
    
    x = ML
    for ci, (label, cw) in enumerate(zip(col_labels_lect, cols_lect)):
        c.setFont("Helvetica", 7.5)
        c.drawCentredString(x + cw / 2, y - HDR_H / 2 - 2, label)
        c.rect(x, y - HDR_H, cw, HDR_H, stroke=1, fill=0)
        x += cw
    y -= HDR_H

    ROW_H = 14
    for comp in componentes:
        x = ML
        c.setFont("Helvetica", 7)
        c.drawCentredString(x + cols_lect[0]/2, y - ROW_H/2 - 2, str(comp["id"]))
        x += cols_lect[0]
        c.drawString(x + 2, y - ROW_H/2 - 2, _trunc(comp["curso_nombre"].upper(), cols_lect[1] - 4, 7))
        x += cols_lect[1]
        c.drawCentredString(x + cols_lect[2]/2, y - ROW_H/2 - 2, "OB")
        x += cols_lect[2]
        c.drawCentredString(x + cols_lect[3]/2, y - ROW_H/2 - 2, "Ing. Sistemas")
        x += cols_lect[3]
        c.drawCentredString(x + cols_lect[4]/2, y - ROW_H/2 - 2, str(comp["ciclo"]))
        x += cols_lect[4]
        c.drawCentredString(x + cols_lect[5]/2, y - ROW_H/2 - 2, comp["seccion_letra"])
        x += cols_lect[5]
        c.drawCentredString(x + cols_lect[6]/2, y - ROW_H/2 - 2, "40")
        x += cols_lect[6]
        
        tipo_h = {"T": "0 x 0", "P": "0 x 0", "L": "0 x 0"}
        grupos = comp.get("grupo_numero") or 1
        h_base = comp["horas_semanales"] / grupos if grupos else comp["horas_semanales"]
        tipo_h[comp["tipo"]] = f"{int(h_base)} x {int(grupos)}"
        
        c.drawCentredString(x + cols_lect[7]/2, y - ROW_H/2 - 2, tipo_h["T"])
        x += cols_lect[7]
        c.drawCentredString(x + cols_lect[8]/2, y - ROW_H/2 - 2, tipo_h["P"])
        x += cols_lect[8]
        c.drawCentredString(x + cols_lect[9]/2, y - ROW_H/2 - 2, tipo_h["L"])
        x += cols_lect[9]
        c.drawCentredString(x + cols_lect[10]/2, y - ROW_H/2 - 2, str(comp["horas_semanales"]))
        
        # Draw borders
        tx = ML
        for cw in cols_lect:
            c.rect(tx, y - ROW_H, cw, ROW_H, stroke=1, fill=0)
            tx += cw
        y -= ROW_H

    # ── RUBROS FIJOS (2 al 10) ────────────────────────────────────────────
    # Mapearemos las actividades que trajo el usuario a las secciones
    act_dict = {a["tipo"]: a for a in actividades}
    otras_acts = [a for a in actividades if a["tipo"] == "otras"]

    style_rubro = ParagraphStyle(name='Rubro', fontName='Helvetica', fontSize=8, leading=10, alignment=TA_LEFT)
    
    def draw_rubro(number, title, content_lines, value):
        nonlocal y
        # Calculate height needed
        text = f"<b>{number}. {title}:</b> {content_lines}"
        p = Paragraph(text, style_rubro)
        w, h = p.wrap(AW - 40, 100)
        row_h = max(h + 6, 18)
        
        c.rect(ML, y - row_h, AW - 40, row_h, stroke=1, fill=0)
        c.rect(ML + AW - 40, y - row_h, 40, row_h, stroke=1, fill=0)
        p.drawOn(c, ML + 3, y - row_h + 3 + (row_h - h)/2)
        
        c.setFont("Helvetica", 9)
        val_str = str(value) if value else "0"
        c.drawCentredString(ML + AW - 20, y - row_h/2 - 3, val_str)
        y -= row_h

    # 2. Preparacion (auto calculado a menos que este en "otras")
    prep_val = sum(a["horas_semanales"] for a in otras_acts if "preparacion" in a["descripcion"].lower())
    if prep_val == 0:
        prep_val = int(declaracion.horas_lectivas * 0.5) # Regla heuristica Max 50%
    draw_rubro("2", "PREPARACION Y EVALUACION", "(Max 50% de Trabajo Lectivo)", prep_val)

    # 3. Consejeria (Tutoria)
    tutoria = act_dict.get("tutoria")
    tut_desc = tutoria["descripcion"] if tutoria else "Señalar número de alumnos y el ciclo académico con los que se desarrolla."
    tut_h = tutoria["horas_semanales"] if tutoria else 0
    draw_rubro("3", "CONSEJERIA", tut_desc, tut_h)

    # 4. Investigacion
    inv = act_dict.get("investigacion")
    inv_desc = inv["descripcion"] if inv else "Consignar el N° de inscripción, código, nombre y duración del proyecto."
    inv_h = inv["horas_semanales"] if inv else 0
    draw_rubro("4", "INVESTIGACION", inv_desc, inv_h)

    # 5. Capacitacion
    cap = act_dict.get("capacitacion")
    cap_desc = cap["descripcion"] if cap else "Señale lo referente a este rubro en el marco de los planes de cada Facultad."
    cap_h = cap["horas_semanales"] if cap else 0
    draw_rubro("5", "CAPACITACION", cap_desc, cap_h)

    # 6 y 7. Administrativa/Gobierno
    adm = act_dict.get("administrativa")
    adm_desc = adm["descripcion"] if adm else "Si desempeña cargo indique."
    adm_h = adm["horas_semanales"] if adm else 0
    draw_rubro("6", "ACTIVIDADES DE GOBIERNO", "Si desempeña cargo indique.", 0)
    draw_rubro("7", "ACTIVIDADES DE ADMINISTRACION", adm_desc, adm_h)

    # 8. Asesoria
    ase = next((a for a in otras_acts if "asesoria" in a["descripcion"].lower()), None)
    ase_desc = ase["descripcion"] if ase else "Indicar el número de Resolución Decanal, precisando nombre y duración."
    ase_h = ase["horas_semanales"] if ase else 0
    draw_rubro("8", "ASESORIA DE TESIS, EXAMENES PROFESIONALES Y EXPERIENCIA PROFESIONAL", ase_desc, ase_h)

    # 9. Responsabilidad Social
    proy = act_dict.get("proyeccion_social")
    proy_desc = proy["descripcion"] if proy else "Señalar actividad, proyecto programa a ejecutarse en beneficio de la comunidad."
    proy_h = proy["horas_semanales"] if proy else 0
    draw_rubro("9", "RESPONSABILIDAD SOCIAL UNIVERSITARIA", proy_desc, proy_h)

    # 10. Comites
    com = next((a for a in otras_acts if "comite" in a["descripcion"].lower() or "comision" in a["descripcion"].lower()), None)
    com_desc = com["descripcion"] if com else "Consignar el número de Resolución autoritativa indicando el lapso de vigencia."
    com_h = com["horas_semanales"] if com else 0
    draw_rubro("10", "COMITES TECNICOS Y COMISIONES", com_desc, com_h)

    # TOTAL
    c.rect(ML, y - 16, AW - 40, 16, stroke=1, fill=0)
    c.rect(ML + AW - 40, y - 16, 40, 16, stroke=1, fill=0)
    c.setFont("Helvetica-Bold", 9)
    c.drawRightString(ML + AW - 45, y - 11, "TOTAL")
    c.drawCentredString(ML + AW - 20, y - 11, str(declaracion.horas_totales))
    y -= 30

    # ── Firmas ────────────────────────────────────────────────────────────
    hoy = _date.today()
    meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]
    c.setFont("Helvetica", 9)
    c.drawRightString(_PW - MR - 40, y, f"Trujillo, {hoy.day} de {meses[hoy.month-1]} del {hoy.year}")
    y -= 50

    c.setLineWidth(0.5)
    
    # Firma 1
    c.line(ML + 20, y, ML + 180, y)
    c.drawCentredString(ML + 100, y - 12, "Firma del Profesor")
    
    # Firma 2
    y -= 40
    c.line(ML + 20, y, ML + 180, y)
    c.drawCentredString(ML + 100, y - 12, "Firma del Director de Dpto.")

    # Firma 3 (Derecha)
    c.line(_PW - MR - 180, y, _PW - MR - 20, y)
    c.drawCentredString(_PW - MR - 100, y - 12, "V° B° DECANO FAC.")


@router.get("/declaracion-carga/{declaracion_id}")
async def pdf_declaracion_carga(
    declaracion_id: int,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """PDF formato oficial de Declaración de Carga Horaria."""
    stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.id == declaracion_id,
    )
    declaracion = (await db.execute(stmt)).scalar_one_or_none()
    if not declaracion:
        raise HTTPException(status_code=404, detail="Declaración no encontrada")

    # Permisos: el propio docente o el director de escuela
    if current_user.role not in (RoleEnum.director_escuela, RoleEnum.admin):
        if current_user.docente_id != declaracion.docente_id:
            raise HTTPException(status_code=403, detail="Sin acceso a esta declaración")

    doc_res = await db.execute(select(Docente).where(Docente.id == declaracion.docente_id))
    docente = doc_res.scalar_one_or_none()
    if not docente:
        raise HTTPException(status_code=404, detail="Docente no encontrado")

    # Carga lectiva del docente en el semestre
    stmt2 = (
        select(ComponenteAProgramar, Seccion, Curso)
        .join(Seccion, ComponenteAProgramar.seccion_id == Seccion.id)
        .join(Curso, Seccion.curso_id == Curso.id)
        .where(
            ComponenteAProgramar.docente_id == declaracion.docente_id,
            Seccion.semestre_id == declaracion.semestre_id,
        )
        .order_by(Curso.ciclo, Curso.nombre, ComponenteAProgramar.tipo)
    )
    rows = (await db.execute(stmt2)).all()
    componentes = []
    for comp, sec, curso in rows:
        grupo_numero = None
        if comp.grupo_lab_id:
            g_res = await db.execute(
                select(GrupoLab).where(GrupoLab.id == comp.grupo_lab_id)
            )
            g = g_res.scalar_one_or_none()
            if g:
                grupo_numero = g.numero
        componentes.append({
            "id": comp.id,
            "curso_nombre": curso.nombre,
            "ciclo": curso.ciclo,
            "seccion_letra": sec.letra,
            "tipo": comp.tipo.value,
            "horas_semanales": comp.horas_semanales,
            "grupo_numero": grupo_numero,
        })

    # Actividades no lectivas
    stmt3 = (
        select(ActividadNoLectiva)
        .where(ActividadNoLectiva.declaracion_id == declaracion.id)
        .order_by(ActividadNoLectiva.created_at)
    )
    acts = (await db.execute(stmt3)).scalars().all()
    actividades = [
        {
            "id": a.id,
            "tipo": a.tipo.value,
            "descripcion": a.descripcion,
            "horas_semanales": a.horas_semanales,
        }
        for a in acts
    ]

    buf = BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    _draw_declaracion_carga(c, declaracion, docente, componentes, actividades)
    c.showPage()
    c.save()
    buf.seek(0)

    safe_name = docente.nombre_completo.replace(",", "").replace(" ", "_")[:30]
    filename = f"declaracion_carga_{safe_name}.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )

@router.get("/mis-formatos")
async def pdf_mis_formatos(
    semestre_id: int = Query(...),
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Genera el PDF oficial de 2 páginas para el docente:
    Página 1: Declaración de Carga Horaria (Lectiva y No Lectiva).
    Página 2: Declaración Jurada (Formatos N° 2 de la UNT).
    """
    if current_user.role != RoleEnum.docente or not current_user.docente_id:
        raise HTTPException(status_code=403, detail="Solo para docentes")

    # Obtener declaración del semestre
    stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.docente_id == current_user.docente_id,
        DeclaracionCargaHoraria.semestre_id == semestre_id,
    )
    declaracion = (await db.execute(stmt)).scalar_one_or_none()
    if not declaracion:
        raise HTTPException(status_code=404, detail="No has generado tu declaración de carga horaria aún.")

    doc_res = await db.execute(select(Docente).where(Docente.id == declaracion.docente_id))
    docente = doc_res.scalar_one_or_none()
    if not docente:
        raise HTTPException(status_code=404, detail="Docente no encontrado")

    # Carga lectiva del docente en el semestre
    stmt2 = (
        select(ComponenteAProgramar, Seccion, Curso)
        .join(Seccion, ComponenteAProgramar.seccion_id == Seccion.id)
        .join(Curso, Seccion.curso_id == Curso.id)
        .where(
            ComponenteAProgramar.docente_id == declaracion.docente_id,
            Seccion.semestre_id == declaracion.semestre_id,
        )
        .order_by(Curso.ciclo, Curso.nombre, ComponenteAProgramar.tipo)
    )
    rows = (await db.execute(stmt2)).all()
    componentes = []
    for comp, sec, curso in rows:
        grupo_numero = None
        if comp.grupo_lab_id:
            g_res = await db.execute(
                select(GrupoLab).where(GrupoLab.id == comp.grupo_lab_id)
            )
            g = g_res.scalar_one_or_none()
            if g:
                grupo_numero = g.numero
        componentes.append({
            "id": comp.id,
            "curso_nombre": curso.nombre,
            "ciclo": curso.ciclo,
            "seccion_letra": sec.letra,
            "tipo": comp.tipo.value,
            "horas_semanales": comp.horas_semanales,
            "grupo_numero": grupo_numero,
        })

    # Actividades no lectivas
    stmt3 = (
        select(ActividadNoLectiva)
        .where(ActividadNoLectiva.declaracion_id == declaracion.id)
        .order_by(ActividadNoLectiva.created_at)
    )
    acts = (await db.execute(stmt3)).scalars().all()
    actividades = [
        {
            "id": a.id,
            "tipo": a.tipo.value,
            "descripcion": a.descripcion,
            "horas_semanales": a.horas_semanales,
        }
        for a in acts
    ]

    buf = BytesIO()
    c = rl_canvas.Canvas(buf, pagesize=A4)
    
    # PÁGINA 1: Carga Horaria
    _draw_declaracion_carga(c, declaracion, docente, componentes, actividades)
    c.showPage()
    
    # PÁGINA 2: Declaración Jurada (Formatos N° 2)
    _draw_declaracion_jurada(c, docente)
    c.showPage()
    
    c.save()
    buf.seek(0)

    safe_name = docente.nombre_completo.replace(",", "").replace(" ", "_")[:30]
    filename = f"formatos_oficiales_{safe_name}.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _draw_declaracion_jurada(c: rl_canvas.Canvas, docente: Docente) -> None:
    """Dibuja el Formato N° 2: Declaración Jurada."""
    from datetime import date as _date
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import Paragraph
    from reportlab.lib.enums import TA_JUSTIFY, TA_CENTER

    c.setPageSize(A4)
    ML, MR = 40.0, 40.0
    AW = _PW - ML - MR
    y = _PH - 40

    c.setFillColorRGB(0, 0, 0)
    c.setFont("Helvetica-Bold", 11)
    c.drawCentredString(_PW / 2, y, "FORMATO N° 2")
    y -= 14
    c.drawCentredString(_PW / 2, y, "DECLARACION JURADA DE NO ESTAR INCURSO EN CAUSALES")
    y -= 12
    c.drawCentredString(_PW / 2, y, "DE INCOMPATIBILIDAD O IMPEDIMENTO LABORAL")
    y -= 30

    styleN = ParagraphStyle(name='Normal', fontName='Helvetica', fontSize=9, leading=14, alignment=TA_JUSTIFY)
    styleB = ParagraphStyle(name='Bold', fontName='Helvetica-Bold', fontSize=9, leading=14, alignment=TA_JUSTIFY)
    
    # Texto 1
    t1 = (f"Yo, <b>{docente.nombre_completo}</b> identificado con DNI. Nro <b>{docente.dni}</b> con Código IBM Nro ______ del "
          f"Departamento Académico Dpto. de Ingeniería de Sistemas Facultad de Ingeniería; en el marco del programa de "
          f"Homologación de la remuneración de los docentes universitarios, dispuesto por el D.U. Nro 033-2006 y D.S. Nro "
          f"019-2006-EF, DECLARO BAJO JURAMENTO Y EN HONOR A LA VERDAD, que:")
    
    p1 = Paragraph(t1, styleN)
    w, h = p1.wrap(AW, y)
    y -= h
    p1.drawOn(c, ML, y)
    y -= 10
    
    t2 = ("NO ESTOY INCURSO en causales de incompatibilidad laboral y NO TENGO impedimento para ejercer la docencia en "
          "la Universidad Nacional de Trujillo, de conformidad con lo previsto en el capitulo VII de las Incompatibilidades e "
          "Impedimentos, del Titulo VI: Los Profesores, del Estatuto Institucional vigente.")
    p2 = Paragraph(t2, styleN)
    w, h = p2.wrap(AW, y)
    y -= h
    p2.drawOn(c, ML, y)
    y -= 10
    
    t3 = (f"Soy docente {docente.tipo.value.capitalize()}, a {docente.regimen.value} y NO desempeño cargo público o privado en horas que coincidan con "
          f"el horario establecido en la Universidad Nacional de Trujillo (De conformidad con los articulos 270ro y 277ro del Estatuto "
          f"Institucional vigente).")
    p3 = Paragraph(t3, styleN)
    w, h = p3.wrap(AW, y)
    y -= h
    p3.drawOn(c, ML, y)
    y -= 10
    
    t4 = ("EN CASO DE FALTAR A LA VERDAD ME SOMETO A LAS SANCIONES QUE SEAN APLICABLES DE "
          "ACUERDO A LEY; ASIMISMO, DE ENCONTRARME INCURSO EN SITUACION DE INCOMPATIBILIDAD O "
          "IMPEDIMENTO PARA EJERCER LA DOCENCIA EN LA U.N.T., ME SOMETO A LAS SANCIONES PREVISTAS "
          "POR SU ESTATUTO, "
          "Y AUTORIZO AL FUNCIONARIO COMPETENTE DISPONGA EL DESCUENTO DE MI PLANILLA DE HABERES, "
          "DEL MONTO QUE LA UNIDAD DE REMUNERACIONES LIQUIDE COMO PAGOS INDEBIDOS POR EL LAPSO "
          "DE TIEMPO LABORADO ILEGALMENTE.")
    p4 = Paragraph(t4, styleN)
    w, h = p4.wrap(AW, y)
    y -= h
    p4.drawOn(c, ML, y)
    y -= 25

    # Firma 1
    c.setFont("Helvetica", 9)
    meses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"]
    hoy = _date.today()
    fecha_str = f"Trujillo, {hoy.day} de {meses[hoy.month-1]} del {hoy.year}"
    c.drawRightString(_PW - MR, y, fecha_str)
    y -= 40
    
    c.setLineWidth(0.5)
    c.line(_PW/2 - 80, y, _PW/2 + 80, y)
    y -= 12
    c.drawCentredString(_PW/2, y, "FIRMA DEL DECLARANTE")
    y -= 12
    c.drawCentredString(_PW/2, y, f"DNI: {docente.dni}")
    
    y -= 40
    # Separador
    c.setStrokeColorRGB(0.7, 0.7, 0.7)
    c.line(ML, y, _PW - MR, y)
    y -= 25

    # Parte 2: Sedes Descentralizadas
    c.setFont("Helvetica-Bold", 10)
    c.drawCentredString(_PW / 2, y, "DECLARACION JURADA DE LOS DOCENTES QUE PRESTAN SERVICIOS EN SEDES")
    y -= 12
    c.drawCentredString(_PW / 2, y, "DESCENTRALIZADAS")
    y -= 20
    
    t5 = (f"Yo, <b>{docente.nombre_completo}</b> identificado con DNI. Nro <b>{docente.dni}</b> con Código IBM Nro ______ del "
          f"Departamento Académico Dpto. de Ingeniería de Sistemas Facultad de Ingeniería; en el marco del reglamento de "
          f"funcionamiento de Sedes Descentralizadas (RCU Nro 072 CU-COG-2005/UNT) y la Directiva Nro 01-2007-VAC/UNT "
          f"sobre Racionalización Académica del Personal Docentes que labora en las Sedes descentralizadas (R.C.U. Nro "
          f"576-2007/UNT) DECLARO BAJO JURAMENTO Y EN HONOR A LA VERDAD QUE:")
    p5 = Paragraph(t5, styleN)
    w, h = p5.wrap(AW, y)
    y -= h
    p5.drawOn(c, ML, y)
    y -= 10
    
    t6 = ("<b>EN MI PRESTACION DE SERVICIOS EN SEDES DESCENTRALIZADAS NO ESTOY INCURSO EN "
          "INCOMPATIBILIDAD HORARIA NI CONTRAVENGO LA SIGUIENTE NORMATIVIDAD INSTITUCIONAL:</b><br/>"
          "• Los docentes ordinarios a Dedicación Exclusiva y Tiempo Completo solo pueden tener carga horaria máxima de diez (10) horas semanales.<br/>"
          "• Los docentes que ejercen cargos académicos y administrativos directivos pueden asumir carga máxima de 05 horas semanales, en forma excepcional.<br/>"
          "• Los docentes que ejercen cargo de Decano o Director de Postgrado y aquellos en Centros de Producción no pueden asumir carga horaria en Sedes.<br/>"
          "• Los docentes beneficiados con becas de estudio solo pueden tener carga horaria máxima de tres (03) horas semanales.<br/>"
          "• El desarrollo de la carga en sede descentralizada no puede interferir con la carga asignada en la Sede Central.<br/>"
          "• Los docentes que asumen carga horaria en una Sede no pueden asumir labores durante el mismo periodo en otra Sede.")
    p6 = Paragraph(t6, ParagraphStyle(name='List', fontName='Helvetica', fontSize=8.5, leading=11, alignment=TA_JUSTIFY))
    w, h = p6.wrap(AW, y)
    y -= h
    p6.drawOn(c, ML, y)
    y -= 10
    
    t7 = ("En caso de faltar a la verdad así como de incurrir en incompatibilidad horaria contraviniendo los dispositivos pre-citados me "
          "avengo a las sanciones que correspondan, y autorizo al funcionario competente disponga el descuento del pago por mis servicios en Sedes Descentralizadas, "
          "conforme al monto que la unidad de remuneraciones liquide como pago indebido por el periodo ilegalmente laborado.")
    p7 = Paragraph(t7, styleN)
    w, h = p7.wrap(AW, y)
    y -= h
    p7.drawOn(c, ML, y)
    y -= 25

    # Firma 2
    c.setFont("Helvetica", 9)
    c.drawRightString(_PW - MR, y, fecha_str)
    y -= 40
    
    c.setStrokeColorRGB(0, 0, 0)
    c.line(_PW/2 - 80, y, _PW/2 + 80, y)
    y -= 12
    c.drawCentredString(_PW/2, y, "FIRMA DEL DECLARANTE")
    y -= 12
    c.drawCentredString(_PW/2, y, f"DNI: {docente.dni}")
    
    y -= 20
    c.setFont("Helvetica-Oblique", 7.5)
    c.drawCentredString(_PW/2, y, "Nota: Los docentes deben suscribir de forma obligatoria el presente formato para prestar servicios en cada Sede Descentralizada.")

