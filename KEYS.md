# KEYS.md — where every key comes from

This app keeps **all** its secret keys in one file: `.env.local` (in this same
folder). Nothing else needs editing. This guide tells you, click by click,
where each key comes from and exactly where to paste it.

A few rules that save pain:

- Paste each value to the **right of the `=`** in `.env.local`. No quotes, no
  spaces. Example: `APP_NAME=Veo`
- After you change `.env.local`, **stop and restart** the app (`npm run dev`)
  so it picks up the new values.
- **Never** share `.env.local` or commit it to GitHub. It is already ignored by
  git. `.env.example` is the safe, blank copy you *can* share.
- You do **not** need every key at once. Each section says which build step
  first needs it. For now, only `APP_NAME` matters.

---

## Quick reference

| Key in `.env.local`     | Comes from                         | Needed at |
| ----------------------- | ---------------------------------- | --------- |
| `APP_NAME`              | You make it up (any text)          | Now (Task 1) |
| `DATABASE_URL`          | Neon (hosted Postgres)             | Task 2    |
| `AUTH_SECRET`           | Generated on your computer         | Task 3    |
| `AUTH_GOOGLE_ID`        | Google Cloud Console               | Task 3    |
| `AUTH_GOOGLE_SECRET`    | Google Cloud Console               | Task 3    |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary dashboard               | Task 4    |
| `CLOUDINARY_API_KEY`    | Cloudinary dashboard               | Task 4    |
| `CLOUDINARY_API_SECRET` | Cloudinary dashboard               | Task 4    |
| `EMBEDDING_API_KEY`     | Your chosen embedding provider     | Task 8    |

---

## `APP_NAME` — needed now

This one is not a secret. It just proves the app can read the env file.

1. Open `.env.local`.
2. Set `APP_NAME=Veo` (or any name you like).
3. Save, then restart `npm run dev`. The home page should greet you by that
   name and say the environment value was read.

---

## `DATABASE_URL` — Neon Postgres (needed at Task 2)

Neon gives you a free hosted Postgres database — no install on your computer.
This is where every user, post, like, comment and follow is stored.

### Step A — create the database and copy the connection string

1. Go to <https://neon.tech> and click **Sign up**. Sign in with Google or
   GitHub (fastest — no password to remember).
2. On first login Neon offers to **create a project**. Give it a name (e.g.
   `veo`), leave the **Postgres version** and **region** at their defaults,
   and click **Create project**.
3. When it finishes, Neon shows a **Connection string** panel (sometimes
   labelled *Connect* or *Connection Details*). You will see a long line that
   starts with `postgresql://` and ends with something like
   `...neon.tech/neondb?sslmode=require`.
   - Leave the **Pooled connection** toggle **on** (the default). This one
     string works for both the app and for setting up the database.
4. Click the **copy** icon (📋) to the right of the connection string.
5. Open `.env.local` in this folder and paste it after `DATABASE_URL=`, with
   no quotes and no spaces. It should look like:

   ```
   DATABASE_URL=postgresql://USER:PASSWORD@HOST.neon.tech/neondb?sslmode=require
   ```

6. **Save** the file.

If you ever lose the string: Neon dashboard → your project → **Connection
Details** → copy it again.

### Step B — create the tables (run the first migration)

This reads the data model and builds the matching tables inside your new Neon
database. You only do this once (and again later whenever the data model
changes).

1. Open a terminal **in this project folder**.
2. Run exactly:

   ```
   npm run db:migrate -- --name init
   ```

   (This is a friendly wrapper around Prisma that automatically reads your
   `.env.local`. The first time, Prisma may ask to install itself — type `y`.)
3. When it finishes you should see **"Your database is now in sync with your
   schema"** and a new `prisma/migrations/` folder appears. That means the
   tables were created in Neon. 🎉

If you see an error about `DATABASE_URL` being empty, the string from Step A was
not pasted/saved — redo Step A and run the command again.

> Note for the curious: the app code talks to the database through the
> **Prisma Client**, which is generated automatically for you (it is rebuilt on
> every `npm install` and every migration). If you ever need to rebuild it by
> hand, run `npm run db:generate`.

---

## `AUTH_SECRET` — generated on your computer (needed at Task 3)

This is a random password the app uses to sign session cookies. You generate it
yourself; it does not come from a website.

1. Open a terminal in this project folder.
2. Run: `npx auth secret`
3. When asked to install the `auth` helper, type `y` and press Enter.
4. It prints a long random string (and may offer to write it for you). Copy the
   string.
5. Paste it into `.env.local` after `AUTH_SECRET=`.
6. Save and restart the app.

---

## `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` — Google Cloud Console (needed at Task 3)

These let people sign in with their Google account.

1. Go to <https://console.cloud.google.com> and sign in with your Google
   account.
2. At the top, click the **project dropdown** → **New Project**. Name it
   `Veo` and click **Create**. Wait a few seconds, then select it in the
   dropdown.
3. In the search bar at the top, type **OAuth consent screen** and open it.
   - Choose **External**, click **Create**.
   - Fill in an **App name** (e.g. `Veo`), your email for **User support
     email**, and your email again under **Developer contact**. Click **Save
     and Continue** through the remaining steps, then **Back to Dashboard**.
   - Under **Test users**, click **Add Users** and add your own Google email
     so you can sign in while it is in testing.
4. In the search bar, type **Credentials** and open it.
   - Click **+ Create Credentials** → **OAuth client ID**.
   - **Application type:** **Web application**. Name it `Veo Web`.
   - Under **Authorized redirect URIs**, click **Add URI** and paste exactly:
     `http://localhost:3000/api/auth/callback/google`
   - Click **Create**.
5. A box pops up with **Client ID** and **Client secret**.
   - Copy the **Client ID** into `.env.local` after `AUTH_GOOGLE_ID=`.
   - Copy the **Client secret** into `.env.local` after `AUTH_GOOGLE_SECRET=`.
6. Save and restart the app.

> When the app is deployed later (Task 12), come back here and add the live
> redirect URL, e.g. `https://YOUR-APP.vercel.app/api/auth/callback/google`.

---

## Cloudinary — image hosting + retro filters (needed at Task 4)

Cloudinary stores uploaded photos and applies the retro filters. One free
account gives you all three values at once.

1. Go to <https://cloudinary.com> and click **Sign up for free**. Sign up with
   Google for speed.
2. After sign-up you land on the **dashboard** (if not, click **Dashboard** /
   the home icon in the left menu).
3. The top of the dashboard shows a **Product Environment Credentials** (or
   **Account Details**) box with three values:
   - **Cloud name** → paste after `CLOUDINARY_CLOUD_NAME=`
   - **API Key** → paste after `CLOUDINARY_API_KEY=`
   - **API Secret** → click the eye/reveal icon, then copy it → paste after
     `CLOUDINARY_API_SECRET=`
4. Save and restart the app.

Keep the API Secret private — treat it like a password.

---

## `EMBEDDING_API_KEY` — embedding provider (needed at Task 8)

The embedding API turns a post's caption and tags into the numbers that power
the discovery "museum of your taste." The exact provider is chosen in Task 8;
whichever it is, the setup is the same shape:

1. Create an account with the embedding provider (a sign-up link and the exact
   provider will be confirmed in Task 8).
2. Open the provider's **API keys** page.
3. Click **Create new key** (or similar), give it a name like `veo`, and copy
   the key it shows you — this is usually shown **only once**, so copy it now.
4. Paste it into `.env.local` after `EMBEDDING_API_KEY=`.
5. Save and restart the app.

> If this key is missing or the service is down, the app still works: discovery
> falls back to simple tag matching, so no action ever fails.
