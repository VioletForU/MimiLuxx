import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import TaskBoard, { type BoardTask } from "./TaskBoard";
import DraftGenerator from "@/components/DraftGenerator";
import { TRANSCRIPT_ROLES } from "@/lib/transcriptAccess";
import FeatureTour from "@/components/onboarding/FeatureTour";
import TourButton from "@/components/onboarding/TourButton";
import { AI_TASKS_TOUR, getSeenTours } from "@/lib/tours";


export default async function TasksPage() {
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
  const { data: membership } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();

  let orgId = membership?.organization_id as string | undefined;
  const { data: myProfile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  // Same rule as /api/transcripts and /api/drafts/generate: President, Committee Head or Admin.
  const canDraft = myProfile?.role === "Admin" || TRANSCRIPT_ROLES.includes((membership?.role as string | undefined) ?? "");
  let orgSlug: string | undefined;
  if (!orgId) {
    const { data: anyOrg } = await supabase
      .from("organizations")
      .select("id")
      .limit(1)
      .maybeSingle();
    orgId = anyOrg?.id as string | undefined;
  }
  if (orgId) {
    const { data: orgRow } = await supabase.from("organizations").select("slug").eq("id", orgId).maybeSingle();
    orgSlug = orgRow?.slug as string | undefined;
  }

  const seenTours = canDraft ? await getSeenTours(supabase, user.id) : null;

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


    const committeeNames: Record<string, string> = {};
  const memberNames: Record<string, string> = {};
  const members: { id: string; name: string; committeeIds: string[] }[] = [];
  if (orgId) {
    const [c, m] = await Promise.all([
      supabase.from("committees").select("id, name").eq("organization_id", orgId),
      supabase.rpc("get_org_members", { p_org: orgId }),
    ]);
    for (const x of c.data ?? []) committeeNames[x.id] = x.name;
    for (const x of (m.data ?? []) as {
      user_id: string;
      full_name: string | null;
      username: string | null;
      committee_ids: string[] | null;
    }[]) {
      const name = x.full_name ?? x.username ?? "Member";
      memberNames[x.user_id] = name;
      members.push({ id: x.user_id, name, committeeIds: x.committee_ids ?? [] });
    }
  }

       return (
    <>
      <TaskBoard
        tasks={rows}
        loadError={loadError}
        nowIso={new Date().toISOString()}
      />
      {canDraft && orgId && orgSlug && (
        <div style={{ maxWidth: 1120, margin: "40px auto", padding: "0 24px" }}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[#6b6b6b]">
              Paste meeting notes below and approve the tasks you want. Only want a preview of the action items?{" "}
              <Link href={`/orgs/${orgSlug}/transcripts`} className="font-bold text-[#111111] underline underline-offset-4">
                Try the transcript preview
              </Link>
              .
            </p>
            <TourButton id="ai-tasks">AI tasks tour</TourButton>
          </div>
          <FeatureTour tours={[AI_TASKS_TOUR]} autoId={seenTours && !seenTours.has("ai-tasks") ? "ai-tasks" : null} />
          <DraftGenerator
            organizationId={orgId}
            committeeNames={committeeNames}
            memberNames={memberNames}
            members={members}
          />
        </div>
      )}
      {!orgId && (
        <p className="mx-auto max-w-[1120px] px-6 pb-10 text-sm text-[#6b6b6b]">
          You&apos;re not in an organization yet, so tasks stay personal. Ask your president or adviser for an invite link to join one.
        </p>
      )}
    </>
  );
}