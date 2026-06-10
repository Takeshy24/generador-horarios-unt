from typing import List, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select, update, delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth_routes import get_current_user
from app.core.db import get_db
from app.models import (
    User, Docente, Semestre, DeclaracionCargaHoraria, ActividadNoLectiva,
    HorarioBloque, ComponenteAProgramar, TurnoDocente, DeclaracionJurada
)
from app.models.enums import (
    RoleEnum, TipoActividadNoLectivaEnum, EstadoDeclaracionEnum, EstadoTurnoEnum
)
from app.motor.tipos import TOPES_REGIMEN

router = APIRouter(prefix="/docente", tags=["carga_no_lectiva"])

class ActividadInput(BaseModel):
    tipo: TipoActividadNoLectivaEnum
    descripcion: str
    horas_semanales: int

class CargaNoLectivaPayload(BaseModel):
    semestre_id: int
    actividades: List[ActividadInput]


def _duracion_horas(inicio, fin) -> int:
    return fin.hour - inicio.hour + 1


@router.get("/carga-no-lectiva")
async def get_carga_no_lectiva(
    semestre_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retorna la lista de actividades no lectivas guardadas (en borrador) por el docente.
    """
    if current_user.role != RoleEnum.docente or not current_user.docente_id:
        raise HTTPException(status_code=403, detail="Solo accesible para docentes")

    stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.docente_id == current_user.docente_id,
        DeclaracionCargaHoraria.semestre_id == semestre_id
    )
    declaracion = (await db.execute(stmt)).scalar_one_or_none()

    docente = (await db.execute(select(Docente).where(Docente.id == current_user.docente_id))).scalar_one()
    tope = TOPES_REGIMEN.get(docente.regimen.value, 40)

    bloques = (await db.execute(
        select(HorarioBloque)
        .join(ComponenteAProgramar, HorarioBloque.componente_id == ComponenteAProgramar.id)
        .where(
            ComponenteAProgramar.docente_id == current_user.docente_id,
            HorarioBloque.semestre_id == semestre_id
        )
    )).scalars().all()
    horas_lectivas = sum(_duracion_horas(b.hora_inicio, b.hora_fin) for b in bloques)

    if not declaracion:
        return {
            "actividades": [], 
            "horas_no_lectivas": 0,
            "horas_lectivas": horas_lectivas,
            "horas_segun_regimen": tope,
            "estado": "borrador"
        }

    act_stmt = select(ActividadNoLectiva).where(ActividadNoLectiva.declaracion_id == declaracion.id)
    actividades = (await db.execute(act_stmt)).scalars().all()

    return {
        "horas_no_lectivas": declaracion.horas_no_lectivas,
        "horas_lectivas": declaracion.horas_lectivas,
        "horas_segun_regimen": declaracion.horas_segun_regimen,
        "estado": declaracion.estado.value,
        "actividades": [
            {
                "tipo": a.tipo.value,
                "descripcion": a.descripcion,
                "horas_semanales": a.horas_semanales
            } for a in actividades
        ]
    }


@router.post("/carga-no-lectiva")
async def save_carga_no_lectiva(
    payload: CargaNoLectivaPayload,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Guarda el borrador de carga no lectiva. Solo puede hacerlo si su turno está en curso.
    Reemplaza todas las actividades anteriores.
    """
    if current_user.role != RoleEnum.docente or not current_user.docente_id:
        raise HTTPException(status_code=403, detail="Solo accesible para docentes")

    # 1. Check if Turno is EN_CURSO
    turno = (await db.execute(
        select(TurnoDocente).where(
            TurnoDocente.docente_id == current_user.docente_id,
            TurnoDocente.semestre_id == payload.semestre_id,
            TurnoDocente.estado == EstadoTurnoEnum.en_curso
        )
    )).scalar_one_or_none()

    if not turno:
        raise HTTPException(status_code=403, detail="Tu turno no está activo, no puedes editar carga.")

    # 2. Get Docente info to know Regimen
    docente = (await db.execute(select(Docente).where(Docente.id == current_user.docente_id))).scalar_one()
    tope = TOPES_REGIMEN.get(docente.regimen.value, 40)

    # 3. Calculate Lectiva from HorarioBloque
    bloques = (await db.execute(
        select(HorarioBloque)
        .join(ComponenteAProgramar, HorarioBloque.componente_id == ComponenteAProgramar.id)
        .where(
            ComponenteAProgramar.docente_id == current_user.docente_id,
            HorarioBloque.semestre_id == payload.semestre_id
        )
    )).scalars().all()
    horas_lectivas = sum(_duracion_horas(b.hora_inicio, b.hora_fin) for b in bloques)

    horas_no_lectivas = sum(a.horas_semanales for a in payload.actividades)

    # 4. Find or Create Declaracion
    dec_stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.docente_id == current_user.docente_id,
        DeclaracionCargaHoraria.semestre_id == payload.semestre_id
    )
    declaracion = (await db.execute(dec_stmt)).scalar_one_or_none()

    if declaracion:
        # Prevent if already final
        if declaracion.estado != EstadoDeclaracionEnum.borrador:
            raise HTTPException(status_code=403, detail="La declaración ya no está en borrador.")
        
        declaracion.horas_lectivas = horas_lectivas
        declaracion.horas_no_lectivas = horas_no_lectivas
        declaracion.horas_totales = horas_lectivas + horas_no_lectivas
        declaracion.horas_segun_regimen = tope

        # Delete old activities
        await db.execute(delete(ActividadNoLectiva).where(ActividadNoLectiva.declaracion_id == declaracion.id))
    else:
        declaracion = DeclaracionCargaHoraria(
            docente_id=current_user.docente_id,
            semestre_id=payload.semestre_id,
            estado=EstadoDeclaracionEnum.borrador,
            horas_lectivas=horas_lectivas,
            horas_no_lectivas=horas_no_lectivas,
            horas_segun_regimen=tope,
            horas_totales=horas_lectivas + horas_no_lectivas
        )
        db.add(declaracion)
        await db.flush() # Para obtener ID

    # 5. Insert new activities
    # En caso flush hiciera el delete anterior, nos aseguramos insertando
    for act in payload.actividades:
        nueva_act = ActividadNoLectiva(
            declaracion_id=declaracion.id,
            tipo=act.tipo,
            descripcion=act.descripcion,
            horas_semanales=act.horas_semanales
        )
        db.add(nueva_act)

    await db.commit()
    return {"ok": True, "mensaje": "Carga no lectiva guardada."}


