# Resultados del eval

40 comidas, 2026-12-11. Generado por `node eval/report.mjs`.

| Enfoque | Modelo | Error kcal (media) | Error kcal (mediana) | Comidas a ±10 % | Error P / C / G (g) | Alimento correcto | Estimados por IA | Latencia (mediana) |
|---|---|---|---|---|---|---|---|---|
| LLM estima los macros (antes) | `openai:openai/gpt-oss-120b` | 8.8 % | 3.9 % | 70 % | 2.4 / 1.1 / 1.8 | — | todos | 0.7 s |
| Tabla USDA + LLM (ahora) | `openai:openai/gpt-oss-120b` | 3.7 % | 0.3 % | 90 % | 0.9 / 0.9 / 0.7 | 85.3 % | 3 | 10.1 s |
