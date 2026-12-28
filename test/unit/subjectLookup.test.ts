import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pickSubjects, searchTitle } from "@/lib/subjectLookup";

describe("searchTitle", () => {
  it("drops the subtitles and series that imports add", () => {
    expect(searchTitle("Sapiens: A Brief History of Humankind")).toBe("Sapiens");
    expect(searchTitle("Harry Potter and the Sorcerer's Stone (Harry Potter, #1)")).toBe("Harry Potter and the Sorcerer's Stone");
    expect(searchTitle("The Hobbit, or There and Back Again")).toBe("The Hobbit");
  });

  it("leaves other titles whole", () => {
    expect(searchTitle("Salt, Fat, Acid, Heat")).toBe("Salt, Fat, Acid, Heat");
    expect(searchTitle("(Untitled)")).toBe("(Untitled)");
  });
});

describe("pickSubjects", () => {
  const doc = (title: string, author: string, ...subject: string[]) => ({ title, author_name: [author], subject });

  it("prefers the very same title to one that starts alike", () => {
    const docs = [doc("Dune Messiah", "Frank Herbert", "Sequel"), doc("Dune", "Frank Herbert", "Original")];
    expect(pickSubjects(docs, "Dune (Dune, #1)", "Frank Herbert")).toEqual(["Original"]);
  });

  it("passes over bare duplicates and books by others", () => {
    const docs = [doc("Sapiens", "Yuval Noah Harari"), doc("Sapiens", "Someone Else", "Wrong"), doc("Sapiens", "Yuval Noah Harari", "History")];
    expect(pickSubjects(docs, "Sapiens: A Brief History", "Yuval Noah Harari")).toEqual(["History"]);
    expect(pickSubjects(docs.slice(0, 2), "Sapiens", "Yuval Noah Harari")).toEqual([]);
  });
});

describe("findSubjects", () => {
  const asked: URLSearchParams[] = [];
  let answer: (q: URLSearchParams) => Response;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules(); // a fresh cache and pace for each test
    asked.length = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      const q = new URL(url).searchParams;
      asked.push(q);
      return answer(q);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const found = (...subject: string[]) => Response.json({ docs: [{ title: "Dune", author_name: ["Frank Herbert"], subject }] });
  const nothing = () => Response.json({ docs: [] });
  const dune = { title: "Dune", author: "Frank Herbert", isbn: "9780441013593", olWorkId: "OL893414W" };

  async function find(book: typeof dune | Omit<typeof dune, "isbn" | "olWorkId">) {
    const { findSubjects } = await import("@/lib/subjectLookup");
    const result = findSubjects(book).then((subjects) => ({ subjects }), (error: Error) => ({ error }));
    await vi.runAllTimersAsync();
    return result;
  }

  it("asks by work id first, and once only", async () => {
    answer = () => found("Deserts");
    expect(await find(dune)).toEqual({ subjects: ["Deserts"] });
    expect(await find(dune)).toEqual({ subjects: ["Deserts"] });
    expect(asked.map((q) => q.get("q"))).toEqual(['key:"/works/OL893414W"']);
  });

  it("falls back to the ISBN, then title and author", async () => {
    answer = (q) => (q.has("title") ? found("Deserts") : nothing());
    expect(await find(dune)).toEqual({ subjects: ["Deserts"] });
    expect(asked).toHaveLength(3);
    expect(asked[1].get("isbn")).toBe(dune.isbn);
    expect(asked[2].get("author")).toBe("Frank Herbert");
  });

  it("finds nothing without an error when Open Library has nothing", async () => {
    answer = nothing;
    expect(await find({ title: "Dune", author: "Frank Herbert" })).toEqual({ subjects: [] });
  });

  it("never sends an odd id or ISBN", async () => {
    answer = nothing;
    await find({ ...dune, olWorkId: 'OL1W" OR *', isbn: "123" });
    expect(asked).toHaveLength(1);
    expect(asked[0].has("title")).toBe(true);
  });

  it("tells a failure from finding nothing, and doesn't remember it", async () => {
    answer = () => new Response("", { status: 500 });
    const failed = await find(dune);
    expect(failed).toHaveProperty("error");
    const { LookupFailedError } = await import("@/lib/subjectLookup");
    expect((failed as { error: Error }).error).toBeInstanceOf(LookupFailedError);
    answer = () => found("Deserts");
    expect(await find(dune)).toEqual({ subjects: ["Deserts"] });
  });
});
