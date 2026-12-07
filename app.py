from __future__ import annotations

import argparse
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

import pandas as pd


PROJECT_DIR = Path(__file__).resolve().parent
STATIC_FILES = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
}
MIN_OVERLAP = 5
RESULT_LIMIT = 10


def words(value: object) -> set[str]:
    return set(re.findall(r"\w+", str(value).casefold()))


def jaccard(left: set[str], right: set[str]) -> float:
    union = left | right
    return len(left & right) / len(union) if union else 0.0


class BookRecommender:
    def __init__(self, books_path: Path, ratings_path: Path) -> None:
        books = pd.read_csv(
            books_path,
            encoding="latin-1",
            usecols=["ISBN", "Book-Title", "Book-Author"],
            dtype={"ISBN": "string"},
        )
        ratings = pd.read_csv(
            ratings_path,
            encoding="latin-1",
            dtype={"ISBN": "string"},
        )
        ratings = ratings.loc[ratings["Book-Rating"] > 0]
        self.data = ratings.merge(books, on="ISBN")
        self.catalog = (
            books.dropna(subset=["Book-Title"])
            .drop_duplicates("Book-Title")
            .set_index("Book-Title")
        )
        self._isbns_by_title = (
            books.dropna(subset=["Book-Title"])
            .groupby("Book-Title", sort=False)["ISBN"]
            .agg(lambda isbns: "|".join(isbns.dropna().astype(str).unique()))
        )
        self.num_ratings = (
            self.data.groupby("Book-Title")["Book-Rating"]
            .count()
            .reindex(self.catalog.index, fill_value=0)
            .astype(int)
        )
        self._titles = [
            (str(title), str(title).casefold())
            for title in self.catalog.index
        ]
        self._title_by_normalized = {
            normalized: title for title, normalized in self._titles
        }

    def search(self, query: str, limit: int = 8) -> list[dict[str, object]]:
        normalized_query = query.strip().casefold()
        if not normalized_query:
            return []

        matches = [
            (title, normalized_title.startswith(normalized_query))
            for title, normalized_title in self._titles
            if normalized_query in normalized_title
        ]
        matches.sort(
            key=lambda match: (
                not match[1],
                -self.num_ratings[match[0]],
                match[0].casefold(),
            )
        )
        return [
            {
                "title": title,
                "author": self._author(title),
                "ratings": int(self.num_ratings[title]),
            }
            for title, _ in matches[:limit]
        ]

    def resolve_title(self, query: str) -> str:
        normalized_query = query.strip().casefold()
        if not normalized_query:
            raise ValueError("Enter a book title to get recommendations.")

        exact_match = self._title_by_normalized.get(normalized_query)
        if exact_match is not None:
            return exact_match

        matches = [
            (title, normalized_title.startswith(normalized_query))
            for title, normalized_title in self._titles
            if normalized_query in normalized_title
        ]
        if not matches:
            raise ValueError("No matching book found. Try a different title.")

        matches.sort(
            key=lambda match: (
                not match[1],
                -self.num_ratings[match[0]],
                match[0].casefold(),
            )
        )
        return matches[0][0]

    def recommend(self, query: str) -> dict[str, object]:
        title = self.resolve_title(query)
        if self.num_ratings[title] == 0:
            recommendations = self._content_recommendations(title)
            method = "title/author"
        else:
            recommendations = self._rating_recommendations(title)
            if recommendations.empty:
                recommendations = self._content_recommendations(title)
                method = "title/author"
            else:
                method = "ratings"

        results = [
            {
                "title": candidate,
                "author": str(row["author"]) if pd.notna(row["author"]) else "",
                "image_urls": self._image_urls(candidate),
                "similarity": float(row["similarity"]),
                "ratings": int(row["num_ratings"]),
            }
            for candidate, row in recommendations.iterrows()
        ]
        return {
            "book": {
                "title": title,
                "author": self._author(title),
                "image_urls": self._image_urls(title),
                "ratings": int(self.num_ratings[title]),
            },
            "method": method,
            "recommendations": results,
        }

    def _author(self, title: str) -> str:
        author = self.catalog.at[title, "Book-Author"]
        return str(author) if pd.notna(author) else ""

    def _image_urls(self, title: str) -> list[str]:
        isbns = self._isbns_by_title.get(title, "")
        return [
            f"https://covers.openlibrary.org/b/isbn/{quote(isbn, safe='')}-M.jpg?default=false"
            for isbn in isbns.split("|")[:8]
            if isbn
        ]

    def _content_recommendations(self, title: str) -> pd.DataFrame:
        title_words = words(title)
        target_author = self.catalog.at[title, "Book-Author"]
        author_words = words(target_author) if pd.notna(target_author) else set()
        rows = []

        for candidate, author in self.catalog["Book-Author"].items():
            if candidate == title:
                continue
            candidate_author_words = words(author) if pd.notna(author) else set()
            similarity = 0.7 * jaccard(title_words, words(candidate))
            similarity += 0.3 * jaccard(author_words, candidate_author_words)
            if similarity > 0:
                rows.append(
                    (candidate, author, similarity, self.num_ratings[candidate])
                )

        result = pd.DataFrame(
            rows, columns=["Book-Title", "author", "similarity", "num_ratings"]
        )
        if result.empty:
            return result.set_index("Book-Title")
        return result.set_index("Book-Title").sort_values(
            ["similarity", "num_ratings"],
            ascending=[False, False],
        ).head(RESULT_LIMIT)

    def _rating_recommendations(self, title: str) -> pd.DataFrame:
        target = (
            self.data.loc[self.data["Book-Title"].eq(title)]
            .groupby("User-ID")["Book-Rating"]
            .mean()
            .rename("target_rating")
        )
        paired = self.data.loc[
            self.data["User-ID"].isin(target.index),
            ["User-ID", "Book-Title", "Book-Rating"],
        ].merge(target, left_on="User-ID", right_index=True)
        paired = paired.loc[paired["Book-Title"] != title]
        paired = paired.groupby(["Book-Title", "User-ID"], as_index=False).agg(
            {"Book-Rating": "mean", "target_rating": "first"}
        )
        similarity = paired.groupby("Book-Title")[
            ["Book-Rating", "target_rating"]
        ].apply(
            lambda group: group["Book-Rating"].corr(group["target_rating"])
            if len(group) >= MIN_OVERLAP
            else float("nan")
        )
        result = pd.DataFrame(
            {
                "author": self.catalog["Book-Author"],
                "similarity": similarity,
                "num_ratings": self.num_ratings,
            }
        ).dropna(subset=["similarity"])
        if result.empty:
            return result
        return result.sort_values(
            ["similarity", "num_ratings"], ascending=[False, False]
        ).head(RESULT_LIMIT)


