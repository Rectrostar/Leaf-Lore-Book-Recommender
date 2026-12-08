# Leaf & Lore Book Recommender

[Live Demo](https://leaf-lore-book-recommender.netlify.app)
[GitHub Repository](https://github.com/Rectrostar/Leaf-Lore-Book-Recommender)

A full-stack, dual-runtime book recommendation system built on the Book-Crossing catalog. Leaf & Lore uses reader-rating similarity when sufficient overlap is available and a title/author fallback for sparse or unrated books.

## Highlights

- Hybrid recommendation engine with explicit fallback behavior
- Reader-overlap recommendations with a 5-rating minimum
- Jaccard title/author similarity for cold-start cases
- Prefix-aware search ranked by catalog popularity
- Open Library cover lookup with fallback artwork
- Python HTTP server and Netlify serverless API implementations
- Python and JavaScript unit tests covering search, fallback, ranking, and error handling

## Architecture

```text
static frontend --> /api/search or /api/recommend
                         |
                         v
                recommender engine
                         |
           Book-Crossing books + ratings data
```

## Run Locally

```powershell
python -m pip install -r requirements.txt
python app.py
```

Open `http://127.0.0.1:8000`.

## Test

```powershell
python -m unittest test_app.py
npm install
npm test
```

## Deploy to Netlify

Connect this repository to Netlify. The checked-in `netlify.toml` publishes `static/` and bundles the recommender function with the required CSV files.
