import Link from "next/link";
import TranscriptForm from "@/components/TranscriptForm";
import { getOrgHub } from "@/lib/orgHub";
import { canSubmitTranscript } from "@/lib/transcriptAccess";
import { widgetTitle } from "@/components/org/ui";

type Params = { params: Promise<{ slug: string }> };

export const metadata = { title: "Submit transcript · MimiLuxx" };

export default async function TranscriptsPage({ params }: Params) {
  const { slug } = await params;
  const { org, access } = await getOrgHub(slug);

  return (
    <section aria-labelledby="transcripts-title">
      <h2 id="transcripts-title" className={widgetTitle}>Submit transcript</h2>
      <p className="mb-5 mt-1 text-sm text-[#6b6b6b]">
        Upload or paste meeting minutes for {org.name} to preview the action items an AI finds in them. This is only a
        preview and nothing is saved. To turn notes into real tasks, use the Draft Generator on the{" "}
        <Link href="/tasks" className="font-bold text-[#111111] underline underline-offset-4">
          Tasks page
        </Link>
        .
      </p>
      {canSubmitTranscript(access) ? (
        <TranscriptForm slug={org.slug} />
      ) : (
        <p className="rounded-2xl bg-[#F6F6F6] px-5 py-6 text-sm text-[#6b6b6b]">
          Only committee heads and the president can submit transcripts.
        </p>
      )}
    </section>
  );
}
