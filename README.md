# Veo — Old Social Media

Photo sharing the way it used to be: a chronological feed, light social
connection, and a discovery "museum of your taste" that learns from your own
likes and searches. **No ads, ever.**

A single Next.js app (TypeScript, App Router).

## Running it locally

1. Install dependencies (first time only):

   ```bash
   npm install
   ```

2. Fill in at least `APP_NAME` in `.env.local`. See **KEYS.md** for where every
   key comes from, with click-by-click steps. Other keys can stay blank until
   the build step that needs them.

3. Start the app:

   ```bash
   npm run dev
   ```

4. Open <http://localhost:3000>. You should see the Veo home page, and it will
   confirm whether it read a value from `.env.local`.

## Keys and secrets

All secret keys live in one file, `.env.local`, and are never committed to git.
**KEYS.md** explains each one. `.env.example` is a blank, shareable copy of the
template.
