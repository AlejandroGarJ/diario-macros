import { test } from "node:test";
import assert from "node:assert/strict";
import foods from "../data/foods.json" with { type: "json" };
import dataset from "../eval/dataset.json" with { type: "json" };
import { FoodIndex } from "../netlify/functions/lib/foods.mjs";
import { equivalent, reference, scoreMeal, summarize } from "../eval/score.mjs";

const index = new FoodIndex(foods.foods);

test("todos los ids del dataset existen en la tabla", () => {
  for (const m of dataset.meals) for (const g of m.items) for (const id of g.ids) assert.ok(index.get(id), `${m.id}: ${id}`);
});

test("equivalent: arroz de grano largo ≈ grano medio, arroz ≠ aceite", () => {
  assert.ok(equivalent(index.get(168878), index.get(168880)));
  assert.ok(!equivalent(index.get(168878), index.get(171413)));
});

test("scoreMeal: error de kcal y acierto de alimentos", () => {
  const meal = dataset.meals[0];
  const pred = reference(meal, index).map((x) => ({ ...x }));
  pred[0].kcal += 26; // 260 → 286 kcal de arroz (~5 % del total)
  const r = scoreMeal(meal, pred, index);
  assert.equal(r.hits, 2);
  assert.ok(Math.abs(r.kcalErrPct - 26 / r.ref.kcal) < 1e-9);
  const s = summarize([{ ...r, ms: 10 }]);
  assert.equal(s.foodMatch, 100);
  assert.equal(s.within10pct, 100);
});
