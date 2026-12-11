// Eval: compara "el LLM estima los macros" (direct) con "macros de la tabla USDA" (grounded).
//   node eval/run.mjs --mode grounded            (usa LLM_API_KEY / ANTHROPIC_API_KEY del entorno)
//   node eval/run.mjs --mode direct
//   node eval/run.mjs --mode oracle               (sin LLM: comprueba dataset y métricas; debe dar 0 % de error)
// Opciones: --limit N, --only m01,m02, --out ruta.json
import { writeFileSync, mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import foods from "../data/foods.json" with { type: "json" };
import dataset from "./dataset.json" with { type: "json" };
import { FoodIndex } from "../netlify/functions/lib/foods.mjs";
import { llmFromEnv, LlmError } from "../netlify/functions/lib/llm.mjs";
import { analyzeGrounded, analyzeDirect } from "../netlify/functions/lib/pipeline.mjs";
import { reference, scoreMeal, summarize } from "./score.mjs";

const { values: opt } = parseArgs({
  options: {
    mode: { type: "string", default: "grounded" },
    limit: { type: "string" },
    only: { type: "string" },
    out: { type: "string" },
    delay: { type: "string", default: "0" },
  },
});

const index = new FoodIndex(foods.foods);
let meals = dataset.meals;
if (opt.only) meals = meals.filter((m) => opt.only.split(",").includes(m.id));
if (opt.limit) meals = meals.slice(0, Number(opt.limit));

const llm = opt.mode === "oracle" ? null : llmFromEnv();
if (opt.mode !== "oracle" && !llm) {
  console.error("Falta LLM_API_KEY (Groq) o ANTHROPIC_API_KEY");
  process.exit(2);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class DailyLimit extends Error {}

async function predict(meal) {
  if (opt.mode === "oracle") return reference(meal, index);
  for (let attempt = 0; ; attempt++) {
    try {
      const input = { text: meal.text };
      return opt.mode === "direct" ? await analyzeDirect(input, { llm }) : await analyzeGrounded(input, { llm, index });
    } catch (e) {
      // Límite diario agotado (plan gratis de Groq): no tiene sentido seguir.
      if (e instanceof LlmError && e.status === 429 && /per day/i.test(e.message)) throw new DailyLimit(e.message);
      // Límite por minuto: esperar lo que pide la API y reintentar.
      if (e instanceof LlmError && e.status === 429 && attempt < 5) {
        const s = Number(/try again in (?:(\d+)m)?([\d.]+)s/i.exec(e.message)?.slice(1).reduce((m, x, j) => (j ? m * 60 + Number(x || 0) : Number(x || 0)), 0));
        await sleep(Math.max(5_000, (s || 10) * 1000 + 500));
        continue;
      }
      throw e;
    }
  }
}

const rows = [];
for (const meal of meals) {
  const t0 = Date.now();
  try {
    const predicted = await predict(meal);
    const row = { ...scoreMeal(meal, predicted, index), ms: Date.now() - t0, predicted };
    rows.push(row);
    console.log(
      `${meal.id} ${String(Math.round(row.kcalErrPct * 100)).padStart(3)}% kcal  ref ${row.ref.kcal} / pred ${row.pred.kcal}  alimentos ${row.hits}/${row.total}${row.fallback ? `  (${row.fallback} estimados por IA)` : ""}`,
    );
  } catch (e) {
    rows.push({ id: meal.id, error: String(e.message || e) });
    console.log(`${meal.id} ERROR ${e.message}`);
    if (e instanceof DailyLimit) {
      console.error("Límite diario de tokens del LLM agotado: paro aquí. Vuelve a lanzarlo mañana.");
      break;
    }
  }
  if (Number(opt.delay)) await sleep(Number(opt.delay));
}

const model = llm ? `${llm.provider}:${llm.model}` : "oracle";
const summary = { mode: opt.mode, model, date: new Date().toISOString().slice(0, 10), ...summarize(rows) };
console.log("\n" + JSON.stringify(summary, null, 2));
const out = opt.out || `eval/results/${opt.mode}-${model.replace(/[^\w.-]+/g, "_")}.json`;
mkdirSync("eval/results", { recursive: true });
writeFileSync(out, JSON.stringify({ summary, rows }, null, 2) + "\n");
if (opt.mode === "oracle" && (summary.kcalMAPE !== 0 || summary.foodMatch !== 100 || summary.errors)) {
  console.error("El modo oracle debería dar 0 % de error y 100 % de acierto");
  process.exit(1);
}
