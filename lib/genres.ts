import type { Book, BookStatus } from "./types";

// Genre suggestions for books that have none, from Open Library's "subjects".
//
// Subjects are a free-for-all: genres, topics, characters, places, prizes and
// reading levels, in many languages. So a subject is never suggested as it
// stands. It only counts as evidence for a genre we know: one the reader
// already uses (their favorites), or one from the list below.
//
// Pure, so the lookup can be cached for everyone while each reader's
// favorites, which change as they go, are applied afterwards.

export interface FavoriteGenre {
  genre: string; // as the reader most often spells it
  books: number;
}

export interface GenreSuggestion {
  genre: string;
  favorite: boolean;
}

interface KnownGenre {
  label: string;
  also?: string[]; // other names for the same thing, not merely related genres
  broad?: boolean; // fits nearly everything: suggested last
  form?: boolean; // often describes an adaptation of the book: counts half
}

const KNOWN: KnownGenre[] = [
  { label: "Science Fiction" }, // "sci-fi" and "SF" are folded together in key()
  { label: "Fantasy" },
  { label: "Horror", also: ["horror and ghost stories", "horror tales", "ghost stories"] },
  {
    label: "Mystery",
    also: ["mystery and detective", "detective and mystery", "detective", "murder mystery", "whodunit"],
  },
  { label: "Crime" },
  { label: "Thriller" },
  { label: "Suspense" },
  { label: "Romance", also: ["love stories"] },
  { label: "Historical Fiction", also: ["historical novels"] },
  { label: "Literary Fiction" },
  { label: "Classics", also: ["fiction classics", "classic literature", "classical literature"] },
  { label: "Adventure", also: ["action and adventure"] },
  { label: "Humor", also: ["humour", "comedy", "humorous", "humorous stories"] },
  { label: "Westerns" },
  { label: "Short Stories" },
  { label: "Young Adult", also: ["teen and young adult", "ya"] },
  { label: "Children's", also: ["juvenile fiction", "children's stories", "children's books", "children's literature"] },
  { label: "Graphic Novels", also: ["comics", "comics and graphic novels", "comic books", "manga"], form: true },
  { label: "Poetry", also: ["poems"], form: true },
  { label: "Drama", also: ["plays"], form: true },
  { label: "Biography", also: ["biographies", "biography and autobiography"] },
  { label: "Memoir", also: ["personal memoirs", "autobiography"] },
  { label: "History" },
  { label: "True Crime" },
  { label: "Science" },
  { label: "Technology", also: ["technology and engineering", "computers"] },
  { label: "Psychology" },
  { label: "Philosophy" },
  { label: "Religion", also: ["religion and spirituality", "spirituality"] },
  { label: "Politics", also: ["political science", "politics and government"] },
  { label: "Business", also: ["business and economics"] },
  { label: "Economics" },
  { label: "Self-Help", also: ["personal growth", "self improvement", "personal development"] },
  { label: "Health", also: ["health and fitness"] },
  { label: "Cooking", also: ["cookbooks", "cookery", "food and drink"] },
  { label: "Travel", also: ["travel writing"] },
  { label: "Nature" },
  { label: "Art" },
  { label: "Music" },
  { label: "Sports", also: ["sports and recreation"] },
  { label: "Essays" },
  { label: "Fiction", broad: true },
  { label: "Nonfiction", broad: true },
];

function singular(word: string): string {
  if (word.length < 4 || /(ss|us|is)$/.test(word)) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y";
  return word.endsWith("s") ? word.slice(0, -1) : word;
}

// One form for every spelling: "Sci-Fi" = "science fiction", "Thrillers" =
// "thriller", "Non-Fiction" = "nonfiction". Science fiction and true crime
// become single words, so they never count as science or crime.
function key(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .map(singular)
    .join(" ")
    .replace(/\b(science fiction|sci fi|scifi|sf)\b/g, "scifi")
    .replace(/\btrue crime\b/g, "truecrime")
    .replace(/\bnon fiction\b/g, "nonfiction");
}

const KNOWN_BY_KEY = new Map(KNOWN.flatMap((g) => [g.label, ...(g.also ?? [])].map((name) => [key(name), g] as const)));

// "Fantasy fiction" and "Mystery stories" are fantasy and mystery.
function knownGenre(k: string): KnownGenre | undefined {
  return KNOWN_BY_KEY.get(k) ?? KNOWN_BY_KEY.get(k.replace(/ (fiction|story|novel)$/, ""));
}