class BookAppHandler(BaseHTTPRequestHandler):
    recommender: BookRecommender

    def _send_json(self, status: int, payload: dict[str, object]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        request = urlsplit(self.path)
        if request.path == "/api/search":
            query = parse_qs(request.query).get("q", [""])[0]
            self._send_json(200, {"books": self.recommender.search(query)})
            return

        static_file = STATIC_FILES.get(request.path)
        if static_file is None:
            self.send_error(404, "Not found")
            return

        filename, content_type = static_file
        body = (PROJECT_DIR / "static" / filename).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        if urlsplit(self.path).path != "/api/recommend":
            self.send_error(404, "Not found")
            return
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(content_length))
            query = payload.get("title", "") if isinstance(payload, dict) else ""
            if not isinstance(query, str):
                raise ValueError("Book title must be text.")
            result = self.recommender.recommend(query)
        except (json.JSONDecodeError, UnicodeDecodeError, ValueError) as error:
            self._send_json(400, {"error": str(error)})
            return
        self._send_json(200, result)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the book recommender web app.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    recommender = BookRecommender(
        PROJECT_DIR / "Books.csv",
        PROJECT_DIR / "Ratings.csv",
    )
    BookAppHandler.recommender = recommender
    print(
        f"Loaded {len(recommender.catalog):,} books. "
        f"Open http://{args.host}:{args.port}"
    )
    with ThreadingHTTPServer((args.host, args.port), BookAppHandler) as server:
        server.serve_forever()


if __name__ == "__main__":
    main()
