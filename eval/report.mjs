// Junta eval/results/*.json en una tabla Markdown (eval/RESULTS.md).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const files = readdirSync("eval/results").filter((f) => f.endsWith(".json"));
const rows = files
  .map((f) => JSON.parse(readFileSync(`eval/results/${f}`, "utf8")).summary)
  .filter((s) => s.mode !== "oracle")
  .sort((a, b) => a.model.localeCompare(b.model) || a.mode.localeCompare(b.mode));

const label = { direct: "LLM estima los macros (antes)", grounded: "Tabla USDA + LLM (ahora)" };
const lines = [
  "| Enfoque | Modelo | Error kcal (media) | Error kcal (mediana) | Comidas a ±10 % | Error P / C / G (g) | Alimento correcto | Estimados por IA | Latencia (mediana) |",
  "|---|---|---|---|---|---|---|---|---|",
  ...rows.map(
    (s) =>
      `| ${label[s.mode] || s.mode} | \`${s.model}\` | ${s.kcalMAPE} % | ${s.kcalMedianErrPct} % | ${s.within10pct} % | ${s.maeProteina} / ${s.maeCarbohidratos} / ${s.maeGrasa} | ${s.mode === "grounded" ? s.foodMatch + " %" : "—"} | ${s.mode === "grounded" ? s.fallbackItems : "todos"} | ${(s.medianLatencyMs / 1000).toFixed(1)} s |`,
  ),
];
const out = `# Resultados del eval\n\n${rows[0] ? `${rows[0].meals} comidas, ${rows[0].date}. ` : ""}Generado por \`node eval/report.mjs\`.\n\n${lines.join("\n")}\n`;
writeFileSync("eval/RESULTS.md", out);
console.log(out);
