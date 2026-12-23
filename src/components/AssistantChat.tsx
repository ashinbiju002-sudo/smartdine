"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { askAssistantAction } from "@/app/actions/assistant";
import type { ProviderInfo } from "@/lib/services/assistant";
import { Icon } from "./Icon";

type Turn = { role: "user" | "bot"; text: string; facts?: string[]; usedAI?: boolean; provider?: ProviderInfo; suggested?: string[] };

/** Approved restaurants, so names the assistant mentions can be shown as cards. */
export type ChatRestaurant = { id: string; name: string; area: string; cuisines: string; imageUrl: string | null; rating: number };

const SUGGESTIONS = [
  "Which restaurants have vegetarian food under ₹500?",
  "Is there a table for 4 tonight?",
  "What deals are available now?",
  "What time does Malabar Spice House open?",
  "Show my bookings and queue position",
];

export function AssistantChat({ restaurants = [] }: { restaurants?: ChatRestaurant[] }) {
  const byName = new Map(restaurants.map((r) => [r.name.toLowerCase(), r]));
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, startTransition] = useTransition();
  // Restaurants already suggested in this chat, so follow-ups like "another option" don't repeat them.
  const suggested = useRef<string[]>([]);

  function ask(q: string) {
    const text = q.trim();
    if (!text || pending) return;
    const history = turns.map((t) => ({ role: t.role, text: t.text }));
    setTurns((t) => [...t, { role: "user", text }]);
    setQuestion("");
    startTransition(async () => {
      try {
        const res = await askAssistantAction(text, { history, suggested: suggested.current });
        // Most recent suggestion last, so "is it open?" refers to the restaurant just mentioned.
        for (const name of res.suggested ?? []) suggested.current = [...suggested.current.filter((n) => n !== name), name];
        setTurns((t) => [...t, { role: "bot", text: res.answer, facts: res.facts, usedAI: res.usedAI, provider: res.provider, suggested: res.suggested }]);
      } catch {
        setTurns((t) => [
          ...t,
          {
            role: "bot",
            text: "The assistant is unavailable right now. Please browse restaurants directly.",
            provider: { mode: "fallback", reason: "Could not reach the SmartDine server." },
          },
        ]);
      }
    });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    ask(question);
  }

  return (
    <div className="assistant-shell stack">
      <div className="chat" aria-live="polite">
        {turns.length === 0 ? (
          <div className="stack-sm">
            <small>Try asking:</small>
            <div className="chips">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" className="btn btn-ghost btn-sm" onClick={() => ask(s)} disabled={pending}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {turns.map((t, i) => {
          const recs = t.role === "bot" ? (t.suggested ?? []).map((n) => byName.get(n.toLowerCase())).filter((r): r is ChatRestaurant => Boolean(r)).slice(0, 3) : [];
          return (
          <div key={i} className={`bubble ${t.role}`} style={{ whiteSpace: "pre-line" }}>
            {t.text}
            {t.role === "bot" && t.provider ? (
              <div style={{ fontSize: "0.75rem", marginTop: 6, opacity: 0.75 }}>
                {t.provider.mode === "gemini" ? `Gemini · ${t.provider.model}` : `Fallback mode · ${t.provider.reason}`}
              </div>
            ) : null}
            {t.role === "bot" && t.facts && t.facts.length > 0 && t.usedAI ? (
              <details style={{ marginTop: 8 }}>
                <summary style={{ fontSize: "0.8rem" }}>Data used ({t.facts.length})</summary>
                <ul style={{ fontSize: "0.82rem", paddingLeft: 18, margin: "6px 0 0" }}>
                  {t.facts.map((f, j) => (
                    <li key={j}>{f}</li>
                  ))}
                </ul>
              </details>
            ) : null}
            {recs.length > 0 ? (
              <div className="chat-recs">
                {recs.map((r) => (
                  <Link key={r.id} href={`/restaurants/${r.id}`} className="chat-rec">
                    <span className="thumb">
                      {r.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.imageUrl} alt="" loading="lazy" />
                      ) : null}
                    </span>
                    <span className="grow">
                      <strong>{r.name}</strong>
                      <small>
                        {r.cuisines} · {r.area}
                        {r.rating ? ` · ${r.rating.toFixed(1)}★` : ""}
                      </small>
                    </span>
                    <Icon name="chevronRight" width={16} height={16} style={{ color: "var(--muted)", flex: "none" }} />
                  </Link>
                ))}
              </div>
            ) : null}
          </div>
          );
        })}
        {pending ? (
          <div className="bubble bot typing" role="status" aria-label="The assistant is typing">
            <i />
            <i />
            <i />
          </div>
        ) : null}
      </div>
      <form onSubmit={onSubmit} className="chat-send">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about menus, tables, deals..."
          aria-label="Your question"
          maxLength={500}
        />
        <button className="btn btn-gold" type="submit" disabled={pending || !question.trim()} aria-busy={pending || undefined}>
          Ask
        </button>
      </form>
    </div>
  );
}
