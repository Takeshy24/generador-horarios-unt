HORAS_POR_REGIMEN: dict[str, int] = {
    "DE": 40,
    "TC": 40,
    "TP1": 20,
    "TP2": 16,
    "TP3": 12,
    "CONTRATO_A1": 16,
    "CONTRATO_A2": 20,
    "CONTRATO_A3": 24,
    "CONTRATO_B1": 16,
    "CONTRATO_B2": 20,
    "CONTRATO_B3": 24,
}


def horas_segun_regimen(regimen: str) -> int:
    return HORAS_POR_REGIMEN.get(regimen, 20)
