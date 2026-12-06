"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Comment = {
  id: string;
  parent_id: string | null;
  author_id: string;
  body: string;
  created_at: string;
  /** Only on comments that are still being sent. */
  pending?: boolean;
};

type Props = {
  targetType: "task" | "flag";
  targetId: string;
};

const MAX_LENGTH = 2000;

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} hr ago`;
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Lives outside CommentThread so typing in the box never remounts the list. */
function CommentItem({
  comment,
  authorLabel,
  onReply,
  isReply,
}: {
  comment: Comment;
  authorLabel: string;
  onReply: (c: Comment) => void;
  isReply?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3 transition-opacity ${comment.pending ? "border-neutral-200 opacity-60" : "border-neutral-300"} ${
        isReply ? "bg-neutral-50" : "bg-white"
      }`}
    >
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-neutral-500">
        <span className="font-bold text-neutral-800">{authorLabel}</span>
        <time dateTime={comment.created_at} title={new Date(comment.created_at).toLocaleString()}>
          {comment.pending ? "Sending…" : timeAgo(comment.created_at)}
        </time>
      </p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm">{comment.body}</p>
      {!isReply && !comment.pending && (
        <button
          type="button"
          className="mt-1 text-xs font-semibold text-neutral-600 underline underline-offset-2 hover:text-black"
          onClick={() => onReply(comment)}
        >
          Reply
        </button>
      )}
    </div>
  );
}

