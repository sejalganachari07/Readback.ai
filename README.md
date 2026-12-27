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
    server/auth.js      accounts and sign-in
    server/documents.js document library, summaries and chat routes
    server/progress.js  reading sessions, listening time, scratch cards
    server/reader.js    PDF text, prompts and Sarvam calls
    server/speech.js    audiobook sentences, chapters, Sarvam speech
    server/openlibrary.js  covers and book details
    server/db.js        database tables and starter books
    server/catalog.js   Discover shelves (sample content)
    src/store.jsx       talks to the API
    src/progress.js     streaks, periods and chart totals (tested without a browser)

Data is saved in `server/data/readback.db`. Delete that file to start over.
Settings: `PORT`, `DB_FILE`, `HOST`, `SARVAM_API_KEY`. They can go in a `.env` file.

## Accounts

Each account has its own books, reading log, daily goal, documents and chat. The first account created takes over anything saved before accounts existed. There is no password reset yet.

## Open Library

Covers, descriptions and book search come from [Open Library](https://openlibrary.org). Titles, authors and searches are sent to it, and the browser loads cover images from it.

## The Listening Room

- Upload PDFs (up to 50 MB each) into your private document library and group them in collections.
- Listening only: add PDFs, group them in collections, and press **Listen to Book** (below).
- Summaries and questions live in **Ask your Book**. The Listening Room and Ask your Book share the same uploaded documents.

Summaries and chat need `SARVAM_API_KEY`, and send text from your documents to Sarvam AI. Chat finds pages by matching words, so ask with words likely to appear in the document. Scanned PDFs without selectable text aren't supported. PDFs are stored in the database, which is not encrypted.

## Ask your Book

A full-height chat in the menu. Pick which books to ask (all of them by default), type a question and press Enter. The conversation is kept, and **New chat** clears it. Citations open the cited page, and **Listen from here** jumps to the player. The **Ask** button on a document in The Listening Room opens the chat for just that book.

**Summaries are here too.** The button in the chat header summarises the book you picked, or compares 2 to 10 picked books (with none picked it uses all of them). The summary appears in the chat with page citations, and **Write it again** makes a fresh one. A single book's summary is saved, so **Show summary** is instant next time.

The Discover page is no longer in the menu. Search Open Library from the Library page; the Discover page is still at `#/discover`.

## Progress

The Progress page shows reading and listening apart, for **This Month**, **Last 7 Days** or **This Year**. The cards, insights and chart all follow the period you pick, and the percentages compare with the same stretch of the period before.

- **Reading sessions.** Pick a book and press **Start reading**. The timer keeps going if you reload the page. **Finish session** asks how many minutes and which page you reached, then adds the time and pages, moves the book on, and updates your streak. Reaching the last page marks the book as read.
- **Listening time** is counted by the audiobook player from audio that was really playing, and sent every 20 seconds and when you pause or close it. It is tracked on its own and does not count towards reading goals.
- **Streaks** count any day with reading, listening or pages read. Today can still be saved, so a quiet morning doesn't break yesterday's streak.
- **Goals.** The monthly goal (default 600 minutes) and the daily goal (default 20) are both editable under **Edit Goal**, and count reading minutes only.
- **Scratch cards.** Meeting the daily goal on a day, or the monthly goal in a month, earns one scratch card for it. Scratch the gold to reveal a book from the Discover shelves that you don't already have, with its cover, title and author, and add it to your shelf. A card is never earned twice for the same day or month, and lowering a goal below what you've already read earns its card straight away.
- Saving a page from a book's dialog also counts as pages read, but only going forward.

## Listen to Book

Each document has a **Listen to Book** button that opens a player on The Listening Room page, with voice, language, speed, chapters and a highlighted sentence that follows the audio. Your place and settings are saved per document.

- Speech uses Sarvam Bulbul v3, one sentence at a time. Choosing a language other than the text's script translates each sentence first (Sarvam Mayura). Both cost Sarvam credits.
- Generated audio is saved in the database, so replaying a sentence in the same voice and language costs nothing. The database grows as you listen.
- Chapters come from the PDF's table of contents, then from "Chapter N" page headings, and otherwise are blocks of ten pages.

## API (all under /api)

Everything except register, login and logout needs a signed-in session.

| Method | Path | Body |
| --- | --- | --- |
| POST | /register, /login | name, password |
| POST | /logout | |
| GET | /me, /state, /discover, /openlibrary?q= | |
| POST | /books | title, author, pages, color?, genre?, olKey?, coverId? |
| POST | /books/enrich | looks up covers for the next 2 books |
| PATCH | /books/:id | status, page, genre, collection, format, rating, review, quote, date |
| DELETE | /books/:id | |
| POST | /log | minutes, date |
| POST | /sessions | bookId, minutes, endPage?, date: a finished reading session |
| POST | /listen | seconds, date: audiobook time actually played |
| PUT | /goal | goal?, monthlyGoal?, date? |
| POST | /rewards/:id/scratch | marks a scratch card as scratched |
| POST | /import | data saved by the old browser-only version |
| GET | /documents | lists documents and chat |
| POST | /documents?name=&collection= | the PDF itself, as `application/pdf` |
| PATCH | /documents/:id | collection, lastPage, listenPage, listenSentence, voice, language, speed |
| DELETE | /documents/:id, /chat | |
| GET | /documents/:id/pages/:page, /documents/:id/file | |
| POST | /documents/:id/summary | again?; replies with JSON lines |
| POST | /summary | documentIds; replies with JSON lines |
| POST | /chat | question, documentIds |
| GET | /documents/:id/chapters, /documents/:id/pages/:page/sentences | |
| POST | /documents/:id/audio | page, sentence, language, voice |

## Deploying on Render

`render.yaml` sets up one web service that runs the API and the built site, with a disk for the SQLite database.

1. Push the repo to GitHub.
2. In Render, choose **New > Blueprint**, pick the repo, and approve the plan.
3. When asked, paste your `SARVAM_API_KEY`.
4. Open the `onrender.com` address once the deploy is live.

The disk needs a paid plan (Starter). On the free plan the database is wiped on every deploy and restart, so accounts and uploaded books would vanish.

Settings the host needs: `HOST=0.0.0.0`, `DB_FILE` on the disk, `TRUST_PROXY=1` behind a proxy, and `SARVAM_API_KEY`. `/healthz` answers `ok` for health checks.

## Before putting it online

The server only listens on your own computer by default. To host it, put it behind HTTPS and add limits on sign-ups, uploads and AI use.