// The reader's genres, most used first. Spellings of one genre are counted
// together under the one they use most.
export function favoriteGenres(books: Pick<Book, "genre">[]): FavoriteGenre[] {
  const groups = new Map<string, Map<string, number>>();
  for (const b of books) {
    const genre = b.genre?.trim();
    if (!genre) continue;
    const id = identity(genre);
    const spellings = groups.get(id) ?? new Map<string, number>();
    spellings.set(genre, (spellings.get(genre) ?? 0) + 1);
    groups.set(id, spellings);
  }
  return [...groups.values()]
    .map((spellings) => ({
      genre: [...spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      books: [...spellings.values()].reduce((n, c) => n + c, 0),
    }))
    .sort((a, b) => b.books - a.books || a.genre.localeCompare(b.genre));
}

// The books on a shelf that have no genre, by title.
export function missingGenre(books: Book[], shelf: BookStatus | "all"): Book[] {
  return books
    .filter((b) => !b.genre?.trim() && (shelf === "all" || b.status === shelf))
    .sort((a, b) => a.title.localeCompare(b.title));
}

// The same for every spelling of a genre. A name with no letters or digits
// has an empty key, so it stands for itself.
function identity(genre: string): string {
  const k = key(genre);
  return knownGenre(k)?.label ?? (k || genre);
}

// The genre names in one subject, as keys. Library headings hold several:
// "FICTION / Thrillers / Suspense", "Fiction, fantasy, epic",
// "Civilization--history", "Women, united states, biography".
function namesIn(subject: string): string[] {
  // Tags ("nyt:…=2021-05-23", "Series:…"), people and places in the story, and
  // other versions of the book ("Comics & graphic novels, adaptations").
  if (/[:=]/.test(subject) || /\((fictitious|imaginary)|\badaptations?\b/i.test(subject)) return [];
  const text = subject.replace(/\([^)]*\)/g, " ");
  const parts = text.split(/\/|--|\s-\s/).flatMap((p) => {
    const pieces = p.split(",").map((s) => s.trim());
    if (pieces.length === 1 || key(pieces[0]) === "fiction") return pieces;
    // "Businesspeople, biography" is a biography; but "Colorado, fiction" says
    // little, and "Chronology, Historical" is only a name turned around.
    const last = pieces[pieces.length - 1];
    return ["fiction", "historical"].includes(key(last)) ? [p] : [p, pieces[0], last];
  });
  const names = parts.map(key).filter(Boolean);
  // Under a fiction heading, "historical" means historical fiction.
  const inFiction = /(^| )fiction$/.test(names[0] ?? "") && names.length > 1;
  return [...new Set(inFiction ? names.flatMap((n) => [n, `${n} fiction`]) : names)];
}

// "Mystery & Thriller", "Sci-Fi/Fantasy": the known genres a name joins, or
// none if it isn't that kind of name.
function joined(genre: string): KnownGenre[] {
  if (knownGenre(key(genre))) return [];
  const parts = genre.split(/\/|&|,|\+|\band\b/i).map((p) => knownGenre(key(p)));
  return parts.length > 1 && parts.every((p) => p && !p.broad) ? (parts as KnownGenre[]) : [];
}

interface Candidate {
  genre: string;
  favorite: boolean;
  broad: boolean;
  weight: number;
  matches: (name: string) => boolean; // the subject names this genre
  suffixes: string[]; // or a kind of it: "English fantasy", "economic history"
}

function candidate(genre: string, favorite: boolean): Candidate {
  const k = key(genre);
  const known = knownGenre(k);
  if (known) {
    return {
      genre,
      favorite,
      broad: Boolean(known.broad),
      weight: known.form ? 0.5 : 1,
      matches: (n) => knownGenre(n) === known,
      suffixes: known.broad ? [] : [key(known.label)],
    };
  }
  const parts = joined(genre); // any one of them will do
  if (parts.length > 0) {
    return {
      genre,
      favorite,
      broad: false,
      weight: 1,
      matches: (n) => n === k || parts.some((p) => p === knownGenre(n)),
      suffixes: parts.map((p) => key(p.label)),
    };
  }
  return {
    genre,
    favorite,
    broad: false,
    weight: 1,
    matches: (n) => k !== "" && (n === k || n === `${k} fiction`),
    suffixes: k ? [k] : [],
  };
}

// Counts the subjects that point to a genre. Naming it outright counts fully,
// a kind of it a third. One stray kind ("Military history" on The Shining)
// isn't enough on its own.
function score(c: Candidate, subjects: string[][]): number {
  let exact = 0;
  let kinds = 0;
  for (const names of subjects) {
    if (names.some(c.matches)) exact++;
    else if (names.some((n) => c.suffixes.some((s) => n.replace(/ (fiction|story|novel)$/, "").endsWith(` ${s}`)))) kinds++;
  }
  return exact > 0 || kinds > 1 ? (exact + kinds / 3) * c.weight : 0;
}

// A favorite goes first with at least this share of the best genre's score.
// Below it, it takes its place among the rest: one stray "History" shouldn't
// put a favorite ahead of Romance for Pride and Prejudice.
const FAVORITE_SHARE = 0.25;

// Up to `limit` genres for a book with these subjects: the reader's own first,
// then well-known ones, best supported first; broad ones only to fill up.
export function suggestGenres(subjects: string[], favorites: FavoriteGenre[], limit = 3): GenreSuggestion[] {
  const named = subjects.map(namesIn).filter((n) => n.length > 0);
  // Known genres the favorites already cover, alone or joined with another.
  const covered = new Set(favorites.flatMap((f) => [identity(f.genre), ...joined(f.genre).map((g) => g.label)]));
  const scored = [
    ...favorites.map((f) => candidate(f.genre, true)),
    ...KNOWN.filter((g) => !covered.has(g.label)).map((g) => candidate(g.label, false)),
  ]
    .map((c) => ({ c, score: score(c, named) }))
    .filter((s) => s.score > 0);
  const best = Math.max(0, ...scored.filter((s) => !s.c.broad).map((s) => s.score));
  const first = (s: (typeof scored)[number]) => s.c.favorite && s.score >= best * FAVORITE_SHARE;
  return (
    scored
      // Ties keep their order: the reader's most used, then the list above.
      .sort((a, b) => Number(a.c.broad) - Number(b.c.broad) || Number(first(b)) - Number(first(a)) || b.score - a.score)
      .slice(0, limit)
      .map(({ c }) => ({ genre: c.genre, favorite: c.favorite }))
  );
}
