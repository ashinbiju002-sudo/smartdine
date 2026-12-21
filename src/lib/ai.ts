// AI service adapter (SRS 6). Server-only; credentials come from the environment and are
// never logged or stored. Every caller has a deterministic fallback when the model fails,
// and failures are reported (kind + message, key redacted) instead of being hidden.

import { ApiError, FinishReason, GoogleGenAI, ThinkingLevel, type Content, type GenerateContentResponse } from "@google/genai";

// Models verified against this project's key with a real generateContent call (2026-12-16).
// `gemini-flash-latest` and `gemini-2.5-flash` return 404 here. Override with SMARTDINE_AI_MODEL,
// a comma-separated list tried in order (the next model is used on 404, 429, 5xx or timeout).
// Flash-lite models first: they answer in 1-5 s; gemini-3.5-flash often stalls until an upstream 504.
const DEFAULT_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.5-flash"];
const TIMEOUT_MS = 15_000; // per attempt
const TOTAL_BUDGET_MS = 40_000; // stop trying more models after this, then use the fallback
const RETRY_DELAY_MS = 1_200; // one quick retry on the same model after a fast 503 "high demand"

/** Reads the key at call time, tolerating stray quotes and whitespace from .env editing. */
function apiKey(): string {
  return (process.env.GEMINI_API_KEY ?? "").trim().replace(/^["']|["']$/g, "");
}

export function aiModels(): string[] {
  const list = (process.env.SMARTDINE_AI_MODEL ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return list.length ? list : DEFAULT_MODELS;
}

export function aiEnabled(): boolean {
  return apiKey().length > 0;
}

export type AiErrorKind = "disabled" | "auth" | "quota" | "model" | "timeout" | "network" | "blocked" | "empty" | "bad_request" | "server";

export interface AiError {
  kind: AiErrorKind;
  status?: number;
  model?: string;
  message: string;
}

export type AiResult = { ok: true; text: string; model: string } | { ok: false; error: AiError };

export interface AiText {
  text: string;
  model: string;
}

// Last outcome per server process, shown on the assistant page so failures are visible.
let lastOk: { at: Date; model: string } | null = null;
let lastError: (AiError & { at: Date }) | null = null;

export function aiProviderStatus() {
  return { configured: aiEnabled(), models: aiModels(), lastOk, lastError };
}

let client: GoogleGenAI | null = null;
let clientKey = "";
function getClient(): GoogleGenAI {
  const key = apiKey();
  if (!client || clientKey !== key) {
    // Works with both "AIza..." keys and the newer "AQ." keys: both are sent as x-goog-api-key.
    client = new GoogleGenAI({ apiKey: key, httpOptions: { timeout: TIMEOUT_MS } });
    clientKey = key;
  }
  return client;
}

function redact(s: string): string {
  const key = apiKey();
  let out = key ? s.split(key).join("[redacted]") : s;
  out = out.replace(/\b(AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z_-]{20,})\b/g, "[redacted]");
  return out;
}

/** Pulls the human-readable message out of the SDK's JSON error text. */
function shortMessage(raw: string): string {
  try {
    const j = JSON.parse(raw.slice(raw.indexOf("{")));
    if (j?.error?.message) return String(j.error.message);
  } catch {
    // not JSON; use as is
  }
  return raw;
}

function classify(err: unknown, model: string): AiError {
  if (err instanceof ApiError) {
    const message = redact(shortMessage(err.message)).slice(0, 300);
    const s = err.status;
    const kind: AiErrorKind =
      s === 401 || s === 403 || (s === 400 && /api key|API_KEY/i.test(message))
        ? "auth"
        : s === 429
          ? "quota"
          : s === 404
            ? "model"
            : s === 504 || s === 408
              ? "timeout"
              : s >= 500
                ? "server"
                : "bad_request";
    return { kind, status: s, model, message };
  }
  const msg = redact(err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 300);
  if (/abort|timeout|timed out/i.test(msg)) return { kind: "timeout", model, message: msg };
  return { kind: "network", model, message: msg };
}

const RETRY_NEXT_MODEL: AiErrorKind[] = ["model", "quota", "timeout", "server", "network"];

function blockedReason(res: GenerateContentResponse): string | null {
  if (res.promptFeedback?.blockReason) return `prompt blocked (${res.promptFeedback.blockReason})`;
  const r = res.candidates?.[0]?.finishReason;
  if (r && r !== FinishReason.STOP && r !== FinishReason.MAX_TOKENS) return `response stopped (${r})`;
  return null;
}

// Models that rejected thinkingConfig; they are retried and later called without it.
const noThinking = new Set<string>();

interface GenerateOpts {
  system: string;
  contents: Content[];
  maxTokens: number;
  json?: Record<string, unknown>;
  temperature?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function generate(opts: GenerateOpts): Promise<AiResult> {
  if (!aiEnabled()) return { ok: false, error: { kind: "disabled", message: "GEMINI_API_KEY is not set" } };
  let error: AiError = { kind: "empty", message: "no model attempted" };
  const begun = Date.now();

  models: for (const model of aiModels()) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (Date.now() - begun > TOTAL_BUDGET_MS) break models;
      const started = Date.now();
      try {
        const res = await getClient().models.generateContent({
          model,
          contents: opts.contents,
          config: {
            systemInstruction: opts.system,
            maxOutputTokens: opts.maxTokens,
            temperature: opts.temperature,
            ...(noThinking.has(model) ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }),
            ...(opts.json ? { responseMimeType: "application/json", responseJsonSchema: opts.json } : {}),
          },
        });
        const blocked = blockedReason(res);
        const text = res.text?.trim() ?? "";
        if (blocked) error = { kind: "blocked", model, message: blocked };
        else if (!text) error = { kind: "empty", model, message: "model returned no text" };
        else {
          const used = res.modelVersion ?? model;
          lastOk = { at: new Date(), model: used };
          console.info(`[ai] ${used} ok in ${Date.now() - started} ms`);
          return { ok: true, text, model: used };
        }
        break models; // blocked or empty: another model will not help
      } catch (err) {
        error = classify(err, model);
        if (error.kind === "bad_request" && /thinking/i.test(error.message) && !noThinking.has(model)) {
          noThinking.add(model);
          attempt--; // same attempt again without thinkingConfig
          continue;
        }
        const took = Date.now() - started;
        console.error(`[ai] ${model} attempt ${attempt} failed after ${took} ms: ${error.kind}${error.status ? ` ${error.status}` : ""} - ${error.message}`);
        if (!RETRY_NEXT_MODEL.includes(error.kind)) break models;
        // A fast 503 is usually a momentary overload: retry this model once, else move on.
        if (error.status === 503 && took < 5_000 && attempt === 1) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        continue models;
      }
    }
  }

  lastError = { ...error, at: new Date() };
  return { ok: false, error };
}

