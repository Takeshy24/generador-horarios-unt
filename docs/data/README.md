# Base de Datos de Referencia — Semestre 2026-I

Este documento es la **fuente de la verdad** para el sistema de generación de horarios, consolidando toda la información académica del semestre 2026-I de la Escuela de Ingeniería de Sistemas, Universidad Nacional de Trujillo.

## Archivos de datos estructurados

| Archivo | Descripción |
|---------|-------------|
| [horarios-2026-I.json](file:///d:/AdrianSistemas/generador-horarios-unt/docs/data/horarios-2026-I.json) | Horarios completos por ciclo (I, III, V, VII, IX) con sesiones, aulas, días y horas |
| [docentes-2026-I.json](file:///d:/AdrianSistemas/generador-horarios-unt/docs/data/docentes-2026-I.json) | Catálogo de docentes con sus asignaciones por ciclo |

---

## Resumen estadístico

| Métrica | Valor |
|---------|-------|
| Ciclos activos | 5 (I, III, V, VII, IX) |
| Total de asignaciones | 44 |
| Docentes únicos | 28 |
| Aulas utilizadas | 15+ |
| Rango horario | 07:00 – 21:00 |

---

## Aulas identificadas

| Aula | Tipo |
|------|------|
| A-303 | Aula común |
| A-307 | Aula común |
| A-311 | Aula común |
| Lab. 1 | Laboratorio de cómputo |
| Lab. 2 | Laboratorio de cómputo |
| Lab. 3 | Laboratorio de cómputo |
| Lab. 4 | Laboratorio de cómputo |
| Lab. Física | Laboratorio especializado |
| TC - Ing. Industrial | Aula externa (compartida) |
| Pabellón Ing. Industrial | Aula externa (compartida) |
| Audiovisuales | Sala especial |
| I-4 | Aula común |

---

## Formatos de Declaración de Carga Horaria

El sistema debe generar automáticamente los siguientes formatos oficiales:

### Formato N°1 — Declaración de Carga Horaria Asignada (Sede Central)

Contiene:
1. **Datos del profesor**: Facultad, Dpto. Académico, Nombre, Condición (Nombrado/Contratado), Categoría (Principal/Asociado/Auxiliar), Modalidad (Tiempo Completo 40H, etc.)
2. **Trabajo Lectivo**: Código, Nombre del curso, Tipo (OB/EL), Escuela Profesional, Ciclo, Sección, N° Alumnos, Horas T/P/L, Total
3. **Preparación y Evaluación**: Máx 50% del Trabajo Lectivo
4. **Consejería y Tutoría**: N° de alumnos y ciclo (mín 1 hora semanal)
5. **Investigación**: N° inscripción, código, nombre y duración del proyecto (mín 4-5 horas según modalidad)
6. **Capacitación**: Máx 5 horas semanales
7. **Actividades de Gobierno**: Si desempeña cargo
8. **Actividades de Administración**: Si desempeña cargo
9. **Asesoría de Tesis**: N° Resolución Decanal
10. **Responsabilidad Social Universitaria**: Máx 2 horas semanales
11. **Comités Técnicos y Comisiones**: N° Resolución

### Formato N°2 — Declaración Jurada (Sedes Descentralizadas)

Declaración jurada para docentes que prestan servicios en sedes descentralizadas. Incluye:
- Datos de identidad del docente (DNI, IBM)
- Marco normativo (RCU N° 072 CU-COG-2005/UNT, Directiva N° 01-2007-VAC/UNT)
- Restricciones:
  - D.E. y T.C.: máx 10 horas semanales en sedes
  - Cargos directivos: máx 5 horas semanales, excepcional
  - Decanos/Directores de Postgrado: NO pueden asumir carga en sedes
  - Becados: máx 3 horas semanales

### Formato N°3 — Horario Semanal del Personal Docente

Grilla semanal que combina carga lectiva y no lectiva para completar las horas del régimen.

---

## Proceso de Declaración de Carga Horaria

1. La **secretaria del departamento** asigna la carga lectiva a cada docente según reunión convocada por el director de departamento
2. Un docente puede compartir curso con otro docente (teoría + práctica vs solo laboratorios)
3. Cada docente llena los datos de la carga no lectiva completando el número de horas según sea tiempo completo o tiempo parcial
4. El docente hace su declaración de la carga lectiva en la **Dirección de Escuela**
5. El docente completa su horario con la carga no lectiva hasta alcanzar el total de horas de su régimen
6. El sistema debe generar los formatos de declaración de manera **automática**

---

## Ejemplo de referencia: Santos Fernández, Juan Pedro

- **Condición**: Nombrado
- **Categoría**: Asociado
- **Modalidad**: Tiempo Completo 40 H
- **IBM**: 4247
- **DNI**: 17896289

| Rubro | Horas |
|-------|-------|
| Trabajo Lectivo (2 cursos) | 13 |
| Preparación y Evaluación | 8 |
| Consejería (160 alumnos) | 7 |
| Investigación (PIC12-2013) | 5 |
| Capacitación | 0 |
| Gobierno | 0 |
| Administración | 0 |
| Asesoría de Tesis | 2 |
| Resp. Social Universitaria | 2 |
| Comités y Comisiones | 0 |
| **TOTAL** | **37** |

### Cursos asignados 2026-I:
- Ciclo VII, Ingeniería de Software I — Mar 07-10 (Lab 1), Mar 10-13 (A-303)
- Ciclo IX, Tesis — Jue 07-11 (A-303), Jue 11-13 (Lab 2)
