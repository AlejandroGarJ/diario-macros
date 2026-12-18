import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import foods from "../data/foods.json" with { type: "json" };
import { FoodIndex } from "../netlify/functions/lib/foods.mjs";
import { llmFromEnv, parseJson } from "../netlify/functions/lib/llm.mjs";
import { analyzeGrounded, parseExtraction, resolve } from "../netlify/functions/lib/pipeline.mjs";

const index = new FoodIndex(foods.foods);
const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));

// Simula un LLM compatible con OpenAI que responde en orden con las respuestas dadas.
function fakeLlm(...answers) {
  const prompts = [];
  globalThis.fetch = async (_url, init) => {
    prompts.push(JSON.parse(init.body).messages[0].content);
    const content = JSON.stringify(answers.shift());
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  };
  return prompts;
}
const llm = llmFromEnv({ LLM_API_KEY: "x" });

test("llmFromEnv: Groq por defecto, Claude si solo hay ANTHROPIC_API_KEY, null sin keys", () => {
  assert.equal(llm.provider, "openai");
  assert.match(llm.baseUrl, /groq/);
  assert.equal(llmFromEnv({ ANTHROPIC_API_KEY: "k" }).provider, "anthropic");
  assert.equal(llmFromEnv({ LLM_API_KEY: "a", ANTHROPIC_API_KEY: "k", LLM_PROVIDER: "anthropic" }).provider, "anthropic");
  assert.equal(llmFromEnv({}), null);
});

test("parseJson tolera ```json y texto alrededor", () => {
  assert.deepEqual(parseJson('Aquí tienes:\n```json\n{"items":[]}\n```'), { items: [] });
});

test("parseExtraction limita gramos y acepta busqueda como texto o lista", () => {
  const [a, b] = parseExtraction({
    items: [
      { nombre: "Arroz", gramos: 99999, busqueda: "rice cooked" },
      { nombre: "Pollo", gramos: "150", busqueda: ["chicken breast", "chicken roasted", "extra"] },
    ],
  });
  assert.equal(a.gramos, 3000);
  assert.deepEqual(a.busqueda, ["rice cooked"]);
  assert.equal(b.gramos, 150);
  assert.equal(b.busqueda.length, 2);
});

test("resolve descarta ids que no estaban entre los candidatos (alucinados)", () => {
  const items = [
    { nombre: "Arroz", cantidad: "200 g", gramos: 200, candidates: [{ id: 168878 }], estimacion: { kcal: 250, proteina: 1, carbohidratos: 1, grasa: 1 } },
  ];
  const [ok] = resolve(items, [{ i: 0, id: 168878 }], index);
  assert.equal(ok.fuente.tipo, "usda");
  assert.equal(ok.kcal, 260);
  const [bad] = resolve(items, [{ i: 0, id: 171413 }], index); // existe, pero no era candidato
  assert.equal(bad.fuente.tipo, "ia");
  assert.equal(bad.kcal, 250);
});

test("analyzeGrounded: los macros salen de la tabla, no del LLM", async () => {
  const prompts = fakeLlm(
    {
      items: [
        { nombre: "Arroz blanco cocido", cantidad: "200 g", gramos: 200, busqueda: ["rice white cooked"], estimacion: { kcal: 999 } },
        { nombre: "Jamón ibérico", cantidad: "50 g", gramos: 50, busqueda: ["iberico ham"], estimacion: { kcal: 190, proteina: 15, carbohidratos: 0, grasa: 14 } },
      ],
    },
    { choices: [{ i: 0, id: 168878 }, { i: 1, id: null }] },
  );
  const out = await analyzeGrounded({ text: "200 g de arroz y 50 g de jamón ibérico" }, { llm, index });
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /id 168878/); // el candidato llegó al segundo paso
  assert.deepEqual(
    out.map((x) => [x.fuente.tipo, x.kcal]),
    [
      ["usda", 260],
      ["ia", 190],
    ],
  );
});

test("analyzeGrounded: sin alimentos no hace la segunda llamada", async () => {
  const prompts = fakeLlm({ items: [] });
  assert.deepEqual(await analyzeGrounded({ text: "hola" }, { llm, index }), []);
  assert.equal(prompts.length, 1);
});

test("resolve: 'puré de verduras' sin cantidad no acaba en sopa en polvo (446 kcal/100 g)", () => {
  // Caso real: sin "cuenco" la app daba ~1000 kcal porque se quedaba con la sopa deshidratada.
  const items = [
    {
      nombre: "Puré de verduras",
      cantidad: "1 ración",
      gramos: 250,
      candidates: [{ id: 171166 }, { id: 171559 }],
      estimacion: { kcal: 150, proteina: 4, carbohidratos: 20, grasa: 6 },
    },
  ];
  const [polvo] = resolve(items, [{ i: 0, id: 171166 }], index);
  assert.equal(polvo.fuente.tipo, "ia");
  assert.equal(polvo.kcal, 150);
  const [hecha] = resolve(items, [{ i: 0, id: 171559 }], index);
  assert.equal(hecha.fuente.tipo, "usda");
  assert.equal(hecha.kcal, 98);
});

test("implausible: solo salta con mucha más energía que la estimación", async () => {
  const { implausible } = await import("../netlify/functions/lib/pipeline.mjs");
  assert.equal(implausible(1115, 150), true);
  assert.equal(implausible(260, 999), false); // por debajo de la estimación: se respeta USDA
  assert.equal(implausible(250, 80), false); // ratio alto pero diferencia pequeña
  assert.equal(implausible(500, 0), false); // sin estimación no hay con qué comparar
});

test("prompts: café con leche se separa y lácteos enteros y sin azúcar por defecto", async () => {
  const { extractPrompt, choosePrompt } = await import("../netlify/functions/lib/pipeline.mjs");
  const p = extractPrompt("café con leche y un yogur", false);
  assert.match(p, /café con leche" → café solo \+ leche/);
  assert.match(p, /yogurt plain whole milk/);
  assert.match(choosePrompt([{ nombre: "Yogur", cantidad: "125 g", candidates: [] }]), /entera, natural y sin azúcar/);
});
