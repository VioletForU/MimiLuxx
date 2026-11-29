"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { formatBytes } from "@/lib/attachments";
import {
  FileUrlError,
  extOf,
  fetchText,
  kindOf,
  parseDelimited,
  prettyJson,
  textFlavorOf,
  typeLabel,
  type PreviewKind,
} from "@/lib/filePreview";
import { Icon } from "./Icons";
import type { PreviewFile, ResolveUrl } from "./types";

/* ───────────── getting the URL ───────────── */

export type UrlState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "error"; error: Error };

type Settled = { key: string; result: { status: "ready"; url: string } | { status: "error"; error: Error } };

/**
 * Resolves a browser-usable URL for one file. `attempt` is bumped by "Try again".
 * The state is keyed by file + attempt, so switching files shows the loading state at once
 * without any synchronous state updates inside the effect.
 */
export function useFileUrl(fileId: string, resolve: ResolveUrl, attempt: number): UrlState {
  const key = `${fileId}:${attempt}`;
  const [settled, setSettled] = useState<Settled | null>(null);

  useEffect(() => {
    let alive = true;
    resolve(fileId).then(
      (url) => alive && setSettled({ key, result: { status: "ready", url } }),
      (error: unknown) =>
        alive &&
        setSettled({
          key,
          result: { status: "error", error: error instanceof Error ? error : new FileUrlError("failed", "Could not load this file.") },
        })
    );
    return () => {
      alive = false;
    };
  }, [key, fileId, resolve]);

  return settled && settled.key === key ? settled.result : { status: "loading" };
}

/* ───────────── skeletons & errors ───────────── */

const pulse = "animate-pulse bg-neutral-200/80";

export function ViewerSkeleton({ kind }: { kind: PreviewKind }) {
  return (
    <div role="status" aria-label="Loading preview" className="grid h-full place-items-center p-5">
      {kind === "image" && <div className={`${pulse} aspect-[4/3] w-full max-w-md rounded-2xl`} />}
      {kind === "pdf" && (
        <div className="h-full w-full max-w-md rounded-xl bg-white p-6 shadow-sm">
          <div className={`${pulse} mb-5 h-5 w-2/3 rounded`} />
          {[92, 100, 85, 96, 60, 100, 88, 74, 95, 52].map((w, i) => (
            <div key={i} className={`${pulse} mb-3 h-3 rounded`} style={{ width: `${w}%` }} />
          ))}
        </div>
      )}
      {kind === "text" && (
        <div className="h-full w-full rounded-xl bg-white p-5 shadow-sm">
          {[40, 90, 75, 100, 60, 85, 30, 95, 70, 80, 55, 92].map((w, i) => (
            <div key={i} className={`${pulse} mb-2.5 h-3 rounded`} style={{ width: `${w}%` }} />
          ))}
        </div>
      )}
      {(kind === "office" || kind === "other") && <div className={`${pulse} h-64 w-full max-w-sm rounded-3xl`} />}
      <span className="sr-only">Loading…</span>
    </div>
  );
}

