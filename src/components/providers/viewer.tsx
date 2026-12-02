"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { Profile } from "@/lib/types";

interface ViewerState {
  viewer: Profile | null;
  isFollowing: (id: string) => boolean;
  setFollowing: (id: string, on: boolean) => void;
  isMuted: (id: string) => boolean;
  setMuted: (id: string, on: boolean) => void;
}

const Ctx = createContext<ViewerState>({ viewer: null, isFollowing: () => false, setFollowing: () => {}, isMuted: () => false, setMuted: () => {} });

const toggle = (set: Set<string>, id: string, on: boolean) => {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};

/** Client-side view of who is signed in, whom they follow and whom they've muted, for optimistic UI. */
export function ViewerProvider({ viewer, followingIds, mutedIds = [], children }: { viewer: Profile | null; followingIds: string[]; mutedIds?: string[]; children: React.ReactNode }) {
  const [following, setFollowingSet] = useState(() => new Set(followingIds));
  const [muted, setMutedSet] = useState(() => new Set(mutedIds));
  const setFollowing = useCallback((id: string, on: boolean) => setFollowingSet((prev) => toggle(prev, id, on)), []);
  const setMuted = useCallback((id: string, on: boolean) => setMutedSet((prev) => toggle(prev, id, on)), []);
  const value = useMemo(
    () => ({ viewer, isFollowing: (id: string) => following.has(id), setFollowing, isMuted: (id: string) => muted.has(id), setMuted }),
    [viewer, following, setFollowing, muted, setMuted],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useViewer = () => useContext(Ctx);
