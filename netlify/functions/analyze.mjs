// POST /api/analyze
// Recibe { text, image?: { media_type, data(base64) } } y devuelve { items: [...] }.
// Los macros salen de la tabla USDA (ver lib/pipeline.mjs); el LLM solo extrae
// alimentos y gramos y elige el alimento de la tabla.
// Solo responde a usuarios con sesión válida de Supabase, para que nadie más
// gaste tu crédito o tu cuota del LLM.
import foods from "../../data/foods.json" with { type: "json" };
import { FoodIndex } from "./lib/foods.mjs";
import { llmFromEnv, LlmError, isDailyLimit } from "./lib/llm.mjs";
import { analyzeGrounded } from "./lib/pipeline.mjs";

const MAX_TEXT = 1500;
const MAX_IMAGE_B64 = 4_000_000; // ~3 MB de imagen
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

// Se construye una vez por instancia de la función y se reutiliza entre peticiones.
const index = new FoodIndex(foods.foods);

// Caché de respuestas para textos repetidos (sin foto): el mismo texto da los mismos
// alimentos, así que no hace falta volver a llamar al LLM. Vive mientras la instancia
// de la función está caliente; es un ahorro "best effort".
const CACHE_MAX = 300;
const CACHE_TTL_MS = 7 * 24 * 3600_000;
const cache = new Map();
const cacheKey = (text) => text.toLowerCase().replace(/\s+/g, " ").trim();
function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit || Date.now() - hit.at > CACHE_TTL_MS) return null;
  cache.delete(key); // re-insertar = más reciente (LRU)
  cache.set(key, hit);
  return hit.items;
}
function cacheSet(key, items) {
  cache.set(key, { items, at: Date.now() });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

async function analyze(input, llm) {
  try {
    return await analyzeGrounded(input, { llm, index });
  } catch (e) {
    // Cuota diaria del modelo principal agotada: otro modelo tiene su propia cuota.
    if (!input.image && llm.fallbackModel && isDailyLimit(e)) {
      console.warn(`Cuota diaria agotada en ${llm.model}, uso ${llm.fallbackModel}`);
      return analyzeGrounded(input, { llm: { ...llm, model: llm.fallbackModel }, index });
    }
    throw e;
  }
}

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function getUser(req) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: auth, apikey: process.env.SUPABASE_ANON_KEY },
  });
  return r.ok ? r.json() : null;
}

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "Método no permitido" });
  const llm = llmFromEnv();
  if (!llm) return json(500, { error: "Falta LLM_API_KEY (Groq) o ANTHROPIC_API_KEY en Netlify" });

  const user = await getUser(req);
  if (!user) return json(401, { error: "Inicia sesión de nuevo" });

  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Petición no válida" });
  }

  const text = String(body.text || "").trim().slice(0, MAX_TEXT);
  const img = body.image;
  const image =
    img && IMAGE_TYPES.includes(img.media_type) && typeof img.data === "string" && img.data.length <= MAX_IMAGE_B64
      ? img
      : null;
  if (!text && !image) return json(400, { error: "Describe lo que has comido o añade una foto" });

  const key = image ? null : cacheKey(text);
  const cached = key && cacheGet(key);
  if (cached) return json(200, { items: cached, cached: true });

  try {
    const items = await analyze({ text, image }, llm);
    if (key && items.length) cacheSet(key, items);
    return json(200, { items });
  } catch (e) {
    console.error(e);
    if (e instanceof LlmError) {
      return json(502, { error: e.status === 429 ? "Demasiadas peticiones, espera un momento" : "La IA no ha respondido" });
    }
    return json(502, { error: "La IA devolvió un formato inesperado, prueba otra vez" });
  }
};
