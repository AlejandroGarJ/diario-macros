import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { complete, isDailyLimit, llmFromEnv, LlmError, reasoning } from "../netlify/functions/lib/llm.mjs";

const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));

function capture() {
  const bodies = [];
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 });
  };
  return bodies;
}

test("Groq: gpt-oss con razonamiento bajo, fotos con Qwen sin razonamiento", async () => {
  const llm = llmFromEnv({ LLM_API_KEY: "x" });
  assert.equal(llm.visionModel, "qwen/qwen3.8-27b");
  const bodies = capture();
  await complete(llm, { prompt: "hola" });
  await complete(llm, { prompt: "foto", image: { media_type: "image/png", data: "AAAA" } });
  assert.equal(bodies[0].model, "openai/gpt-oss-120b");
  assert.equal(bodies[0].reasoning_effort, "low");
  assert.equal(bodies[1].model, "qwen/qwen3.8-27b");
  assert.equal(bodies[1].reasoning_effort, "none");
});

test("LLM_REASONING_EFFORT y LLM_FALLBACK_MODEL se pueden cambiar", () => {
  const llm = llmFromEnv({ LLM_API_KEY: "x", LLM_REASONING_EFFORT: "medium", LLM_FALLBACK_MODEL: "none" });
  assert.equal(llm.reasoningEffort, "medium");
  assert.equal(llm.fallbackModel, null);
  assert.equal(llmFromEnv({ LLM_API_KEY: "x" }).fallbackModel, "qwen/qwen3.8-27b");
  assert.deepEqual(reasoning("llama-3.3-70b-versatile", "low"), {});
});

test("isDailyLimit distingue el límite diario del límite por minuto", () => {
  const day = new LlmError(429, 'openai 429: {"error":{"message":"Rate limit reached for model `openai/gpt-oss-120b` on tokens per day (TPD): Limit 200000"}}');
  const minute = new LlmError(429, "openai 429: Rate limit reached on tokens per minute (TPM): Limit 8000");
  assert.equal(isDailyLimit(day), true);
  assert.equal(isDailyLimit(minute), false);
  assert.equal(isDailyLimit(new LlmError(500, "per day")), false);
});
