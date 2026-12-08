const MIN_OVERLAP = 5;
const RESULT_LIMIT = 10;

function normalize(value) {
  return String(value ?? "").trim().toLowerCase();
}

function words(value) {
  return new Set(String(value ?? "").toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []);
}

function jaccard(left, right) {
  let intersection = 0;
  for (const word of left) {
    if (right.has(word)) intersection += 1;
  }
  const unionSize = left.size + right.size - intersection;
  return unionSize ? intersection / unionSize : 0;
}

function compareTitles(left, right) {
  return left.title.localeCompare(right.title, undefined, { sensitivity: "base" });
}

export async function createCatalog(bookRows) {
  const catalog = new Map();

  for await (const row of bookRows) {
    const isbn = String(row.ISBN ?? "").trim();
    const title = String(row["Book-Title"] ?? "").trim();
    if (!isbn || !title) continue;

    const author = String(row["Book-Author"] ?? "").trim();
    let book = catalog.get(title);
    if (!book) {
      book = { title, author, isbns: new Set(), ratings: 0 };
      catalog.set(title, book);
    }
    book.isbns.add(isbn);
  }

  const titles = [...catalog.values()];
  function search(query, limit = 8) {
    const normalizedQuery = normalize(query);
    if (!normalizedQuery) return [];
    return titles
      .filter((book) => normalize(book.title).includes(normalizedQuery))
      .sort((left, right) => {
        const leftTitle = normalize(left.title);
        const rightTitle = normalize(right.title);
        const prefixOrder =
          Number(!leftTitle.startsWith(normalizedQuery)) -
          Number(!rightTitle.startsWith(normalizedQuery));
        return prefixOrder || compareTitles(left, right);
      })
      .slice(0, limit)
      .map((book) => ({
        title: book.title,
        author: book.author,
        image_urls: [...book.isbns]
          .slice(0, 8)
          .map((isbn) =>
            `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-M.jpg?default=false`,
          ),
        ratings: 0,
      }));
  }

  return { search };
}

