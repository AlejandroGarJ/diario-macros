// Junta eval/results/*.json en una tabla Markdown (eval/RESULTS.md).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

import { summarize } from "./score.mjs";

// Para comparar enfoques de forma justa, cada modelo se resume solo sobre las comidas
// que salieron bien en todos sus enfoques (un error de red o de cuota no cuenta como fallo).
const runs = readdirSync("eval/results")
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(`eval/results/${f}`, "utf8")))
  .filter((r) => r.summary.mode !== "oracle");
const rows = [];
for (const model of new Set(runs.map((r) => r.summary.model))) {
  const mine = runs.filter((r) => r.summary.model === model);
  const ok = mine.map((r) => new Set(r.rows.filter((x) => !x.error).map((x) => x.id)));
  const common = [...ok[0]].filter((id) => ok.every((s) => s.has(id)));
  for (const r of mine) rows.push({ ...r.summary, ...summarize(r.rows.filter((x) => common.includes(x.id))) });
}
rows.sort((a, b) => a.model.localeCompare(b.model) || a.mode.localeCompare(b.mode));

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
