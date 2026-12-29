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
Settings: `PORT`, `DB_FILE`, `HOST`, `SARVAM_API_KEY`, and optionally `SARVAM_API_KEY_2` as a backup. They can go in a `.env` file. When the first key runs out of credit or is rate limited, the second takes over and keeps being used while it works.

## Accounts

Each account has its own books, reading log, daily goal, documents and chat. The first account created takes over anything saved before accounts existed. There is no password reset yet.

### Staying signed in

A session lasts 30 days from your last visit: it is renewed (and the cookie re-sent) about once a day while you use the site, and the cookie is `HttpOnly` and `SameSite=Lax`. Only a fingerprint of the token is stored. Signing out deletes the session on the server. When a session has ended the app returns to the sign-in page with a notice and nothing is lost: accounts, books, progress, XP, coins and subscriptions all live in the database and are matched by name (not case sensitive), so the same name and password always sign in again and a name can never be registered twice.

If people find they must register again after a restart, the database is not on a persistent disk. The server logs `Database: <path>` on start and warns on Render when `DB_FILE` is not under `/var/data`.

## Plans, limits and Premium

Free readers can keep **5 books of their own** (the four sample books don't count), use **Ask your Book on 2 books** and **The Listening Room on 2 PDFs**. A book takes its place the first time it is used, and the limits show on Library, Premium and the AI Reader tabs. Past a limit the server answers 402 and the app opens a prompt with the plan page. Premium lifts all of them. Questions asked and minutes listened are counted separately (`log.queries`, `log.listen`).

There is **no payment provider built in.** Plans come from the server's plans config: set `PLANS_FILE` (path to a JSON file) or `PLANS_JSON`, for example:

```json
{
  "free": { "books": 5, "ask": 2, "listen": 2 },
  "plans": [
    { "id": "monthly", "name": "Monthly", "interval": "month", "days": 30, "price": 4.99, "currency": "USD", "checkoutUrl": "https://your-checkout/monthly" },
    { "id": "yearly", "name": "Yearly", "interval": "year", "days": 365, "price": 49, "currency": "USD", "checkoutUrl": "https://your-checkout/yearly" }
  ],
  "billingPortalUrl": "https://your-billing-portal"
}
```

(Without a config the defaults are 99 monthly and 899 yearly, in INR. Override them as above. A plan with `"price": null` shows "Price not set yet".) A plan with a `checkoutUrl` sends the reader there. Without one, plans are switched on by the owner: set `ADMIN_USERS=name1,name2` and use *Owner tools* on the Premium page after a payment arrives. `"selfServe": true` (or `PLANS_SELF_SERVE=1`) lets readers activate a plan with no payment, for demos only. Subscriptions are stored in the `subscriptions` table.

## XP, coins and Rewards

The reading timer pays 2 XP a minute and 1 coin per 5 minutes. Finishing a book pays 100 XP and 25 coins, a daily goal 30 and 10, a monthly goal 150 and 50, and streaks of 3, 7, 14, 30, 60, 100 and 365 days pay bonuses. Each award is stored once (`xp_events`, unique per reader, kind and reference), so nothing pays twice. Level N starts at 50 x N x (N-1) XP.

Milestones: every 100 pages read pays 1000 XP, every 5 listening chapters finished pays 1000 XP (a chapter counts once you pass its end *and* enough minutes of audio have really been played, a minute per chapter), and every 10 AI questions pays 999 XP. Reaching 2000 XP adds 5 books to the free limit. The first 7-day reading streak pays 500 XP and 150 coins and adds 2 PDFs to Ask your Book, The Listening Room and the upload cap. These are rules in `server/game.js` and `server/account.js`.

Rewards unlock with XP (reach the XP, keep your coins) or are bought with coins. The starting catalogue has bookshelf themes, reading rooms, avatars, badges, gilded covers, 3 days of Premium (repeatable, coins only), an exclusive voice pack (Kavya, Ishita, Shreya in The Listening Room; also open to Premium readers) and a printable certificate. Owners listed in `ADMIN_USERS` can add, edit and remove rewards in Rewards; removing one that readers already unlocked only hides it. History is kept in `redemptions`.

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

There is no Discover page. Use **Add a Book** (Home or Library) and choose Open Library to search and add books.

## Reading time and adding books

- **Reading time** (Home) is a timer with Pause, Take a break and a Pomodoro mode (focus, short break, long break after four). Time comes from the clock, so a sleeping tab or a reload can't make it drift, and only focus time counts as reading. A maximize button fills the screen.
- **Reading time can't be typed in.** The server keeps its own clock for each timer (`POST /timer`) and refuses a session that claims more time than really passed (`POST /sessions`). There is no endpoint for adding minutes by hand.
- **Add a Book** (Home) offers three ways: a physical copy (details, optional finish-by date and daily goal, then the timer starts and you enter the page), an existing PDF (read digitally with an automatic timer and page tracking, or open The Listening Room or Ask your Book), and Open Library search.
- Chatting with a book and listening are timed on their own (`askLog`, `listenLog`) and are never counted as pages read. They still keep your streak going.
- Moving the bookmark by hand (the page stepper) never counts as pages read. Pages count only from a finished timer session.
- Every book has one reading status: Want to Read, Currently Reading, Completed or On Hold.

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

Settings the host needs: `HOST=0.0.0.0`, `DB_FILE` on the disk, `TRUST_PROXY=1` behind a proxy, and `SARVAM_API_KEY`. Optional: `ADMIN_USERS`, `PLANS_JSON` or `PLANS_FILE`. `/healthz` answers `ok` for health checks.

## Before putting it online

The server only listens on your own computer by default. To host it, put it behind HTTPS and add limits on sign-ups, uploads and AI use.
