# Resultados del eval

40 comidas, 2026-12-10. Generado por `node eval/report.mjs`.

| Enfoque | Modelo | Error kcal (media) | Error kcal (mediana) | Comidas a ±10 % | Error P / C / G (g) | Alimento correcto | Estimados por IA | Latencia (mediana) |
|---|---|---|---|---|---|---|---|---|
| LLM estima los macros (antes) | `openai:openai/gpt-oss-120b` | 6.1 % | 0.5 % | 82.5 % | 1.4 / 1 / 1.1 | — | todos | 1.1 s |
| Tabla USDA + LLM (ahora) | `openai:openai/gpt-oss-120b` | 7.5 % | 0 % | 83.9 % | 2.5 / 1 / 0.9 | 88.2 % | 2 | 12.7 s |
