from datetime import datetime, timedelta, timezone
from typing import Optional, List

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import select, delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.auth_routes import get_current_user
from app.core.db import get_db
from app.models import (
    Docente, Semestre, TurnoDocente, User,
    ComponenteAProgramar, Seccion, Curso
)
from app.models.enums import (
    RoleEnum, TipoDocenteEnum, CategoriaEnum, EstadoTurnoEnum
)

router = APIRouter(prefix="/turnos", tags=["turnos"])


class GenerarTurnosBody(BaseModel):
    semestre_id: int
    fecha_inicio: Optional[datetime] = None


def _obtener_peso_categoria(categoria: Optional[CategoriaEnum]) -> int:
    if categoria == CategoriaEnum.principal:
        return 0
    elif categoria == CategoriaEnum.asociado:
        return 1
    elif categoria == CategoriaEnum.auxiliar:
        return 2
    return 3


def _sorting_key(d: Docente):
    # 1. Condición: Nombrado (0) > Contratado (1)
    condicion_peso = 0 if d.tipo == TipoDocenteEnum.nombrado else 1
    # 2. Categoría
    categoria_peso = _obtener_peso_categoria(d.categoria)
    # 3. Antigüedad (fecha_ingreso menor = más antiguo)
    # 4. Nombre (desempate final)
    return (condicion_peso, categoria_peso, d.fecha_ingreso, d.nombre_completo)


