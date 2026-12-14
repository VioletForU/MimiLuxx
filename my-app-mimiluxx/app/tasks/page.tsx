import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import TaskBoard, { type BoardTask } from "./TaskBoard";


type Props = { searchParams: Promise<{ created?: string; open?: string; failed?: string }> };

export default async function TasksPage({ searchParams }: Props) {
  const { created, open, failed } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <main className="mx-auto max-w-md p-6">
        <p>Not logged in</p>
        <Link href="/login" className="underline">Go to login</Link>
      </main>
    );
  }
  const COLS = "id, title, description, status, due_date, created_at";
  // Ask for the richest version first and fall back if a migration hasn't been run yet:
  // organization_id comes from 016, the attachment count from 006. The list works either way.
  const attempts = [
    `${COLS}, organization_id, task_attachments(count)`,
    `${COLS}, organization_id`,
    `${COLS}, task_attachments(count)`,
    COLS,
  ];

  let raw: Record<string, unknown>[] = [];
  let loadError: string | null = null;
  for (const select of attempts) {
    const res = await supabase
      .from("tasks")
      .select(select)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (!res.error) {
      raw = (res.data ?? []) as unknown as Record<string, unknown>[];
      loadError = null;
      break;
    }
    loadError = res.error.message;
  }

  // Names for the organizations these tasks belong to.
  const orgIds = Array.from(new Set(raw.map((r) => r.organization_id as string | null | undefined).filter((id): id is string => !!id)));
  const orgNames = new Map<string, string>();
  if (orgIds.length > 0) {
    const { data: orgs } = await supabase.from("organizations").select("id, name").in("id", orgIds);
    for (const o of orgs ?? []) orgNames.set(o.id as string, o.name as string);
  }

  const rows: BoardTask[] = raw.map((r) => {
    const { task_attachments, ...task } = r as unknown as BoardTask & { task_attachments?: { count: number }[] };
    return {
      ...task,
      attachment_count: task_attachments?.[0]?.count ?? 0,
      organization_name: task.organization_id ? orgNames.get(task.organization_id) ?? "Organization" : null,
    };
  });


  return (
    <>
      <TaskBoard
        tasks={rows}
        loadError={loadError}
        nowIso={new Date().toISOString()}
        createdId={created ?? null}
        openId={open ?? (Number(failed) > 0 ? created ?? null : null)}
        failedUploads={Number(failed) || 0}
      />
    </>
  );
}