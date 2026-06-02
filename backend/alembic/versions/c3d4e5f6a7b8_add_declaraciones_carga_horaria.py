"""add declaraciones carga horaria y actividades no lectivas

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-06-01 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c3d4e5f6a7b8"
down_revision: Union[str, None] = "b2c3d4e5f6a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "declaraciones_carga_horaria",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("docente_id", sa.Integer(), nullable=False),
        sa.Column("semestre_id", sa.Integer(), nullable=False),
        sa.Column(
            "estado",
            sa.Enum(
                "borrador", "pendiente_escuela", "aprobada", "rechazada",
                name="estadodeclaracionenum",
            ),
            nullable=False,
        ),
        sa.Column("horas_lectivas", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("horas_no_lectivas", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("horas_segun_regimen", sa.Integer(), nullable=False),
        sa.Column("horas_totales", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("observaciones_docente", sa.Text(), nullable=True),
        sa.Column("observaciones_escuela", sa.Text(), nullable=True),
        sa.Column("revisado_por_user_id", sa.Integer(), nullable=True),
        sa.Column("fecha_envio", sa.DateTime(timezone=True), nullable=True),
        sa.Column("fecha_resolucion", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["docente_id"], ["docentes.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["semestre_id"], ["semestres.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["revisado_por_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("docente_id", "semestre_id", name="uq_declaracion_docente_semestre"),
    )
    op.create_index("ix_declaraciones_carga_horaria_docente_id", "declaraciones_carga_horaria", ["docente_id"])
    op.create_index("ix_declaraciones_carga_horaria_semestre_id", "declaraciones_carga_horaria", ["semestre_id"])
    op.create_index("ix_declaraciones_carga_horaria_estado", "declaraciones_carga_horaria", ["estado"])

    op.create_table(
        "actividades_no_lectivas",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("declaracion_id", sa.Integer(), nullable=False),
        sa.Column(
            "tipo",
            sa.Enum(
                "investigacion", "administrativa", "proyeccion_social",
                "tutoria", "capacitacion", "otras",
                name="tipoactividadnolectivaenum",
            ),
            nullable=False,
        ),
        sa.Column("descripcion", sa.String(length=300), nullable=False),
        sa.Column("horas_semanales", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(
            ["declaracion_id"], ["declaraciones_carga_horaria.id"], ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.CheckConstraint("horas_semanales > 0", name="ck_actividad_horas_positivas"),
    )
    op.create_index("ix_actividades_no_lectivas_declaracion_id", "actividades_no_lectivas", ["declaracion_id"])


def downgrade() -> None:
    op.drop_index("ix_actividades_no_lectivas_declaracion_id", table_name="actividades_no_lectivas")
    op.drop_table("actividades_no_lectivas")
    op.execute("DROP TYPE IF EXISTS tipoactividadnolectivaenum")

    op.drop_index("ix_declaraciones_carga_horaria_estado", table_name="declaraciones_carga_horaria")
    op.drop_index("ix_declaraciones_carga_horaria_semestre_id", table_name="declaraciones_carga_horaria")
    op.drop_index("ix_declaraciones_carga_horaria_docente_id", table_name="declaraciones_carga_horaria")
    op.drop_table("declaraciones_carga_horaria")
    op.execute("DROP TYPE IF EXISTS estadodeclaracionenum")
