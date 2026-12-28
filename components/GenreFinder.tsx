"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { favoriteGenres, missingGenre, suggestGenres } from "@/lib/genres";
import { paletteFor } from "@/lib/palette";
import { Book, STATUS_LABELS } from "@/lib/types";
import BookCover from "./BookCover";
import Spinner from "./Spinner";
import type { StatusFilter } from "./Toolbar";

interface Props {
  books: Book[]; // the whole library, kept up to date as genres are saved
  initialShelf: StatusFilter;
  // Saves one book's genre; answers with what went wrong, or null.
  onSave: (id: string, genre: string) => Promise<string | null>;
  onClose: () => void;
}

const SHELVES: StatusFilter[] = ["all", "read", "reading", "to-read", "dnf"];

// Fills in missing genres: pick a shelf and the books to check, then go
// through them one at a time with suggestions from Open Library. Every choice
// is saved as it's made, so it can be closed at any point.
export default function GenreFinder({ books, initialShelf, onSave, onClose }: Props) {
  const [queue, setQueue] = useState<string[] | null>(null); // null = still picking
  const [result, setResult] = useState<{ added: number; skipped: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    // A stray click outside closes it only while nothing has been chosen.
    <div className="overlay" onClick={queue === null ? onClose : undefined}>
      <div
        className="dialog dialog--genres"
        role="dialog"
        aria-modal="true"
        aria-labelledby="genres-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="dialog-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        {result ? (
          <Summary {...result} total={queue?.length ?? 0} onClose={onClose} />
        ) : queue ? (
          <Review books={books} queue={queue} onSave={onSave} onDone={setResult} />
        ) : (
          <Choose books={books} initialShelf={initialShelf} onStart={setQueue} />
        )}
      </div>
    </div>
  );
}

// ── Which books to check ───────────────────────────────────────────────────

function Choose({
  books,
  initialShelf,
  onStart,
}: {
  books: Book[];
  initialShelf: StatusFilter;
  onStart: (ids: string[]) => void;
}) {
  // The shelf being looked at, unless all its books have a genre.
  const [shelf, setShelf] = useState<StatusFilter>(() =>
    missingGenre(books, initialShelf).length > 0 ? initialShelf : "all"
  );
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const listed = useMemo(() => missingGenre(books, shelf), [books, shelf]);
  const all = listed.length > 0 && chosen.size === listed.length;

  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <>
      <h2 id="genres-title" className="confirm-title">
        Find genres
      </h2>
      <p className="confirm-message">
        Choose which books without a genre to look up. You&rsquo;ll go through them one at a time.
      </p>
      <div className="genres-bar">
        <label className="sort-label">
          Shelf
          <select
            className="sort-select"
            value={shelf}
            autoFocus
            onChange={(e) => {
              setShelf(e.target.value as StatusFilter);
              setChosen(new Set()); // only what's on screen is ever chosen
            }}
          >
            {SHELVES.map((s) => {
              const n = missingGenre(books, s).length;
              return (
                <option key={s} value={s} disabled={n === 0}>
                  {s === "all" ? "All books" : STATUS_LABELS[s]} ({n})
                </option>
              );
            })}
          </select>
        </label>
        <label className="checkline">
          <input
            type="checkbox"
            checked={all}
            ref={(el) => {
              if (el) el.indeterminate = chosen.size > 0 && !all;
            }}
            onChange={() => setChosen(all ? new Set() : new Set(listed.map((b) => b.id)))}
          />
          Select all
        </label>
      </div>
      <ul className="search-results genres-list">
        {listed.map((b) => (
          <li key={b.id}>
            <label className="search-result genres-choice">
              <input type="checkbox" checked={chosen.has(b.id)} onChange={() => toggle(b.id)} />
              <span className="search-thumb" style={{ background: paletteFor(b.colorIndex).bg }}>
                {b.coverImage && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.coverImage} alt="" loading="lazy" />
                )}
              </span>
              <span className="search-result-text">
                <span className="search-result-title">{b.title}</span>
                <span className="search-result-meta">{b.author}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="dialog-actions">
        <button
          type="button"
          className="btn btn--primary"
          disabled={chosen.size === 0}
          onClick={() => onStart(listed.filter((b) => chosen.has(b.id)).map((b) => b.id))}
        >
          {chosen.size === 0 ? "Choose some books" : `Check ${chosen.size} ${chosen.size === 1 ? "book" : "books"}`}
        </button>
      </div>
    </>
  );
}

// ── One book at a time ─────────────────────────────────────────────────────

type Lookup = { subjects: string[] } | { failed: true };

// Asks for one book's subjects. When the server is pacing lookups for
// everyone it says how long to wait; `wanted` stops the waiting once the
// dialog is closed.
async function lookUp(bookId: string, wanted: () => boolean): Promise<Lookup> {
  while (wanted()) {
    try {
      const res = await apiFetch("/api/genres/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookId }),
      });
      const data: { subjects?: string[]; busy?: boolean; retryAfterMs?: number } = await res.json();
      if (data.subjects) return { subjects: data.subjects };
      if (!data.busy) break;
      await new Promise((r) => setTimeout(r, Math.min(data.retryAfterMs ?? 5_000, 30_000)));
    } catch {
      break;
    }
  }
  return { failed: true };
}