export interface ChatTurn {
  role: "user" | "model";
  text: string;
}

/** Multi-turn chat completion with conversation history. */
export function aiChat(system: string, history: ChatTurn[], message: string, maxTokens = 1024): Promise<AiResult> {
  const contents: Content[] = [...history, { role: "user" as const, text: message }].map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));
  return generate({ system, contents, maxTokens, temperature: 0.7 });
}

/** Plain-text completion. Returns null when AI is disabled or fails (failure is logged). */
export async function aiComplete(system: string, user: string, maxTokens = 2048): Promise<AiText | null> {
  const r = await generate({ system, contents: [{ role: "user", parts: [{ text: user }] }], maxTokens });
  return r.ok ? { text: r.text, model: r.model } : null;
}

export type AiJsonResult = { ok: true; data: unknown; model: string } | { ok: false; error: AiError };

/** JSON completion constrained by a JSON schema (structured outputs), with the failure reason. Caller must still validate. */
export async function aiJsonResult(system: string, user: string, schema: Record<string, unknown>): Promise<AiJsonResult> {
  const r = await generate({ system, contents: [{ role: "user", parts: [{ text: user }] }], maxTokens: 2048, json: schema });
  if (!r.ok) return r;
  try {
    return { ok: true, data: JSON.parse(r.text), model: r.model };
  } catch {
    console.warn("[ai] invalid JSON from model; using fallback");
    return { ok: false, error: { kind: "bad_request", model: r.model, message: "model returned invalid JSON" } };
  }
}

/** JSON completion constrained by a JSON schema (structured outputs). Caller must still validate. */
export async function aiJson(
  system: string,
  user: string,
  schema: Record<string, unknown>,
): Promise<{ data: unknown; model: string } | null> {
  const r = await aiJsonResult(system, user, schema);
  return r.ok ? { data: r.data, model: r.model } : null;
}

/** Human-readable reason for the UI. Never contains the key. */
export function describeAiError(e: AiError): string {
  switch (e.kind) {
    case "disabled":
      return "No Gemini API key is configured.";
    case "auth":
      return `Gemini rejected the API key (${e.message}). Check GEMINI_API_KEY.`;
    case "quota":
      return "Gemini quota or rate limit reached. Try again shortly.";
    case "model":
      return `Gemini model ${e.model} is not available to this API key. Set SMARTDINE_AI_MODEL.`;
    case "timeout":
      return "Gemini took too long to respond.";
    case "network":
      return "Could not reach the Gemini API (network error).";
    case "blocked":
      return `Gemini declined to answer: ${e.message}.`;
    case "server":
      return `Gemini server error (${e.status}).`;
    default:
      return `Gemini request failed: ${e.message}`;
  }
}
