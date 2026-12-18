import { test } from "node:test";
import assert from "node:assert/strict";
import foods from "../data/foods.json" with { type: "json" };
import { FoodIndex, tokenize, scale } from "../netlify/functions/lib/foods.mjs";
import { parseCsv } from "../scripts/build-foods.mjs";

const index = new FoodIndex(foods.foods);

test("tokenize normaliza, quita stopwords y plurales", () => {
  assert.deepEqual(tokenize("Eggs, whole, cooked (fried) with salt"), ["egg", "whole", "cooked", "fried", "salt"]);
  assert.deepEqual(tokenize("Strawberries & tomatoes"), ["strawberry", "tomato"]);
});

test("la tabla USDA está completa", () => {
  assert.ok(foods.foods.length > 7000);
  const rice = index.get(168878);
  assert.equal(rice.kcal, 130);
});

test("quita el ruido '(Includes foods for ...)' de las descripciones", () => {
  assert.equal(index.get(171688).d, "Apples, raw, with skin");
});

for (const [q, id] of [
  ["egg whole fried", 173423],
  ["olive oil", 171413],
  ["banana raw", 173944],
  ["lentils boiled", 172421],
]) {
  test(`BM25: "${q}" trae ${id} entre los 5 primeros`, () => {
    assert.ok(index.search(q, 5).some((f) => f.id === id), JSON.stringify(index.search(q, 5).map((f) => f.d)));
  });
}

test("searchMany intercala varias búsquedas sin duplicados", () => {
  const r = index.search(["oats rolled dry", "cereals oats regular dry"], 8);
  assert.equal(new Set(r.map((f) => f.id)).size, r.length);
  assert.ok(r.some((f) => f.id === 173904));
});

test("scale: valores por 100 g × gramos", () => {
  assert.deepEqual(scale({ kcal: 130, p: 2.7, c: 28.2, f: 0.3 }, 200), {
    kcal: 260,
    proteina: 5,
    carbohidratos: 56,
    grasa: 1,
  });
});

test("parseCsv entiende comillas, comas y comillas escapadas", () => {
  assert.deepEqual(parseCsv('"id","d"\r\n"1","Rice, white"\r\n"2","5"" pie"\r\n'), [
    { id: "1", d: "Rice, white" },
    { id: "2", d: '5" pie' },
  ]);
});

test("search: las formas concentradas (polvo, condensada) bajan salvo que se pidan", () => {
  const top = index.search(["cream of vegetable soup"], 5).map((x) => x.d);
  assert.ok(!top.some((d) => /powder|dry/i.test(d)), top.join(" | "));
  assert.match(index.search("chicken soup condensed", 1)[0].d, /condensed/);
});

test("search: leche entera líquida antes que leche en polvo", () => {
  const top = index.search("milk whole", 3).map((x) => x.d);
  assert.ok(!top.some((d) => /dry/i.test(d)), top.join(" | "));
});
