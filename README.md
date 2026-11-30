# Toolbox: local LLM with tool use (Next.js + Ollama)

A streaming chat where a local model decides when to call tools: weather (Open-Meteo, no key), calculator, clock.

## Run
```bash
ollama pull llama3.2
npm install
cp .env.example .env.local
npm run dev
```
Open http://localhost:3000. Other tool-capable models: `qwen2.5:7b`, `llama3.1:8b`, `qwen3` (set `OLLAMA_MODEL`).

## Why it's fast
- Responses stream token by token (NDJSON), so text appears immediately.
- The model is preloaded on page load (`/api/warm`) and kept in memory (`keep_alive: 30m`).
- Multiple tool calls from one model turn run in parallel.
- Smaller context (`num_ctx: 4096`) and a short system prompt.
- The Stop button aborts generation on the Ollama side.

## Architecture
1. Browser posts chat history to `/api/chat`.
2. Server streams from Ollama `/api/chat` with `tools`, forwarding text tokens.
3. On `tool_calls`, server runs the functions, emits `tool_start`/`tool_end` events, appends `role: "tool"` messages and calls the model again.
4. Loop ends when the model answers without tool calls (`MAX_STEPS` guards runaway loops).

## Deploy
Ollama runs on your machine, so Vercel can't reach `localhost:11434`. Use a tunnel (Cloudflare Tunnel, ngrok) and set `OLLAMA_HOST`, or host Ollama on a VPS.
