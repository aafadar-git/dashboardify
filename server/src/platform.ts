// External capabilities for the standalone server: web search via the
// Brave Search API and LLM inference via the Gemini API. Keys are read
// from the environment (BRAVE_API_KEY / GEMINI_API_KEY) and never leave
// the server. Without a key the corresponding feature reports a clear
// configuration error instead of failing obscurely.

import type { z } from "zod";
import type { WebSearchResult } from "./runtime";

function braveKey(): string {
  return process.env.BRAVE_API_KEY ?? "";
}

function geminiKey(): string {
  return process.env.GEMINI_API_KEY ?? "";
}

function geminiModel(): string {
  return process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
}

export async function webSearch(
  query: string,
): Promise<{ content: { results: WebSearchResult[] } }> {
  const key = braveKey();
  if (!key) {
    throw new Error(
      "Web search is not configured on this server (BRAVE_API_KEY is missing).",
    );
  }
  const url =
    "https://api.search.brave.com/res/v1/web/search?q=" +
    encodeURIComponent(query) +
    "&count=10";
  const res = await fetch(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": key },
  });
  if (!res.ok) {
    throw new Error(`Web search failed (${res.status}).`);
  }
  const data = (await res.json()) as {
    web?: {
      results?: {
        title?: string;
        url?: string;
        description?: string;
        page_age?: string;
        profile?: { name?: string; long_name?: string };
        meta_url?: { hostname?: string };
      }[];
    };
  };
  const results: WebSearchResult[] = (data.web?.results ?? []).map((r) => ({
    title: r.title ?? "",
    url: r.url ?? "",
    snippet: r.description ?? "",
    source: r.profile?.long_name ?? r.profile?.name ?? r.meta_url?.hostname ?? "",
    published_at: r.page_age ?? "",
  }));
  return { content: { results } };
}

async function geminiGenerate(prompt: string): Promise<string> {
  const key = geminiKey();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel()}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    },
  );
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 200);
    throw new Error(`AI request failed (${res.status}): ${detail}`);
  }
  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  return (
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? ""
  );
}

// Mirrors the hosted inference contract the actions were written against:
// send a prompt, get back the object described by the supplied zod schema.
export async function inferenceComplete(
  prompt: string,
  schema?: z.ZodType,
): Promise<unknown> {
  if (!geminiKey()) {
    throw new Error(
      "AI features are not configured on this server (GEMINI_API_KEY is missing).",
    );
  }
  let text = await geminiGenerate(prompt);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const parsed: unknown = JSON.parse(text);
      return schema ? schema.parse(parsed) : parsed;
    } catch {
      if (attempt === 1) break;
      text = await geminiGenerate(
        prompt +
          "\n\nImportant: return ONLY a single valid JSON value matching the requested shape — no commentary, no markdown fences.",
      );
    }
  }
  throw new Error("The AI response could not be parsed as JSON.");
}

// Fetches a web page and reduces it to readable text for the research
// pass. Best-effort: any failure returns an empty string.
export async function fetchPageText(url: string): Promise<string> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12_000);
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "follow",
    });
    clearTimeout(timer);
    if (!res.ok) return "";
    const html = await res.text();
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 6000);
  } catch {
    return "";
  }
}
