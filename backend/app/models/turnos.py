from datetime import datetime
from typing import TYPE_CHECKING, Optional

from sqlalchemy import (
    DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base
from app.models.enums import EstadoTurnoEnum

if TYPE_CHECKING:
    from app.models.docente import Docente
    from app.models.academico import Semestre


class TurnoDocente(Base):
    """Turno asignado a un docente para la selección interactiva de horarios.

    La secretaría crea turnos con hora_inicio/hora_fin indicando la ventana
    dentro de la cual el docente puede acceder al sistema y elegir sus bloques.
    """
    __tablename__ = "turnos_docente"
    __table_args__ = (
        UniqueConstraint(
            "docente_id", "semestre_id",
            name="uq_turno_docente_semestre",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    docente_id: Mapped[int] = mapped_column(
        ForeignKey("docentes.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    semestre_id: Mapped[int] = mapped_column(
        ForeignKey("semestres.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    orden: Mapped[int] = mapped_column(
        Integer, nullable=False, doc="Orden de prelación (nombrados primero, luego por antigüedad)",
    )
    hora_inicio: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False,
    )
    hora_fin: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False,
    )
    estado: Mapped[EstadoTurnoEnum] = mapped_column(
        nullable=False, default=EstadoTurnoEnum.pendiente, index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False,
    )

    # Relationships
    docente: Mapped["Docente"] = relationship(back_populates="turnos")
    semestre: Mapped["Semestre"] = relationship(back_populates="turnos")


class DeclaracionJurada(Base):
    """Declaración jurada generada automáticamente con el resumen de
    carga lectiva y no lectiva del docente para un semestre.

    Puede almacenar la ruta del PDF generado para descarga posterior.
    """
    __tablename__ = "declaraciones_juradas"
    __table_args__ = (
        UniqueConstraint(
            "docente_id", "semestre_id",
            name="uq_declaracion_jurada_docente_semestre",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    docente_id: Mapped[int] = mapped_column(
        ForeignKey("docentes.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    semestre_id: Mapped[int] = mapped_column(
        ForeignKey("semestres.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    horas_lectivas_totales: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0,
    )
    horas_no_lectivas_totales: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0,
    )
    fecha_generacion: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False,
    )
    url_archivo: Mapped[Optional[str]] = mapped_column(
        String(500), nullable=True, doc="Ruta al PDF generado",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False,
    )

    # Relationships
    docente: Mapped["Docente"] = relationship(back_populates="declaraciones_juradas")
    semestre: Mapped["Semestre"] = relationship(back_populates="declaraciones_juradas")