export async function createRecommender(bookRows, ratingRows) {
  const catalog = new Map();
  const booksByIsbn = new Map();

  for await (const row of bookRows) {
    const isbn = String(row.ISBN ?? "").trim();
    const title = String(row["Book-Title"] ?? "").trim();
    if (!isbn || !title) continue;

    const author = String(row["Book-Author"] ?? "").trim();
    if (!booksByIsbn.has(isbn)) booksByIsbn.set(isbn, { title, author });

    let book = catalog.get(title);
    if (!book) {
      book = { title, author, isbns: new Set(), ratings: 0 };
      catalog.set(title, book);
    }
    book.isbns.add(isbn);
  }

  const ratingsByUser = new Map();
  for await (const row of ratingRows) {
    const rating = Number(row["Book-Rating"]);
    if (!(rating > 0)) continue;

    const matchedBook = booksByIsbn.get(String(row.ISBN ?? "").trim());
    if (!matchedBook) continue;
    const book = catalog.get(matchedBook.title);
    book.ratings += 1;

    const userId = String(row["User-ID"] ?? "");
    let userRatings = ratingsByUser.get(userId);
    if (!userRatings) {
      userRatings = new Map();
      ratingsByUser.set(userId, userRatings);
    }
    const existing = userRatings.get(book.title);
    if (existing) {
      existing.sum += rating;
      existing.count += 1;
    } else {
      userRatings.set(book.title, { sum: rating, count: 1 });
    }
  }

  for (const userRatings of ratingsByUser.values()) {
    for (const [title, rating] of userRatings) {
      userRatings.set(title, rating.sum / rating.count);
    }
  }

  const titles = [...catalog.values()];
  const titleByNormalized = new Map(
    titles.map((book) => [normalize(book.title), book]),
  );

  function imageUrls(book) {
    return [...book.isbns]
      .slice(0, 8)
      .map((isbn) =>
        `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-M.jpg?default=false`,
      );
  }

  function bookDetails(book) {
    return {
      title: book.title,
      author: book.author,
      image_urls: imageUrls(book),
      ratings: book.ratings,
    };
  }

  function search(query, limit = 8) {
    const normalizedQuery = normalize(query);
    if (!normalizedQuery) return [];
    return titles
      .filter((book) => normalize(book.title).includes(normalizedQuery))
      .sort((left, right) => {
        const leftTitle = normalize(left.title);
        const rightTitle = normalize(right.title);
        const prefixOrder =
          Number(!leftTitle.startsWith(normalizedQuery)) -
          Number(!rightTitle.startsWith(normalizedQuery));
        return (
          prefixOrder ||
          right.ratings - left.ratings ||
          compareTitles(left, right)
        );
      })
      .slice(0, limit)
      .map(bookDetails);
  }

  function resolveTitle(query) {
    const normalizedQuery = normalize(query);
    if (!normalizedQuery) {
      throw new Error("Enter a book title to get recommendations.");
    }
    const exactMatch = titleByNormalized.get(normalizedQuery);
    if (exactMatch) return exactMatch;

    const matches = titles.filter((book) =>
      normalize(book.title).includes(normalizedQuery),
    );
    if (!matches.length) {
      throw new Error("No matching book found. Try a different title.");
    }
    matches.sort((left, right) => {
      const leftTitle = normalize(left.title);
      const rightTitle = normalize(right.title);
      const prefixOrder =
        Number(!leftTitle.startsWith(normalizedQuery)) -
        Number(!rightTitle.startsWith(normalizedQuery));
      return (
        prefixOrder ||
        right.ratings - left.ratings ||
        compareTitles(left, right)
      );
    });
    return matches[0];
  }

  function contentRecommendations(target) {
    const targetTitleWords = words(target.title);
    const targetAuthorWords = words(target.author);
    const recommendations = [];

    for (const candidate of titles) {
      if (candidate.title === target.title) continue;
      let similarity =
        0.7 * jaccard(targetTitleWords, words(candidate.title)) +
        0.3 * jaccard(targetAuthorWords, words(candidate.author));
      if (similarity > 0) {
        recommendations.push({
          ...bookDetails(candidate),
          similarity,
        });
      }
    }

    return recommendations
      .sort(
        (left, right) =>
          right.similarity - left.similarity ||
          right.ratings - left.ratings ||
          left.title.localeCompare(right.title),
      )
      .slice(0, RESULT_LIMIT);
  }

  function ratingRecommendations(target) {
    const similarities = new Map();

    for (const userRatings of ratingsByUser.values()) {
      const targetRating = userRatings.get(target.title);
      if (targetRating === undefined) continue;

      for (const [candidateTitle, candidateRating] of userRatings) {
        if (candidateTitle === target.title) continue;
        let stats = similarities.get(candidateTitle);
        if (!stats) {
          stats = { count: 0, sumX: 0, sumY: 0, sumXX: 0, sumYY: 0, sumXY: 0 };
          similarities.set(candidateTitle, stats);
        }
        stats.count += 1;
        stats.sumX += candidateRating;
        stats.sumY += targetRating;
        stats.sumXX += candidateRating * candidateRating;
        stats.sumYY += targetRating * targetRating;
        stats.sumXY += candidateRating * targetRating;
      }
    }

    const recommendations = [];
    for (const [candidateTitle, stats] of similarities) {
      if (stats.count < MIN_OVERLAP) continue;
      const covariance = stats.count * stats.sumXY - stats.sumX * stats.sumY;
      const varianceX = stats.count * stats.sumXX - stats.sumX * stats.sumX;
      const varianceY = stats.count * stats.sumYY - stats.sumY * stats.sumY;
      const denominator = Math.sqrt(varianceX * varianceY);
      if (!denominator) continue;

      const candidate = catalog.get(candidateTitle);
      recommendations.push({
        ...bookDetails(candidate),
        similarity: covariance / denominator,
      });
    }

    return recommendations
      .sort(
        (left, right) =>
          right.similarity - left.similarity || right.ratings - left.ratings,
      )
      .slice(0, RESULT_LIMIT);
  }

  function recommend(query) {
    const book = resolveTitle(query);
    let recommendations = [];
    let method = "ratings";

    if (book.ratings > 0) {
      recommendations = ratingRecommendations(book);
    }
    if (!recommendations.length) {
      recommendations = contentRecommendations(book);
      method = "title/author";
    }

    return {
      book: bookDetails(book),
      method,
      recommendations,
    };
  }

  return { search, recommend };
}
