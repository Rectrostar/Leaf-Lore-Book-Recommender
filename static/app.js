const form = document.querySelector("#search-form");
const input = document.querySelector("#book-search");
const suggestions = document.querySelector("#search-suggestions");
const submitButton = document.querySelector("#submit-button");
const statusMessage = document.querySelector("#status-message");
const resultsTitle = document.querySelector("#results-title");
const resultsSubtitle = document.querySelector("#results-subtitle");
const bookGrid = document.querySelector("#book-grid");

let searchTimer;
let requestController;

function setStatus(message, state = "") {
  statusMessage.hidden = false;
  statusMessage.className = `status-message${state ? ` is-${state}` : ""}`;
  statusMessage.replaceChildren();

  const icon = document.createElement("span");
  icon.className = "status-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = state === "loading" ? "…" : state === "error" ? "!" : "✳";

  const text = document.createElement("span");
  text.textContent = message;
  statusMessage.append(icon, text);
}

function hideSuggestions() {
  window.clearTimeout(searchTimer);
  if (requestController) requestController.abort();
  requestController = null;
  suggestions.hidden = true;
  suggestions.replaceChildren();
  input.setAttribute("aria-expanded", "false");
}

function showSuggestions(books) {
  suggestions.replaceChildren();
  if (!books.length) {
    hideSuggestions();
    return;
  }

  for (const book of books) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "suggestion";
    option.setAttribute("role", "option");

    const title = document.createElement("span");
    title.className = "suggestion-title";
    title.textContent = book.title;
    const author = document.createElement("span");
    author.className = "suggestion-author";
    author.textContent = book.author || "Unknown author";
    option.append(title, author);
    option.addEventListener("click", () => {
      input.value = book.title;
      hideSuggestions();
      form.requestSubmit();
    });
    suggestions.append(option);
  }

  suggestions.hidden = false;
  input.setAttribute("aria-expanded", "true");
}

async function findSuggestions(query) {
  if (requestController) requestController.abort();
  if (query.trim().length < 2) {
    hideSuggestions();
    return;
  }

  requestController = new AbortController();
  try {
    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
      signal: requestController.signal,
    });
    if (!response.ok) throw new Error("Could not search the book catalog.");
    const payload = await response.json();
    showSuggestions(payload.books);
  } catch (error) {
    if (error.name === "AbortError") return;
    suggestions.replaceChildren();
    const message = document.createElement("p");
    message.className = "suggestion-author";
    message.textContent = "The book catalog couldn't be searched. Please try again.";
    suggestions.append(message);
    suggestions.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }
}

function createBookCard(book, index, method) {
  const card = document.createElement("article");
  card.className = "book-card";

  const cover = document.createElement("div");
  cover.className = `book-cover cover-${index % 6}`;
  cover.setAttribute("aria-hidden", "true");

  function loadCover(urlIndex) {
    const imageUrls = Array.isArray(book.image_urls) ? book.image_urls : [];
    if (urlIndex >= imageUrls.length) return;

    const image = document.createElement("img");
    image.className = "book-cover-image";
    image.alt = `Cover of ${book.title}`;
    image.loading = "lazy";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("load", () => {
      if (image.naturalWidth <= 1) {
        image.remove();
        loadCover(urlIndex + 1);
        return;
      }
      cover.classList.add("has-image");
      cover.removeAttribute("aria-hidden");
    }, { once: true });
    image.addEventListener("error", () => {
      image.remove();
      loadCover(urlIndex + 1);
    }, { once: true });
    cover.append(image);
    image.src = imageUrls[urlIndex];
  }
  loadCover(0);

  const kicker = document.createElement("span");
  kicker.className = "cover-kicker";
  kicker.textContent = "A reader's pick";
  const coverTitle = document.createElement("span");
  coverTitle.className = "cover-title";
  coverTitle.textContent = book.title;
  const coverAuthor = document.createElement("span");
  coverAuthor.className = "cover-author";
  coverAuthor.textContent = book.author || "Unknown author";
  cover.append(kicker, coverTitle, coverAuthor);

  const title = document.createElement("h3");
  title.title = book.title;
  title.textContent = book.title;
  const author = document.createElement("p");
  author.className = "book-author";
  author.textContent = book.author || "Unknown author";
  const meta = document.createElement("div");
  meta.className = "book-meta";

  const match = document.createElement("span");
  match.className = "match-tag";
  match.textContent = method === "ratings" ? "Reader match" : "Title & author";
  const ratings = document.createElement("span");
  ratings.textContent = `${book.ratings.toLocaleString()} ratings`;
  meta.append(match, ratings);
  card.append(cover, title, author, meta);
  return card;
}

async function recommend(title) {
  hideSuggestions();
  bookGrid.replaceChildren();
  resultsTitle.textContent = "Finding your next read";
  resultsSubtitle.textContent = "Looking through the bookshelves…";
  setStatus("Matching your pick with books other readers enjoyed.", "loading");
  submitButton.disabled = true;

  try {
    const response = await fetch("/api/recommend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Recommendations could not be loaded.");

    input.value = payload.book.title;
    resultsTitle.textContent = `Because you liked ${payload.book.title}`;
    resultsSubtitle.textContent = payload.method === "ratings"
      ? "Picked from the ratings of readers with similar taste."
      : "Picked from books with similar titles and authors.";

    if (!payload.recommendations.length) {
      setStatus("We couldn't find close matches for this title just yet. Try another book.");
      return;
    }

    statusMessage.hidden = true;
    payload.recommendations.forEach((book, index) => {
      bookGrid.append(createBookCard(book, index, payload.method));
    });
  } catch (error) {
    resultsTitle.textContent = "Let's try another title";
    resultsSubtitle.textContent = "We couldn't make a match this time.";
    setStatus(error.message, "error");
  } finally {
    submitButton.disabled = false;
  }
}

input.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => findSuggestions(input.value), 160);
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Escape") hideSuggestions();
});

document.addEventListener("click", (event) => {
  if (!form.contains(event.target)) hideSuggestions();
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (input.value.trim()) recommend(input.value.trim());
});
