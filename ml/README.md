# ml/ — Predecir cómo responde tu peso a lo que comes

Cuaderno para practicar **regresión lineal supervisada** con los datos de la app:
las kcal medias de cada semana (X) frente al cambio de peso a la semana siguiente (y).
De la recta sale tu **mantenimiento real** y cuánto sube/baja tu peso por cada kcal extra.

La parte de cargar, limpiar y agregar ya está hecha; el modelo lo montas tú (celdas `TODO` con pistas).

| archivo | qué es |
|---|---|
| `peso_regresion.ipynb` | el notebook |
| `datos_ejemplo.csv` | 12 semanas inventadas con el mismo formato que exporta la app |
| `generar_datos_ejemplo.py` | cómo se inventaron (contiene la "solución": no lo abras hasta acabar) |
| `requirements.txt` | dependencias para ejecutarlo en local |

## Abrirlo

**En Colab (nada que instalar):**
[Abrir en Colab](https://colab.research.google.com/github/AlejandroGarJ/diario-macros/blob/main/ml/peso_regresion.ipynb)
(el enlace funciona cuando esto esté en `main`; antes, sube el `.ipynb` en Colab con *Archivo → Subir cuaderno*).
Colab no guarda en el repo: *Archivo → Guardar una copia en Drive* para no perder lo que hagas.

**En local:**

```bash
cd ml
python -m venv .venv
.venv\Scripts\activate        # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
jupyter lab peso_regresion.ipynb
```

(También vale VS Code con la extensión de Jupyter: abre el `.ipynb` y elige el `.venv` como kernel.)

## Usar tus datos reales

1. En la app: **Peso → Exportar CSV** → descarga `diario-macros-AAAA-MM-DD.csv`.
2. Local: cópialo a `ml/`. Colab: usa la celda de subida del notebook.
3. Cambia `RUTA_CSV` en la primera celda y ejecuta todo.

Para que el modelo tenga algo que aprender necesitas **varias semanas** (8+ ideal) y que las kcal
medias **varíen** entre semanas. Si comes siempre lo mismo, no hay recta que ajustar.

No subas tu CSV real al repo (es público): `ml/.gitignore` ignora los `diario-macros-*.csv`.
