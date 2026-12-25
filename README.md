# READBACK AI

A cozy digital library: React (Vite) frontend with an Express and SQLite backend.

## Run it

Needs Node 22.13 or newer.

    npm install
    npm run dev        # API on :3001, site on http://localhost:5173

Single server, as you would deploy it:

    npm run build
    npm start          # http://localhost:3001

`npm test` runs the API tests.

## Where things live

    server/index.js     starts the server
    server/app.js       API routes and validation
    server/reader.js    AI Reader: PDF text and Sarvam summaries
    server/db.js        database tables and starter books
    server/catalog.js   Discover shelves (sample content)
    src/store.jsx       talks to the API

Data is saved in `server/data/readback.db`. Delete that file to start over.
Settings: `PORT`, `DB_FILE`, `HOST`, `SARVAM_API_KEY`. They can go in a `.env` file.

## AI Reader

Upload a PDF (up to 50 MB) and get a summary written by Sarvam AI. It needs `SARVAM_API_KEY`, and sends the book's text to Sarvam. Scanned PDFs without selectable text aren't supported, and summaries aren't saved.

## API (all under /api)

| Method | Path | Body |
| --- | --- | --- |
| GET | /state, /discover | |
| POST | /books | title, author, pages, color? |
| PATCH | /books/:id | status, page, genre, format, rating, review, quote, date |
| DELETE | /books/:id | |
| POST | /log | minutes, date |
| PUT | /goal | goal |
| POST | /ai-reader | the PDF itself, as `application/pdf`; replies with JSON lines |
| POST | /import | data saved by the old browser-only version |

## Not included yet

- **Logins.** One shared library, so the server only listens on your own computer. Add accounts before putting it online.
- **Reading assistant.** The buttons are still "Coming soon"; they aren't connected to the AI yet.
