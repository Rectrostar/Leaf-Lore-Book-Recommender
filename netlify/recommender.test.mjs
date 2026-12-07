import assert from "node:assert/strict";
import test from "node:test";
import { createRecommender } from "./recommender.mjs";

async function* rows(values) {
  yield* values;
}

async function fixture() {
  const books = [
    { ISBN: "isbn-a", "Book-Title": "The Star", "Book-Author": "A Writer" },
    { ISBN: "isbn-b", "Book-Title": "Star Light", "Book-Author": "Another Writer" },
    { ISBN: "isbn-c", "Book-Title": "Distant Sun", "Book-Author": "Other Author" },
    { ISBN: "isbn-d", "Book-Title": "Quiet River", "Book-Author": "River Author" },
    { ISBN: "isbn-e", "Book-Title": "Silent River", "Book-Author": "River Author" },
  ];
  const ratings = [];
  for (let userId = 1; userId <= 6; userId += 1) {
    const rating = userId;
    ratings.push(
      { "User-ID": String(userId), ISBN: "isbn-a", "Book-Rating": String(rating) },
      { "User-ID": String(userId), ISBN: "isbn-b", "Book-Rating": String(rating) },
      { "User-ID": String(userId), ISBN: "isbn-c", "Book-Rating": String(7 - rating) },
    );
  }
  return createRecommender(rows(books), rows(ratings));
}

test("rating similarity returns the strongest reader match and cover ISBNs", async () => {
  const recommender = await fixture();
  const result = recommender.recommend("The Star");

  assert.equal(result.method, "ratings");
  assert.equal(result.recommendations[0].title, "Star Light");
  assert.equal(result.recommendations[0].similarity, 1);
  assert.deepEqual(result.recommendations[0].image_urls, [
    "https://covers.openlibrary.org/b/isbn/isbn-b-M.jpg?default=false",
  ]);
});

test("unrated books use title and author similarity", async () => {
  const recommender = await fixture();
  const result = recommender.recommend("Quiet River");

  assert.equal(result.method, "title/author");
  assert.equal(result.recommendations[0].title, "Silent River");
});

test("search prioritizes title prefixes", async () => {
  const recommender = await fixture();

  assert.equal(recommender.search("star")[0].title, "Star Light");
});

test("unknown titles return an explicit error", async () => {
  const recommender = await fixture();

  assert.throws(
    () => recommender.recommend("Not in this catalog"),
    /No matching book found/,
  );
});