export default function CommentThread({ targetType, targetId }: Props) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [me, setMe] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});

  // Flips the instant a send starts, before React re-renders the disabled button, so a fast
  // double click or a held-down Enter can never send the same comment twice.
  const sendingRef = useRef(false);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/comments?target_type=${targetType}&target_id=${targetId}`);
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(result.error || "Could not load comments.");
      } else {
        setComments(result.comments ?? []);
        setError("");
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [targetType, targetId]);

  useEffect(() => {
    load();
  }, [load]);

  // Who am I, and what are the commenters called? (Falls back to a short id if names aren't readable.)
  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data }) => setMe(data.user?.id ?? null));
  }, []);

  useEffect(() => {
    const missing = Array.from(new Set(comments.map((c) => c.author_id))).filter((id) => id && !(id in names));
    if (missing.length === 0) return;
    let alive = true;
    createClient()
      .from("profiles")
      .select("id, full_name, username")
      .in("id", missing)
      .then(({ data }) => {
        if (!alive) return;
        const next: Record<string, string> = {};
        for (const id of missing) next[id] = ""; // remember misses so we don't ask again
        for (const p of (data ?? []) as { id: string; full_name: string | null; username: string | null }[]) {
          next[p.id] = p.full_name?.trim() || p.username?.trim() || "";
        }
        setNames((prev) => ({ ...prev, ...next }));
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only look up people we haven't seen
  }, [comments]);

  const label = (id: string) => (id && id === me ? "You" : names[id] || id.slice(0, 8));

  const trimmed = body.trim();
  const canSend = trimmed.length > 0 && trimmed.length <= MAX_LENGTH && !sending;

  async function send() {
    if (sendingRef.current) return;
    const text = body.trim();
    if (!text || text.length > MAX_LENGTH) return;

    sendingRef.current = true;
    setSending(true);
    setError("");

    // Show it right away, greyed out, and swap in the real one when the server answers.
    const tempId = `pending-${crypto.randomUUID()}`;
    const parent = replyTo;
    setComments((prev) => [
      ...prev,
      {
        id: tempId,
        parent_id: parent?.id ?? null,
        author_id: me ?? "",
        body: text,
        created_at: new Date().toISOString(),
        pending: true,
      },
    ]);
    setBody("");
    setReplyTo(null);

    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_type: targetType,
          target_id: targetId,
          parent_id: parent?.id ?? null,
          body: text,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || "Could not post the comment.");

      const saved = result.comment as Comment;
      // A refresh may already have brought the saved comment in; never show it twice.
      setComments((prev) => [...prev.filter((c) => c.id !== tempId && c.id !== saved.id), saved]);
    } catch (e) {
      // Take the grey comment back out and give the person their text again.
      setComments((prev) => prev.filter((c) => c.id !== tempId));
      setBody(text);
      setReplyTo(parent);
      setError(e instanceof Error ? e.message : "Could not reach the server. Your comment is still in the box.");
    } finally {
      sendingRef.current = false;
      setSending(false);
      textarea.current?.focus();
    }
  }

  function startReply(c: Comment) {
    setReplyTo(c);
    textarea.current?.focus();
  }

  const topLevel = comments.filter((c) => !c.parent_id);
  const repliesOf = (id: string) => comments.filter((c) => c.parent_id === id);

  return (
    <section className="mt-2" aria-label="Comments">
      <h2 className="mb-2 font-semibold">
        Comments{comments.length > 0 && <span className="ml-1 text-sm font-normal text-neutral-500">({comments.length})</span>}
      </h2>

      {loading ? (
        <div className="grid gap-2" role="status" aria-label="Loading comments">
          <div className="h-16 animate-pulse rounded-xl bg-neutral-100" />
          <div className="h-16 animate-pulse rounded-xl bg-neutral-100" />
        </div>
      ) : (
        <>
          {topLevel.length === 0 && !error && <p className="text-sm text-neutral-500">No comments yet. Be the first to write one.</p>}

          <div className="flex flex-col gap-3" aria-live="polite">
            {topLevel.map((c) => (
              <div key={c.id} className="flex flex-col gap-2">
                <CommentItem comment={c} authorLabel={label(c.author_id)} onReply={startReply} />
                {repliesOf(c.id).length > 0 && (
                  <div className="ml-5 flex flex-col gap-2 border-l-2 border-neutral-200 pl-3">
                    {repliesOf(c.id).map((r) => (
                      <CommentItem key={r.id} comment={r} authorLabel={label(r.author_id)} onReply={startReply} isReply />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-lg border-l-4 border-[#E5252A] bg-neutral-50 px-3 py-2 text-sm text-neutral-700">
          {error}
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="mt-3 flex flex-col gap-2"
      >
        {replyTo && (
          <div className="flex items-start justify-between gap-3 rounded-lg bg-neutral-100 px-3 py-2 text-xs text-neutral-600">
            <p className="min-w-0">
              Replying to <strong>{label(replyTo.author_id)}</strong>:{" "}
              <span className="italic">{replyTo.body.length > 70 ? `${replyTo.body.slice(0, 70)}…` : replyTo.body}</span>
            </p>
            <button type="button" className="shrink-0 font-bold underline" onClick={() => setReplyTo(null)}>
              Cancel
            </button>
          </div>
        )}
        <textarea
          ref={textarea}
          className="min-h-20 rounded-xl border border-neutral-300 p-3 text-sm outline-none focus:border-black focus:ring-2 focus:ring-black/10"
          placeholder={replyTo ? "Write a reply…" : "Write a comment…"}
          aria-label={replyTo ? "Write a reply" : "Write a comment"}
          value={body}
          maxLength={MAX_LENGTH + 200}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            // Ctrl/Cmd + Enter sends. A plain Enter is a new line. Held-down keys are ignored.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.repeat) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <p className={`text-xs ${trimmed.length > MAX_LENGTH ? "font-bold text-[#C41E1E]" : "text-neutral-400"}`}>
            {trimmed.length > 0 ? `${trimmed.length.toLocaleString()} / ${MAX_LENGTH.toLocaleString()} · ` : ""}
            Ctrl + Enter to send
          </p>
          <button
            type="submit"
            disabled={!canSend}
            aria-busy={sending}
            className="inline-flex min-w-24 items-center justify-center gap-2 rounded-full bg-black px-5 py-2 text-sm font-bold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {sending && <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
            {sending ? "Posting…" : "Post"}
          </button>
        </div>
      </form>
    </section>
  );
}
