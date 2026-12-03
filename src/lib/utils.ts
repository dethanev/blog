import type { CollectionEntry } from "astro:content";

export function sortPostsNewestFirst(posts: CollectionEntry<"posts">[]): CollectionEntry<"posts">[] {
  return [...posts].sort((a, b) => {
    const dateDiff = b.data.date.valueOf() - a.data.date.valueOf();
    if (dateDiff !== 0) return dateDiff;

    return a.id.localeCompare(b.id);
  });
}

export function formatDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}.${mm}.${dd}`;
}

export function readingTime(text: string): number {
  const cjk = (text.match(/[一-鿿]/g) ?? []).length;
  const words = text.split(/\s+/).filter((w) => /[a-zA-Z0-9]/.test(w)).length;
  const minutes = Math.max(1, Math.round(cjk / 400 + words / 220));
  return minutes;
}

export const TILT_ANGLES = [-2.5, 1.5, -1, 2, -1.8, 1.2];

export function pickTilt(seed: number): number {
  return TILT_ANGLES[Math.abs(seed) % TILT_ANGLES.length];
}

export function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return h;
}

// Shared view-transition-name for a post's card title and its page h1.
// Slugs may be non-ASCII, so a hash keeps names unique after sanitising.
export function postTransitionName(postId: string): string {
  const ascii = postId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 40);
  return `post-${ascii}-${Math.abs(hashString(postId)).toString(36)}`;
}
