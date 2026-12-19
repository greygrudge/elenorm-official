/**
 * Admin Account & Staff Profile Workspace
 * Full enterprise identity surface:
 * - Supabase MFA / TOTP enrollment, verification, and un-enrollment with QR code
 * - Profile details, staff metadata, and direct avatar uploads to Supabase Storage
 * - Active sessions telemetry and "Sign Out All Other Devices" revocation
 * - Personal security audit trail of recent administrative actions
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useState, useRef } from "react";
import { toast } from "sonner";
import QRCode from "qrcode";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { supabase } from "@/integrations/supabase/client";
import {
  getAdminProfile,
  updateAdminProfile,
  getAdminSecurityTrail,
  getAdminActiveSessions,
  revokeOtherAdminSessions,
} from "@/lib/admin-account.functions";
import {
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  User,
  Monitor,
  History,
  QrCode,
  Upload,
  CheckCircle2,
  Trash2,
  Lock,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/account")({
  head: () => ({
    meta: [{ title: "Account & Profile — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: AccountPage,
  errorComponent: adminErrorComponent("account"),
  notFoundComponent: AdminNotFound,
});

function AccountPage() {
  const [activeTab, setActiveTab] = useState<"profile" | "security" | "sessions" | "audit">(
    "profile",
  );

  // User & Profile State
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("staff");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Password State
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [updatingPw, setUpdatingPw] = useState(false);

  // MFA State
  const [mfaFactors, setMfaFactors] = useState<any[]>([]);
  const [enrollingMfa, setEnrollingMfa] = useState(false);
  const [mfaQrCode, setMfaQrCode] = useState<string | null>(null);
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState("");
  const [verifyingMfa, setVerifyingMfa] = useState(false);

  // Sessions State
  const [sessions, setSessions] = useState<any[]>([]);
  const [revokingSessions, setRevokingSessions] = useState(false);

  // Audit Trail State
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      // 1. Load Profile
      const acc = await getAdminProfile();
      setEmail(acc.email);
      setRole(acc.role);
      setFirstName(acc.profile?.first_name || "");
      setLastName(acc.profile?.last_name || "");
      setDisplayName(acc.profile?.display_name || "");
      setPhone(acc.profile?.phone || "");
      setAvatarUrl(acc.profile?.avatar_url || null);

      // 2. Load MFA factors from Supabase Auth
      const { data: factorsData } = await supabase.auth.mfa.listFactors();
      if (factorsData?.totp) {
        setMfaFactors(factorsData.totp.filter((f) => f.status === "verified"));
      }

      // 3. Load Sessions & Audit Trail
      const [sess, trail] = await Promise.all([
        getAdminActiveSessions().catch(() => []),
        getAdminSecurityTrail().catch(() => []),
      ]);
      setSessions(sess);
      setAuditLogs(trail);
    } catch (e: any) {
      toast.error(e?.message || "Failed to load account data");
    } finally {
      setLoading(false);
    }
  }

  // --- Profile Actions ---
  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateAdminProfile({
        data: {
          first_name: firstName,
          last_name: lastName,
          display_name: displayName,
          phone,
          avatar_url: avatarUrl,
        },
      });
      toast.success("Profile saved successfully");
    } catch (err: any) {
      toast.error(err?.message || "Failed to save profile");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Avatar image must be under 5MB");
      return;
    }

    setUploadingAvatar(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData.user?.id;
      if (!uid) throw new Error("Not authenticated");

      const ext = file.name.split(".").pop() || "jpg";
      const filePath = `${uid}/avatar-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from("avatars")
        .upload(filePath, file, { upsert: true });

      if (uploadErr) throw uploadErr;

      const { data: publicUrlData } = supabase.storage.from("avatars").getPublicUrl(filePath);

      const newUrl = publicUrlData.publicUrl;
      setAvatarUrl(newUrl);

      // Save directly
      await updateAdminProfile({
        data: {
          first_name: firstName,
          last_name: lastName,
          display_name: displayName,
          phone,
          avatar_url: newUrl,
        },
      });

      toast.success("Avatar uploaded and saved");
    } catch (err: any) {
      toast.error(err?.message || "Avatar upload failed");
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // --- Password Actions ---
  async function handleUpdatePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return toast.error("Password must be at least 8 characters.");
    if (pw !== pw2) return toast.error("Passwords do not match.");
    setUpdatingPw(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) throw error;
      toast.success("Password updated successfully");
      setPw("");
      setPw2("");
    } catch (e: any) {
      toast.error(e?.message || "Failed to update password");
    } finally {
      setUpdatingPw(false);
    }
  }

  // --- Supabase MFA / TOTP Actions ---
  async function handleStartMfaEnrollment() {
    setEnrollingMfa(true);
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        issuer: "ELENORM",
      });

      if (error) throw error;

      setMfaFactorId(data.id);
      setMfaSecret(data.totp.secret);

      // Generate visual QR code
      const qrDataUrl = await QRCode.toDataURL(data.totp.uri, {
        width: 240,
        margin: 2,
        color: { dark: "#000000", light: "#ffffff" },
      });
      setMfaQrCode(qrDataUrl);
    } catch (err: any) {
      toast.error(err?.message || "Failed to initialize MFA enrollment");
      setEnrollingMfa(false);
    }
  }

  async function handleVerifyMfaEnrollment() {
    if (!mfaFactorId || mfaVerifyCode.trim().length !== 6) {
      toast.error("Please enter the 6-digit authentication code from your authenticator app.");
      return;
    }
    setVerifyingMfa(true);
    try {
      const { error: challengeErr, data: challengeData } = await supabase.auth.mfa.challenge({
        factorId: mfaFactorId,
      });
      if (challengeErr) throw challengeErr;

      const { error: verifyErr } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId,
        challengeId: challengeData.id,
        code: mfaVerifyCode.trim(),
      });
      if (verifyErr) throw verifyErr;

      toast.success("Two-Factor Authentication activated successfully!");
      setEnrollingMfa(false);
      setMfaQrCode(null);
      setMfaSecret(null);
      setMfaVerifyCode("");

      // Reload factors
      const { data: factorsData } = await supabase.auth.mfa.listFactors();
      if (factorsData?.totp) {
        setMfaFactors(factorsData.totp.filter((f) => f.status === "verified"));
      }
    } catch (err: any) {
      toast.error(err?.message || "Invalid authentication code. Please try again.");
    } finally {
      setVerifyingMfa(false);
    }
  }

  async function handleUnenrollMfa(factorId: string) {
    if (!confirm("Are you sure you want to disable Two-Factor Authentication for this account?")) {
      return;
    }
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      toast.success("Two-Factor Authentication removed");
      setMfaFactors((prev) => prev.filter((f) => f.id !== factorId));
    } catch (err: any) {
      toast.error(err?.message || "Failed to disable MFA");
    }
  }

  // --- Session Revocation ---
  async function handleRevokeOtherSessions() {
    if (!confirm("Sign out of all other active sessions and devices?")) return;
    setRevokingSessions(true);
    try {
      const res = await revokeOtherAdminSessions();
      if (!res.success) throw new Error(res.error);
      toast.success(res.message);
      // Reload sessions list
      const sess = await getAdminActiveSessions();
      setSessions(sess);
    } catch (err: any) {
      toast.error(err?.message || "Failed to terminate sessions");
    } finally {
      setRevokingSessions(false);
    }
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Account & Security"
        title="Staff Profile & Credentials"
        description={
          <>
            Signed in as <span className="font-semibold text-foreground">{email}</span> &bull; Role:{" "}
            <span className="font-mono uppercase text-xs px-2 py-0.5 bg-muted text-foreground border border-border">
              {role}
            </span>
          </>
        }
      />

      {/* Workspace Tabs */}
      <div className="mt-8 flex flex-wrap border-b border-border text-sm font-medium">
        <button
          onClick={() => setActiveTab("profile")}
          className={`flex items-center gap-2 border-b-2 px-5 py-3 transition-colors ${
            activeTab === "profile"
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <User className="h-4 w-4" />
          Profile & Avatar
        </button>
        <button
          onClick={() => setActiveTab("security")}
          className={`flex items-center gap-2 border-b-2 px-5 py-3 transition-colors ${
            activeTab === "security"
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <KeyRound className="h-4 w-4" />
          Credentials & MFA (2FA)
        </button>
        <button
          onClick={() => setActiveTab("sessions")}
          className={`flex items-center gap-2 border-b-2 px-5 py-3 transition-colors ${
            activeTab === "sessions"
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Monitor className="h-4 w-4" />
          Active Sessions ({sessions.length})
        </button>
        <button
          onClick={() => setActiveTab("audit")}
          className={`flex items-center gap-2 border-b-2 px-5 py-3 transition-colors ${
            activeTab === "audit"
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <History className="h-4 w-4" />
          Security Audit Trail
        </button>
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          Loading account details…
        </div>
      ) : (
        <div className="mt-6 max-w-4xl space-y-8">
          {/* TAB 1: Profile & Avatar */}
          {activeTab === "profile" && (
            <div className="space-y-6">
              {/* Avatar Section */}
              <div className="border border-border bg-card p-6">
                <h3 className="text-sm font-semibold uppercase tracking-[0.15em] text-foreground">
                  Staff Avatar
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Stored directly in Supabase Storage. Sharp architectural 0px crop. Max 5MB.
                </p>

                <div className="mt-4 flex items-center gap-6">
                  <div className="relative h-20 w-20 border border-border bg-muted flex items-center justify-center overflow-hidden">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="Avatar" className="h-full w-full object-cover" />
                    ) : (
                      <User className="h-8 w-8 text-muted-foreground" />
                    )}
                  </div>
                  <div>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleAvatarUpload}
                      accept="image/*"
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 border border-border bg-background px-4 py-2 text-xs font-semibold uppercase tracking-wider text-foreground hover:bg-muted disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingAvatar ? "Uploading…" : "Upload New Avatar"}
                    </button>
                    {avatarUrl && (
                      <button
                        type="button"
                        onClick={() => setAvatarUrl(null)}
                        className="ml-3 inline-flex items-center gap-1 text-xs text-destructive hover:underline"
                      >
                        <Trash2 className="h-3 w-3" /> Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Profile Details Form */}
              <form
                onSubmit={handleSaveProfile}
                className="border border-border bg-card p-6 space-y-5"
              >
                <h3 className="text-sm font-semibold uppercase tracking-[0.15em] text-foreground">
                  Profile Details
                </h3>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                      First Name
                    </span>
                    <input
                      type="text"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="e.g. Tanvir"
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                      Last Name
                    </span>
                    <input
                      type="text"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="e.g. Hossain"
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                      Display Name
                    </span>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Tanvir H."
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                      Phone Number
                    </span>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+880 1…"
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                    />
                  </label>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="border border-foreground bg-foreground px-6 py-2.5 text-xs font-semibold uppercase tracking-wider text-background hover:bg-foreground/90 disabled:opacity-50"
                  >
                    {savingProfile ? "Saving…" : "Save Profile Details"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 2: Credentials & MFA */}
          {activeTab === "security" && (
            <div className="space-y-6">
              {/* MFA / 2FA Card */}
              <div className="border border-border bg-card p-6">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold uppercase tracking-[0.15em] text-foreground">
                        Two-Factor Authentication (MFA / TOTP)
                      </h3>
                      {mfaFactors.length > 0 ? (
                        <span className="inline-flex items-center gap-1 bg-green-500/10 px-2 py-0.5 text-[11px] font-semibold text-green-600 border border-green-500/20">
                          <CheckCircle2 className="h-3 w-3" /> Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-600 border border-amber-500/20">
                          <ShieldAlert className="h-3 w-3" /> Not Protected
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Protect your admin account with Google Authenticator, 1Password, or standard
                      TOTP apps.
                    </p>
                  </div>

                  {mfaFactors.length === 0 && !enrollingMfa && (
                    <button
                      type="button"
                      onClick={handleStartMfaEnrollment}
                      className="inline-flex items-center gap-2 border border-foreground bg-foreground px-4 py-2 text-xs font-semibold uppercase tracking-wider text-background hover:bg-foreground/90"
                    >
                      <QrCode className="h-3.5 w-3.5" /> Enable 2FA
                    </button>
                  )}
                </div>

                {/* Active Factors List */}
                {mfaFactors.length > 0 && (
                  <div className="mt-4 space-y-3">
                    {mfaFactors.map((factor) => (
                      <div
                        key={factor.id}
                        className="flex items-center justify-between border border-border bg-background p-4"
                      >
                        <div className="flex items-center gap-3">
                          <ShieldCheck className="h-5 w-5 text-green-600" />
                          <div>
                            <div className="text-xs font-semibold text-foreground">
                              {factor.friendly_name || "Authenticator App (TOTP)"}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              Factor ID: {factor.id} &bull; Added:{" "}
                              {new Date(factor.created_at).toLocaleDateString()}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnenrollMfa(factor.id)}
                          className="border border-destructive/40 px-3 py-1 text-xs font-semibold text-destructive hover:bg-destructive hover:text-destructive-foreground"
                        >
                          Disable
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* MFA Enrollment Modal / Box */}
                {enrollingMfa && (
                  <div className="mt-6 border border-border bg-background p-6 space-y-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Scan QR Code in Authenticator App
                    </h4>
                    <p className="text-xs text-muted-foreground">
                      Open Google Authenticator, 1Password, or Apple Keychain and scan the code
                      below:
                    </p>

                    <div className="flex flex-col items-center sm:flex-row gap-6 py-2">
                      {mfaQrCode && (
                        <div className="border border-border p-2 bg-white">
                          <img src={mfaQrCode} alt="TOTP QR Code" className="h-48 w-48" />
                        </div>
                      )}
                      <div className="space-y-3 text-xs">
                        <div>
                          <div className="font-semibold text-foreground">Manual Setup Key:</div>
                          <div className="mt-1 font-mono text-[13px] bg-muted px-2.5 py-1.5 border border-border select-all">
                            {mfaSecret}
                          </div>
                        </div>
                        <div>
                          <div className="font-semibold text-foreground">
                            Enter 6-Digit Code to Confirm:
                          </div>
                          <input
                            type="text"
                            maxLength={6}
                            value={mfaVerifyCode}
                            onChange={(e) => setMfaVerifyCode(e.target.value.replace(/\D/g, ""))}
                            placeholder="000000"
                            className="mt-1 w-44 font-mono text-center tracking-[0.3em] border border-border bg-background px-3 py-2 text-base focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                          />
                        </div>
                        <div className="flex items-center gap-3 pt-2">
                          <button
                            type="button"
                            disabled={verifyingMfa || mfaVerifyCode.trim().length !== 6}
                            onClick={handleVerifyMfaEnrollment}
                            className="border border-foreground bg-foreground px-4 py-2 font-semibold uppercase tracking-wider text-background hover:bg-foreground/90 disabled:opacity-50"
                          >
                            {verifyingMfa ? "Verifying…" : "Confirm & Enable"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEnrollingMfa(false);
                              setMfaQrCode(null);
                            }}
                            className="border border-border px-3 py-2 text-muted-foreground hover:text-foreground"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Password Change Form */}
              <form
                onSubmit={handleUpdatePassword}
                className="border border-border bg-card p-6 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-foreground" />
                  <h3 className="text-sm font-semibold uppercase tracking-[0.15em] text-foreground">
                    Update Password
                  </h3>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                      New password
                    </span>
                    <input
                      type="password"
                      value={pw}
                      onChange={(e) => setPw(e.target.value)}
                      minLength={8}
                      required
                      placeholder="Minimum 8 characters"
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs uppercase tracking-[0.12em] text-muted-foreground">
                      Confirm new password
                    </span>
                    <input
                      type="password"
                      value={pw2}
                      onChange={(e) => setPw2(e.target.value)}
                      minLength={8}
                      required
                      placeholder="Repeat new password"
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                    />
                  </label>
                </div>
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={updatingPw}
                    className="border border-foreground bg-foreground px-5 py-2 text-xs font-semibold uppercase tracking-wider text-background hover:bg-foreground/90 disabled:opacity-50"
                  >
                    {updatingPw ? "Updating…" : "Update Password"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 3: Active Sessions */}
          {activeTab === "sessions" && (
            <div className="border border-border bg-card p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold uppercase tracking-[0.15em] text-foreground">
                    Active Sessions & Devices
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Sessions logged across administrative surfaces. Terminate unfamiliar or stale
                    logins.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={revokingSessions}
                  onClick={handleRevokeOtherSessions}
                  className="inline-flex items-center gap-1.5 border border-destructive bg-destructive/10 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-destructive hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50"
                >
                  {revokingSessions ? "Revoking…" : "Sign Out All Other Devices"}
                </button>
              </div>

              <div className="mt-4 divide-y divide-border border border-border bg-background">
                {sessions.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">
                    No active remote sessions recorded.
                  </div>
                ) : (
                  sessions.map((s, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-4 gap-3"
                    >
                      <div className="flex items-start gap-3">
                        <Monitor className="h-5 w-5 mt-0.5 text-muted-foreground" />
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              {s.browser} on {s.os}
                            </span>
                            {s.current && (
                              <span className="bg-foreground text-background px-1.5 py-0.2 text-[10px] font-bold uppercase">
                                Current
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            IP: <span className="font-mono">{s.ip}</span> &bull; Location:{" "}
                            {s.location} &bull; Device: {s.device}
                          </div>
                        </div>
                      </div>
                      <div className="text-xs text-muted-foreground sm:text-right">
                        Last Active: {new Date(s.lastActive).toLocaleString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 4: Personal Security Audit Trail */}
          {activeTab === "audit" && (
            <div className="border border-border bg-card p-6 space-y-4">
              <h3 className="text-sm font-semibold uppercase tracking-[0.15em] text-foreground">
                Personal Security Audit Trail
              </h3>
              <p className="text-xs text-muted-foreground">
                Last 15 administrative actions, access events, and authentication challenges
                performed by your account.
              </p>

              <div className="overflow-x-auto border border-border bg-background">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Timestamp</th>
                      <th className="px-4 py-2.5 font-medium">Action</th>
                      <th className="px-4 py-2.5 font-medium">Target Entity</th>
                      <th className="px-4 py-2.5 font-medium">IP Address</th>
                      <th className="px-4 py-2.5 font-medium">Location</th>
                      <th className="px-4 py-2.5 font-medium">Browser / Device</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                          No recent security events recorded for your account.
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-muted/30">
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                            {new Date(log.created_at).toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-foreground">
                            {log.action}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                            {log.entity
                              ? `${log.entity}${log.entity_id ? `:${log.entity_id.slice(0, 8)}` : ""}`
                              : "—"}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
                            {log.ip_address || "127.0.0.1"}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {[log.city, log.country].filter(Boolean).join(", ") || "Local"}
                          </td>
                          <td className="px-4 py-2.5 text-muted-foreground">
                            {log.browser ? `${log.browser} (${log.os || "OS"})` : "Desktop"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </AdminShell>
  );
}
