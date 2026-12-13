// The only file that names the model provider. It turns a prompt into text and knows no rules:
// the timeout, the fallback and the checks on the answer are in src/services/suggestions.js.
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';

export function createGeminiClient({ apiKey, model = 'gemini-3.5-flash-lite', fetch = globalThis.fetch }) {
  return {
    async generate(prompt, { signal } = {}) {
      const res = await fetch(`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }),
        signal,
      });
      // the status only: the body may echo the prompt, and the key must never reach a log
      if (!res.ok) throw new Error(`model provider answered ${res.status}`);
      // a malformed body is an empty answer, and the service then uses its fallback
      const body = await res.json().catch(() => null);
      return body?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    },
  };
}

/** a client when GEMINI_API_KEY is set, otherwise null and the app uses the fallback */
export function geminiFromEnv(env) {
  return env.GEMINI_API_KEY ? createGeminiClient({ apiKey: env.GEMINI_API_KEY, model: env.MODEL_NAME || undefined }) : null;
}
