import { createCache } from "./cache";
import { USER_AGENT } from "./config";
import { sameBook } from "./coverLookup";
import { log } from "./log";
import { isWorkId } from "./openLibrary";
import { outboundFetch, pace } from "./outbound";
import type { Book } from "./types";

// Finds a book's "subjects" on Open Library: the raw material for genre
// suggestions (lib/genres.ts), the same for every reader, so they're cached.

export interface SubjectDoc {
  title?: string;
  author_name?: string[];
  subject?: string[];
}

// Open Library couldn't be asked, which isn't the same as finding nothing.
export class LookupFailedError extends Error {}

const FIELDS = "title,author_name,subject";
const cache = createCache<string[]>(24 * 60 * 60 * 1000);

// Imported titles carry subtitles and series, "Sapiens: A Brief History of
// Humankind" or "Dune (Dune, #1)", and Open Library finds nothing for those.
export function searchTitle(title: string): string {
  return title.split(/[:(]|, or /i)[0].trim() || title.trim();
}

const plain = (v: string) => v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// The subjects of the result that is this book. Open Library has many bare
// duplicates, so results without subjects are passed over; the very same title
// beats one that only starts alike ("Dune" before "Dune Messiah").
export function pickSubjects(docs: SubjectDoc[], title: string, author: string): string[] {
  const wanted = searchTitle(title);
  const matches = docs.filter(
    (d) => d.subject?.length && sameBook({ trackName: d.title, artistName: d.author_name?.join(" ") }, wanted, author)
  );
  const exact = matches.find((d) => plain(searchTitle(d.title ?? "")) === plain(wanted));
  return (exact ?? matches[0])?.subject ?? [];
}

async function search(params: Record<string, string>): Promise<SubjectDoc[]> {
  await pace("openlibrary", 5_000);
  try {
    const res = await outboundFetch(
      "openlibrary-subjects",
      `https://openlibrary.org/search.json?${new URLSearchParams({ ...params, fields: FIELDS })}`,
      { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) }
    );
    if (!res.ok) throw new Error(`Open Library answered ${res.status}`);
    const data: { docs?: SubjectDoc[] } = await res.json();
    return data.docs ?? [];
  } catch (e) {
    void log.warn("genres.lookup_failed", { error: e });
    throw new LookupFailedError();
  }
}

// By work id, then ISBN, then title and author: the surest first, stopping at
// the first with subjects. Empty when Open Library has none. Throws BusyError
// when the server is asking too much already, LookupFailedError when Open
// Library doesn't answer.
export async function findSubjects(book: Pick<Book, "title" | "author" | "isbn" | "olWorkId">): Promise<string[]> {
  const first = (docs: SubjectDoc[]) => docs[0]?.subject ?? [];
  const tries: { key: string; ask: () => Promise<string[]> }[] = [];
  const { olWorkId, isbn, title, author } = book;
  if (isWorkId(olWorkId)) {
    tries.push({ key: olWorkId, ask: async () => first(await search({ q: `key:"/works/${olWorkId}"`, limit: "1" })) });
  }
  if (isbn && /^(\d{13}|\d{9}[\dX])$/.test(isbn)) {
    tries.push({ key: isbn, ask: async () => first(await search({ isbn, limit: "1" })) });
  }
  if (title.trim() && author.trim()) {
    tries.push({
      key: JSON.stringify([plain(title), plain(author)]),
      ask: async () => pickSubjects(await search({ title: searchTitle(title), author, limit: "5" }), title, author),
    });
  }
  for (const { key, ask } of tries) {
    let subjects = cache.get(key);
    if (!subjects) {
      subjects = await ask();
      cache.set(key, subjects);
    }
    if (subjects.length > 0) return subjects;
  }
  return [];
}
