// Genera data/foods.json a partir de USDA FoodData Central (SR Legacy, dominio público CC0).
// Uso: node scripts/build-foods.mjs <carpeta con los CSV descomprimidos>
// El workflow .github/workflows/foods.yml lo descarga y lo ejecuta.
//
// Formato de salida (compacto, ~7.800 filas):
// { source, foods: [[fdc_id, descripción, categoría, kcal, proteína, carbohidratos, grasa], ...] }
// Todos los valores son por 100 g de alimento.
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const NUTRIENTS = { 1008: "kcal", 1003: "p", 1005: "c", 1004: "f" };

// Parser CSV mínimo con comillas (RFC 4180); los CSV de USDA usan comillas en todos los campos.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.length > 1);
  return body.map((r) => Object.fromEntries(head.map((h, j) => [h, r[j]])));
}

function findFile(dir, name) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) { const f = findFile(p, name); if (f) return f; }
    else if (e === name) return p;
  }
  return null;
}

function main(dir) {
  const read = (name) => {
    const f = findFile(dir, name);
    if (!f) throw new Error(`No encuentro ${name} en ${dir}`);
    return parseCsv(readFileSync(f, "utf8"));
  };
  const cats = Object.fromEntries(read("food_category.csv").map((c) => [c.id, c.description]));
  const foods = new Map();
  for (const f of read("food.csv")) {
    foods.set(f.fdc_id, { id: Number(f.fdc_id), d: f.description, cat: cats[f.food_category_id] || "" });
  }
  for (const n of read("food_nutrient.csv")) {
    const key = NUTRIENTS[n.nutrient_id];
    const food = key && foods.get(n.fdc_id);
    if (food) food[key] = Number(n.amount);
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  const out = [...foods.values()]
    .filter((f) => f.kcal != null && f.p != null && f.f != null)
    .map((f) => [f.id, f.d, f.cat, Math.round(f.kcal), r1(f.p), r1(f.c ?? 0), r1(f.f)])
    .sort((a, b) => a[0] - b[0]);
  mkdirSync("data", { recursive: true });
  writeFileSync(
    "data/foods.json",
    JSON.stringify({
      source: "USDA FoodData Central, SR Legacy (April 2018). Public domain (CC0). Values per 100 g.",
      foods: out,
    }) + "\n",
  );
  console.log(`data/foods.json: ${out.length} alimentos (de ${foods.size})`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  main(process.argv[2] || "usda");
}
