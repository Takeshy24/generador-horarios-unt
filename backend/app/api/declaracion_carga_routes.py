"""
Endpoints REST para Declaración de Carga Horaria.

Docente:
  GET    /api/declaracion-carga/me?semestre_id
  GET    /api/declaracion-carga/me/resumen?semestre_id
  POST   /api/declaracion-carga/me/actividades
  PATCH  /api/declaracion-carga/me/actividades/{actividad_id}
  DELETE /api/declaracion-carga/me/actividades/{actividad_id}
  POST   /api/declaracion-carga/me/enviar
  POST   /api/declaracion-carga/me/reabrir

Director de Escuela:
  GET    /api/declaracion-carga/escuela?semestre_id&estado
  GET    /api/declaracion-carga/escuela/{declaracion_id}
  POST   /api/declaracion-carga/escuela/{declaracion_id}/aprobar
  POST   /api/declaracion-carga/escuela/{declaracion_id}/rechazar

PDF (cualquier rol autenticado con acceso a la declaración):
  GET    /api/declaracion-carga/{declaracion_id}/pdf
"""

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth_routes import get_current_user
from app.core.constantes import horas_segun_regimen
from app.core.db import get_db
from app.models import (
    ActividadNoLectiva, ComponenteAProgramar, DeclaracionCargaHoraria,
    Docente, GrupoLab, Seccion, User,
)
from app.models.enums import (
    EstadoDeclaracionEnum, RoleEnum, TipoActividadNoLectivaEnum,
)

router = APIRouter(prefix="/declaracion-carga", tags=["declaracion-carga"])


# ── Helpers ─────────────────────────────────────────────────────────────────

async def _calcular_horas_lectivas(
    db: AsyncSession, docente_id: int, semestre_id: int,
) -> int:
    stmt = (
        select(func.coalesce(func.sum(ComponenteAProgramar.horas_semanales), 0))
        .join(Seccion, ComponenteAProgramar.seccion_id == Seccion.id)
        .where(
            ComponenteAProgramar.docente_id == docente_id,
            Seccion.semestre_id == semestre_id,
        )
    )
    return int((await db.execute(stmt)).scalar())


async def _calcular_horas_no_lectivas(
    db: AsyncSession, declaracion_id: int,
) -> int:
    stmt = (
        select(func.coalesce(func.sum(ActividadNoLectiva.horas_semanales), 0))
        .where(ActividadNoLectiva.declaracion_id == declaracion_id)
    )
    return int((await db.execute(stmt)).scalar())


async def _recalcular_totales(
    db: AsyncSession, declaracion: DeclaracionCargaHoraria,
) -> DeclaracionCargaHoraria:
    declaracion.horas_lectivas = await _calcular_horas_lectivas(
        db, declaracion.docente_id, declaracion.semestre_id,
    )
    declaracion.horas_no_lectivas = await _calcular_horas_no_lectivas(
        db, declaracion.id,
    )
    declaracion.horas_totales = declaracion.horas_lectivas + declaracion.horas_no_lectivas
    return declaracion


async def _get_or_create_declaracion(
    db: AsyncSession, docente: Docente, semestre_id: int,
) -> DeclaracionCargaHoraria:
    stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.docente_id == docente.id,
        DeclaracionCargaHoraria.semestre_id == semestre_id,
    )
    declaracion = (await db.execute(stmt)).scalar_one_or_none()
    if declaracion:
        return declaracion

    horas_regimen = horas_segun_regimen(docente.regimen.value)
    declaracion = DeclaracionCargaHoraria(
        docente_id=docente.id,
        semestre_id=semestre_id,
        estado=EstadoDeclaracionEnum.borrador,
        horas_segun_regimen=horas_regimen,
    )
    db.add(declaracion)
    await db.flush()
    await _recalcular_totales(db, declaracion)
    await db.commit()
    await db.refresh(declaracion)
    return declaracion


async def _docente_from_user(current_user: User, db: AsyncSession) -> Docente:
    if not current_user.docente_id:
        raise HTTPException(status_code=404, detail="Usuario sin docente asociado")
    stmt = select(Docente).where(Docente.id == current_user.docente_id)
    docente = (await db.execute(stmt)).scalar_one_or_none()
    if not docente:
        raise HTTPException(status_code=404, detail="Docente no encontrado")
    return docente


def _require_escuela(current_user: User) -> None:
    if current_user.role != RoleEnum.director_escuela:
        raise HTTPException(status_code=403, detail="Requiere rol Director de Escuela")


# ── Schemas Pydantic ───────────────────────────────────────────────────────

