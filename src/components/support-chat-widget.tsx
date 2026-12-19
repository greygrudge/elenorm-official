/**
 * Floating support chat — ELENORM Concierge.
 *
 * Compact circular button with soft shadow. Hides on scroll-down, reappears on scroll-up.
 * Panel opens as a luxury concierge chat: quick-topic chips before the first message,
 * message bubbles with subtle bg on assistant, filled foreground on user.
 */
import { useState, useRef, useEffect, useCallback } from "react";
import { MessageCircle, X, Send, Loader2, Phone, UserRound, RotateCcw } from "lucide-react";
import { whatsappHref } from "@/lib/whatsapp";
import { useQuery } from "@tanstack/react-query";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { settingsQueryOptions } from "@/lib/settings";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { supabase } from "@/integrations/supabase/client";

type Msg = { role: "user" | "assistant"; content: string; agent?: boolean };

const STORAGE_KEY = "elenorm.support.session";
const CONV_KEY = "elenorm.support.conv";
/**
 * Quick topics send a fuller prompt than the visible label so the assistant
 * gets enough intent to answer usefully on the very first turn.
 */
const QUICK_TOPICS: ReadonlyArray<{ label: string; prompt: string }> = [
  {
    label: "Product Recommendations",
    prompt: "What do you recommend from your current collection? Show me a couple of best sellers.",
  },
  {
    label: "Sizing Advice",
    prompt: "I need help choosing my size. What are the measurements for each size?",
  },
  {
    label: "Order Tracking",
    prompt: "How do I track my order and how long does delivery take?",
  },
  {
    label: "Returns & Exchanges",
    prompt: "What is your return and exchange policy?",
  },
];