export function ErrorState({ error, onRetry, onDownload }: { error: Error; onRetry?: () => void; onDownload?: () => void }) {
  const code = error instanceof FileUrlError ? error.code : "failed";
  const title = code === "missing" ? "File not found" : code === "denied" ? "No access to this file" : "Couldn't load the file";
  return (
    <div role="alert" className="grid h-full place-items-center p-6">
      <div className="max-w-sm rounded-3xl bg-white p-6 text-center shadow-sm">
        <span className="mx-auto grid size-11 place-items-center rounded-full bg-red-100 text-[#E5252A]">
          <Icon name="alert" className="size-5" />
        </span>
        <p className="mt-3 text-base font-extrabold text-[#111111]">{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-[#6b6b6b]">{error.message}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {code !== "missing" && onRetry && (
            <button type="button" onClick={onRetry} className={btnDarkSm}>
              Try again
            </button>
          )}
          {code === "failed" && onDownload && (
            <button type="button" onClick={onDownload} className={btnOutlineSm}>
              Download instead
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const ring = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5252A] focus-visible:ring-offset-2";
const btnBase = `inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 text-[13px] font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${ring}`;
const btnDarkSm = `${btnBase} bg-[#111111] text-white hover:bg-black`;
const btnOutlineSm = `${btnBase} border border-neutral-300 bg-white text-[#111111] hover:border-[#111111]`;

/* ───────────── images: zoom, fit, pan ───────────── */

const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
const PAD = 24;

function ImageViewer({ url, name, onRetry }: { url: string; name: string; onRetry: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [scale, setScale] = useState<number | null>(null); // null = fit to screen
  const [failed, setFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  // Track the size of the viewing area, so "fit" stays right when the panel is resized.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = nat && size ? Math.min(1, (size.w - PAD * 2) / nat.w, (size.h - PAD * 2) / nat.h) : 1;
  const effective = scale ?? fit;

  const fitRef = useRef(fit);
  const effectiveRef = useRef(effective);
  useEffect(() => {
    fitRef.current = fit;
    effectiveRef.current = effective;
  });

  const step = useCallback((dir: 1 | -1) => {
    const cur = effectiveRef.current;
    const next = dir === 1 ? ZOOM_STEPS.find((z) => z > cur * 1.001) : [...ZOOM_STEPS].reverse().find((z) => z < cur * 0.999);
    if (next) setScale(next);
  }, []);

  // Ctrl/⌘ + scroll wheel zooms. Needs a non-passive listener so the page doesn't zoom too.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      step(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [step]);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const el = box.current;
    if (!el || e.button !== 0) return;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    el.setPointerCapture(e.pointerId);
    setDragging(true);
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const el = box.current;
    const d = drag.current;
    if (!el || !d) return;
    el.scrollLeft = d.left - (e.clientX - d.x);
    el.scrollTop = d.top - (e.clientY - d.y);
  }
  function onPointerUp() {
    drag.current = null;
    setDragging(false);
  }

  if (failed) {
    return <ErrorState error={new FileUrlError("failed", "This image couldn't be displayed. The file may be damaged.")} onRetry={onRetry} />;
  }

  const zoomBtn = `grid size-8 place-items-center rounded-full text-white transition hover:bg-white/15 disabled:opacity-40 ${ring}`;

  return (
    <div className="relative h-full">
      <div
        ref={box}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`flex h-full overflow-auto ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed URL; next/image can't optimise it */}
        <img
          src={url}
          alt={name}
          draggable={false}
          onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onError={() => setFailed(true)}
          className={`m-auto select-none rounded-md bg-white shadow-sm transition-opacity ${nat ? "opacity-100" : "opacity-0"}`}
          style={nat ? { width: nat.w * effective, height: nat.h * effective, maxWidth: "none" } : { maxWidth: "100%", maxHeight: "100%" }}
        />
      </div>
      {!nat && (
        <div className="pointer-events-none absolute inset-0">
          <ViewerSkeleton kind="image" />
        </div>
      )}

      <div
        role="toolbar"
        aria-label="Image zoom"
        className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-[#111111]/90 px-1.5 py-1 text-white shadow-lg backdrop-blur"
      >
        <button type="button" onClick={() => step(-1)} aria-label="Zoom out" title="Zoom out" className={zoomBtn} disabled={!nat}>
          <Icon name="zoomOut" />
        </button>
        <span aria-live="polite" className="min-w-12 text-center text-xs font-bold tabular-nums">
          {nat ? `${Math.round(effective * 100)}%` : "…"}
        </span>
        <button type="button" onClick={() => step(1)} aria-label="Zoom in" title="Zoom in" className={zoomBtn} disabled={!nat}>
          <Icon name="zoomIn" />
        </button>
        <span className="mx-1 h-4 w-px bg-white/25" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setScale(null)}
          aria-pressed={scale === null}
          title="Fit to screen"
          className={`rounded-full px-2.5 py-1.5 text-xs font-bold transition hover:bg-white/15 ${ring} ${scale === null ? "bg-white/20" : ""}`}
          disabled={!nat}
        >
          <span className="inline-flex items-center gap-1">
            <Icon name="fit" className="size-3.5" /> Fit
          </span>
        </button>
        <button
          type="button"
          onClick={() => setScale(1)}
          title="Actual size (100%)"
          className={`rounded-full px-2.5 py-1.5 text-xs font-bold transition hover:bg-white/15 ${ring}`}
          disabled={!nat}
        >
          100%
        </button>
      </div>
    </div>
  );
}

/* ───────────── PDFs ───────────── */

function PdfViewer({ url, name }: { url: string; name: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="relative h-full bg-white">
      <iframe
        src={`${url}#toolbar=1&navpanes=0&view=FitH`}
        title={`PDF preview: ${name}`}
        onLoad={() => setLoaded(true)}
        className="h-full w-full border-0"
      />
      {!loaded && (
        <div className="pointer-events-none absolute inset-0 bg-[#F6F6F6]">
          <ViewerSkeleton kind="pdf" />
        </div>
      )}
    </div>
  );
}

/* ───────────── text, code, markdown, JSON, CSV ───────────── */

const MAX_TABLE_ROWS = 300;

type TextSettled = {
  key: string;
  result: { status: "ready"; text: string; truncated: boolean } | { status: "error"; error: Error };
};

function TextViewer({ url, name, onRetry, onDownload }: { url: string; name: string; onRetry: () => void; onDownload: () => void }) {
  const [settled, setSettled] = useState<TextSettled | null>(null);
  const [raw, setRaw] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchText(url, ctrl.signal).then(
      ({ text, truncated }) => setSettled({ key: url, result: { status: "ready", text, truncated } }),
      (error: unknown) => {
        if (ctrl.signal.aborted) return;
        setSettled({
          key: url,
          result: { status: "error", error: error instanceof Error ? error : new FileUrlError("failed", "Could not load this file.") },
        });
      }
    );
    return () => ctrl.abort();
  }, [url]);

  const result = settled && settled.key === url ? settled.result : null;
  const flavor = textFlavorOf(name);

  const body = useMemo(() => {
    if (!result || result.status !== "ready") return null;
    if (flavor === "json") {
      const pretty = prettyJson(result.text);
      return { kind: "pre" as const, text: pretty ?? result.text, note: pretty ? null : "Not valid JSON (or cut off), so it's shown as-is." };
    }
    if (flavor === "csv") {
      const rows = parseDelimited(result.text, extOf(name) === "tsv" ? "\t" : ",");
      return { kind: "table" as const, rows, text: result.text };
    }
    return { kind: "pre" as const, text: result.text, note: null };
  }, [result, flavor, name]);

  if (!result) return <ViewerSkeleton kind="text" />;
  if (result.status === "error") return <ErrorState error={result.error} onRetry={onRetry} onDownload={onDownload} />;

  const showTable = body?.kind === "table" && !raw;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {(result.truncated || (body?.kind === "pre" && body.note) || body?.kind === "table") && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-white px-4 py-2 text-xs text-[#6b6b6b]">
          <span>
            {result.truncated && `Showing the first ${formatBytes(512 * 1024)}. Download the file to read the rest. `}
            {body?.kind === "pre" && body.note}
            {body?.kind === "table" && !raw && body.rows.length > MAX_TABLE_ROWS && `Showing ${MAX_TABLE_ROWS} of ${body.rows.length} rows.`}
          </span>
          {body?.kind === "table" && (
            <button type="button" onClick={() => setRaw((r) => !r)} className={`rounded-full border border-neutral-300 px-3 py-1 font-bold text-[#111111] hover:border-[#111111] ${ring}`}>
              {raw ? "Show as table" : "Show raw text"}
            </button>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto bg-white">
        {showTable && body.kind === "table" ? (
          <table className="min-w-full border-collapse text-left text-[12.5px]">
            <thead className="sticky top-0 bg-neutral-100">
              <tr>
                {(body.rows[0] ?? []).map((c, i) => (
                  <th key={i} scope="col" className="whitespace-nowrap border-b border-neutral-200 px-3 py-2 font-bold text-[#111111]">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.rows.slice(1, MAX_TABLE_ROWS + 1).map((r, ri) => (
                <tr key={ri} className="border-b border-neutral-100 odd:bg-white even:bg-neutral-50/70">
                  {r.map((c, ci) => (
                    <td key={ci} className="max-w-[18rem] truncate px-3 py-1.5 text-neutral-800" title={c}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <pre
            tabIndex={0}
            aria-label={`Contents of ${name}`}
            className={`p-4 font-mono text-[12.5px] leading-relaxed text-neutral-800 ${flavor === "json" ? "" : "whitespace-pre-wrap break-words"}`}
          >
            {body?.text}
          </pre>
        )}
      </div>
    </div>
  );
}

/* ───────────── everything else: metadata card ───────────── */

function FallbackCard({
  file,
  url,
  onDownload,
  downloading,
}: {
  file: PreviewFile;
  url: UrlState;
  onDownload: () => void;
  downloading: boolean;
}) {
  const ext = extOf(file.name);
  const rows: [string, string][] = [
    ["File name", file.name],
    ["Size", formatBytes(file.sizeBytes)],
    ["Type", typeLabel(file.name, file.mimeType)],
    ["Uploaded", new Date(file.uploadedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })],
  ];
  return (
    <div className="grid h-full place-items-center overflow-auto p-5">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-sm">
        <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-[#F6F6F6] text-[#E5252A]">
          <Icon name="file" className="size-8" />
        </div>
        {ext && <p className="mt-2 text-center text-[11px] font-extrabold uppercase tracking-wider text-[#6b6b6b]">.{ext}</p>}
        <p className="mt-2 text-center text-sm font-extrabold text-[#111111]">No preview for this file type</p>
        <p className="mt-1 text-center text-[13px] leading-relaxed text-[#6b6b6b]">Browsers can&apos;t display it directly. Download it or open it in a new tab.</p>

        <dl className="mt-5 grid gap-2.5 rounded-2xl bg-[#F6F6F6] p-4 text-[13px]">
          {rows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2">
              <dt className="font-bold text-[#6b6b6b]">{k}</dt>
              <dd className="break-words font-semibold text-[#111111]">{v}</dd>
            </div>
          ))}
        </dl>

        {url.status === "error" && <p role="alert" className="mt-3 text-center text-xs font-semibold text-red-700">{url.error.message}</p>}

        <div className="mt-5 flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:whitespace-nowrap">
          <button type="button" onClick={onDownload} disabled={downloading || url.status === "error"} className={btnDarkSm}>
            <Icon name="download" /> {downloading ? "Preparing…" : "Download File"}
          </button>
          {url.status === "ready" ? (
            <a href={url.url} target="_blank" rel="noopener noreferrer" className={btnOutlineSm}>
              <Icon name="external" /> Open in New Tab
            </a>
          ) : (
            <button type="button" disabled className={btnOutlineSm}>
              <Icon name="external" /> Open in New Tab
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ───────────── the switch ───────────── */

export default function FileViewer({
  file,
  url,
  onRetry,
  onDownload,
  downloading,
}: {
  file: PreviewFile;
  url: UrlState;
  onRetry: () => void;
  onDownload: () => void;
  downloading: boolean;
}) {
  const kind = kindOf(file.name, file.mimeType);

  // Office files and unknown types never need the URL to show their details.
  if (kind === "office" || kind === "other") {
    return <FallbackCard file={file} url={url} onDownload={onDownload} downloading={downloading} />;
  }

  if (url.status === "loading") return <ViewerSkeleton kind={kind} />;
  if (url.status === "error") return <ErrorState error={url.error} onRetry={onRetry} onDownload={onDownload} />;

  // `key` resets zoom, scroll and loaded-state whenever a different file is shown.
  if (kind === "image") return <ImageViewer key={file.id} url={url.url} name={file.name} onRetry={onRetry} />;
  if (kind === "pdf") return <PdfViewer key={file.id} url={url.url} name={file.name} />;
  return <TextViewer key={file.id} url={url.url} name={file.name} onRetry={onRetry} onDownload={onDownload} />;
}