class ActividadOut(BaseModel):
    id: int
    tipo: str
    descripcion: str
    horas_semanales: int

    class Config:
        from_attributes = True


class DeclaracionOut(BaseModel):
    id: int
    docente_id: int
    semestre_id: int
    estado: str
    horas_lectivas: int
    horas_no_lectivas: int
    horas_segun_regimen: int
    horas_totales: int
    observaciones_docente: Optional[str] = None
    observaciones_escuela: Optional[str] = None
    fecha_envio: Optional[datetime] = None
    fecha_resolucion: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    actividades: List[ActividadOut] = []


class DeclaracionResumenOut(BaseModel):
    id: int
    estado: str
    horas_lectivas: int
    horas_no_lectivas: int
    horas_segun_regimen: int
    horas_totales: int
    docente_nombre: Optional[str] = None
    docente_regimen: Optional[str] = None


class ActividadCreate(BaseModel):
    tipo: str = Field(..., description="Tipo de actividad no lectiva")
    descripcion: str = Field(..., min_length=3, max_length=300)
    horas_semanales: int = Field(..., ge=1, le=40)


class ActividadUpdate(BaseModel):
    tipo: Optional[str] = None
    descripcion: Optional[str] = Field(default=None, min_length=3, max_length=300)
    horas_semanales: Optional[int] = Field(default=None, ge=1, le=40)


class EnviarDeclaracionBody(BaseModel):
    observaciones: Optional[str] = None


class RechazarBody(BaseModel):
    observaciones: str = Field(..., min_length=5, max_length=1000)


# ── Helpers de serialización ───────────────────────────────────────────────

async def _serializar(
    db: AsyncSession, declaracion: DeclaracionCargaHoraria,
) -> DeclaracionOut:
    stmt = (
        select(ActividadNoLectiva)
        .where(ActividadNoLectiva.declaracion_id == declaracion.id)
        .order_by(ActividadNoLectiva.created_at)
    )
    acts = (await db.execute(stmt)).scalars().all()
    return DeclaracionOut(
        id=declaracion.id,
        docente_id=declaracion.docente_id,
        semestre_id=declaracion.semestre_id,
        estado=declaracion.estado.value,
        horas_lectivas=declaracion.horas_lectivas,
        horas_no_lectivas=declaracion.horas_no_lectivas,
        horas_segun_regimen=declaracion.horas_segun_regimen,
        horas_totales=declaracion.horas_totales,
        observaciones_docente=declaracion.observaciones_docente,
        observaciones_escuela=declaracion.observaciones_escuela,
        fecha_envio=declaracion.fecha_envio,
        fecha_resolucion=declaracion.fecha_resolucion,
        created_at=declaracion.created_at,
        updated_at=declaracion.updated_at,
        actividades=[ActividadOut.model_validate(a) for a in acts],
    )


def _validar_tipo_actividad(tipo: str) -> TipoActividadNoLectivaEnum:
    try:
        return TipoActividadNoLectivaEnum(tipo)
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail=f"Tipo de actividad inválido. Opciones: {[e.value for e in TipoActividadNoLectivaEnum]}",
        )


# ── Endpoints del DOCENTE ──────────────────────────────────────────────────

