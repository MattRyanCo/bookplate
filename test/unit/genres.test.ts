import { describe, expect, it } from "vitest";
import { favoriteGenres, missingGenre, suggestGenres } from "@/lib/genres";
import type { Book } from "@/lib/types";
import subjects from "./fixtures/openLibrarySubjects.json"; // as Open Library returned them

const favorites = (...genres: string[]) => genres.map((genre) => ({ genre, books: 1 }));
const names = (list: string[], favs: string[] = [], limit?: number) =>
  suggestGenres(list, favorites(...favs), limit).map((s) => s.genre);

describe("favoriteGenres", () => {
  it("lists the genres in use, most used first, skipping blanks", () => {
    const books = ["Horror", "Fantasy", "  ", undefined, "Fantasy", " Horror ", "Fantasy"].map((genre) => ({ genre }));
    expect(favoriteGenres(books)).toEqual([
      { genre: "Fantasy", books: 3 },
      { genre: "Horror", books: 2 },
    ]);
  });

  it("counts spellings of one genre together, under the one used most", () => {
    const books = ["Science Fiction", "Sci-fi", "sci fi", "Sci-fi", "Thriller", "Thrillers", "Thrillers"].map((genre) => ({ genre }));
    expect(favoriteGenres(books)).toEqual([
      { genre: "Sci-fi", books: 4 },
      { genre: "Thrillers", books: 3 },
    ]);
  });

  it("keeps related but different genres, and ones it doesn't know, apart", () => {
    const books = ["Mystery", "Crime", "True Crime", "Biography", "Memoir", "Cozy", "🚀", "✨"].map((genre) => ({ genre }));
    expect(favoriteGenres(books)).toHaveLength(8);
  });

  it("is empty for a library without genres", () => {
    expect(favoriteGenres([{ genre: undefined }])).toEqual([]);
  });
});

describe("missingGenre", () => {
  const book = (title: string, status: Book["status"], genre?: string) => ({ title, status, genre }) as Book;
  const books = [book("B", "read"), book("C", "read", "Horror"), book("A", "read", "  "), book("D", "reading")];

  it("lists a shelf's books without a genre, by title", () => {
    expect(missingGenre(books, "read").map((b) => b.title)).toEqual(["A", "B"]);
    expect(missingGenre(books, "all").map((b) => b.title)).toEqual(["A", "B", "D"]);
    expect(missingGenre(books, "dnf")).toEqual([]);
  });
});

describe("suggestGenres on real subjects", () => {
  it.each([
    ["Project Hail Mary", "Science Fiction"],
    ["The Hobbit", "Fantasy"],
    ["Sapiens", "History"],
    ["Gone Girl", "Mystery"],
    ["The Thursday Murder Club", "Mystery"],
    ["Educated", "Biography"],
    ["Pride and Prejudice", "Romance"],
    ["The Shining", "Horror"],
    ["Wolf Hall", "Historical Fiction"],
    ["Salt, Fat, Acid, Heat", "Cooking"],
  ] as const)("puts a sensible genre first for %s without any favorites", (title, genre) => {
    expect(names(subjects[title])[0]).toBe(genre);
  });

  it("offers Self-Help for Atomic Habits and Biography for Steve Jobs", () => {
    expect(names(subjects["Atomic Habits"])).toContain("Self-Help");
    expect(names(subjects["Steve Jobs"])).toContain("Biography");
  });

  it("never offers more than three", () => {
    for (const list of Object.values(subjects)) expect(names(list, ["Fiction", "Magic", "History"]).length).toBeLessThanOrEqual(3);
  });

  it("puts favorites first, spelled the reader's way", () => {
    expect(suggestGenres(subjects["Gone Girl"], favorites("Thrillers", "Mysteries"))).toEqual([
      { genre: "Mysteries", favorite: true },
      { genre: "Thrillers", favorite: true },
      { genre: "Suspense", favorite: false },
    ]);
    expect(names(subjects["Project Hail Mary"], ["Sci-fi"])[0]).toBe("Sci-fi");
  });

  it("doesn't let one stray mention put a favorite first", () => {
    expect(names(subjects["The Hobbit"], ["Sci-fi"])[0]).toBe("Fantasy");
    expect(names(subjects["Pride and Prejudice"], ["History"])[0]).toBe("Romance");
  });

  it("matches a favorite that joins two genres, without repeating either", () => {
    const got = names(subjects["Gone Girl"], ["Mystery & Thriller"]);
    expect(got[0]).toBe("Mystery & Thriller");
    expect(got).not.toContain("Mystery");
    expect(got).not.toContain("Thriller");
  });

  it("ignores a comic adaptation of the book", () => {
    expect(names(subjects["Sapiens"])).not.toContain("Graphic Novels");
  });
});

describe("suggestGenres", () => {
  it("matches a favorite of the reader's own making", () => {
    expect(names(["FICTION / Mystery & Detective / Cozy / General"], ["Cozy"])[0]).toBe("Cozy");
    expect(names(["Space opera"], ["Space Opera"])).toEqual(["Space Opera"]);
  });

  it("doesn't take part of a name for the genre", () => {
    expect(names(["Science fiction"], ["Science"])).toEqual(["Science Fiction"]);
    expect(names(["True crime"], ["Crime"])).toEqual(["True Crime"]);
    expect(names(["Non-Fiction"], ["Fiction"])).toEqual(["Nonfiction"]);
  });

  it("wants more than one kind of a genre before suggesting it", () => {
    expect(names(["Military history"])).toEqual([]);
    expect(names(["Military history", "Economic history"])).toEqual(["History"]);
  });

  it("offers broad genres last, even a favorite", () => {
    expect(names(["Fiction", "Fiction, general", "Horror"], ["Fiction"])).toEqual(["Horror", "Fiction"]);
  });

  it("ignores tags, characters and places", () => {
    expect(names(["nyt:horror=2021-05-23", "Series:Fantasy", "Romance (Fictitious character)", "Magic (Imaginary place)"], ["Magic"])).toEqual([]);
  });

  it("has nothing to offer for no subjects or unrelated ones", () => {
    expect(names([], ["Horror"])).toEqual([]);
    expect(names(["Astronauts", "Идиот", "599.9", "!!!"], ["Horror", "🚀"])).toEqual([]);
  });
});
