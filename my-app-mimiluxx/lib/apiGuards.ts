import { NextResponse } from "next/server";

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true; 
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

type JsonResult =
  | { ok: true; data: unknown }
  | { ok: false; status: number; error: string };

export async function readJson(request: Request, maxChars: number): Promise<JsonResult> {
  const type = (request.headers.get("content-type") ?? "").toLowerCase();
  if (!type.startsWith("application/json")) {
    return { ok: false, status: 415, error: "Send JSON." };
  }
  const raw = await request.text();
  if (raw.length > maxChars) return { ok: false, status: 413, error: "Request is too large." };
  try {
    return { ok: true, data: JSON.parse(raw) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON." };
  }
}