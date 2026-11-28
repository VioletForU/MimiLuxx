"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { errorText } from "@/app/admin/ui";

export type Notice = { type: "success" | "error"; text: string } | null;

type Result = { ok: true; message?: string } | { ok: false; error: string };

/**
 * Runs a server action, shows its outcome and refreshes the page data.
 * `busy` is the key of the action in flight, so each button can disable itself.
 */
export function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  async function run<R extends Result>(
    key: string,
    action: () => Promise<R>,
    success: string,
    after?: (result: Extract<R, { ok: true }>) => void
  ): Promise<boolean> {
    setBusy(key);
    setNotice(null);
    let result: R;
    try {
      result = await action();
    } catch {
      setBusy(null);
      setNotice({ type: "error", text: "Something went wrong. Check your connection and try again." });
      return false;
    }
    setBusy(null);
    if (!result.ok) {
      setNotice({ type: "error", text: (result as { error: string }).error });
      return false;
    }
    setNotice({ type: "success", text: (result as { message?: string }).message ?? success });
    after?.(result as Extract<R, { ok: true }>);
    router.refresh();
    return true;
  }

  return { busy, notice, setNotice, run };
}

export function Flash({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <p
      role={notice.type === "error" ? "alert" : "status"}
      className={
        notice.type === "error"
          ? errorText.replace("mt-4 ", "")
          : "rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
      }
    >
      {notice.text}
    </p>
  );
}