function Review({
  books,
  queue,
  onSave,
  onDone,
}: {
  books: Book[];
  queue: string[];
  onSave: Props["onSave"];
  onDone: (result: { added: number; skipped: number }) => void;
}) {
  const [at, setAt] = useState(0);
  const [added, setAdded] = useState(0);
  const [lookups, setLookups] = useState<Record<string, Lookup>>({});
  const [own, setOwn] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(new Map<string, Promise<Lookup>>());
  const open = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);

  const id = queue[at];
  const book = books.find((b) => b.id === id);
  const lookup = lookups[id];

  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const ask = (bookId: string): Promise<Lookup> => {
    let answer = asked.current.get(bookId);
    if (!answer) {
      answer = lookUp(bookId, () => open.current);
      asked.current.set(bookId, answer);
      void answer.then((l) => {
        if (!open.current) return;
        // A failed lookup may be tried again.
        if ("failed" in l) asked.current.delete(bookId);
        setLookups((prev) => ({ ...prev, [bookId]: l }));
      });
    }
    return answer;
  };

  // This book, then the next one while the reader decides: never further
  // ahead, so stopping early wastes at most one lookup.
  useEffect(() => {
    const next = queue[at + 1];
    void ask(queue[at]).then((l) => {
      if (next && open.current && !("failed" in l)) void ask(next);
    });
    // The button just pressed is gone; carry on from the new book's title.
    heading.current?.focus();
  }, [at, queue]);

  const suggestions = useMemo(
    () => (lookup && "subjects" in lookup ? suggestGenres(lookup.subjects, favoriteGenres(books)) : []),
    [lookup, books]
  );
  const genres = useMemo(() => favoriteGenres(books).map((f) => f.genre), [books]);

  const retry = () => {
    setLookups((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    void ask(id);
    heading.current?.focus(); // the button is gone, as above
  };

  const advance = (total: number) => {
    setOwn("");
    setError(null);
    if (at + 1 < queue.length) setAt(at + 1);
    else onDone({ added: total, skipped: queue.length - total });
  };

  const choose = async (genre: string) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const problem = await onSave(id, genre);
    if (!open.current) return;
    setSaving(false);
    if (problem) return setError(problem);
    setAdded(added + 1);
    advance(added + 1);
  };

  return (
    <>
      <p className="genres-count">
        {at + 1} of {queue.length}
      </p>
      <div className="genres-review">
        <div className="genres-cover">{book && <BookCover book={book} />}</div>
        <div className="genres-body">
          <h2 id="genres-title" ref={heading} tabIndex={-1} className="confirm-title genres-title">
            {book?.title ?? "This book is gone"}
          </h2>
          <p className="confirm-message">{book?.author}</p>

          <div className="genres-suggestions" role="status">
            {!lookup ? (
              <p className="search-note">
                <Spinner />
                Looking it up…
              </p>
            ) : "failed" in lookup ? (
              <p className="search-note">
                Open Library couldn&rsquo;t be reached.{" "}
                <button type="button" className="reads-add" onClick={retry}>
                  Try again
                </button>
              </p>
            ) : suggestions.length === 0 ? (
              <p className="search-note">No suggestions for this one. Type a genre, or skip it.</p>
            ) : (
              suggestions.map((s) => (
                <button
                  key={s.genre}
                  type="button"
                  className="btn genres-suggestion"
                  disabled={saving}
                  onClick={() => void choose(s.genre)}
                >
                  {s.genre}
                  {s.favorite && <span className="genres-favorite">Favorite</span>}
                </button>
              ))
            )}
          </div>

          <form
            className="search-row genres-own"
            onSubmit={(e) => {
              e.preventDefault();
              if (own.trim()) void choose(own.trim());
            }}
          >
            <input
              className="search"
              value={own}
              onChange={(e) => setOwn(e.target.value)}
              list="genres-in-use"
              placeholder="Your own…"
              aria-label="Add your own genre"
            />
            <datalist id="genres-in-use">
              {genres.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
            <button type="submit" className="btn" disabled={saving || !own.trim()}>
              Save
            </button>
          </form>
          {error && (
            <p className="search-note search-note--error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
      <div className="dialog-actions genres-actions">
        <button type="button" className="btn" disabled={saving} onClick={() => onDone({ added, skipped: at - added })}>
          Stop
        </button>
        <button type="button" className="btn" disabled={saving} onClick={() => advance(added)}>
          Skip
        </button>
      </div>
    </>
  );
}

// ── How it went ────────────────────────────────────────────────────────────

function Summary({
  added,
  skipped,
  total,
  onClose,
}: {
  added: number;
  skipped: number;
  total: number;
  onClose: () => void;
}) {
  const left = total - added - skipped;
  const parts = [
    `${added} ${added === 1 ? "genre" : "genres"} added`,
    skipped > 0 && `${skipped} skipped`,
    left > 0 && `${left} not checked`,
  ].filter(Boolean);
  return (
    <>
      <h2 id="genres-title" className="confirm-title">
        {left > 0 ? "Stopped" : "All done"}
      </h2>
      <p className="confirm-message">
        {parts.join(", ")}.{skipped + left > 0 && " Books still without a genre will be in the list next time."}
      </p>
      <div className="dialog-actions">
        <button type="button" className="btn btn--primary" onClick={onClose} autoFocus>
          Done
        </button>
      </div>
    </>
  );
}
