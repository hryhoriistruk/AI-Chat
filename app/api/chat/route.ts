import { NextRequest } from "next/server";
import { runTool, tools } from "@/lib/tools";

export const maxDuration = 60;

const OLLAMA_HOST = process.env.OLLAMA_HOST ?? "http://localhost:11434";
const MODEL = process.env.OLLAMA_MODEL ?? "llama3.2"; // must support tools
const MAX_STEPS = 5;

const SYSTEM =
  "You are a concise assistant. Call a tool whenever it gives a more accurate answer. " +
  "Answer in the user's language, in a few short sentences.";

type ChatMessage = { role: "user" | "assistant"; content: string };
type ToolCall = { function: { name: string; arguments: unknown } };
type OllamaMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ToolCall[];
  tool_name?: string;
};

function parseArgs(raw: unknown): any {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw || "{}");
    } catch {
      return {};
    }
  }
  return raw ?? {};
}

export async function POST(req: NextRequest) {
  const { messages } = (await req.json()) as { messages: ChatMessage[] };
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      // Every event is one JSON line (NDJSON) so the UI can render tokens immediately.
      const send = (event: object) => controller.enqueue(enc.encode(JSON.stringify(event) + "\n"));

      try {
        const history: OllamaMessage[] = [{ role: "system", content: SYSTEM }, ...messages];

        for (let step = 0; step < MAX_STEPS; step++) {
          const res = await fetch(`${OLLAMA_HOST}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: req.signal, // Stop button cancels generation on the Ollama side too
            body: JSON.stringify({
              model: MODEL,
              messages: history,
              tools,
              stream: true,
              keep_alive: "30m", // keep the model in memory between requests
              options: { temperature: 0.3, num_ctx: 4096 },
            }),
          });
          if (!res.ok || !res.body) throw new Error(`Ollama ${res.status}: ${await res.text()}`);

          // Read the NDJSON stream from Ollama and forward text tokens as they arrive.
          let content = "";
          const calls: ToolCall[] = [];
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split("\n");
            buf = lines.pop() ?? "";
            for (const line of lines) {
              if (!line.trim()) continue;
              const chunk = JSON.parse(line);
              if (chunk.message?.content) {
                content += chunk.message.content;
                send({ type: "token", text: chunk.message.content });
              }
              if (chunk.message?.tool_calls) calls.push(...chunk.message.tool_calls);
            }
          }

          if (calls.length === 0) {
            send({ type: "done" });
            return;
          }

          history.push({ role: "assistant", content, tool_calls: calls });

          // Run all requested tools in parallel (faster than one by one).
          const results = await Promise.all(
            calls.map(async (call, i) => {
              const id = `${step}-${i}`;
              const name = call.function.name;
              const input = parseArgs(call.function.arguments);
              const t0 = Date.now();
              send({ type: "tool_start", id, name, input });
              try {
                const output = await runTool(name, input);
                send({ type: "tool_end", id, output, ms: Date.now() - t0 });
                return { name, content: JSON.stringify(output) };
              } catch (e) {
                const message = e instanceof Error ? e.message : "Tool failed";
                send({ type: "tool_end", id, output: message, error: true, ms: Date.now() - t0 });
                return { name, content: `Error: ${message}` };
              }
            })
          );
          for (const r of results) history.push({ role: "tool", tool_name: r.name, content: r.content });
        }

        send({ type: "token", text: "\n\n(Stopped: tool-call limit reached.)" });
        send({ type: "done" });
      } catch (e) {
        if (req.signal.aborted) return;
        const offline = e instanceof TypeError;
        send({
          type: "error",
          message: offline
            ? "Can't reach Ollama. Start it with `ollama serve` and check OLLAMA_HOST."
            : e instanceof Error
              ? e.message
              : "Request failed",
        });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
