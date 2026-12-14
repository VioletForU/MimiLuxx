"use client";

import { useEffect, useRef, useState } from "react";
import { deleteUser, getUserDeleteImpact } from "@/app/actions/admin";
import type { AdminUser, UserDeleteImpact } from "@/lib/types/admin";
import { dangerButton, inputClass } from "./ui";

type Props = {
  user: AdminUser;
  onClose: () => void;
  /** Called after the account is gone so the list can refresh. */
  onDeleted: (user: AdminUser) => void;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function DeleteUserDialog({ user, onClose, onDeleted }: Props) {
  const [impact, setImpact] = useState<UserDeleteImpact | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Typing the email (or the word DELETE for accounts without one) guards against a stray click.
  const phrase = user.email ?? "DELETE";
  const name = user.full_name || user.email || "this user";

  useEffect(() => {
    let cancelled = false;
    getUserDeleteImpact(user.id).then((res) => {
      if (cancelled) return;
      if (res.ok) setImpact(res.impact);
      else setLoadError(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  useEffect(() => {
    if (impact) inputRef.current?.focus();
  }, [impact]);

  const blocker = impact?.lastAdmin
    ? "This is the last Admin. Make someone else an Admin first."
    : impact && impact.presidentOf.length > 0
      ? `They are the president of ${impact.presidentOf.join(", ")}. Appoint a new president in the Content tab first.`
      : null;

  async function confirm() {
    setBusy(true);
    setError(null);
    const res = await deleteUser(user.id);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onDeleted(user);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-user-title"
        className="w-full max-w-md rounded-3xl bg-white p-6 shadow-xl"
      >
        <h2 id="delete-user-title" className="text-lg font-extrabold text-neutral-900">
          Delete {name}?
        </h2>
        <p className="mt-1 text-sm text-neutral-600">
          This permanently removes the account and cannot be undone. They will be signed out and can no longer log in.
        </p>

        {!impact && !loadError && <p className="mt-4 text-sm text-neutral-500">Checking what this affects…</p>}
        {loadError && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {loadError}
          </p>
        )}

        {impact && (
          <>
            <ul className="mt-4 space-y-1 rounded-2xl bg-neutral-100 px-4 py-3 text-sm text-neutral-800">
              <li>{plural(impact.tasks, "task")} they own will be affected (removed or left without an owner)</li>
              <li>{plural(impact.files, "uploaded file")} will be deleted</li>
              <li>Removed from {plural(impact.memberships, "organization")}</li>
              {impact.proposals > 0 && <li>{plural(impact.proposals, "proposal")} they submitted may be affected</li>}
            </ul>

            {blocker ? (
              <p role="alert" className="mt-4 rounded-xl bg-yellow-50 px-3 py-2 text-sm text-yellow-800">
                Can&apos;t delete yet. {blocker}
              </p>
            ) : (
              <div className="mt-4">
                <label htmlFor="delete-confirm" className="text-sm font-semibold text-neutral-800">
                  Type <span className="font-mono text-[#EA2323]">{phrase}</span> to confirm
                </label>
                <input
                  id="delete-confirm"
                  ref={inputRef}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  className={`${inputClass} mt-2 w-full`}
                />
              </div>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-full border border-neutral-300 px-5 py-2.5 text-sm font-semibold text-neutral-800 hover:border-neutral-900 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy || !impact || Boolean(blocker) || typed.trim() !== phrase}
            className={dangerButton}
          >
            {busy ? "Deleting…" : "Delete account"}
          </button>
        </div>
      </div>
    </div>
  );
}
