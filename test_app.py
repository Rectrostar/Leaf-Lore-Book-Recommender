import csv
import tempfile
import unittest
from pathlib import Path

from app import BookRecommender


class BookRecommenderTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        root = Path(self.temp_dir.name)
        self.books_path = root / "Books.csv"
        self.ratings_path = root / "Ratings.csv"

        books = [
            ("isbn-a", "The Star", "A Writer"),
            ("isbn-b", "Star Light", "Another Writer"),
            ("isbn-c", "Distant Sun", "Other Author"),
            ("isbn-d", "Quiet River", "River Author"),
            ("isbn-e", "Silent River", "River Author"),
        ]
        with self.books_path.open("w", newline="", encoding="utf-8") as file:
            writer = csv.writer(file)
            writer.writerow(["ISBN", "Book-Title", "Book-Author"])
            writer.writerows(books)

        with self.ratings_path.open("w", newline="", encoding="utf-8") as file:
            writer = csv.writer(file)
            writer.writerow(["User-ID", "ISBN", "Book-Rating"])
            for user_id, rating in enumerate([1, 2, 3, 4, 5, 6], start=1):
                writer.writerow([user_id, "isbn-a", rating])
                writer.writerow([user_id, "isbn-b", rating])
                writer.writerow([user_id, "isbn-c", 7 - rating])
        self.recommender = BookRecommender(self.books_path, self.ratings_path)

    def test_rating_similarity_recommends_books_rated_by_the_same_readers(self) -> None:
        result = self.recommender.recommend("The Star")

        self.assertEqual(result["method"], "ratings")
        self.assertEqual(result["recommendations"][0]["title"], "Star Light")
        self.assertAlmostEqual(result["recommendations"][0]["similarity"], 1.0)
        self.assertEqual(
            result["recommendations"][0]["image_urls"],
            ["https://covers.openlibrary.org/b/isbn/isbn-b-M.jpg?default=false"],
        )

    def test_unrated_book_uses_title_and_author_fallback(self) -> None:
        result = self.recommender.recommend("Quiet River")

        self.assertEqual(result["method"], "title/author")
        self.assertEqual(result["recommendations"][0]["title"], "Silent River")

    def test_search_prefers_title_prefixes(self) -> None:
        results = self.recommender.search("star")

        self.assertEqual(results[0]["title"], "Star Light")
        self.assertTrue(all("star" in book["title"].casefold() for book in results))

    def test_unknown_title_returns_a_helpful_error(self) -> None:
        with self.assertRaisesRegex(ValueError, "No matching book found"):
            self.recommender.recommend("Not in this catalog")


if __name__ == "__main__":
    unittest.main()
