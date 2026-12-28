import { requireUser } from "@/lib/auth";
import { getBook } from "@/lib/library";
import { BusyError } from "@/lib/outbound";
import { isSafeId } from "@/lib/storage";
import { findSubjects, LookupFailedError } from "@/lib/subjectLookup";

// POST { bookId } → { subjects }: what Open Library files one of the reader's
// books under, empty if it knows nothing. The page turns them into suggestions
// (lib/genres.ts), as the reader's favorites change with every genre they
// pick, and saves the choice like any other edit. Changes nothing itself.
export async function POST(request: Request) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const body = (await request.json().catch(() => null)) as { bookId?: unknown } | null;
  const bookId = body?.bookId;
  if (typeof bookId !== "string" || !isSafeId(bookId)) return Response.json({ error: "Invalid book" }, { status: 400 });

  const book = await getBook(auth.userId, bookId);
  if (!book) return Response.json({ error: "No such book" }, { status: 404 });
  try {
    return Response.json({ subjects: await findSubjects(book) });
  } catch (e) {
    // Too many lookups across the server right now; the client retries.
    if (e instanceof BusyError) return Response.json({ busy: true, retryAfterMs: e.retryAfterMs }, { status: 503 });
    if (e instanceof LookupFailedError) {
      return Response.json({ error: "Open Library could not be reached." }, { status: 502 });
    }
    throw e;
  }
}
