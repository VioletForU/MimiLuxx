import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export const TOUR_IDS = ["orgs", "org-hub", "org-manage", "ai-tasks"] as const;
export type TourId = (typeof TOUR_IDS)[number];
export const isTourId = (v: string): v is TourId => (TOUR_IDS as readonly string[]).includes(v);

export type TourStep = {
  /** Matches a data-tour="…" attribute. Without one (or if it is not on screen) the card is centered. */
  target?: string;
  title: string;
  body: string;
  /** For tours that cross pages: the page this step lives on, relative to the tour's basePath ("" is the base page). */
  path?: string;
};
export type TourDef = { id: TourId; label: string; steps: TourStep[] };

/**
 * Tours the person has already finished or skipped.
 * Returns null when it can't be read (023_feature_tours.sql not run yet), so nothing starts by itself.
 */
export async function getSeenTours(supabase: Supabase, userId: string): Promise<Set<string> | null> {
  const { data, error } = await supabase.from("profiles").select("tours_seen").eq("id", userId).maybeSingle();
  if (error || !data) return null;
  return new Set(((data as { tours_seen: string[] | null }).tours_seen ?? []) as string[]);
}

// ------------------------------------------------------------------ organizations --

export const ORGS_TOUR: TourDef = {
  id: "orgs",
  label: "Organizations",
  steps: [
    {
      title: "Your organizations",
      body: "Every club or group you belong to lives here. Each one has its own hub with members, committees, folders and announcements.",
    },
    {
      target: "org-carousel",
      title: "Browse and open",
      body: "Swipe, use the arrows, or press the left and right arrow keys to move between organizations. Select a card to open its hub.",
    },
    {
      title: "Joining another one",
      body: "Organizations are created by an admin. To join one, open the invite link your president or adviser sends you, or accept an email invite from your dashboard.",
    },
    {
      title: "Open one to keep going",
      body: "Inside an organization, a second short tour shows you around the hub. You can replay either tour any time from the Take a tour buttons.",
    },
  ],
};

// ------------------------------------------------------------------------ org hub --

type HubFlags = { canManage: boolean; canViewMatrix: boolean; canSubmitTranscript: boolean };

export function orgHubTour(f: HubFlags): TourDef {
  const tabs = ["Overview", "Tasks", "Members", "Committees", "Folders"];
  if (f.canViewMatrix) tabs.push("Progress");
  if (f.canSubmitTranscript) tabs.push("Transcripts");
  if (f.canManage) tabs.push("Settings");

  return {
    id: "org-hub",
    label: "The organization hub",
    steps: [
      {
        path: "",
        title: "Welcome to the organization hub",
        body: "One place for everything about this organization. Here's a quick walk through each part.",
      },
      {
        path: "",
        target: "org-header",
        title: "Who you're looking at",
        body: f.canManage
          ? "The name, logo and banner appear to everyone in the organization. As a manager you also get shortcuts to Settings and to invite people."
          : "The organization's name, logo and banner, plus how many people and committees it has. Your role here is shown next to the name.",
      },
      {
        path: "",
        target: "org-tabs",
        title: "Move between sections",
        body: `These tabs switch sections: ${tabs.join(", ")}. The tabs you see depend on your role.`,
      },
      {
        path: "",
        target: "org-announcements",
        title: "Announcements",
        body: "News from the organization's leaders. Pinned and important ones stay at the top, and some are only for certain committees.",
      },
      {
        path: "",
        target: "org-deadlines",
        title: "Upcoming deadlines",
        body: "Dates the whole organization needs to know about, like events, submissions and meetings.",
      },
      {
        path: "",
        target: "org-quicklinks",
        title: "Quick links",
        body: "Shortcuts to the things people keep asking for: the shared drive, the group chat, forms and more.",
      },
      {
        path: "/members",
        target: "members-list",
        title: "Members",
        body: "Everyone in the organization, with their role and committees. Use the filters to find people by role or committee.",
      },
      {
        path: "/committees",
        target: "committees-board",
        title: "Committees",
        body: "Committees split the work into teams, each with its own head and members. Open one to see its folder and tasks.",
      },
      {
        path: "/committees",
        target: "tab-folders",
        title: "Folders",
        body: "Every committee and member gets a folder for files. Members submit work there, and leaders review what comes in.",
      },
      {
        path: "/committees",
        title: "That's the hub",
        body: f.canManage
          ? "Since you manage this organization, there's a second tour for the management tools. Start it from Managing tour at the top of the page."
          : "You can replay this tour any time with the Hub tour button under the tabs.",
      },
    ],
  };
}