@router.post("/generar")
async def generar_turnos(
    body: GenerarTurnosBody,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Genera los turnos de selección interactiva para todos los docentes activos
    en el semestre (los que tienen componentes asignados).
    Los turnos son de 15 minutos en secuencia continua.
    """
    # 1. Validar rol (Secretaría o Director de Departamento / Admin)
    if current_user.role not in (RoleEnum.secretaria, RoleEnum.director_depto, RoleEnum.admin):
        raise HTTPException(
            status_code=403,
            detail="Solo la Secretaría o el Director de Departamento pueden generar los turnos.",
        )

    # 2. Validar semestre
    semestre_stmt = select(Semestre).where(Semestre.id == body.semestre_id)
    semestre = (await db.execute(semestre_stmt)).scalar_one_or_none()
    if not semestre:
        raise HTTPException(status_code=404, detail="Semestre no encontrado")

    # 3. Eliminar turnos previos de este semestre
    await db.execute(
        delete(TurnoDocente).where(TurnoDocente.semestre_id == body.semestre_id)
    )

    # 4. Obtener docentes activos en el semestre
    # (Tienen que tener al menos un ComponenteAProgramar asignado en este semestre)
    docentes_stmt = (
        select(Docente)
        .join(ComponenteAProgramar, ComponenteAProgramar.docente_id == Docente.id)
        .join(Seccion, ComponenteAProgramar.seccion_id == Seccion.id)
        .where(Seccion.semestre_id == body.semestre_id)
        .distinct()
    )
    result = await db.execute(docentes_stmt)
    docentes = result.scalars().all()

    if not docentes:
        raise HTTPException(
            status_code=400,
            detail="No hay docentes con carga lectiva asignada en este semestre."
        )

    # 5. Ordenar docentes por jerarquía
    docentes_ordenados = sorted(docentes, key=_sorting_key)

    # 6. Generar las ventanas
    current_time = body.fecha_inicio or datetime.now(timezone.utc)
    turnos_creados = []

    for idx, docente in enumerate(docentes_ordenados):
        hora_fin = current_time + timedelta(minutes=15)
        turno = TurnoDocente(
            docente_id=docente.id,
            semestre_id=body.semestre_id,
            orden=idx + 1,
            hora_inicio=current_time,
            hora_fin=hora_fin,
            estado=EstadoTurnoEnum.pendiente
        )
        db.add(turno)
        turnos_creados.append({
            "docente_id": docente.id,
            "docente_nombre": docente.nombre_completo,
            "tipo": docente.tipo.value,
            "categoria": docente.categoria.value if docente.categoria else None,
            "orden": idx + 1,
            "hora_inicio": current_time.isoformat(),
            "hora_fin": hora_fin.isoformat(),
            "estado": EstadoTurnoEnum.pendiente.value
        })
        current_time = hora_fin

    # 7. Persistir
    await db.flush()
    await db.commit()

    return {
        "ok": True,
        "mensaje": f"Se generaron {len(turnos_creados)} turnos exitosamente.",
        "turnos": turnos_creados
    }


@router.get("/estado-actual")
async def estado_actual_turnos(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retorna quién tiene el turno actualmente (EN_CURSO).
    Además, hace una evaluación "lazy" expirando los turnos que ya se pasaron de hora.
    """
    ahora = datetime.now(timezone.utc)

    # 1. Expirar turnos matemáticamente caducados
    # Actualizar PENDIENTE o EN_CURSO a EXPIRADO si hora_fin < ahora
    stmt_expirar = (
        update(TurnoDocente)
        .where(
            TurnoDocente.estado.in_([EstadoTurnoEnum.pendiente, EstadoTurnoEnum.en_curso]),
            TurnoDocente.hora_fin < ahora
        )
        .values(estado=EstadoTurnoEnum.expirado)
    )
    await db.execute(stmt_expirar)

    # 2. Actualizar el turno actual a EN_CURSO si está PENDIENTE
    # (El turno donde ahora está entre hora_inicio y hora_fin)
    stmt_activar = (
        update(TurnoDocente)
        .where(
            TurnoDocente.estado == EstadoTurnoEnum.pendiente,
            TurnoDocente.hora_inicio <= ahora,
            TurnoDocente.hora_fin >= ahora
        )
        .values(estado=EstadoTurnoEnum.en_curso)
    )
    await db.execute(stmt_activar)
    await db.commit()

    # 3. Buscar el turno en curso
    stmt = (
        select(TurnoDocente)
        .where(TurnoDocente.estado == EstadoTurnoEnum.en_curso)
        .order_by(TurnoDocente.hora_inicio)
        .limit(1)
    )
    turno_actual = (await db.execute(stmt)).scalar_one_or_none()

    if not turno_actual:
        return {"turno_actual": None, "mensaje": "No hay ningún turno en curso."}

    # Fetch docente name
    docente_stmt = select(Docente).where(Docente.id == turno_actual.docente_id)
    docente = (await db.execute(docente_stmt)).scalar_one_or_none()

    return {
        "turno_actual": {
            "id": turno_actual.id,
            "docente_id": turno_actual.docente_id,
            "docente_nombre": docente.nombre_completo if docente else "Desconocido",
            "hora_inicio": turno_actual.hora_inicio.isoformat(),
            "hora_fin": turno_actual.hora_fin.isoformat(),
            "estado": turno_actual.estado.value,
            "orden": turno_actual.orden
        }
    }


@router.get("/mi-turno")
async def mi_turno(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retorna la información del turno del docente autenticado.
    """
    if current_user.role != RoleEnum.docente or not current_user.docente_id:
        raise HTTPException(status_code=403, detail="Solo accesible para docentes.")

    # Asegurarnos que la BD esté limpia de caducados
    ahora = datetime.now(timezone.utc)
    stmt_expirar = (
        update(TurnoDocente)
        .where(
            TurnoDocente.estado.in_([EstadoTurnoEnum.pendiente, EstadoTurnoEnum.en_curso]),
            TurnoDocente.hora_fin < ahora
        )
        .values(estado=EstadoTurnoEnum.expirado)
    )
    await db.execute(stmt_expirar)
    
    stmt_activar = (
        update(TurnoDocente)
        .where(
            TurnoDocente.estado == EstadoTurnoEnum.pendiente,
            TurnoDocente.hora_inicio <= ahora,
            TurnoDocente.hora_fin >= ahora
        )
        .values(estado=EstadoTurnoEnum.en_curso)
    )
    await db.execute(stmt_activar)
    await db.commit()

    # Get the latest turn for this docente (assuming one active semestre)
    stmt = (
        select(TurnoDocente)
        .where(TurnoDocente.docente_id == current_user.docente_id)
        .order_by(TurnoDocente.hora_inicio.desc())
        .limit(1)
    )
    mi_turno = (await db.execute(stmt)).scalar_one_or_none()

    if not mi_turno:
        return {"turno": None, "mensaje": "No tienes un turno asignado."}

    return {
        "turno": {
            "id": mi_turno.id,
            "docente_id": mi_turno.docente_id,
            "hora_inicio": mi_turno.hora_inicio.isoformat(),
            "hora_fin": mi_turno.hora_fin.isoformat(),
            "estado": mi_turno.estado.value,
            "orden": mi_turno.orden
        }
    }


@router.get("/todos")
async def todos_los_turnos(
    semestre_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retorna la lista completa de la cola de espera de turnos.
    Protegido para SECRETARIA y administrador.
    """
    if current_user.role not in (RoleEnum.secretaria, RoleEnum.director_depto, RoleEnum.admin):
        raise HTTPException(status_code=403, detail="Acceso denegado.")

    # Lazy expiration
    ahora = datetime.now(timezone.utc)
    stmt_expirar = (
        update(TurnoDocente)
        .where(
            TurnoDocente.semestre_id == semestre_id,
            TurnoDocente.estado.in_([EstadoTurnoEnum.pendiente, EstadoTurnoEnum.en_curso]),
            TurnoDocente.hora_fin < ahora
        )
        .values(estado=EstadoTurnoEnum.expirado)
    )
    await db.execute(stmt_expirar)
    
    stmt_activar = (
        update(TurnoDocente)
        .where(
            TurnoDocente.semestre_id == semestre_id,
            TurnoDocente.estado == EstadoTurnoEnum.pendiente,
            TurnoDocente.hora_inicio <= ahora,
            TurnoDocente.hora_fin >= ahora
        )
        .values(estado=EstadoTurnoEnum.en_curso)
    )
    await db.execute(stmt_activar)
    await db.commit()

    stmt = (
        select(TurnoDocente, Docente)
        .join(Docente, TurnoDocente.docente_id == Docente.id)
        .where(TurnoDocente.semestre_id == semestre_id)
        .order_by(TurnoDocente.orden)
    )
    result = await db.execute(stmt)
    rows = result.all()

    turnos = []
    for turno, docente in rows:
        turnos.append({
            "id": turno.id,
            "docente_id": docente.id,
            "docente_nombre": docente.nombre_completo,
            "condicion": docente.tipo.value,
            "categoria": docente.categoria.value if docente.categoria else None,
            "orden": turno.orden,
            "hora_inicio": turno.hora_inicio.isoformat(),
            "hora_fin": turno.hora_fin.isoformat(),
            "estado": turno.estado.value
        })

    return {"turnos": turnos}


@router.get("/asignaciones")
async def asignaciones_preliminares(
    semestre_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Lista todos los docentes junto con su carga lectiva pre-asignada
    (componentes de Teoría, Práctica, Laboratorio).
    """
    if current_user.role not in (RoleEnum.secretaria, RoleEnum.director_depto, RoleEnum.admin):
        raise HTTPException(status_code=403, detail="Acceso denegado.")

    stmt = (
        select(Docente, ComponenteAProgramar, Seccion, Curso)
        .join(ComponenteAProgramar, ComponenteAProgramar.docente_id == Docente.id)
        .join(Seccion, ComponenteAProgramar.seccion_id == Seccion.id)
        .join(Curso, Seccion.curso_id == Curso.id)
        .where(Seccion.semestre_id == semestre_id)
        .order_by(Docente.nombre_completo, Curso.nombre)
    )
    result = await db.execute(stmt)
    rows = result.all()

    # Agrupar por docente
    docentes_map = {}
    for docente, comp, sec, curso in rows:
        if docente.id not in docentes_map:
            docentes_map[docente.id] = {
                "docente_id": docente.id,
                "nombre_completo": docente.nombre_completo,
                "componentes": []
            }
        
        docentes_map[docente.id]["componentes"].append({
            "componente_id": comp.id,
            "curso_nombre": curso.nombre,
            "seccion": sec.letra,
            "tipo_componente": comp.tipo.value,
            "horas_semanales": comp.horas_semanales
        })

    return {"asignaciones": list(docentes_map.values())}


@router.post("/forzar-siguiente")
async def forzar_siguiente_turno(
    semestre_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Finaliza el turno actual inmediatamente marcándolo como EXPIRADO.
    El siguiente turno mantendrá su hora original y se activará cuando le corresponda.
    """
    if current_user.role not in (RoleEnum.secretaria, RoleEnum.director_depto, RoleEnum.admin):
        raise HTTPException(status_code=403, detail="Acceso denegado.")

    # 1. Buscar turno EN_CURSO
    stmt_actual = (
        select(TurnoDocente)
        .where(
            TurnoDocente.semestre_id == semestre_id,
            TurnoDocente.estado == EstadoTurnoEnum.en_curso
        )
        .limit(1)
    )
    turno_actual = (await db.execute(stmt_actual)).scalar_one_or_none()

    if turno_actual:
        turno_actual.estado = EstadoTurnoEnum.expirado
        await db.commit()
        return {"ok": True, "mensaje": f"El turno de orden {turno_actual.orden} fue expirado forzosamente."}
    else:
        return {"ok": False, "mensaje": "No hay ningún turno EN_CURSO actualmente."}
