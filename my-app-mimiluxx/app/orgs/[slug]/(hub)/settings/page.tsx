import { redirect } from "next/navigation";
import { getOrgHub } from "@/lib/orgHub";
import OrgProfileForm from "@/components/org/OrgProfileForm";

type Params = { params: Promise<{ slug: string }> };

export const metadata = { title: "Organization settings · MimiLuxx" };

export default async function OrgSettingsPage({ params }: Params) {
  const { slug } = await params;
  const { org, canManage } = await getOrgHub(slug);
  // Only the President, Advisers (Coordinators) and Admins can change how the organization looks.
  if (!canManage) redirect(`/orgs/${org.slug}`);
  return <OrgProfileForm org={org} />;
}
