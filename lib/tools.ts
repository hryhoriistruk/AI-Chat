// 1) Tool definitions (Ollama/OpenAI format): the model only sees name, description, parameters.
export const tools = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description:
        "Get the current weather for a city. Use when the user asks about weather or temperature.",
      parameters: {
        type: "object",
        properties: {
          city: { type: "string", description: "City name in English, e.g. 'Kyiv'" },
        },
        required: ["city"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "calculate",
      description:
        "Evaluate a math expression with numbers and + - * / ( ) % operators. Use for any arithmetic.",
      parameters: {
        type: "object",
        properties: {
          expression: { type: "string", description: "e.g. '(12.5 * 4) / 3'" },
        },
        required: ["expression"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_current_time",
      description: "Get the current date and time in a given IANA timezone.",
      parameters: {
        type: "object",
        properties: {
          timezone: {
            type: "string",
            description: "IANA timezone, e.g. 'Europe/Kyiv'. Defaults to UTC.",
          },
        },
      },
    },
  },
];

// 2) Implementations: plain code run by YOUR server, not by the model.
function describeWeather(code: number) {
  if (code === 0) return "Clear sky";
  if (code <= 3) return "Partly cloudy";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code >= 85 && code <= 86) return "Snow showers";
  if (code >= 95) return "Thunderstorm";
  return "Unknown";
}

async function getWeather({ city }: { city: string }) {
  const geo = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`,
    { signal: AbortSignal.timeout(6000) }
  ).then((r) => r.json());
  const place = geo.results?.[0];
  if (!place) throw new Error(`City "${city}" not found`);

  const w = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,wind_speed_10m,weather_code`,
    { signal: AbortSignal.timeout(6000) }
  ).then((r) => r.json());

  return {
    city: place.name,
    country: place.country,
    temperature_c: w.current.temperature_2m,
    wind_kmh: w.current.wind_speed_10m,
    conditions: describeWeather(w.current.weather_code),
  };
}

function calculate({ expression }: { expression: string }) {
  // Whitelist characters: never eval arbitrary input.
  if (!/^[\d\s+\-*/().%]+$/.test(expression)) {
    throw new Error("Only numbers and + - * / ( ) % are allowed");
  }
  const result = Function(`"use strict"; return (${expression});`)();
  if (typeof result !== "number" || !Number.isFinite(result)) {
    throw new Error("Expression did not produce a finite number");
  }
  return { expression, result };
}

function getCurrentTime({ timezone = "UTC" }: { timezone?: string }) {
  return {
    timezone,
    time: new Date().toLocaleString("en-GB", { timeZone: timezone }),
  };
}

// 3) Dispatcher: tool name -> function.
export async function runTool(name: string, input: any): Promise<unknown> {
  switch (name) {
    case "get_weather":
      return getWeather(input);
    case "calculate":
      return calculate(input);
    case "get_current_time":
      return getCurrentTime(input);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
