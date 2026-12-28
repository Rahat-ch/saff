// What a person chose not to see among others' reflections. The posts belong to QuranReflect, which handles reports;
// Saff keeps these two lists on the phone and leaves the posts out.
type Post = { id: string; author: { username: string; name: string } };

/** Who wrote a post, as kept in the blocked list. Usernames are unique; the name is for posts without one. */
export function authorKey(p: Post): string {
  return p.author.username || p.author.name;
}

export function withoutHidden<T extends Post>(posts: T[], blockedAuthors: string[], hiddenPosts: string[]): T[] {
  return posts.filter((p) => !hiddenPosts.includes(p.id) && !blockedAuthors.includes(authorKey(p)));
}

export const QURANREFLECT_TERMS = "https://quranreflect.com/terms_and_conditions";

/** Shown before the first share, which can't go ahead without agreeing. */
export const COMMUNITY_RULES =
  "Your reflection will be public on QuranReflect, under your name.\n\n" +
  "Don't post anything abusive, hateful, sexual, violent, false or misleading, or any spam. Don't share someone's " +
  "private information.\n\n" +
  "QuranReflect may remove posts that break its terms and ban the people who write them.";
