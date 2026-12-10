// Cliente LLM mínimo para dos proveedores, sin dependencias:
// - "anthropic": API de Claude (ANTHROPIC_API_KEY, ANTHROPIC_MODEL)
// - "openai":   cualquier API compatible con OpenAI. Por defecto Groq (gratis):
//               LLM_API_KEY, LLM_BASE_URL, LLM_MODEL, LLM_VISION_MODEL (para fotos),
//               LLM_REASONING_EFFORT (gpt-oss: low por defecto) y LLM_FALLBACK_MODEL.
// Si están las dos keys, se usa LLM_PROVIDER (o Groq si no se indica).

export function llmFromEnv(env = process.env) {
  const provider = env.LLM_PROVIDER || (env.LLM_API_KEY ? "openai" : env.ANTHROPIC_API_KEY ? "anthropic" : null);
  if (provider === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) return null;
    const model = env.ANTHROPIC_MODEL || "claude-haiku-5-5";
    return { provider, model, visionModel: model, apiKey: env.ANTHROPIC_API_KEY };
  }
  if (provider === "openai") {
    if (!env.LLM_API_KEY) return null;
    const model = env.LLM_MODEL || "openai/gpt-oss-120b";
    return {
      provider,
      model,
      // Llama 4 Scout se retiró de Groq en julio de 2026; Qwen 3.8 27B es el modelo con visión.
      visionModel: env.LLM_VISION_MODEL || "qwen/qwen3.8-27b",
      // Cuánto "piensa" gpt-oss antes de responder. Por defecto Groq usa "medium";
      // con "low" gasta muchos menos tokens de la cuota diaria.
      reasoningEffort: env.LLM_REASONING_EFFORT || "low",
      // Si se agota la cuota diaria del modelo principal, la app reintenta con este
      // (en Groq cada modelo tiene su propia cuota). "none" lo desactiva.
      fallbackModel: env.LLM_FALLBACK_MODEL === "none" ? null : env.LLM_FALLBACK_MODEL || "qwen/qwen3.8-27b",
      apiKey: env.LLM_API_KEY,
      baseUrl: (env.LLM_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, ""),
    };
  }
  return null;
}

// Parámetros de razonamiento por familia de modelo (Groq).
export function reasoning(model, effort) {
  if (/gpt-oss/.test(model)) return effort ? { reasoning_effort: effort } : {};
  // Qwen 3.x: "none" = modo instrucción, sin tokens de razonamiento (basta para extraer JSON).
  if (/qwen3/i.test(model)) return { reasoning_effort: "none" };
  return {};
}

// Groq responde 429 tanto por límite por minuto como por día; solo el diario justifica cambiar de modelo.
export const isDailyLimit = (e) => e instanceof LlmError && e.status === 429 && /per day|\(TPD\)|\(RPD\)/i.test(e.message);

export class LlmError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Envía un único mensaje de usuario (texto + imagen opcional) y devuelve el texto de la respuesta.
export async function complete(cfg, { prompt, image, maxTokens = 1500 }) {
  const model = image ? cfg.visionModel : cfg.model;
  let r;
  if (cfg.provider === "anthropic") {
    const content = [];
    if (image) content.push({ type: "image", source: { type: "base64", media_type: image.media_type, data: image.data } });
    content.push({ type: "text", text: prompt });
    r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: "user", content }] }),
    });
  } else {
    const content = image
      ? [
          { type: "image_url", image_url: { url: `data:${image.media_type};base64,${image.data}` } },
          { type: "text", text: prompt },
        ]
      : prompt;
    r = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature: 0,
        response_format: { type: "json_object" },
        ...reasoning(model, cfg.reasoningEffort),
        messages: [{ role: "user", content }],
      }),
    });
  }
  if (!r.ok) throw new LlmError(r.status, `${cfg.provider} ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const data = await r.json();
  if (cfg.provider === "anthropic") return (data.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
  return data.choices?.[0]?.message?.content || "";
}

// Extrae el primer objeto JSON de una respuesta (tolera ```json y texto alrededor).
export function parseJson(raw) {
  const s = String(raw).replace(/```(?:json)?/g, "").trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end < 0) throw new SyntaxError("Sin JSON en la respuesta");
  return JSON.parse(s.slice(start, end + 1));
}
