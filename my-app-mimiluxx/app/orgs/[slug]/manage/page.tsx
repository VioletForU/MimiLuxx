import { redirect } from "next/navigation";

type Params = { params: Promise<{ slug: string }> };

/** The old "Manage organization" page. Members, invites and committees now live in the org hub. */
export default async function ManageOrgRedirect({ params }: Params) {
  const { slug } = await params;
  redirect(`/orgs/${slug}/members`);
}
