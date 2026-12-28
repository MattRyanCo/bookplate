// Loaded into the plain test server before it starts (NODE_OPTIONS in
// test/api/setup.ts): answers its Open Library searches, so the tests need no
// network and always get the same books. Everything else goes through.
const realFetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (url.origin + url.pathname !== "https://openlibrary.org/search.json") return realFetch(input, init);
  const title = url.searchParams.get("title");
  if (title === "Unreachable") return new Response("", { status: 500 });
  const docs = title === "Dune" ? [{ title: "Dune", author_name: ["Frank Herbert"], subject: ["Science fiction", "Deserts"] }] : [];
  return Response.json({ docs });
};
