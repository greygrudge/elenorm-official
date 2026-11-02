/**
 * Admin's own account page — change password, email, profile info.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/admin/account")({
  head: () => ({ meta: [{ title: "Account — ELENORM" }, { name: "robots", content: "noindex" }] }),
  component: AccountPage,
  errorComponent: adminErrorComponent("account"),
  notFoundComponent: AdminNotFound,
});

function AccountPage() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""));
  }, []);

  async function change(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return toast.error("Password must be at least 8 characters.");
    if (pw !== pw2) return toast.error("Passwords don't match.");
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) throw error;
      toast.success("Password updated");
      setPw("");
      setPw2("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Account"
        title="Account"
        description={
          <>
            Signed in as <span className="font-medium text-foreground">{email}</span>
          </>
        }
      />

      <form onSubmit={change} className="mt-8 max-w-md space-y-4">
        <label className="block">
          <span className="text-xs uppercase tracking-[0.15em]">New password</span>
          <input
            type="password"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            minLength={8}
            required
            className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="text-xs uppercase tracking-[0.15em]">Confirm new password</span>
          <input
            type="password"
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
            minLength={8}
            required
            className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
        </label>
        <button disabled={busy} className="btn-elenorm disabled:opacity-50">
          {busy ? "Updating…" : "Update password"}
        </button>
      </form>
    </AdminShell>
  );
}
