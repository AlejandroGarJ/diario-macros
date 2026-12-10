// POST /api/analyze
// Recibe { text, image?: { media_type, data(base64) } } y devuelve { items: [...] }.
// Los macros salen de la tabla USDA (ver lib/pipeline.mjs); el LLM solo extrae
// alimentos y gramos y elige el alimento de la tabla.
// Solo responde a usuarios con sesión válida de Supabase, para que nadie más
// gaste tu crédito o tu cuota del LLM.
import foods from "../../data/foods.json" with { type: "json" };
import { FoodIndex } from "./lib/foods.mjs";
import { llmFromEnv, LlmError } from "./lib/llm.mjs";
import { analyzeGrounded } from "./lib/pipeline.mjs";

const MAX_TEXT = 1500;
const MAX_IMAGE_B64 = 4_000_000; // ~3 MB de imagen
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

// Se construye una vez por instancia de la función y se reutiliza entre peticiones.
const index = new FoodIndex(foods.foods);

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

  try {
    return json(200, { items: await analyzeGrounded({ text, image }, { llm, index }) });
  } catch (e) {
    console.error(e);
    if (e instanceof LlmError) {
      return json(502, { error: e.status === 429 ? "Demasiadas peticiones, espera un momento" : "La IA no ha respondido" });
    }
    return json(502, { error: "La IA devolvió un formato inesperado, prueba otra vez" });
  }
};
