import { OrgContentSkeleton } from "@/components/org/OrgSkeleton";

/** Shown under the tab bar while a tab's data loads. The header and tabs stay put. */
export default function OrgTabLoading() {
  return <OrgContentSkeleton />;
}
