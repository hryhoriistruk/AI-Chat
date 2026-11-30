const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "http://localhost:11434";
const MODEL = process.env.OLLAMA_MODEL ?? "llama3.2";

// Loading a model takes seconds. Doing it on page load makes the first reply fast.
export async function GET() {
  try {
    const res = await fetch(`${OLLAMA_HOST}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, keep_alive: "30m" }),
    });
    if (res.status === 404) {
      return Response.json({ ok: false, model: MODEL, error: `Model not found. Run: ollama pull ${MODEL}` });
    }
    return Response.json({ ok: res.ok, model: MODEL });
  } catch {
    return Response.json({ ok: false, model: MODEL, error: "Ollama is not running" });
  }
}
