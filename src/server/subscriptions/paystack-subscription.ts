import { env } from "~/server/env";

const BASE = "https://api.paystack.co";

/**
 * Stop or restart Paystack's recurring charge for a subscription. Paystack
 * needs the subscription's email token (not the customer code), so it is looked
 * up first. Never throws: the local cancel/resume state is authoritative.
 */
export async function setPaystackSubscriptionEnabled(code: string | null | undefined, enable: boolean): Promise<boolean> {
  if (!code || !env.PAYSTACK_SECRET_KEY) return false;
  const headers = { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, "Content-Type": "application/json" };
  try {
    const details = (await (await fetch(`${BASE}/subscription/${encodeURIComponent(code)}`, { headers })).json()) as any;
    const token: string | undefined = details?.data?.email_token;
    if (!details?.status || !token) return false;
    const res = (await (
      await fetch(`${BASE}/subscription/${enable ? "enable" : "disable"}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ code, token }),
      })
    ).json()) as any;
    return !!res?.status;
  } catch (err) {
    console.error("[subscriptions] paystack toggle failed:", err);
    return false;
  }
}
