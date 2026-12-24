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

/** The colour a post wears on the shelf, in lists and on its own page. */
export function postAccent(variant: CollectionEntry<"posts">["data"]["variant"]): string {
  return variant === "paper" ? "cyan" : variant;
}

export function readingTime(text: string): number {
  const cjk = (text.match(/[一-鿿]/g) ?? []).length;
  const words = text.split(/\s+/).filter((w) => /[a-zA-Z0-9]/.test(w)).length;
  const minutes = Math.max(1, Math.round(cjk / 400 + words / 220));
  return minutes;
}
