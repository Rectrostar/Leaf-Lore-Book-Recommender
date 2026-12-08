import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import { parse } from "csv-parse";
import { createCatalog, createRecommender } from "../recommender.mjs";

const dataDirectory = process.cwd();
let recommenderPromise;
let catalogPromise;

function getCatalog() {
  if (!catalogPromise) {
    catalogPromise = createCatalog(csvRows("Books.csv")).catch((error) => {
      catalogPromise = undefined;
      throw error;
    });
  }
  return catalogPromise;
}

function csvRows(filename) {
  return createReadStream(resolve(dataDirectory, filename)).pipe(
    parse({
      bom: true,
      columns: true,
      encoding: "latin1",
      skip_empty_lines: true,
    }),
  );
}

function getRecommender() {
  if (!recommenderPromise) {
    recommenderPromise = createRecommender(
      csvRows("Books.csv"),
      csvRows("Ratings.csv"),
    ).catch((error) => {
      recommenderPromise = undefined;
      throw error;
    });
  }
  return recommenderPromise;
}

export default async function handler(request) {
  const url = new URL(request.url);

  if (request.method === "GET" && url.pathname === "/api/search") {
    const catalog = await getCatalog();
    return Response.json({ books: catalog.search(url.searchParams.get("q") ?? "") });
  }

  if (request.method === "POST" && url.pathname === "/api/recommend") {
    let payload;
    try {
      payload = await request.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    if (typeof payload?.title !== "string") {
      return Response.json({ error: "Book title must be text." }, { status: 400 });
    }

    const recommender = await getRecommender();
    try {
      return Response.json(recommender.recommend(payload.title));
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return Response.json({ error: error.message }, { status: 400 });
    }
  }

  return Response.json({ error: "Not found." }, { status: 404 });
}

export const config = {
  path: ["/api/search", "/api/recommend"],
  method: ["GET", "POST"],
};
