import PageFrame from "@/components/app_navigation/PageFrame";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/supabase/requireUser";
import { listProposalOrgs } from "@/lib/proposals";
import NewProposalForm from "./NewProposalForm";

export const metadata = { title: "Submit Proposal · MimiLuxx" };

type Props = { searchParams: Promise<{ org?: string }> };

export default async function NewProposalPage({ searchParams }: Props) {
  const { org: orgSlug } = await searchParams;
  const user = await requireUser("/proposals/new");
  const supabase = await createClient();
  // Proposals belong to an organization; the person's role THERE decides the route.
  const organizations = await listProposalOrgs(supabase, user.id);
  const preselected = organizations.find((o) => o.slug === orgSlug)?.id ?? organizations[0]?.id ?? "";

  return (
    <PageFrame
      active="home"
      eyebrow="Proposals"
      title="Submit a proposal"
      subtitle="Describe your idea clearly. It goes through each approval stage in order, and you can follow its progress from the dashboard."
      backHref="/dashboard?tab=proposals"
      backLabel="Back to proposals"
    >
      <NewProposalForm organizations={organizations} defaultOrganizationId={preselected} />
    </PageFrame>
  );
}
