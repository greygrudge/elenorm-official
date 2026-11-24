/**
 * Customer support chat inbox — reply to chat widget messages.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { AdminSegmentedGroup, adminSegmentClass } from "@/components/patterns/admin/AdminSegmented";
import {
  listSupportConversations,
  getSupportMessages,
  getSupportQueueStats,
  setSupportStatus,
  draftSupportReply,
  sendSupportReply,
  claimSupportConversation,
  getSupportAgentLeaderboard,
  SUPPORT_CLAIM_TTL_MS,
  SUPPORT_CATEGORIES,
  type SupportConversation,
} from "@/lib/ai/support.functions";

import {
  MessageSquare,
  Loader2,
  Sparkles,
  Copy,
  Send,
  UserCheck,
  Trophy,
  LockOpen,
  Search,
  ArrowLeft,
  RefreshCw,
  Clock,
} from "lucide-react";

/** A claim goes stale after the TTL so an abandoned thread returns to the pool. */
function claimState(c: SupportConversation | undefined) {
  if (!c?.assigned_to) return { active: false as const, stale: false };
  const stale =
    !c.assigned_at || Date.now() - new Date(c.assigned_at).getTime() > SUPPORT_CLAIM_TTL_MS;
  return { active: true as const, stale };
}

/** Compact "waiting for 4m" style duration. */
function since(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d`;
}

/** Reusable openers so staff answer common questions consistently. */
const QUICK_REPLIES: { label: string; text: string }[] = [
  {
    label: "Greeting",
    text: "Hi! This is ELENORM support — a team member is here with you now. How can I help?",
  },
  {
    label: "Order status",
    text: "Thanks for waiting. Could you share your order number so I can check the latest status for you?",
  },
  {
    label: "Delivery time",
    text: "Orders inside Dhaka usually arrive in 1–2 working days, and 2–4 working days outside Dhaka.",
  },
  {
    label: "Sizing",
    text: "Happy to help with sizing — could you tell me your usual chest measurement or the size you normally wear?",
  },
  {
    label: "Closing",
    text: "Glad I could help! If anything else comes up, just reply here and we'll pick it right back up.",
  },
];

export const Route = createFileRoute("/_authenticated/admin/support")({
  // Deep-link target for the escalation push notification: /admin/support?c=<id>
  validateSearch: (search: Record<string, unknown>) => ({
    c: typeof search.c === "string" ? search.c : undefined,
  }),
  head: () => ({
    meta: [{ title: "Support Chat — Admin — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: SupportPage,
  errorComponent: adminErrorComponent("support chat"),
  notFoundComponent: AdminNotFound,
});

function SupportPage() {
  const { c: deepLinked } = Route.useSearch();
  const list = useServerFn(listSupportConversations);
  const msgs = useServerFn(getSupportMessages);
  const setStatus = useServerFn(setSupportStatus);
  const draft = useServerFn(draftSupportReply);
  const reply = useServerFn(sendSupportReply);
  const claim = useServerFn(claimSupportConversation);
  const leaderboard = useServerFn(getSupportAgentLeaderboard);
  const qc = useQueryClient();
  const stats = useServerFn(getSupportQueueStats);
  const [claiming, setClaiming] = useState(false);
  const [status, setStatusFilter] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState("");
  // Search runs in Postgres, so debounce it instead of firing per keystroke.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(deepLinked ?? null);
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  // Drafts are kept per conversation so switching threads never loses typing.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftText = selected ? (drafts[selected] ?? "") : "";
  const setDraftText = (next: string | ((prev: string) => string)) => {
    if (!selected) return;
    setDrafts((prev) => {
      const current = prev[selected] ?? "";
      return { ...prev, [selected]: typeof next === "function" ? next(current) : next };
    });
  };
  const transcriptRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (deepLinked) setSelected(deepLinked);
  }, [deepLinked]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Live counters come from aggregates so the browser never has to hold the
  // whole queue in memory to know how many people are waiting.
  const statsQ = useQuery({
    queryKey: ["support-stats"],
    queryFn: () => stats(),
    retry: 1,
    refetchInterval: 15_000,
  });
  const s = statsQ.data;

  // Server-side paging: only 50 conversations travel per request, ordered by
  // escalation → priority → wait time, so a 1000-chat backlog stays instant.
  const PAGE = 50;
  const convQ = useInfiniteQuery({
    queryKey: ["support-conversations", status, category, mine, debouncedSearch],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      list({
        data: {
          status: (status || undefined) as any,
          category: category || undefined,
          mine: mine || undefined,
          search: debouncedSearch || undefined,
          limit: PAGE,
          offset: pageParam as number,
        },
      }),
    getNextPageParam: (lastPage, pages) =>
      lastPage.length < PAGE ? undefined : pages.length * PAGE,
    retry: 1,
    refetchInterval: 15_000,
  });

  const orderedConversations: SupportConversation[] = useMemo(
    () => (convQ.data?.pages ?? []).flat(),
    [convQ.data],
  );
  const selectedConv = orderedConversations.find((c) => c.id === selected);

  // Faster refresh while a shopper is actively waiting on a human.
  const msgsQ = useQuery({
    queryKey: ["support-messages", selected],
    queryFn: () => msgs({ data: { conversationId: selected! } }),
    enabled: !!selected,
    retry: 1,
    refetchInterval: selectedConv?.status === "escalated" ? 5_000 : 12_000,
  });

  const escalatedCount = s?.escalated ?? 0;
  const openCount = s?.open ?? 0;
  const unclaimedEscalated = s?.unclaimed ?? 0;
  const longestWait = (s?.longest_wait_seconds ?? 0) * 1000;

  const lbQ = useQuery({
    queryKey: ["support-leaderboard"],
    queryFn: () => leaderboard({ data: { days: 30 } }),
    retry: 1,
    staleTime: 120_000,
  });
  const selectedClaim = claimState(selectedConv);

  // Keep the newest message in view — but never yank the view away from staff
  // who scrolled up to read earlier context.
  const messageCount = msgsQ.data?.length ?? 0;
  const prevCountRef = useRef(0);
  useEffect(() => {
    const el = transcriptRef.current;
    if (!el) return;
    const switched = prevCountRef.current === 0 || messageCount < prevCountRef.current;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (switched || nearBottom) el.scrollTop = el.scrollHeight;
    prevCountRef.current = messageCount;
  }, [messageCount, selected]);

  useEffect(() => {
    prevCountRef.current = 0;
  }, [selected]);

  // Focus the composer when a conversation is opened.
  useEffect(() => {
    if (selected) composerRef.current?.focus();
  }, [selected]);

  // Esc returns to the inbox (mainly for the mobile single-pane layout).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT")) {
        el.blur();
        return;
      }
      setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function toggleClaim(release: boolean, force = false) {
    if (!selectedConv || claiming) return;
    setClaiming(true);
    try {
      await claim({ data: { conversationId: selectedConv.id, release, force } });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["support-conversations"] }),
        qc.invalidateQueries({ queryKey: ["support-stats"] }),
      ]);
      toast.success(release ? "Released — back in the queue" : "You're attending this chat");
    } catch (e) {
      // The claim is decided in a row lock, so a loser here means a teammate
      // won the race — refresh so the UI shows who is attending.
      void qc.invalidateQueries({ queryKey: ["support-conversations"] });
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setClaiming(false);
    }
  }

  async function updateStatus(c: SupportConversation, next: "open" | "closed" | "escalated") {
    try {
      await setStatus({ data: { conversationId: c.id, status: next } });
      void qc.invalidateQueries({ queryKey: ["support-conversations"] });
      void qc.invalidateQueries({ queryKey: ["support-stats"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function send(closeAfter: boolean) {
    const content = draftText.trim();
    if (!content || !selected || sending) return;
    setSending(true);
    try {
      await reply({ data: { conversationId: selected, content, closeAfter } });
      setDraftText("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["support-messages", selected] }),
        qc.invalidateQueries({ queryKey: ["support-conversations"] }),
        qc.invalidateQueries({ queryKey: ["support-stats"] }),
        qc.invalidateQueries({ queryKey: ["support-leaderboard"] }),
      ]);
      toast.success(closeAfter ? "Reply sent — conversation closed" : "Reply sent");
      composerRef.current?.focus();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send");
    } finally {
      setSending(false);
    }
  }

  const kpis = [
    { label: "Waiting for human", value: escalatedCount },
    { label: "Unclaimed", value: unclaimedEscalated },
    { label: "Open threads", value: openCount },
    { label: "Assigned to me", value: s?.mine ?? 0 },
    {
      label: "Longest wait",
      value: longestWait ? (since(new Date(Date.now() - longestWait).toISOString()) ?? "—") : "—",
    },
  ];

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Support"
        title={
          <span className="inline-flex items-center gap-3">
            <MessageSquare size={20} />
            Customer Support Chat
          </span>
        }
        description="Conversations from the AI support widget on the storefront."
        actions={
          <button
            type="button"
            onClick={() => {
              void qc.invalidateQueries({ queryKey: ["support-conversations"] });
              void qc.invalidateQueries({ queryKey: ["support-stats"] });
              if (selected) void qc.invalidateQueries({ queryKey: ["support-messages", selected] });
            }}
            className="flex items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50"
          >
            <RefreshCw size={12} className={convQ.isFetching ? "animate-spin" : ""} />
            Refresh
          </button>
        }
      />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className="border border-border bg-white p-4">
            <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
              {k.label}
            </p>
            <p className="mt-1 text-2xl font-medium tabular-nums">{k.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid gap-6 md:grid-cols-[320px_1fr]">
        <aside
          className={`max-h-[75vh] overflow-y-auto border border-border bg-white ${
            selected ? "hidden md:block" : ""
          }`}
        >
          <div className="space-y-2 border-b border-border p-2">
            <div className="flex items-center gap-2 border border-border px-2">
              <Search size={13} className="shrink-0 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search conversations"
                className="w-full bg-transparent py-1.5 text-sm focus:outline-none"
              />
            </div>
            <AdminSegmentedGroup ariaLabel="Filter conversations by status" role="radiogroup">
              {(
                [
                  { v: "", label: "All" },
                  { v: "escalated", label: "Waiting" },
                  { v: "open", label: "Open" },
                  { v: "closed", label: "Closed" },
                ] as const
              ).map((o) => (
                <button
                  key={o.v || "all"}
                  type="button"
                  role="radio"
                  aria-checked={status === o.v}
                  onClick={() => setStatusFilter(o.v)}
                  className={`${adminSegmentClass(status === o.v)} min-h-8 px-2 text-[10px]`}
                >
                  {o.label}
                </button>
              ))}
            </AdminSegmentedGroup>

            {/* Triage buckets — auto-classified from what the customer wrote. */}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                aria-pressed={mine}
                onClick={() => setMine((v) => !v)}
                className={`border px-2 py-1 text-[10px] uppercase tracking-[0.15em] ${
                  mine
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-white hover:bg-neutral-50"
                }`}
              >
                Mine {s?.mine ? `(${s.mine})` : ""}
              </button>
              <button
                type="button"
                aria-pressed={category === ""}
                onClick={() => setCategory("")}
                className={`border px-2 py-1 text-[10px] uppercase tracking-[0.15em] ${
                  category === ""
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-white hover:bg-neutral-50"
                }`}
              >
                All topics
              </button>
              {SUPPORT_CATEGORIES.map((cat) => {
                const n = s?.categories?.[cat] ?? 0;
                if (!n && category !== cat) return null;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={category === cat}
                    onClick={() => setCategory(category === cat ? "" : cat)}
                    className={`border px-2 py-1 text-[10px] uppercase tracking-[0.15em] ${
                      category === cat
                        ? "border-foreground bg-foreground text-background"
                        : "border-border bg-white hover:bg-neutral-50"
                    }`}
                  >
                    {cat} {n ? `(${n})` : ""}
                  </button>
                );
              })}
            </div>
          </div>
          {convQ.isLoading && <p className="p-3 text-sm text-muted-foreground">Loading…</p>}
          {!convQ.isLoading && orderedConversations.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">No conversations.</p>
          )}
          {escalatedCount > 0 && (
            <p className="border-b border-border px-3 py-2 text-[10px] uppercase tracking-[0.15em]">
              {escalatedCount} waiting for a human
            </p>
          )}
          <ul className="divide-y divide-border">
            {orderedConversations.map((c) => {
              const cl = claimState(c);
              const wait = c.status === "escalated" ? since(c.escalated_at) : null;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(c.id)}
                    className={`w-full border-l-2 px-3 py-2 text-left text-sm hover:bg-neutral-50 ${
                      c.status === "escalated" ? "border-l-foreground" : "border-l-transparent"
                    } ${selected === c.id ? "bg-neutral-100" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{c.title ?? "Untitled"}</span>
                      <span className="shrink-0 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                        {c.status}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      <span className="border border-border px-1 text-[9px] uppercase tracking-[0.15em] text-muted-foreground">
                        {c.category ?? "general"}
                      </span>
                      {(c.priority ?? 0) >= 2 && (
                        <span className="border border-foreground px-1 text-[9px] uppercase tracking-[0.15em]">
                          High
                        </span>
                      )}
                      {!!c.message_count && (
                        <span className="text-[9px] tabular-nums text-muted-foreground">
                          {c.message_count} msg
                        </span>
                      )}
                    </div>
                    {c.last_message_preview && (
                      <p className="mt-1 line-clamp-1 text-[11px] text-muted-foreground">
                        {c.last_message_preview}
                      </p>
                    )}
                    <p className="text-[10px] text-muted-foreground">
                      {new Date(c.updated_at).toLocaleString()}
                    </p>
                    {wait && (
                      <p className="mt-1 flex items-center gap-1 text-[10px] font-medium">
                        <Clock size={11} />
                        Waiting {wait}
                        {!cl.active && " — unclaimed"}
                      </p>
                    )}
                    {c.assigned_to && !cl.stale && (
                      <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                        <UserCheck size={11} />
                        Attending: {c.assigned_email ?? "a teammate"}
                      </p>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {convQ.hasNextPage && (
            <button
              type="button"
              disabled={convQ.isFetchingNextPage}
              onClick={() => void convQ.fetchNextPage()}
              className="w-full border-t border-border px-3 py-2 text-[10px] uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
            >
              {convQ.isFetchingNextPage
                ? "Loading…"
                : `Load 50 more (${orderedConversations.length} shown)`}
            </button>
          )}
        </aside>

        <section className="flex min-h-[70vh] flex-col border border-border bg-white p-4">
          {!selectedConv && <p className="text-sm text-muted-foreground">Select a conversation.</p>}
          {selectedConv && (
            <>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    className="flex items-center gap-1 border border-border px-2 py-1 text-[10px] uppercase tracking-[0.15em] hover:bg-neutral-50 md:hidden"
                  >
                    <ArrowLeft size={11} /> Inbox
                  </button>
                  <div>
                    <p className="text-sm font-medium">{selectedConv.title ?? "Untitled"}</p>
                    <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      {selectedConv.user_id
                        ? "signed-in"
                        : `guest ${selectedConv.session_id?.slice(0, 8)}`}
                      {selectedConv.status === "escalated" && since(selectedConv.escalated_at)
                        ? ` · waiting ${since(selectedConv.escalated_at)}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {selectedClaim.active && !selectedClaim.stale ? (
                    <button
                      type="button"
                      disabled={claiming}
                      onClick={() => void toggleClaim(true, true)}
                      className="mr-1 flex items-center gap-1.5 border border-foreground px-2 py-1 text-[10px] uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
                    >
                      <LockOpen size={11} />
                      {selectedConv.assigned_email ?? "Attending"} — release
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={claiming}
                      onClick={() => void toggleClaim(false)}
                      className="mr-1 flex items-center gap-1.5 border border-foreground bg-foreground px-2 py-1 text-[10px] uppercase tracking-[0.15em] text-background hover:opacity-90 disabled:opacity-50"
                    >
                      {claiming ? (
                        <Loader2 size={11} className="animate-spin" />
                      ) : (
                        <UserCheck size={11} />
                      )}
                      I'm attending
                    </button>
                  )}
                  {(["open", "escalated", "closed"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => updateStatus(selectedConv, s)}
                      className={`border px-2 py-1 text-[10px] uppercase tracking-[0.15em] ${
                        selectedConv.status === s
                          ? "border-foreground bg-foreground text-background"
                          : "border-border bg-white hover:bg-neutral-50"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </header>
              {selectedClaim.active && !selectedClaim.stale && (
                <p className="mt-3 border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                  Attended by {selectedConv.assigned_email ?? "a teammate"} — avoid double-replying.
                </p>
              )}
              {selectedConv.first_agent_email && (
                <p className="mt-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                  First responder: {selectedConv.first_agent_email}
                </p>
              )}
              <div
                ref={transcriptRef}
                className="mt-4 max-h-[46vh] flex-1 space-y-3 overflow-y-auto pr-1"
              >
                {msgsQ.isLoading && (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 size={14} className="animate-spin" /> Loading messages…
                  </p>
                )}
                {!msgsQ.isLoading && messageCount === 0 && (
                  <p className="text-sm text-muted-foreground">No messages yet.</p>
                )}
                {(msgsQ.data ?? []).map((m, i, arr) => {
                  const fromAgent = m.role === "assistant" && (m.meta as any)?.agent === true;
                  const day = new Date(m.created_at).toDateString();
                  const newDay = i === 0 || new Date(arr[i - 1].created_at).toDateString() !== day;
                  return (
                    <div key={m.id}>
                      {newDay && (
                        <p className="my-3 text-center text-[9px] uppercase tracking-[0.18em] text-muted-foreground">
                          {new Date(m.created_at).toLocaleDateString(undefined, {
                            weekday: "short",
                            day: "numeric",
                            month: "short",
                          })}
                        </p>
                      )}

                      <div
                        className={`max-w-[85%] whitespace-pre-wrap text-sm ${
                          m.role === "user"
                            ? "ml-auto bg-foreground px-3 py-2 text-background"
                            : m.role === "assistant"
                              ? `mr-auto border px-3 py-2 ${fromAgent ? "border-foreground bg-white" : "border-border bg-neutral-50"}`
                              : "mx-auto text-[10px] uppercase tracking-[0.15em] text-muted-foreground"
                        }`}
                      >
                        {m.content}
                      </div>
                      {m.role !== "system" && (
                        <p
                          className={`mt-0.5 text-[9px] uppercase tracking-[0.18em] text-muted-foreground ${
                            m.role === "user" ? "text-right" : ""
                          }`}
                        >
                          {m.role === "user"
                            ? "Customer"
                            : fromAgent
                              ? "Sent by staff"
                              : "AI concierge"}
                          {" · "}
                          {new Date(m.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 border-t border-border pt-4">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                    Reply to customer
                  </p>
                  <button
                    type="button"
                    disabled={drafting}
                    onClick={async () => {
                      setDrafting(true);
                      try {
                        const r = await draft({ data: { conversationId: selectedConv.id } });
                        setDraftText(r.draft);
                        composerRef.current?.focus();
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : "Draft failed");
                      } finally {
                        setDrafting(false);
                      }
                    }}
                    className="flex items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
                  >
                    {drafting ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Sparkles size={12} />
                    )}
                    {drafting ? "Drafting…" : "Draft with AI"}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {QUICK_REPLIES.map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      onClick={() => {
                        setDraftText((prev) =>
                          prev.trim() ? `${prev.trim()}\n\n${q.text}` : q.text,
                        );
                        composerRef.current?.focus();
                      }}
                      className="border border-border bg-white px-2 py-1 text-[10px] uppercase tracking-[0.15em] hover:bg-neutral-50"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <div className="mt-2">
                  <textarea
                    ref={composerRef}
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    rows={4}
                    placeholder={
                      drafting
                        ? "Generating draft…"
                        : "Write a reply — Enter sends, Shift + Enter adds a line."
                    }
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      // Enter sends; Shift + Enter keeps the newline. Cmd/Ctrl
                      // + Enter still works out of muscle memory.
                      if (e.shiftKey) return;
                      e.preventDefault();
                      void send(false);
                    }}
                    className="w-full resize-y border border-border bg-white p-3 text-sm focus:border-foreground focus:outline-none"
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      {draftText.trim().length} characters
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDraftText("")}
                        disabled={!draftText.trim() || sending}
                        className="flex items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(draftText);
                          toast.success("Copied to clipboard");
                        }}
                        disabled={!draftText.trim()}
                        className="flex items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
                      >
                        <Copy size={12} /> Copy
                      </button>
                      <button
                        type="button"
                        onClick={() => void send(true)}
                        disabled={!draftText.trim() || sending}
                        className="flex items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
                      >
                        Send &amp; close
                      </button>
                      <button
                        type="button"
                        onClick={() => void send(false)}
                        disabled={!draftText.trim() || sending}
                        className="flex items-center gap-2 border border-foreground bg-foreground px-4 py-2 text-[11px] uppercase tracking-[0.15em] text-background hover:opacity-90 disabled:opacity-50"
                      >
                        {sending ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Send size={14} />
                        )}
                        {sending ? "Sending…" : "Send reply"}
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] text-muted-foreground">
                    Delivered live inside the customer's chat widget. Enter sends · Shift + Enter
                    new line · Esc back to inbox.
                    {!selectedClaim.active &&
                      selectedConv.status === "escalated" &&
                      " · Tip: claim the chat so teammates don't double-reply."}
                  </p>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      <section className="mt-8 border border-border bg-white p-4">
        <header className="flex items-center gap-2 border-b border-border pb-3">
          <Trophy size={16} />
          <h2 className="text-sm font-medium">Hand-off leaderboard</h2>
          <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            last 30 days
          </span>
        </header>
        {lbQ.isLoading && <p className="pt-3 text-sm text-muted-foreground">Loading…</p>}
        {lbQ.data && lbQ.data.length === 0 && (
          <p className="pt-3 text-sm text-muted-foreground">No staff replies recorded yet.</p>
        )}
        {lbQ.data && lbQ.data.length > 0 && (
          <div className="overflow-x-auto">
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                  <th className="py-2 pr-3">Staff</th>
                  <th className="py-2 pr-3">Hand-offs attended</th>
                  <th className="py-2 pr-3">Conversations</th>
                  <th className="py-2 pr-3">Replies</th>
                  <th className="py-2">Last reply</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lbQ.data.map((r) => (
                  <tr key={r.staff_user_id}>
                    <td className="py-2 pr-3">{r.email ?? r.staff_user_id.slice(0, 8)}</td>
                    <td className="py-2 pr-3 font-medium">{r.handoffs_attended}</td>
                    <td className="py-2 pr-3">{r.conversations_replied}</td>
                    <td className="py-2 pr-3">{r.replies}</td>
                    <td className="py-2 text-muted-foreground">
                      {r.last_reply_at ? new Date(r.last_reply_at).toLocaleString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AdminShell>
  );
}
