import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { DemoBanner } from "@/components/layout/demo-banner";
import { NAV_COOKIE } from "@/components/layout/nav-cookie";
import { ShellClient } from "@/components/layout/shell-client";
import { ViewerProvider } from "@/components/providers/viewer";
import { getStore, getViewer } from "@/lib/auth";
import { recordExists } from "@/lib/entity-lookup";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const [store, viewer, jar, h] = await Promise.all([getStore(), getViewer(), cookies(), headers()]);
  // A missing book, reader, post, list or annotation answers 404. This has to happen here, before the
  // loading skeleton streams: after that the status is already 200. (Its page reuses the lookup.)
  if (!(await recordExists(h.get("x-pathname") ?? ""))) notFound();
  // Remembered across visits, and read here so the first paint already has the right width.
  const navCollapsed = jar.get(NAV_COOKIE)?.value === "collapsed";
  if (viewer && (!viewer.onboarded || !viewer.username)) redirect("/onboarding");
  const [followingIds, unread, muted] = viewer ? await Promise.all([store.followingIds(), store.unreadNotificationCount(), store.listMuted()]) : [[], 0, []];
  return (
    <ViewerProvider viewer={viewer} followingIds={followingIds} mutedIds={muted.map((p) => p.id)}>
      <DemoBanner />
      <ShellClient viewer={viewer} unread={unread} navCollapsed={navCollapsed}>{children}</ShellClient>
    </ViewerProvider>
  );
}
