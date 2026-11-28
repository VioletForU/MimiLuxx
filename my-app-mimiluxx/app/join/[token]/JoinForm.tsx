"use client";

import { useActionState } from "react";
import { joinWithLink, type JoinState } from "./actions";

export default function JoinForm({ token, orgName }: { token: string; orgName: string }) {
  const [state, action, pending] = useActionState<JoinState, FormData>(joinWithLink, { error: null });
  return (
    <form action={action} className="mt-6">
      <input type="hidden" name="token" value={token} />
      {state.error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-full bg-[#E5252A] px-6 py-3 text-[15px] font-extrabold text-white transition hover:brightness-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111111] focus-visible:ring-offset-2"
      >
        {pending ? "Joining…" : `Join ${orgName}`}
      </button>
    </form>
  );
}
