import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import toast from "react-hot-toast";
import { LegalPage } from "~/components/LegalPage";
import { LEGAL } from "~/config/legal";
import { useTRPC, useTRPCClient } from "~/trpc/react";
import { useAuthStore } from "~/stores/authStore";

export const Route = createFileRoute("/account-deletion/")({
  component: AccountDeletionPage,
});

function AccountDeletionPage() {
  const trpc = useTRPC();
  const trpcClient = useTRPCClient();
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  const status = useQuery({ ...trpc.getAccountDeletionStatus.queryOptions({ authToken: token ?? "" }), enabled: !!token });

  const submit = async () => {
    if (!token) return;
    setBusy(true);
    try {
      await trpcClient.deleteMyAccount.mutate({ authToken: token, password, confirmation: "DELETE" });
      toast.success("Your account has been deleted.");
      logout?.();
      void navigate({ to: "/" });
    } catch (e: any) {
      toast.error(e?.message ?? "Could not delete the account.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LegalPage title="Delete your account">
      <p>You can delete your Investprop account at any time. This page explains what happens and lets you do it.</p>

      <h2>What is deleted</h2>
      <ul>
        <li>You can no longer sign in, and your email address is released.</li>
        <li>Your notifications, AI conversations and memory, push-notification tokens, saved alerts, preferences and prequalification data are removed.</li>
      </ul>

      <h2>What we must keep</h2>
      <p>FICA and the Companies Act require us to keep identity and verification records, transaction records and the securities register for at least five years. These are locked, kept only for that period, and used only to meet legal duties. Your name stays on the securities register as a former shareholder.</p>

      <h2>Before you delete</h2>
      <p>You must have no shares, no wallet balance, and no open orders, withdrawals, investments awaiting payment, applications or complaints.</p>

      {!token || !user ? (
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p>
            <a className="font-semibold text-amber-700 underline" href="/login">Log in</a> to delete your account here. If you cannot log in, email <a className="text-amber-700 underline" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a> from the address on your account and we will help.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          {status.isLoading ? (
            <p>Checking your account...</p>
          ) : status.data && !status.data.canDelete ? (
            <div>
              <p className="font-semibold text-rose-700">Your account cannot be deleted yet:</p>
              <ul className="mt-2">
                {status.data.blockers.map((b: string) => <li key={b}>{b}</li>)}
              </ul>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="font-semibold">This cannot be undone.</p>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" className="w-full rounded-md border border-gray-300 px-3 py-2" />
              <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder='Type DELETE to confirm' className="w-full rounded-md border border-gray-300 px-3 py-2" />
              <button
                onClick={submit}
                disabled={busy || !password || confirm !== "DELETE"}
                className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {busy ? "Deleting..." : "Delete my account"}
              </button>
            </div>
          )}
        </div>
      )}
    </LegalPage>
  );
}
