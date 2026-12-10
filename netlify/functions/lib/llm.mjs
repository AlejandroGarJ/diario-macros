// Cliente LLM mínimo para dos proveedores, sin dependencias:
// - "anthropic": API de Claude (ANTHROPIC_API_KEY, ANTHROPIC_MODEL)
// - "openai":   cualquier API compatible con OpenAI. Por defecto Groq (gratis):
//               LLM_API_KEY, LLM_BASE_URL, LLM_MODEL, LLM_VISION_MODEL (para fotos).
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
      visionModel: env.LLM_VISION_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct",
      apiKey: env.LLM_API_KEY,
      baseUrl: (env.LLM_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, ""),
    };
  }
  return null;
}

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