// ---------------------------------------------------------------- managing the hub --

export const ORG_MANAGE_TOUR: TourDef = {
  id: "org-manage",
  label: "Managing the hub",
  steps: [
    {
      path: "",
      title: "Managing your organization",
      body: "Presidents, advisers and admins shape how the hub works. This tour covers inviting people, setting up committees and making the hub look like yours.",
    },
    {
      path: "",
      target: "org-invite",
      title: "Invite people",
      body: "Add members by email, or create a shareable link. Pick their role and committee up front so they land in the right place.",
    },
    {
      path: "",
      target: "org-deadlines",
      title: "Post deadlines",
      body: "Managers can add and remove deadlines. They show up for every member on the overview.",
    },
    {
      path: "",
      target: "org-quicklinks",
      title: "Pin quick links",
      body: "Add the links your members use most. Managers can edit or remove them at any time.",
    },
    {
      path: "/members",
      target: "members-list",
      title: "Manage members",
      body: "Select Edit on someone to change their role or committees, or to remove them from the organization.",
    },
    {
      path: "/members",
      target: "members-invite",
      title: "Invites and links",
      body: "Create email invites and links here, and see which are still pending. Links can be limited by uses and expire on their own.",
    },
    {
      path: "/committees",
      target: "committee-new",
      title: "Create committees",
      body: "Start a committee for each team, like Events or Finance. Each one gets its own folder.",
    },
    {
      path: "/committees",
      target: "committee-manage",
      title: "Run a committee",
      body: "Open Manage on a committee to rename it, appoint its head, add or remove members, or delete it.",
    },
    {
      path: "/settings",
      target: "org-settings-basics",
      title: "Name and description",
      body: "Tell people what the organization is about. The description appears on the overview.",
    },
    {
      path: "/settings",
      target: "org-settings-images",
      title: "Logo, banner and colour",
      body: "Upload a logo and banner and choose an accent colour. The hub restyles itself for everyone who opens it.",
    },
    {
      path: "/settings",
      title: "One more thing",
      body: "Post organization-wide news from Announcements in the sidebar, and use Transcripts or the Tasks page to turn meeting notes into tasks. You can replay this tour from the Managing tour button.",
    },
  ],
};

// ------------------------------------------------------------- AI task drafts --

export const AI_TASKS_TOUR: TourDef = {
  id: "ai-tasks",
  label: "AI task drafts",
  steps: [
    {
      title: "Turn meeting notes into tasks",
      body: "Paste your notes and the AI suggests tasks for you. Nothing becomes a real task, and nobody is told about it, until you approve it.",
    },
    {
      target: "ai-transcript",
      title: "1. Paste your notes",
      body: "Add minutes or a transcript, up to 20,000 characters. Names and dates make the drafts better: \"Maria will finalize the budget by Friday\" works well.",
    },
    {
      target: "ai-generate",
      title: "2. Generate drafts",
      body: "This sends the text to an external AI service and returns draft tasks. Leave out private details you don't want shared with it.",
    },
    {
      target: "ai-drafts",
      title: "3. Read each draft",
      body: "A draft shows the title, priority, a suggested committee and assignee, a due date, and the line from your notes it came from. Drafts appear here once you generate them.",
    },
    {
      target: "ai-review",
      title: "4. Approve or reject",
      body: "Approve & Send creates the task for the assignee and notifies them in the app and by email. Reject throws the draft away. AI can misread a name or date, so check the assignee and due date before approving.",
    },
    {
      target: "ai-review-all",
      title: "Several at once",
      body: "Approve & Send all and Reject all handle every pending draft in one go. Skim them first.",
    },
    {
      title: "After you approve",
      body: "Approved drafts become normal tasks on the assignee's task list, and they get a reminder 24 hours before the due date. If you only want a preview of action items without drafting tasks, leaders can use Transcripts in the organization hub. That one saves nothing.",
    },
  ],
};
