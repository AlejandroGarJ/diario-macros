// Métricas del eval. Funciones puras para poder testearlas.
import { scale } from "../netlify/functions/lib/foods.mjs";

const KEYS = ["kcal", "proteina", "carbohidratos", "grasa"];

export function sum(items) {
  const t = { kcal: 0, proteina: 0, carbohidratos: 0, grasa: 0 };
  for (const it of items) for (const k of KEYS) t[k] += Number(it[k]) || 0;
  return t;
}

// Macros de referencia de una comida: primer id de cada alimento × gramos.
export function reference(meal, index) {
  return meal.items.map((g) => {
    const food = index.get(g.ids[0]);
    if (!food) throw new Error(`${meal.id}: id ${g.ids[0]} no está en data/foods.json`);
    return { nombre: g.name, gramos: g.grams, ...scale(food, g.grams), fuente: { tipo: "usda", id: food.id } };
  });
}

// Dos alimentos son "equivalentes" si sus valores por 100 g casi coinciden
// (ej. arroz de grano medio vs. grano largo): elegir cualquiera da los mismos macros.
export function equivalent(a, b) {
  if (!a || !b) return false;
  const close = (x, y, rel, abs) => Math.abs(x - y) <= Math.max(abs, rel * Math.max(x, y));
  return close(a.kcal, b.kcal, 0.1, 5) && close(a.p, b.p, 0.1, 1) && close(a.c, b.c, 0.1, 1) && close(a.f, b.f, 0.1, 1);
}

// ¿Cuántos alimentos de referencia tienen un alimento predicho igual o equivalente?
export function foodMatches(meal, predicted, index) {
  const pool = predicted.filter((p) => p.fuente?.tipo === "usda").map((p) => index.get(p.fuente.id));
  let hits = 0;
  for (const g of meal.items) {
    const ok = pool.findIndex((f) => f && (g.ids.includes(f.id) || g.ids.some((id) => equivalent(index.get(id), f))));
    if (ok >= 0) {
      hits++;
      pool.splice(ok, 1);
    }
  }
  return { hits, total: meal.items.length };
}

export function scoreMeal(meal, predicted, index) {
  const ref = sum(reference(meal, index));
  const pred = sum(predicted);
  return {
    id: meal.id,
    tipo: meal.tipo || "gramos",
    ref,
    pred,
    kcalErrPct: ref.kcal ? Math.abs(pred.kcal - ref.kcal) / ref.kcal : 0,
    absErr: Object.fromEntries(KEYS.slice(1).map((k) => [k, Math.abs(pred[k] - ref[k])])),
    ...foodMatches(meal, predicted, index),
    fallback: predicted.filter((p) => p.fuente?.tipo !== "usda").length,
    nItems: predicted.length,
  };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

export function summarize(rows) {
  const ok = rows.filter((r) => !r.error);
  const r1 = (x) => Math.round(x * 10) / 10;
  return {
    meals: rows.length,
    errors: rows.length - ok.length,
    kcalMAPE: r1(100 * mean(ok.map((r) => r.kcalErrPct))),
    kcalMedianErrPct: r1(100 * median(ok.map((r) => r.kcalErrPct))),
    within10pct: r1((100 * ok.filter((r) => r.kcalErrPct <= 0.1).length) / Math.max(1, ok.length)),
    maeProteina: r1(mean(ok.map((r) => r.absErr.proteina))),
    maeCarbohidratos: r1(mean(ok.map((r) => r.absErr.carbohidratos))),
    maeGrasa: r1(mean(ok.map((r) => r.absErr.grasa))),
    foodMatch: r1((100 * ok.reduce((s, r) => s + r.hits, 0)) / Math.max(1, ok.reduce((s, r) => s + r.total, 0))),
    fallbackItems: ok.reduce((s, r) => s + r.fallback, 0),
    medianLatencyMs: Math.round(median(ok.map((r) => r.ms))),
  };
}
