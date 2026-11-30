"use client";

import { useEffect, useRef, useState } from "react";

type Call = {
  id: string;
  name: string;
  input: any;
  output?: any;
  error?: boolean;
  ms?: number;
  status: "running" | "done";
};
type Msg = { role: "user" | "assistant"; content: string; calls?: Call[] };
type Status = "loading" | "ready" | "offline";

const SUGGESTIONS = [
  { tool: "get_weather", text: "What's the weather in Lisbon right now?" },
  { tool: "calculate", text: "What is (1249 * 17) / 3.5?" },
  { tool: "get_current_time", text: "What time is it in Tokyo and in Kyiv?" },
];

function ToolCard({ call }: { call: Call }) {
  const running = call.status === "running";
  const out = call.output;

  return (
    <div className={`card ${running ? "running" : ""} ${call.error ? "failed" : ""}`}>
      <div className="card-head">
        <span className="dot" aria-hidden />
        <code>{call.name}</code>
        <span className="ms">{running ? "running…" : `${call.ms} ms`}</span>
      </div>

      {running && <pre className="args">{JSON.stringify(call.input)}</pre>}

      {!running && call.error && <p className="card-error">{String(out)}</p>}

      {!running && !call.error && call.name === "get_weather" && (
        <div className="weather">
          <span className="big">{Math.round(out.temperature_c)}°C</span>
          <div>
            <strong>{out.city}</strong>, {out.country}
            <div className="sub">
              {out.conditions} · wind {out.wind_kmh} km/h
            </div>
          </div>
        </div>
      )}

      {!running && !call.error && call.name === "calculate" && (
        <div className="calc">
          <span className="sub">{out.expression} =</span>
          <span className="big">{out.result}</span>
        </div>
      )}

      {!running && !call.error && call.name === "get_current_time" && (
        <div className="calc">
          <span className="sub">{out.timezone}</span>
          <span className="big small">{out.time}</span>
        </div>
      )}

      {!running && (
        <details>
          <summary>Raw JSON</summary>
          <pre>{JSON.stringify({ input: call.input, output: out }, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>("loading");
  const [model, setModel] = useState("");
  const [warning, setWarning] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Preload the model so the first answer isn't slow.
  useEffect(() => {
    fetch("/api/warm")
      .then((r) => r.json())
      .then((d) => {
        setModel(d.model);
        setStatus(d.ok ? "ready" : "offline");
        if (!d.ok) setWarning(d.error ?? "");
      })
      .catch(() => setStatus("offline"));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const updateLast = (fn: (m: Msg) => Msg) =>
    setMessages((prev) => [...prev.slice(0, -1), fn(prev[prev.length - 1])]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;

    const history = [...messages, { role: "user", content } as Msg];
    setMessages([...history, { role: "assistant", content: "", calls: [] }]);
    setInput("");
    setBusy(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({ messages: history.map(({ role, content }) => ({ role, content })) }),
      });
      if (!res.body) throw new Error("No response stream");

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
          const ev = JSON.parse(line);

          if (ev.type === "token") {
            updateLast((m) => ({ ...m, content: m.content + ev.text }));
          } else if (ev.type === "tool_start") {
            updateLast((m) => ({
              ...m,
              calls: [...(m.calls ?? []), { id: ev.id, name: ev.name, input: ev.input, status: "running" }],
            }));
          } else if (ev.type === "tool_end") {
            updateLast((m) => ({
              ...m,
              calls: (m.calls ?? []).map((c) =>
                c.id === ev.id ? { ...c, output: ev.output, error: ev.error, ms: ev.ms, status: "done" } : c
              ),
            }));
          } else if (ev.type === "error") {
            updateLast((m) => ({ ...m, content: ev.message }));
          }
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        updateLast((m) => ({ ...m, content: "Something went wrong. Try again." }));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      inputRef.current?.focus();
    }
  }

  const empty = messages.length === 0;

  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden />
          <span>Toolbox</span>
        </div>
        <div className="right">
          <span className={`pill ${status}`}>
            <span className="led" aria-hidden />
            {status === "loading" && "Loading model…"}
            {status === "ready" && `${model} ready`}
            {status === "offline" && "Ollama offline"}
          </span>
          {!empty && (
            <button className="ghost" onClick={() => !busy && setMessages([])} disabled={busy}>
              New chat
            </button>
          )}
        </div>
      </header>

      {status === "offline" && warning && <p className="banner">{warning}</p>}

      <main className="thread" aria-live="polite">
        {empty && (
          <section className="hero">
            <h1>Ask something that needs a tool.</h1>
            <p>A model running on your machine decides when to check the weather, do the math, or read the clock.</p>
            <div className="suggest">
              {SUGGESTIONS.map((s) => (
                <button key={s.text} onClick={() => send(s.text)}>
                  <span>{s.text}</span>
                  <code>{s.tool}</code>
                </button>
              ))}
            </div>
          </section>
        )}

        {messages.map((m, i) => (
          <article key={i} className={`msg ${m.role}`}>
            {m.role === "user" ? (
              <p className="bubble">{m.content}</p>
            ) : (
              <>
                {m.calls?.map((c) => <ToolCard key={c.id} call={c} />)}
                {m.content ? (
                  <p className="answer">
                    {m.content}
                    {busy && i === messages.length - 1 && <span className="cursor" aria-hidden />}
                  </p>
                ) : (
                  busy &&
                  i === messages.length - 1 &&
                  !m.calls?.length && <p className="answer muted">Thinking<span className="cursor" aria-hidden /></p>
                )}
              </>
            )}
          </article>
        ))}
        <div ref={bottomRef} />
      </main>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message the model"
          aria-label="Message"
          autoFocus
        />
        {busy ? (
          <button type="button" className="stop" onClick={() => abortRef.current?.abort()}>
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!input.trim()}>
            Send
          </button>
        )}
      </form>
    </div>
  );
}
