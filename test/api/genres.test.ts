import { randomUUID } from "crypto";
import { readFileSync } from "fs";
import { describe, expect, inject, it } from "vitest";
import { book, reader, Visitor } from "./client";

// Open Library is played by test/fixtures/fakeOpenLibrary.mjs.

const lookup = (v: Visitor, bookId: unknown) => v.json("/api/genres/lookup", "POST", { bookId });

describe("looking up a book's subjects", () => {
  it("returns what Open Library files the book under, and changes nothing", async () => {
    const r = await reader();
    await r.json("/api/books/b1", "PUT", book("b1", { title: "Dune (Dune, #1)", author: "Frank Herbert" }));
    const res = await lookup(r, "b1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ subjects: ["Science fiction", "Deserts"] });
    const { books } = await r.get<{ books: { genre?: string }[] }>("/api/books");
    expect(books[0].genre).toBeUndefined();
  });

  it("returns an empty list for a book Open Library doesn't know", async () => {
    const r = await reader();
    await r.json("/api/books/b1", "PUT", book("b1"));
    const res = await lookup(r, "b1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ subjects: [] });
  });

  it("says so when Open Library doesn't answer, without logging the book", async () => {
    const r = await reader();
    const author = `Secret-${randomUUID()}`;
    await r.json("/api/books/b1", "PUT", book("b1", { title: "Unreachable", author }));
    const res = await lookup(r, "b1");
    expect(res.status).toBe(502);
    const id = res.headers.get("x-request-id")!;
    const logged = () => readFileSync(inject("plainLog"), "utf8");
    await expect.poll(() => logged().split("\n").some((l) => l.includes(id) && l.includes("genres.lookup_failed"))).toBe(true);
    expect(logged()).not.toContain(author);
  });

  it("needs a signed-in reader and one of their own books", async () => {
    const [mine, other] = [await reader(), await reader()];
    await mine.json("/api/books/b1", "PUT", book("b1", { title: "Dune", author: "Frank Herbert" }));
    expect((await lookup(new Visitor(), "b1")).status).toBe(401);
    expect((await lookup(other, "b1")).status).toBe(404);
    expect((await lookup(mine, "../b1")).status).toBe(400);
    expect((await lookup(mine, undefined)).status).toBe(400);
  });
});