@router.get("/me/resumen", response_model=DeclaracionResumenOut)
async def get_mi_resumen(
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    docente = await _docente_from_user(current_user, db)
    declaracion = await _get_or_create_declaracion(db, docente, semestre_id)
    return DeclaracionResumenOut(
        id=declaracion.id,
        estado=declaracion.estado.value,
        horas_lectivas=declaracion.horas_lectivas,
        horas_no_lectivas=declaracion.horas_no_lectivas,
        horas_segun_regimen=declaracion.horas_segun_regimen,
        horas_totales=declaracion.horas_totales,
        docente_nombre=docente.nombre_completo,
        docente_regimen=docente.regimen.value,
    )


@router.get("/me", response_model=DeclaracionOut)
async def get_mi_declaracion(
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    docente = await _docente_from_user(current_user, db)
    declaracion = await _get_or_create_declaracion(db, docente, semestre_id)
    await _recalcular_totales(db, declaracion)
    await db.commit()
    await db.refresh(declaracion)
    return await _serializar(db, declaracion)


@router.post("/me/actividades", response_model=ActividadOut, status_code=201)
async def crear_actividad(
    body: ActividadCreate,
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    docente = await _docente_from_user(current_user, db)
    declaracion = await _get_or_create_declaracion(db, docente, semestre_id)

    if declaracion.estado not in (EstadoDeclaracionEnum.borrador,):
        raise HTTPException(
            status_code=409,
            detail="Solo se pueden agregar actividades en estado 'borrador'",
        )

    tipo_enum = _validar_tipo_actividad(body.tipo)
    actividad = ActividadNoLectiva(
        declaracion_id=declaracion.id,
        tipo=tipo_enum,
        descripcion=body.descripcion,
        horas_semanales=body.horas_semanales,
    )
    db.add(actividad)
    await _recalcular_totales(db, declaracion)
    await db.commit()
    await db.refresh(actividad)
    return ActividadOut.model_validate(actividad)


@router.patch("/me/actividades/{actividad_id}", response_model=ActividadOut)
async def editar_actividad(
    actividad_id: int,
    body: ActividadUpdate,
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    docente = await _docente_from_user(current_user, db)
    declaracion = await _get_or_create_declaracion(db, docente, semestre_id)

    if declaracion.estado not in (EstadoDeclaracionEnum.borrador,):
        raise HTTPException(
            status_code=409,
            detail="Solo se pueden editar actividades en estado 'borrador'",
        )

    stmt = select(ActividadNoLectiva).where(
        ActividadNoLectiva.id == actividad_id,
        ActividadNoLectiva.declaracion_id == declaracion.id,
    )
    actividad = (await db.execute(stmt)).scalar_one_or_none()
    if not actividad:
        raise HTTPException(status_code=404, detail="Actividad no encontrada")

    if body.tipo is not None:
        actividad.tipo = _validar_tipo_actividad(body.tipo)
    if body.descripcion is not None:
        actividad.descripcion = body.descripcion
    if body.horas_semanales is not None:
        actividad.horas_semanales = body.horas_semanales

    await _recalcular_totales(db, declaracion)
    await db.commit()
    await db.refresh(actividad)
    return ActividadOut.model_validate(actividad)


@router.delete("/me/actividades/{actividad_id}", status_code=204)
async def eliminar_actividad(
    actividad_id: int,
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    docente = await _docente_from_user(current_user, db)
    declaracion = await _get_or_create_declaracion(db, docente, semestre_id)

    if declaracion.estado not in (EstadoDeclaracionEnum.borrador,):
        raise HTTPException(
            status_code=409,
            detail="Solo se pueden eliminar actividades en estado 'borrador'",
        )

    stmt = select(ActividadNoLectiva).where(
        ActividadNoLectiva.id == actividad_id,
        ActividadNoLectiva.declaracion_id == declaracion.id,
    )
    actividad = (await db.execute(stmt)).scalar_one_or_none()
    if not actividad:
        raise HTTPException(status_code=404, detail="Actividad no encontrada")

    await db.delete(actividad)
    await _recalcular_totales(db, declaracion)
    await db.commit()
    return None


@router.post("/me/enviar", response_model=DeclaracionOut)
async def enviar_declaracion(
    body: EnviarDeclaracionBody,
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    docente = await _docente_from_user(current_user, db)
    declaracion = await _get_or_create_declaracion(db, docente, semestre_id)

    if declaracion.estado not in (
        EstadoDeclaracionEnum.borrador, EstadoDeclaracionEnum.rechazada,
    ):
        raise HTTPException(
            status_code=409,
            detail=f"No se puede enviar una declaración en estado '{declaracion.estado.value}'",
        )

    await _recalcular_totales(db, declaracion)

    if declaracion.horas_totales != declaracion.horas_segun_regimen:
        raise HTTPException(
            status_code=422,
            detail=(
                f"El total declarado ({declaracion.horas_totales}h) no coincide con las horas "
                f"de tu régimen ({declaracion.horas_segun_regimen}h). "
                f"Lectiva: {declaracion.horas_lectivas}h, No lectiva: {declaracion.horas_no_lectivas}h."
            ),
        )

    declaracion.estado = EstadoDeclaracionEnum.pendiente_escuela
    declaracion.fecha_envio = datetime.now(timezone.utc)
    declaracion.observaciones_docente = body.observaciones
    declaracion.observaciones_escuela = None
    declaracion.fecha_resolucion = None

    await db.commit()
    await db.refresh(declaracion)
    return await _serializar(db, declaracion)


@router.post("/me/reabrir", response_model=DeclaracionOut)
async def reabrir_declaracion(
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """El docente reabre una declaración rechazada para corregirla."""
    docente = await _docente_from_user(current_user, db)
    declaracion = await _get_or_create_declaracion(db, docente, semestre_id)

    if declaracion.estado != EstadoDeclaracionEnum.rechazada:
        raise HTTPException(
            status_code=409,
            detail="Solo se pueden reabrir declaraciones rechazadas",
        )

    declaracion.estado = EstadoDeclaracionEnum.borrador
    declaracion.observaciones_escuela = None
    declaracion.fecha_resolucion = None

    await db.commit()
    await db.refresh(declaracion)
    return await _serializar(db, declaracion)


# ── Endpoints del DIRECTOR DE ESCUELA ─────────────────────────────────────

@router.get("/escuela", response_model=List[DeclaracionResumenOut])
async def listar_para_escuela(
    semestre_id: int = Query(...),
    estado: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _require_escuela(current_user)

    stmt = (
        select(DeclaracionCargaHoraria, Docente)
        .join(Docente, DeclaracionCargaHoraria.docente_id == Docente.id)
        .where(DeclaracionCargaHoraria.semestre_id == semestre_id)
        .order_by(Docente.nombre_completo)
    )
    if estado:
        try:
            estado_enum = EstadoDeclaracionEnum(estado)
        except ValueError:
            raise HTTPException(status_code=422, detail="Estado inválido")
        stmt = stmt.where(DeclaracionCargaHoraria.estado == estado_enum)

    rows = (await db.execute(stmt)).all()
    return [
        DeclaracionResumenOut(
            id=d.id,
            estado=d.estado.value,
            horas_lectivas=d.horas_lectivas,
            horas_no_lectivas=d.horas_no_lectivas,
            horas_segun_regimen=d.horas_segun_regimen,
            horas_totales=d.horas_totales,
            docente_nombre=doc.nombre_completo,
            docente_regimen=doc.regimen.value,
        )
        for d, doc in rows
    ]


@router.get("/escuela/{declaracion_id}", response_model=DeclaracionOut)
async def detalle_escuela(
    declaracion_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _require_escuela(current_user)

    stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.id == declaracion_id,
    )
    declaracion = (await db.execute(stmt)).scalar_one_or_none()
    if not declaracion:
        raise HTTPException(status_code=404, detail="Declaración no encontrada")

    await _recalcular_totales(db, declaracion)
    await db.commit()
    await db.refresh(declaracion)
    return await _serializar(db, declaracion)


@router.post("/escuela/{declaracion_id}/aprobar", response_model=DeclaracionOut)
async def aprobar_declaracion(
    declaracion_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _require_escuela(current_user)

    stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.id == declaracion_id,
    )
    declaracion = (await db.execute(stmt)).scalar_one_or_none()
    if not declaracion:
        raise HTTPException(status_code=404, detail="Declaración no encontrada")

    if declaracion.estado != EstadoDeclaracionEnum.pendiente_escuela:
        raise HTTPException(
            status_code=409,
            detail=f"Solo se pueden aprobar declaraciones en estado 'pendiente_escuela'",
        )

    await _recalcular_totales(db, declaracion)
    if declaracion.horas_totales != declaracion.horas_segun_regimen:
        raise HTTPException(
            status_code=422,
            detail=(
                f"No se puede aprobar: el total ({declaracion.horas_totales}h) no coincide "
                f"con las horas del régimen ({declaracion.horas_segun_regimen}h)."
            ),
        )

    declaracion.estado = EstadoDeclaracionEnum.aprobada
    declaracion.revisado_por_user_id = current_user.id
    declaracion.fecha_resolucion = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(declaracion)
    return await _serializar(db, declaracion)


@router.post("/escuela/{declaracion_id}/rechazar", response_model=DeclaracionOut)
async def rechazar_declaracion(
    declaracion_id: int,
    body: RechazarBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _require_escuela(current_user)

    stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.id == declaracion_id,
    )
    declaracion = (await db.execute(stmt)).scalar_one_or_none()
    if not declaracion:
        raise HTTPException(status_code=404, detail="Declaración no encontrada")

    if declaracion.estado != EstadoDeclaracionEnum.pendiente_escuela:
        raise HTTPException(
            status_code=409,
            detail=f"Solo se pueden rechazar declaraciones en estado 'pendiente_escuela'",
        )

    declaracion.estado = EstadoDeclaracionEnum.rechazada
    declaracion.observaciones_escuela = body.observaciones
    declaracion.revisado_por_user_id = current_user.id
    declaracion.fecha_resolucion = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(declaracion)
    return await _serializar(db, declaracion)


# ── Endpoints del DIRECTOR DE DEPARTAMENTO (solo lectura) ───────────────

@router.get("/departamento/resumen", response_model=List[DeclaracionResumenOut])
async def resumen_departamento(
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Vista de solo lectura para el Director de Departamento."""
    from app.models import Departamento

    if current_user.role not in (RoleEnum.director_depto, RoleEnum.admin):
        raise HTTPException(status_code=403, detail="Requiere rol Director de Departamento")

    # Determinar departamento del director
    if current_user.role == RoleEnum.admin:
        # admin ve todas
        stmt = (
            select(DeclaracionCargaHoraria, Docente)
            .join(Docente, DeclaracionCargaHoraria.docente_id == Docente.id)
            .where(DeclaracionCargaHoraria.semestre_id == semestre_id)
            .order_by(Docente.nombre_completo)
        )
    else:
        # Filtrar por departamento_id desde el User (asumimos que docente_id pertenece al depto)
        if not current_user.docente_id:
            raise HTTPException(status_code=404, detail="Usuario sin departamento asociado")
        d_res = await db.execute(
            select(Docente).where(Docente.id == current_user.docente_id)
        )
        director = d_res.scalar_one_or_none()
        if not director:
            raise HTTPException(status_code=404, detail="Director no encontrado")
        stmt = (
            select(DeclaracionCargaHoraria, Docente)
            .join(Docente, DeclaracionCargaHoraria.docente_id == Docente.id)
            .where(
                DeclaracionCargaHoraria.semestre_id == semestre_id,
                Docente.departamento_id == director.departamento_id,
            )
            .order_by(Docente.nombre_completo)
        )

    rows = (await db.execute(stmt)).all()
    return [
        DeclaracionResumenOut(
            id=d.id,
            estado=d.estado.value,
            horas_lectivas=d.horas_lectivas,
            horas_no_lectivas=d.horas_no_lectivas,
            horas_segun_regimen=d.horas_segun_regimen,
            horas_totales=d.horas_totales,
            docente_nombre=doc.nombre_completo,
            docente_regimen=doc.regimen.value,
        )
        for d, doc in rows
    ]


# ── Datos de carga lectiva (para que el frontend muestre el detalle) ──────

class ComponenteLectivoOut(BaseModel):
    id: int
    curso_codigo: str
    curso_nombre: str
    ciclo: int
    seccion_letra: str
    tipo: str
    horas_semanales: int
    grupo_numero: Optional[int] = None


@router.get("/me/carga-lectiva", response_model=List[ComponenteLectivoOut])
async def get_mi_carga_lectiva(
    semestre_id: int = Query(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    docente = await _docente_from_user(current_user, db)
    from app.models import Curso  # import local para evitar circular

    stmt = (
        select(ComponenteAProgramar, Seccion, Curso)
        .join(Seccion, ComponenteAProgramar.seccion_id == Seccion.id)
        .join(Curso, Seccion.curso_id == Curso.id)
        .where(
            ComponenteAProgramar.docente_id == docente.id,
            Seccion.semestre_id == semestre_id,
        )
        .order_by(Curso.ciclo, Curso.nombre, ComponenteAProgramar.tipo)
    )
    rows = (await db.execute(stmt)).all()
    out: List[ComponenteLectivoOut] = []
    for comp, sec, curso in rows:
        grupo_numero = None
        if comp.grupo_lab_id:
            g_res = await db.execute(
                select(GrupoLab).where(GrupoLab.id == comp.grupo_lab_id)
            )
            g = g_res.scalar_one_or_none()
            if g:
                grupo_numero = g.numero
        out.append(ComponenteLectivoOut(
            id=comp.id,
            curso_codigo=curso.codigo,
            curso_nombre=curso.nombre,
            ciclo=curso.ciclo,
            seccion_letra=sec.letra,
            tipo=comp.tipo.value,
            horas_semanales=comp.horas_semanales,
            grupo_numero=grupo_numero,
        ))
    return out


@router.get("/escuela/{declaracion_id}/carga-lectiva", response_model=List[ComponenteLectivoOut])
async def get_carga_lectiva_declaracion(
    declaracion_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    _require_escuela(current_user)
    from app.models import Curso

    stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.id == declaracion_id,
    )
    declaracion = (await db.execute(stmt)).scalar_one_or_none()
    if not declaracion:
        raise HTTPException(status_code=404, detail="Declaración no encontrada")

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
    out: List[ComponenteLectivoOut] = []
    for comp, sec, curso in rows:
        grupo_numero = None
        if comp.grupo_lab_id:
            g_res = await db.execute(
                select(GrupoLab).where(GrupoLab.id == comp.grupo_lab_id)
            )
            g = g_res.scalar_one_or_none()
            if g:
                grupo_numero = g.numero
        out.append(ComponenteLectivoOut(
            id=comp.id,
            curso_codigo=curso.codigo,
            curso_nombre=curso.nombre,
            ciclo=curso.ciclo,
            seccion_letra=sec.letra,
            tipo=comp.tipo.value,
            horas_semanales=comp.horas_semanales,
            grupo_numero=grupo_numero,
        ))
    return out