function getOrCreateSessionId(): string {
  if (typeof window === "undefined") return "";
  let sid = localStorage.getItem(STORAGE_KEY);
  if (!sid) {
    sid =
      (globalThis.crypto?.randomUUID?.() as string | undefined) ??
      `s_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(STORAGE_KEY, sid);
  }
  return sid;
}

/**
 * A signed-in shopper is identified by their account, so their chat follows
 * them across devices and browsers instead of starting over. Guests fall back
 * to the localStorage session id alone.
 */
async function authHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export function SupportChatWidget() {
  const flag = useFeatureFlag("support_chat");
  const settings = useQuery(settingsQueryOptions).data ?? DEFAULT_SETTINGS;
  const brandMark = settings.brand.logo_text || settings.brand.name;
  // Copy + availability are admin-editable in Settings → Support Widget.
  const support = settings.support ?? DEFAULT_SETTINGS.support;
  // Optional human hand-off. Shown only when the admin enabled WhatsApp for
  // the widget AND a WhatsApp destination is configured under Contact.
  const waHref =
    support.whatsapp_enabled === false
      ? null
      : whatsappHref(settings.contact?.whatsapp || settings.socials?.whatsapp);
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(true);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasNew, setHasNew] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [escalated, setEscalated] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const restoredFor = useRef<string | null>(null);
  const msgCountRef = useRef(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastScrollY = useRef(0);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setConversationId(localStorage.getItem(CONV_KEY));
    }
  }, []);

  // Replay the shopper's ONE ongoing conversation the first time the panel
  // opens. The server resolves it from the signed-in account (or the guest
  // session id), so a reload, a new tab, or signing in all continue the same
  // thread instead of starting another chat.
  useEffect(() => {
    if (!open) return;
    const key = conversationId ?? "resolve";
    if (restoredFor.current === key) return;
    restoredFor.current = key;
    let cancelled = false;
    setRestoring(true);
    (async () => {
      try {
        const qs = new URLSearchParams({ sessionId: getOrCreateSessionId() });
        if (conversationId) qs.set("conversationId", conversationId);
        const res = await fetch(`/api/public/support-chat?${qs.toString()}`, {
          headers: await authHeaders(),
        });
        const json = res.ok ? await res.json() : { messages: [] };
        if (cancelled) return;
        if (json?.conversationId && json.conversationId !== conversationId) {
          restoredFor.current = json.conversationId;
          setConversationId(json.conversationId);
          try {
            localStorage.setItem(CONV_KEY, json.conversationId);
          } catch {
            // ignore
          }
        }
        if (Array.isArray(json?.messages) && json.messages.length > 0) {
          setMessages((prev) => (prev.length > 0 ? prev : (json.messages as Msg[])));
        }
        // A staff reply flips the conversation back to "open" in the inbox, so
        // an agent turn in the transcript is just as authoritative as the flag.
        if (
          json?.status === "escalated" ||
          (Array.isArray(json?.messages) && json.messages.some((m: Msg) => m.agent))
        ) {
          setEscalated(true);
        }
      } catch {
        // offline — the next open retries
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, conversationId]);

  // Live poll for staff replies typed in the admin inbox. Runs while the panel
  // is open, and keeps running (slower) after a hand-off so a reply that lands
  // with the widget closed still raises the unread dot.
  useEffect(() => {
    if ((!open && !escalated) || !conversationId) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const qs = new URLSearchParams({ conversationId, sessionId: getOrCreateSessionId() });
        const res = await fetch(`/api/public/support-chat?${qs.toString()}`, {
          headers: await authHeaders(),
        });
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled || !Array.isArray(json?.messages)) return;
        const server = json.messages as Msg[];
        // Only adopt the server transcript when it is strictly ahead —
        // otherwise an in-flight optimistic turn would flicker away.
        if (server.length > msgCountRef.current) {
          setMessages(server);
          if (!open) setHasNew(true);
        }
        if (json?.status === "escalated" || server.some((m) => m.agent)) setEscalated(true);
      } catch {
        // transient network error — next tick retries
      }
    };
    // Poll faster once a hand-off is pending/active so staff replies land quickly.
    const id = window.setInterval(
      () => {
        if (!busy) void tick();
      },
      open ? (escalated ? 5_000 : 12_000) : 20_000,
    );

    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [open, conversationId, busy, escalated]);

  // Focus the composer whenever the panel opens or a reply lands.
  // Skip auto-focus on touch devices to avoid popping the virtual keyboard.
  useEffect(() => {
    if (open && !busy) {
      const isTouch =
        typeof window !== "undefined" &&
        "matchMedia" in window &&
        window.matchMedia("(pointer: coarse)").matches;
      if (!isTouch) inputRef.current?.focus();
    }
  }, [open, busy]);

  // Hide button on scroll-down, show on scroll-up
  useEffect(() => {
    lastScrollY.current = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastScrollY.current;
      if (Math.abs(delta) < 8) return;
      if (delta > 0 && y > 120) setVisible(false);
      else setVisible(true);
      lastScrollY.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    // Keeps the poll's "server is ahead" comparison honest without making the
    // interval depend on the message array.
    msgCountRef.current = messages.length;
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages, open]);

  const doSend = useCallback(
    async (text: string) => {
      if (!text || busy) return;
      setMessages((m) => [...m, { role: "user", content: text }]);
      setBusy(true);
      try {
        const res = await fetch("/api/public/support-chat", {
          method: "POST",
          headers: { "content-type": "application/json", ...(await authHeaders()) },
          body: JSON.stringify({
            message: text,
            sessionId: getOrCreateSessionId(),
            conversationId,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setMessages((m) => [
            ...m,
            {
              role: "assistant",
              content:
                json?.message ??
                (res.status === 429
                  ? "You're sending messages very quickly — please wait a moment."
                  : "Sorry, something went wrong. Please try again."),
            },
          ]);
          return;
        }
        if (json.conversationId) {
          setConversationId(json.conversationId);
          try {
            localStorage.setItem(CONV_KEY, json.conversationId);
          } catch {
            // ignore
          }
        }
        if (json.handoff) {
          // A human owns this thread — no AI turn comes back. The staff reply
          // arrives through the polling loop instead.
          setEscalated(true);
          return;
        }
        setMessages((m) => [...m, { role: "assistant", content: json.reply ?? "" }]);
        if (!open) setHasNew(true);
      } catch {
        setMessages((m) => [
          ...m,
          { role: "assistant", content: "Network error. Please try again." },
        ]);
      } finally {
        setBusy(false);
      }
    },
    [busy, conversationId, open],
  );

  // Human hand-off — flags the conversation for the support inbox.
  const escalate = useCallback(async () => {
    if (!conversationId || escalated || escalating || busy) return;
    setEscalating(true);
    try {
      const res = await fetch("/api/public/support-chat", {
        method: "POST",
        headers: { "content-type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({
          action: "escalate",
          conversationId,
          sessionId: getOrCreateSessionId(),
        }),
      });
      if (!res.ok) throw new Error("escalate failed");
      setEscalated(true);
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          content:
            "I've passed this to our support team — they'll follow up shortly. Meanwhile I'm still here, so keep asking anything you need.",
        },
      ]);
    } catch {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: "Couldn't reach the team just now. Please try again." },
      ]);
    } finally {
      setEscalating(false);
    }
  }, [conversationId, escalated, escalating, busy]);

  // Fresh start — closes the current thread server-side (it stays in the
  // inbox) so the shopper's next message opens a genuinely new conversation
  // instead of resuming the one linked to their account/session.
  const resetConversation = useCallback(() => {
    const closing = conversationId;
    if (closing) {
      void (async () => {
        try {
          await fetch("/api/public/support-chat", {
            method: "POST",
            headers: { "content-type": "application/json", ...(await authHeaders()) },
            body: JSON.stringify({
              action: "reset",
              conversationId: closing,
              sessionId: getOrCreateSessionId(),
            }),
          });
        } catch {
          // ignore — local reset still applies
        }
      })();
    }
    setMessages([]);
    setEscalated(false);
    setEscalating(false);
    setConversationId(null);
    restoredFor.current = null;
    try {
      localStorage.removeItem(CONV_KEY);
    } catch {
      // ignore
    }
  }, [conversationId]);

  if (!flag.enabled || !support.enabled) return null;

  async function submit() {
    const text = input.trim();
    if (!text) return;
    setInput("");
    await doSend(text);
  }

  return (
    <>
      {/* Floating button — refined, hide-on-scroll */}
      <button
        type="button"
        aria-label={open ? "Close customer support" : "Open customer support"}
        onClick={() => {
          setOpen((v) => !v);
          setHasNew(false);
        }}
        className={`fixed bottom-4 right-4 z-40 grid h-11 w-11 place-items-center rounded-full bg-foreground text-background shadow-[0_10px_30px_-8px_rgba(0,0,0,0.35),0_2px_6px_-2px_rgba(0,0,0,0.15)] ring-1 ring-black/5 transition-[transform,opacity,box-shadow] duration-300 ease-out hover:scale-105 hover:shadow-[0_14px_34px_-8px_rgba(0,0,0,0.4)] ${
          visible || open
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-4 opacity-0"
        }`}
      >
        {open ? (
          <X size={16} strokeWidth={1.75} />
        ) : (
          <>
            <MessageCircle size={17} strokeWidth={1.75} />
            {hasNew && (
              <span
                aria-hidden
                className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-card ring-2 ring-foreground animate-pulse"
              />
            )}
          </>
        )}
      </button>

      {open && (
        <div className="fixed bottom-[68px] right-4 z-40 flex h-[min(480px,calc(100dvh-96px))] w-[calc(100vw-2rem)] max-w-[320px] flex-col overflow-hidden rounded-xl border border-border bg-background shadow-[0_30px_80px_-20px_rgba(0,0,0,0.35),0_10px_30px_-10px_rgba(0,0,0,0.15)] animate-in fade-in slide-in-from-bottom-4 duration-300">
          {/* Header */}
          <div className="relative border-b border-border bg-background px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="relative grid h-8 w-8 place-items-center rounded-full bg-foreground text-background shadow-sm ring-1 ring-black/5">
                <span className="text-[11px] font-semibold tracking-tight leading-none">
                  {brandMark.charAt(0).toUpperCase()}
                </span>
                <span
                  aria-hidden
                  className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-background"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-medium tracking-tight text-foreground leading-tight">
                  {support.headline}
                </p>
                <p className="text-[10px] tracking-wide text-muted-foreground">
                  {escalated ? "Handed to our support team" : support.response_time}
                </p>
              </div>
            </div>
            <div className="absolute right-2 top-2 flex items-center gap-0.5">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={resetConversation}
                  disabled={busy}
                  className="grid h-7 w-7 place-items-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
                  aria-label="Start a new conversation"
                  title="Start a new conversation"
                >
                  <RotateCcw size={13} strokeWidth={1.75} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-7 w-7 place-items-center text-muted-foreground transition-colors hover:text-foreground"
                aria-label="Close"
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {/* Body */}
          <div
            ref={listRef}
            aria-live="polite"
            className="flex-1 space-y-2.5 overflow-y-auto bg-muted px-3 py-3.5"
          >
            {restoring && messages.length === 0 ? (
              <p className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
                <Loader2 size={12} className="animate-spin" /> Restoring your conversation…
              </p>
            ) : messages.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-border bg-background px-3 py-2.5 text-[13px] leading-relaxed shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                  <p className="font-medium text-foreground">{greeting()}.</p>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">{support.intro}</p>
                </div>
                <div className="space-y-1.5">
                  <p className="px-1 text-[9px] font-medium uppercase tracking-[0.22em] text-muted-foreground">
                    Quick topics
                  </p>
                  <div className="space-y-1">
                    {QUICK_TOPICS.map((t) => (
                      <button
                        key={t.label}
                        type="button"
                        onClick={() => void doSend(t.prompt)}
                        disabled={busy}
                        className="group flex w-full items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-left text-[12px] transition-[border-color,background-color,color] hover:border-foreground hover:bg-muted/60 disabled:opacity-50"
                      >
                        <span className="text-foreground">{t.label}</span>
                        <span
                          aria-hidden
                          className="text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                        >
                          →
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <p className="px-1 pt-0.5 text-center text-[9px] tracking-wide text-muted-foreground">
                  Powered by ELENORM · Confidential
                </p>
              </div>
            ) : (
              messages.map((m, i) => (
                <div key={i}>
                  <div
                    className={`max-w-[86%] whitespace-pre-wrap rounded-2xl text-[12px] leading-relaxed shadow-[0_1px_2px_rgba(0,0,0,0.04)] ${
                      m.role === "user"
                        ? "ml-auto rounded-br-md bg-foreground px-3 py-2 text-background"
                        : `mr-auto rounded-bl-md border px-3 py-2 text-foreground ${
                            m.agent
                              ? "border-foreground bg-background"
                              : "border-border bg-background"
                          }`
                    }`}
                  >
                    {m.content}
                  </div>
                  {m.agent && (
                    <p className="mt-0.5 pl-1 text-[9px] uppercase tracking-[0.18em] text-muted-foreground">
                      {brandMark} support team
                    </p>
                  )}
                </div>
              ))
            )}
            {busy && (
              <div className="mr-auto inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-border bg-background px-2.5 py-2 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
                <span className="flex gap-1" aria-label="Concierge is typing">
                  <span className="h-1.5 w-1.5 animate-[bounce_1.4s_infinite] rounded-full bg-foreground/70 [animation-delay:-0.32s]" />
                  <span className="h-1.5 w-1.5 animate-[bounce_1.4s_infinite] rounded-full bg-foreground/70 [animation-delay:-0.16s]" />
                  <span className="h-1.5 w-1.5 animate-[bounce_1.4s_infinite] rounded-full bg-foreground/70" />
                </span>
                <span className="text-[10px] tracking-wide text-muted-foreground">
                  Concierge is typing
                </span>
              </div>
            )}
          </div>

          {/* Human hand-off — appears once a conversation exists */}
          {conversationId && messages.length > 0 && (
            <div className="border-t border-border bg-background px-2.5 py-2">
              {escalated ? (
                <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-2.5 py-1.5">
                  <span className="relative flex h-1.5 w-1.5 shrink-0">
                    <span
                      aria-hidden
                      className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60"
                    />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </span>
                  <p className="min-w-0 flex-1 text-[10px] leading-tight text-muted-foreground">
                    {messages.some((m) => m.agent) ? (
                      <>
                        <span className="font-medium text-foreground">Connected</span> — you're
                        chatting with our support team.
                      </>
                    ) : (
                      <>
                        <span className="font-medium text-foreground">Support notified</span> — keep
                        chatting, the assistant is still here.
                      </>
                    )}
                  </p>
                  {waHref && !messages.some((m) => m.agent) && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 text-[10px] font-medium text-foreground underline underline-offset-2 hover:opacity-70"
                    >
                      WhatsApp
                    </a>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void escalate()}
                  disabled={busy || escalating}
                  aria-label="Talk to a human support agent"
                  className="group flex w-full items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-2 text-left transition-[border-color,background-color,color] hover:border-foreground hover:bg-foreground hover:text-background disabled:opacity-50"
                >
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-border transition-colors group-hover:border-background/40">
                    {escalating ? (
                      <Loader2 size={12} strokeWidth={2} className="animate-spin" />
                    ) : (
                      <UserRound size={12} strokeWidth={2} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11.5px] font-medium leading-tight">
                      {escalating ? "Connecting you…" : "Talk to a human"}
                    </span>
                    <span className="block text-[9.5px] leading-tight text-muted-foreground transition-colors group-hover:text-background/70">
                      {escalating
                        ? "Notifying the support team"
                        : `A real person replies ${support.response_time ? "— " + support.response_time : "shortly"}`}
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-background"
                  >
                    →
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="flex items-center gap-2 border-t border-border bg-background p-2.5"
          >
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Continue on WhatsApp"
                title="Continue on WhatsApp"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-border text-foreground transition-colors hover:border-foreground"
              >
                <Phone size={12} strokeWidth={2} />
              </a>
            )}
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Write a message…"
              aria-label="Message"
              disabled={busy}
              maxLength={1000}

              size={1}
              className="min-w-0 flex-1 rounded-full border border-border bg-background px-3.5 py-2 text-[12px] text-foreground placeholder:text-muted-foreground/70 outline-none transition-colors focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="Send"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-foreground text-background shadow-sm transition-[transform,opacity,box-shadow] hover:opacity-90 hover:shadow-md active:scale-95 disabled:opacity-30"
            >
              <Send size={14} strokeWidth={2} />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
