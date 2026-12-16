"""Genera ml/datos_ejemplo.csv: 12 semanas inventadas con el MISMO formato que
el botón "Exportar CSV" de la app (vista daily_log).

Sirve para empezar a practicar antes de tener tus datos reales. Al final del
notebook puedes mirar aquí los valores "verdaderos" que se usaron (calorías de
mantenimiento, etc.) y comparar con lo que haya aprendido tu modelo.
No lo mires antes si no quieres spoilers. ;)

Uso: python ml/generar_datos_ejemplo.py
"""
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 42
START = "2026-09-07"        # un lunes
WEEKS = 12
START_WEIGHT = 82.0         # kg
MAINTENANCE = 2650          # kcal/día que mantienen el peso (lo que debería descubrir el modelo)
KCAL_PER_KG = 7700          # kcal aprox. por kg de grasa
WATER_NOISE_SD = 0.35       # kg de ruido diario (agua, sal, glucógeno, báscula)

# Objetivo de kcal medias por semana: fases de déficit, mantenimiento y superávit
# para que haya variedad (sin variedad, la regresión no puede aprender nada).
WEEKLY_TARGET = [2650, 2600, 2200, 2150, 2250, 2700, 2950, 3050, 2900, 2300, 2100, 2500]


def main() -> None:
    rng = np.random.default_rng(SEED)
    days = pd.date_range(START, periods=WEEKS * 7, freq="D")
    true_weight = START_WEIGHT
    rows = []
    for i, day in enumerate(days):
        target = WEEKLY_TARGET[i // 7]
        weekend = day.dayofweek >= 5
        kcal = rng.normal(target + (350 if weekend else -140), 260)
        kcal = float(np.clip(kcal, 1300, 4500))
        protein = rng.normal(150, 22)
        fat = rng.normal(kcal * 0.30 / 9, 10)
        carbs = max(40.0, (kcal - protein * 4 - fat * 9) / 4)

        # El peso "real" cambia con el balance energético del día anterior...
        true_weight += (kcal - MAINTENANCE) / KCAL_PER_KG
        # ...pero la báscula ve además agua y ruido (más agua tras días de muchos carbohidratos).
        scale = true_weight + rng.normal(0, WATER_NOISE_SD) + (carbs - 280) * 0.001

        items = int(rng.integers(3, 9))
        row = {
            "day": day.date().isoformat(),
            "weight_kg": round(scale, 1),
            "kcal": int(round(kcal)),
            "protein_g": int(round(protein)),
            "carbs_g": int(round(carbs)),
            "fat_g": int(round(fat)),
            "items": items,
            "items_without_macros": int(rng.random() < 0.08),
        }
        # Como en la vida real: días sin pesarse y días sin apuntar comida.
        if rng.random() < 0.12:
            row["weight_kg"] = None
        if rng.random() < 0.06:
            row.update(kcal=None, protein_g=None, carbs_g=None, fat_g=None, items=0, items_without_macros=0)
        rows.append(row)

    out = Path(__file__).with_name("datos_ejemplo.csv")
    df = pd.DataFrame(rows)
    for c in ["kcal", "protein_g", "carbs_g", "fat_g"]:
        df[c] = df[c].astype("Int64")  # enteros con huecos, como exporta la app
    df.to_csv(out, index=False)
    print(f"{out} ({len(df)} días)")


if __name__ == "__main__":
    main()