@router.post("/finalizar-declaracion")
async def finalizar_declaracion(
    semestre_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Verifica que las horas coincidan con el régimen. Si sí, cierra el turno
    y genera la DeclaracionJurada final.
    """
    if current_user.role != RoleEnum.docente or not current_user.docente_id:
        raise HTTPException(status_code=403, detail="Solo accesible para docentes")

    # 1. Turno check
    turno = (await db.execute(
        select(TurnoDocente).where(
            TurnoDocente.docente_id == current_user.docente_id,
            TurnoDocente.semestre_id == semestre_id,
            TurnoDocente.estado == EstadoTurnoEnum.en_curso
        )
    )).scalar_one_or_none()

    if not turno:
        raise HTTPException(status_code=403, detail="Tu turno no está activo.")

    # 2. Get Docente and DeclaracionCarga
    docente = (await db.execute(select(Docente).where(Docente.id == current_user.docente_id))).scalar_one()
    tope = TOPES_REGIMEN.get(docente.regimen.value, 40)

    # Actualizar horas lectivas por si el docente guardó bloques después de guardar no-lectivas
    bloques = (await db.execute(
        select(HorarioBloque)
        .join(ComponenteAProgramar, HorarioBloque.componente_id == ComponenteAProgramar.id)
        .where(
            ComponenteAProgramar.docente_id == current_user.docente_id,
            HorarioBloque.semestre_id == semestre_id
        )
    )).scalars().all()
    horas_lectivas = sum(_duracion_horas(b.hora_inicio, b.hora_fin) for b in bloques)

    dec_stmt = select(DeclaracionCargaHoraria).where(
        DeclaracionCargaHoraria.docente_id == current_user.docente_id,
        DeclaracionCargaHoraria.semestre_id == semestre_id
    )
    declaracion = (await db.execute(dec_stmt)).scalar_one_or_none()
    
    horas_no_lectivas = declaracion.horas_no_lectivas if declaracion else 0
    horas_totales = horas_lectivas + horas_no_lectivas

    # Validación: no superar el tope del régimen (no requerir exacto para flexibilidad)
    if horas_totales > tope:
        raise HTTPException(
            status_code=400,
            detail=f"Superas el tope de {tope}h (Régimen {docente.regimen.value}). "
                   f"Actualmente tienes {horas_totales}h ({horas_lectivas}h lectivas + {horas_no_lectivas}h no lectivas)."
        )

    # 4. Success! Mark everything as Final
    if declaracion:
        declaracion.horas_lectivas = horas_lectivas
        declaracion.horas_totales = horas_totales
        declaracion.estado = EstadoDeclaracionEnum.pendiente_escuela
        declaracion.fecha_envio = datetime.now(timezone.utc)
    else:
        # Create empty if for some reason they have 0 no-lectivas (which matches exactly the tope, e.g. Contracted teachers)
        declaracion = DeclaracionCargaHoraria(
            docente_id=current_user.docente_id,
            semestre_id=semestre_id,
            estado=EstadoDeclaracionEnum.pendiente_escuela,
            horas_lectivas=horas_lectivas,
            horas_no_lectivas=0,
            horas_segun_regimen=tope,
            horas_totales=horas_lectivas,
            fecha_envio=datetime.now(timezone.utc)
        )
        db.add(declaracion)

    turno.estado = EstadoTurnoEnum.finalizado

    # Upsert DeclaracionJurada — evita UniqueViolationError si ya existe
    dj_existente = (await db.execute(
        select(DeclaracionJurada).where(
            DeclaracionJurada.docente_id == current_user.docente_id,
            DeclaracionJurada.semestre_id == semestre_id,
        )
    )).scalar_one_or_none()

    if dj_existente:
        dj_existente.horas_lectivas_totales   = horas_lectivas
        dj_existente.horas_no_lectivas_totales = horas_no_lectivas
    else:
        db.add(DeclaracionJurada(
            docente_id=current_user.docente_id,
            semestre_id=semestre_id,
            horas_lectivas_totales=horas_lectivas,
            horas_no_lectivas_totales=horas_no_lectivas,
        ))

    await db.commit()
    return {"ok": True, "mensaje": "Declaración finalizada exitosamente. Ya puedes descargar tus formatos."}
