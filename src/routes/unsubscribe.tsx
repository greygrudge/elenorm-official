/**
 * Public unsubscribe page for newsletter emails.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { unsubscribeByToken } from "@/lib/email-templates.functions";
import { z } from "zod";

export const Route = createFileRoute("/unsubscribe")({
  validateSearch: z.object({ token: z.string().optional() }),
  head: () => ({
    meta: [{ title: "Unsubscribe — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: UnsubscribePage,
});

function UnsubscribePage() {
  const { token } = useSearch({ from: "/unsubscribe" });
  const unsub = useServerFn(unsubscribeByToken);
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "ok"; email: string } | { kind: "error"; error: string }
  >({ kind: "loading" });

  useEffect(() => {
    if (!token) {
      setState({ kind: "error", error: "Missing unsubscribe token." });
      return;
    }
    unsub({ data: { token } })
      .then((r) => {
        if (r.ok) setState({ kind: "ok", email: r.email! });
        else setState({ kind: "error", error: r.error ?? "Unable to unsubscribe." });
      })
      .catch((e) => setState({ kind: "error", error: e instanceof Error ? e.message : "Failed" }));
  }, [token, unsub]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground">ELENORM</p>
      <h1 className="mt-4 text-2xl font-medium tracking-tight">Newsletter</h1>
      {state.kind === "loading" && (
        <p className="mt-6 text-sm text-muted-foreground">Processing…</p>
      )}
      {state.kind === "ok" && (
        <>
          <p className="mt-6 text-sm">You've been unsubscribed.</p>
          <p className="mt-2 text-xs text-muted-foreground break-all">{state.email}</p>
          <p className="mt-6 text-xs text-muted-foreground">
            You will no longer receive newsletter emails from ELENORM.
          </p>
        </>
      )}
      {state.kind === "error" && (
        <>
          <p className="mt-6 text-sm text-red-700">{state.error}</p>
          <p className="mt-4 text-xs text-muted-foreground">
            If you received this link in a recent email, try clicking it again from your inbox.
          </p>
        </>
      )}
    </div>
  );
}
