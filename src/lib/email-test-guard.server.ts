/**
 * Test-email recipient guard.
 *
 * Test/preview email actions accept a recipient address from the caller. To
 * stop the shop's mail providers from being used to spam arbitrary addresses,
 * the recipient must be the caller's own account email. Any other address is
 * rejected before a provider is touched.
 */

/** Returns the caller's own email, or throws when `to` is someone else's. */
export async function assertOwnEmailRecipient(
  supabaseAdmin: any,
  userId: string,
  to: string,
): Promise<string> {
  const { data: user, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error) throw new Error(error.message);
  const own = (user?.user?.email ?? "").trim().toLowerCase();
  const wanted = to.trim().toLowerCase();
  if (!own) throw new Error("Your account has no email address to send test mail to.");
  if (wanted !== own) {
    throw new Error("Test emails can only be sent to your own account email address.");
  }
  return own;
}
