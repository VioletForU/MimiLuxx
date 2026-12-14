"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ATTACHMENT_BUCKET, formatBytes, type TaskAttachment } from "@/lib/attachments";
import { getFileUrl, kindOf, typeLabel } from "@/lib/filePreview";
import FileViewer, { useFileUrl } from "@/components/review/FileViewer";
import { Icon } from "@/components/review/Icons";
import type { PreviewFile } from "@/components/review/types";

const FOCUSABLE = 'a[href], button:not([disabled]), select, textarea, input, [tabindex]:not([tabindex="-1"])';

/**
 * Full-screen preview of a task's attachments: images, PDFs and text/CSV/JSON show in place,
 * Word/Excel/PowerPoint show their details with a download button. Arrow keys (or the buttons)
 * move between the task's files, Esc closes.
 */
export default function AttachmentPreview({
  files,
  startId,
  onClose,
}: {
  files: TaskAttachment[];
  startId: string;
  onClose: () => void;
}) {
  const [supabase] = useState(() => createClient());
  const [activeId, setActiveId] = useState(startId);
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  const index = Math.max(0, files.findIndex((f) => f.id === activeId));
  const active = files[index];

  const previewFiles = useMemo<PreviewFile[]>(
    () =>
      files.map((f) => ({
        id: f.id,
        name: f.file_name,
        mimeType: f.mime_type,
        sizeBytes: f.size_bytes,
        uploadedAt: f.created_at,
        status: "pending",
      })),
    [files]
  );
  const file = previewFiles[index];

  const resolveUrl = useCallback(
    async (id: string, opts?: { download?: boolean }) => {
      const a = files.find((x) => x.id === id);
      if (!a) throw new Error("This file is no longer attached to the task.");
      return getFileUrl(supabase, ATTACHMENT_BUCKET, a.path, opts?.download ? { download: a.file_name } : {});
    },
    [files, supabase]
  );

  const url = useFileUrl(active?.id ?? "", resolveUrl, attempt);

  const go = useCallback(
    (step: number) => {
      if (files.length < 2) return;
      setNotice("");
      setAttempt(0);
      setActiveId(files[(index + step + files.length) % files.length].id);
    },
    [files, index]
  );

  async function download() {
    if (!active) return;
    setDownloading(true);
    setNotice("");
    try {
      const href = await resolveUrl(active.id, { download: true });
      const link = document.createElement("a");
      link.href = href;
      link.rel = "noopener";
      document.body.append(link);
      link.click();
      link.remove();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not download this file.");
    } finally {
      setDownloading(false);
    }
  }

  // The file was removed while we were open: nothing left to show.
  useEffect(() => {
    if (files.length === 0) onClose();
  }, [files.length, onClose]);

  // Focus and scroll lock: once, when the preview opens; focus goes back where it was on close.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtn.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  // Keyboard: Esc closes, arrows move between files, Tab stays inside the dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialog.current) {
        const items = Array.from(dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      const typing = (e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable]");
      if (typing) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [go, onClose]);

  if (!active || !file) return null;

  const kind = kindOf(file.name, file.mimeType);
  const pill =
    "inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-xs font-bold text-[#111111] transition hover:border-[#111111] disabled:opacity-50";

  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-black/70 p-3 sm:p-6"
      role="presentation"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={`Preview of ${file.name}`}
        onClick={(e) => e.stopPropagation()}
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-neutral-200 bg-[#FAFAFA] px-4 py-3">
          {files.length > 1 && (
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" onClick={() => go(-1)} aria-label="Previous file" className="grid size-8 place-items-center rounded-full border border-neutral-300 bg-white hover:border-[#111111]">
                <Icon name="chevronLeft" />
              </button>
              <button type="button" onClick={() => go(1)} aria-label="Next file" className="grid size-8 place-items-center rounded-full border border-neutral-300 bg-white hover:border-[#111111]">
                <Icon name="chevronRight" />
              </button>
            </div>
          )}

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold text-[#111111]" title={file.name}>
              {file.name}
            </p>
            <p className="truncate text-xs text-[#6b6b6b]">
              {files.length > 1 && <>File {index + 1} of {files.length} · </>}
              {formatBytes(file.sizeBytes)} · {typeLabel(file.name, file.mimeType)}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {kind !== "office" && kind !== "other" && url.status === "ready" && (
              <a href={url.url} target="_blank" rel="noopener noreferrer" className={pill}>
                <Icon name="external" className="size-3.5" /> <span className="hidden sm:inline">Open in new tab</span>
                <span className="sm:hidden">Open</span>
              </a>
            )}
            {kind !== "office" && kind !== "other" && (
              <button type="button" onClick={() => void download()} disabled={downloading} className={pill}>
                <Icon name="download" className="size-3.5" /> {downloading ? "Preparing…" : "Download"}
              </button>
            )}
            <button ref={closeBtn} type="button" onClick={onClose} aria-label="Close preview" className="grid size-8 place-items-center rounded-full border border-neutral-300 bg-white hover:border-[#111111]">
              <Icon name="close" />
            </button>
          </div>
        </div>

        {notice && (
          <p role="alert" className="shrink-0 border-b border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800">
            {notice}
          </p>
        )}

        <div className="min-h-0 flex-1 bg-[#F6F6F6]">
          <FileViewer file={file} url={url} onRetry={() => setAttempt((a) => a + 1)} onDownload={() => void download()} downloading={downloading} />
        </div>
      </div>
    </div>
  );
}
