import PageFrame from "@/components/app_navigation/PageFrame";
import OrgHeader from "@/components/org/OrgHeader";
import OrgTabs from "@/components/org/OrgTabs";
import { getOrgHub } from "@/lib/orgHub";
import { accentVars } from "@/lib/orgTheme";
import { canViewMatrix } from "@/lib/orgAccess";
import { canSubmitTranscript } from "@/lib/transcriptAccess";
import { errorText } from "@/app/admin/ui";

type Props = { children: React.ReactNode; params: Promise<{ slug: string }> };

/**
 * Shared frame for every page of one organization: banner, logo, name and the tab bar.
 * The organization's accent colour is set once here as CSS variables (--org-accent, ...),
 * so every tab below picks it up.
 */
export default async function OrgHubLayout({ children, params }: Props) {
  const { slug } = await params;
  const { org, access, canManage, committees, members, setupNeeded } = await getOrgHub(slug);

  return (
    <PageFrame active="orgs" backHref="/orgs" backLabel="All organizations">
      <div style={accentVars(org.accent_color) as React.CSSProperties}>
        <OrgHeader
          org={org}
          role={access.role}
          isAdmin={access.isAdmin}
          memberCount={members.length}
          committeeCount={committees.length}
          canManage={canManage}
        />
        <OrgTabs
          slug={org.slug}
          canManage={canManage}
          canViewMatrix={canViewMatrix(access)}
          canSubmitTranscript={canSubmitTranscript(access)}
        />
        {setupNeeded && (
          <p role="alert" className={errorText}>
            Some organization features aren&apos;t set up yet. Run supabase/migrations/015_org_hub.sql in the Supabase
            SQL Editor.
          </p>
        )}
        <div className="mt-8">{children}</div>
      </div>
    </PageFrame>
  );
}
