from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from auth import get_current_active_user
from database import get_db
from models import (
    AsignacionCarga, CargaNoLectiva, ColaHorario, Curso, Docente,
    EstadoColaEnum, FaseHorario, RolEnum, Semestre,
    TipoBloqueEnum, TurnoLaboratorio, Usuario,
)
from schemas import CargaNoLectivaCreate, CargaNoLectivaResponse, ResumenCargaResponse

router = APIRouter(prefix="/api/carga-no-lectiva", tags=["carga_no_lectiva"])

NON_LECTIVA_RUBROS = {
    TipoBloqueEnum.preparacion,
    TipoBloqueEnum.consejeria,
    TipoBloqueEnum.investigacion,
    TipoBloqueEnum.rsu,
    TipoBloqueEnum.asesoria,
    TipoBloqueEnum.capacitacion,
}

HORAS_MAX_MODALIDAD: dict[str, int] = {
    "tiempo_completo": 40,
    "tiempo_parcial": 20,
}

HORAS_LECTIVAS_MIN: dict[str, int] = {
    "tiempo_completo": 16,
    "tiempo_parcial": 12,
}

HORAS_LECTIVAS_MAX: dict[str, int] = {
    "tiempo_completo": 22,
    "tiempo_parcial": 12,
}


def _active_semestre(db: Session) -> Semestre:
    s = db.query(Semestre).filter(Semestre.activo == True).first()
    if not s:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="No hay semestre activo")
    return s


def _check_docente_access(current: Usuario, docente_id: int) -> None:
    if current.rol == RolEnum.docente:
        if not current.docente or current.docente.id != docente_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No tiene permisos")
    elif current.rol not in (RolEnum.admin, RolEnum.director, RolEnum.secretaria):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No tiene permisos")


@router.get("/resumen/{docente_id}", response_model=ResumenCargaResponse)
def get_resumen_carga(
    docente_id: int,
    db: Session = Depends(get_db),
    current: Usuario = Depends(get_current_active_user),
):
    _check_docente_access(current, docente_id)

    semestre = _active_semestre(db)

    docente = db.query(Docente).filter(Docente.id == docente_id).first()
    if not docente:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Docente no encontrado")

    asignaciones = (
        db.query(AsignacionCarga)
        .filter(
            AsignacionCarga.docente_id == docente_id,
            AsignacionCarga.semestre_id == semestre.id,
        )
        .all()
    )

    horas_lectivas = 0
    for a in asignaciones:
        curso = db.query(Curso).filter(Curso.id == a.curso_id).first()
        if curso:
            if a.dicta_teoria:
                horas_lectivas += curso.horas_teoria
            if a.dicta_practica:
                horas_lectivas += curso.horas_practica
            num_turnos = (
                db.query(TurnoLaboratorio)
                .filter(TurnoLaboratorio.asignacion_id == a.id)
                .count()
            )
            horas_lectivas += curso.horas_laboratorio * num_turnos

    cargas_nl = (
        db.query(CargaNoLectiva)
        .filter(
            CargaNoLectiva.docente_id == docente_id,
            CargaNoLectiva.semestre_id == semestre.id,
        )
        .all()
    )
    horas_no_lectivas = sum(c.horas_asignadas for c in cargas_nl)

    total = horas_lectivas + horas_no_lectivas
    horas_max = HORAS_MAX_MODALIDAD.get(docente.modalidad.value, 40)

    return ResumenCargaResponse(
        horas_lectivas=horas_lectivas,
        horas_no_lectivas=horas_no_lectivas,
        total_horas=total,
        horas_maximas=horas_max,
        horas_restantes=max(0, horas_max - total),
    )


@router.get("/docente/{docente_id}", response_model=list[CargaNoLectivaResponse])
def get_carga_no_lectiva(
    docente_id: int,
    db: Session = Depends(get_db),
    current: Usuario = Depends(get_current_active_user),
):
    _check_docente_access(current, docente_id)

    semestre = _active_semestre(db)
    return (
        db.query(CargaNoLectiva)
        .filter(
            CargaNoLectiva.docente_id == docente_id,
            CargaNoLectiva.semestre_id == semestre.id,
        )
        .all()
    )


@router.post("", response_model=list[CargaNoLectivaResponse])
def upsert_carga_no_lectiva(
    data: CargaNoLectivaCreate,
    db: Session = Depends(get_db),
    current: Usuario = Depends(get_current_active_user),
):
    semestre = _active_semestre(db)

    if current.rol == RolEnum.docente:
        if not current.docente or current.docente.id != data.docente_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No tiene permisos")
        fase = db.query(FaseHorario).filter(FaseHorario.semestre_id == semestre.id).first()
        if not fase:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No hay una fase de horarios iniciada")
        cola = db.query(ColaHorario).filter(
            ColaHorario.fase_id == fase.id,
            ColaHorario.docente_id == current.docente.id,
        ).first()
        if not cola or cola.estado != EstadoColaEnum.completado:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo puedes declarar carga no lectiva despues de completar tu turno",
            )
    elif current.rol not in (RolEnum.admin, RolEnum.director, RolEnum.secretaria):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No tiene permisos")

    if not db.query(Docente).filter(Docente.id == data.docente_id).first():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Docente no encontrado")

    for item in data.rubros:
        try:
            rubro_enum = TipoBloqueEnum(item.rubro)
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Rubro inválido: {item.rubro}",
            )
        if rubro_enum not in NON_LECTIVA_RUBROS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"'{item.rubro}' no es un rubro no lectivo válido",
            )

        existing = (
            db.query(CargaNoLectiva)
            .filter(
                CargaNoLectiva.docente_id == data.docente_id,
                CargaNoLectiva.semestre_id == semestre.id,
                CargaNoLectiva.rubro == rubro_enum,
            )
            .first()
        )
        if existing:
            existing.horas_asignadas = item.horas_asignadas
        else:
            db.add(CargaNoLectiva(
                docente_id=data.docente_id,
                semestre_id=semestre.id,
                rubro=rubro_enum,
                horas_asignadas=item.horas_asignadas,
            ))

    db.commit()
    return (
        db.query(CargaNoLectiva)
        .filter(
            CargaNoLectiva.docente_id == data.docente_id,
            CargaNoLectiva.semestre_id == semestre.id,
        )
        .all()
    )
