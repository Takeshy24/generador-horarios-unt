from datetime import datetime
from typing import TYPE_CHECKING, List, Optional

from sqlalchemy import (
    DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.enums import EstadoDeclaracionEnum, TipoActividadNoLectivaEnum

if TYPE_CHECKING:
    from app.models.institucional import User
    from app.models.docente import Docente
    from app.models.academico import Semestre


class DeclaracionCargaHoraria(Base):
    __tablename__ = "declaraciones_carga_horaria"
    __table_args__ = (
        UniqueConstraint("docente_id", "semestre_id", name="uq_declaracion_docente_semestre"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    docente_id: Mapped[int] = mapped_column(
        ForeignKey("docentes.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    semestre_id: Mapped[int] = mapped_column(
        ForeignKey("semestres.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    estado: Mapped[EstadoDeclaracionEnum] = mapped_column(
        nullable=False, default=EstadoDeclaracionEnum.borrador, index=True,
    )

    horas_lectivas: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    horas_no_lectivas: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    horas_segun_regimen: Mapped[int] = mapped_column(Integer, nullable=False)
    horas_totales: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    observaciones_docente: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    observaciones_escuela: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    revisado_por_user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True,
    )
    fecha_envio: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    fecha_resolucion: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False,
    )

    docente: Mapped["Docente"] = relationship(back_populates="declaraciones_carga")
    semestre: Mapped["Semestre"] = relationship(back_populates="declaraciones_carga")
    revisado_por: Mapped[Optional["User"]] = relationship(foreign_keys=[revisado_por_user_id])
    actividades: Mapped[List["ActividadNoLectiva"]] = relationship(
        back_populates="declaracion", cascade="all, delete-orphan",
    )


class ActividadNoLectiva(Base):
    __tablename__ = "actividades_no_lectivas"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    declaracion_id: Mapped[int] = mapped_column(
        ForeignKey("declaraciones_carga_horaria.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )
    tipo: Mapped[TipoActividadNoLectivaEnum] = mapped_column(nullable=False)
    descripcion: Mapped[str] = mapped_column(String(300), nullable=False)
    horas_semanales: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False,
    )

    declaracion: Mapped["DeclaracionCargaHoraria"] = relationship(back_populates="actividades")
