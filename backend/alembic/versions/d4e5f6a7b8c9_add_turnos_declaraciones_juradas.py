"""add turnos docente, declaraciones juradas, rol secretaria y estado turno

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-06-07 08:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, None] = "c3d4e5f6a7b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Define the enum outside the function so it can be reused
estadoturnoenum = postgresql.ENUM(
    "pendiente", "en_curso", "finalizado", "expirado",
    name="estadoturnoenum",
    create_type=False,
)


def upgrade() -> None:
    # ── Crear enum EstadoTurnoEnum via SQL directo (idempotente) ────────
    op.execute(
        "DO $$ BEGIN "
        "  CREATE TYPE estadoturnoenum AS ENUM "
        "    ('pendiente', 'en_curso', 'finalizado', 'expirado'); "
        "EXCEPTION WHEN duplicate_object THEN NULL; "
        "END $$"
    )

    # ── Agregar valor 'secretaria' al enum RoleEnum existente ──────────
    op.execute("ALTER TYPE roleenum ADD VALUE IF NOT EXISTS 'secretaria'")

    # ── Tabla turnos_docente ────────────────────────────────────────────
    op.execute("""
        CREATE TABLE turnos_docente (
            id SERIAL PRIMARY KEY,
            docente_id INTEGER NOT NULL REFERENCES docentes(id) ON DELETE CASCADE,
            semestre_id INTEGER NOT NULL REFERENCES semestres(id) ON DELETE CASCADE,
            orden INTEGER NOT NULL,
            hora_inicio TIMESTAMPTZ NOT NULL,
            hora_fin TIMESTAMPTZ NOT NULL,
            estado estadoturnoenum NOT NULL DEFAULT 'pendiente',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT uq_turno_docente_semestre UNIQUE (docente_id, semestre_id)
        )
    """)
    op.create_index(
        "ix_turnos_docente_docente_id",
        "turnos_docente", ["docente_id"],
    )
    op.create_index(
        "ix_turnos_docente_semestre_id",
        "turnos_docente", ["semestre_id"],
    )
    op.create_index(
        "ix_turnos_docente_estado",
        "turnos_docente", ["estado"],
    )

    # ── Tabla declaraciones_juradas ─────────────────────────────────────
    op.create_table(
        "declaraciones_juradas",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("docente_id", sa.Integer(), nullable=False),
        sa.Column("semestre_id", sa.Integer(), nullable=False),
        sa.Column(
            "horas_lectivas_totales", sa.Integer(),
            nullable=False, server_default="0",
        ),
        sa.Column(
            "horas_no_lectivas_totales", sa.Integer(),
            nullable=False, server_default="0",
        ),
        sa.Column(
            "fecha_generacion", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.Column("url_archivo", sa.String(length=500), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["docente_id"], ["docentes.id"], ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["semestre_id"], ["semestres.id"], ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "docente_id", "semestre_id",
            name="uq_declaracion_jurada_docente_semestre",
        ),
    )
    op.create_index(
        "ix_declaraciones_juradas_docente_id",
        "declaraciones_juradas", ["docente_id"],
    )
    op.create_index(
        "ix_declaraciones_juradas_semestre_id",
        "declaraciones_juradas", ["semestre_id"],
    )


def downgrade() -> None:
    # ── declaraciones_juradas ──────────────────────────────────────────
    op.drop_index(
        "ix_declaraciones_juradas_semestre_id",
        table_name="declaraciones_juradas",
    )
    op.drop_index(
        "ix_declaraciones_juradas_docente_id",
        table_name="declaraciones_juradas",
    )
    op.drop_table("declaraciones_juradas")

    # ── turnos_docente ─────────────────────────────────────────────────
    op.drop_index(
        "ix_turnos_docente_estado",
        table_name="turnos_docente",
    )
    op.drop_index(
        "ix_turnos_docente_semestre_id",
        table_name="turnos_docente",
    )
    op.drop_index(
        "ix_turnos_docente_docente_id",
        table_name="turnos_docente",
    )
    op.drop_table("turnos_docente")

    # ── Limpiar enum ───────────────────────────────────────────────────
    op.execute("DROP TYPE IF EXISTS estadoturnoenum")

    # NOTA: No se puede hacer DROP VALUE de un enum en PostgreSQL.
    # El valor 'secretaria' en roleenum permanecerá tras downgrade.
