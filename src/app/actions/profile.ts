"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStore, requireLiveSession } from "@/lib/auth";
import { run } from "@/lib/server-action";
import { USERNAME_RE, isReservedUsername } from "@/lib/utils";
import { imageUrl } from "@/lib/validation";
import { ValidationError } from "@/lib/data/store";
import { isSupabaseConfigured } from "@/lib/env";

const usernameFormat = z.string().trim().toLowerCase().regex(USERNAME_RE, "3–24 characters: lowercase letters, numbers, dots and underscores.");
const username = usernameFormat.refine((u) => !isReservedUsername(u), "That username is reserved. Try another.");

export async function checkUsernameAction(value: string) {
  return run(async () => {
    const u = usernameFormat.parse(value);
    if (isReservedUsername(u)) return { available: false, reserved: true };
    const store = await getStore();
    return { available: await store.isUsernameAvailable(u), reserved: false };
  });
}

const onboardingSchema = z.object({
  username,
  displayName: z.string().trim().min(1, "Tell us what to call you.").max(60),
  bio: z.string().trim().max(280).default(""),
  genres: z.array(z.string().max(40)).max(15),
  authors: z.array(z.string().trim().min(1).max(80)).max(12),
  readingGoal: z.number().int().min(1).max(1000).nullable(),
});

export async function saveOnboardingProfileAction(input: z.input<typeof onboardingSchema>) {
  return run(async () => {
    const data = onboardingSchema.parse(input);
    const store = await getStore();
    if (!(await store.isUsernameAvailable(data.username))) throw new ValidationError("That username is taken.");
    await store.updateProfile({
      username: data.username, displayName: data.displayName, bio: data.bio, favouriteGenres: data.genres,
      favouriteAuthors: data.authors, readingGoal: data.readingGoal,
    });
    return store.suggestedReaders(9);
  });
}

export async function finishOnboardingAction(followIds: string[]) {
  return run(async () => {
    const store = await getStore();
    for (const id of z.array(z.string()).max(50).parse(followIds)) await store.follow(id);
    await store.updateProfile({ onboarded: true });
    const { claimPendingInvite } = await import("@/app/actions/invites");
    await claimPendingInvite();
    revalidatePath("/", "layout");
  });
}

const profileSchema = z.object({
  username,
  displayName: z.string().trim().min(1).max(60),
  bio: z.string().trim().max(280),
  pronouns: z.string().trim().max(30).transform((v) => v || null),
  location: z.string().trim().max(60).transform((v) => v || null),
  website: z
    .string()
    .trim()
    .max(200)
    .refine((v) => !v || /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:\d+)?([/?#]\S*)?$/.test(v), "Use a full https:// address.")
    .transform((v) => v || null),
  accent: z.enum(["burgundy", "sage", "rose", "butter", "ink"]),
  motif: z.enum(["dogear", "stars", "botanical", "stripes", "none"]),
  favouriteGenres: z.array(z.string().max(40)).max(15),
  favouriteAuthors: z.array(z.string().trim().min(1).max(80)).max(12),
  readingGoal: z.number().int().min(1).max(1000).nullable(),
  // Only images uploaded here (or the Google photo for avatars); the database enforces the same rule.
  avatarUrl: imageUrl({ allowGoogle: true }),
  coverUrl: imageUrl(),
});

export async function updateProfileAction(input: z.input<typeof profileSchema>) {
  return run(async () => {
    const data = profileSchema.parse(input);
    await requireLiveSession();
    const store = await getStore();
    const profile = await store.updateProfile(data);
    // Uploads replaced (or never saved) since the last save: nothing points at them any more.
    await removeUnusedProfileImages(store.viewerId!, [profile.avatarUrl, profile.coverUrl]).catch((e) => console.warn("[dogear] image cleanup", e));
    revalidatePath("/", "layout");
    return profile;
  });
}

const MAX_UPLOAD = 2 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

/** What the file actually is, from its first bytes: the browser's declared type is just a claim. */
function sniffImage(b: Buffer): keyof typeof TYPES | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString("latin1"))) return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

/** Delete the reader's avatar-* and cover-* uploads other than the ones their profile uses. */
async function removeUnusedProfileImages(userId: string, inUse: (string | null)[]) {
  const keep = new Set(inUse.filter(Boolean).map((u) => u!.split("/").pop()!.split("?")[0]));
  if (isSupabaseConfigured) {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const sb = await createSupabaseServerClient();
    const { data } = await sb.storage.from("media").list(userId, { limit: 100 });
    const unused = (data ?? []).map((f: { name: string }) => f.name).filter((n: string) => /^(avatar|cover)-/.test(n) && !keep.has(n));
    if (unused.length) await sb.storage.from("media").remove(unused.map((n: string) => `${userId}/${n}`));
    return;
  }
  const { removeDemoUploads } = await import("@/lib/data/demo/uploads");
  removeDemoUploads(userId, (file) => /^(avatar|cover)-/.test(file) && !keep.has(`${userId}-${file}`));
}

/** Upload an avatar, profile cover or list image. Returns a public URL. */
export async function uploadImageAction(form: FormData) {
  return run(async () => {
    const file = form.get("file");
    const kind = z.enum(["avatar", "cover", "list"]).parse(form.get("kind"));
    if (!(file instanceof File)) throw new ValidationError("Choose an image first.");
    if (file.size > MAX_UPLOAD) throw new ValidationError("Images can be up to 2 MB.");
    const store = await getStore();
    if (!store.viewerId) throw new ValidationError("Sign in to upload.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = sniffImage(bytes);
    if (!type) throw new ValidationError("Use a JPG, PNG, WebP or GIF.");
    const name = `${kind}-${Date.now()}.${TYPES[type]}`;

    if (isSupabaseConfigured) {
      const { createSupabaseServerClient } = await import("@/lib/supabase/server");
      const sb = await createSupabaseServerClient();
      const path = `${store.viewerId}/${name}`;
      const { error } = await sb.storage.from("media").upload(path, bytes, { contentType: type, upsert: false });
      if (error) throw new Error(error.message);
      return sb.storage.from("media").getPublicUrl(path).data.publicUrl;
    }
    const { saveDemoUpload } = await import("@/lib/data/demo/uploads");
    return saveDemoUpload(store.viewerId, name, bytes);
  });
}

/** Permanently delete the signed-in account. The reader must type their username to confirm. */
export async function deleteAccountAction(confirmUsername: string) {
  return run(async () => {
    await requireLiveSession();
    const store = await getStore();
    if (!store.viewerId) throw new ValidationError("Sign in first.");
    const me = await store.getProfileById(store.viewerId);
    const typed = z.string().trim().toLowerCase().parse(confirmUsername);
    if (!me?.username || typed !== me.username.toLowerCase()) throw new ValidationError("Type your username exactly to confirm.");
    await store.deleteMyAccount();
    const { signOutAction } = await import("@/app/actions/auth");
    await signOutAction();
  });
}
