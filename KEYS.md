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

These let people sign in with their Google account. It takes about ten minutes
and it is free. Google has recently reorganised these screens under a section
called **Google Auth Platform**, so the names below match what you see today
(older guides may call the first screen the "OAuth consent screen" — it is the
same thing).

> **THE MOST IMPORTANT VALUE ON THIS PAGE.** In Step 4 you must paste this
> **Authorized redirect URI** exactly, character for character, or sign-in will
> fail with a `redirect_uri_mismatch` error:
>
> ```
> http://localhost:3000/api/auth/callback/google
> ```
>
> No trailing slash, `http` (not `https`) for local development, and the port
> is `3000` (the default `npm run dev` port — if you ever run the app on a
> different port, change the number here to match).

### Step A — create a project

1. Go to <https://console.cloud.google.com> and sign in with your Google
   account. (If this is your first time, accept the terms of service.)
2. At the very top, click the **project dropdown** (it sits just to the right
   of the "Google Cloud" logo) → **New Project**.
3. Name it `Veo`, leave **Location** as-is, and click **Create**. Wait a few
   seconds for the notification bell to say it is done, then open the project
   dropdown again and **select `Veo`** so everything below happens inside it.

### Step B — configure the consent screen (Google Auth Platform → Branding)

1. In the search bar at the top, type **Google Auth Platform** and open it
   (you can also reach it from the left menu under **APIs & Services**).
2. If you see a **Get started** button, click it. Google now asks for a few
   details across short steps:
   - **App Information** — **App name** `Veo`, and pick your own email for
     **User support email**. Click **Next**.
   - **Audience** — choose **External** (this lets any Google account sign in
     while testing). Click **Next**.
   - **Contact Information** — enter your email again. Click **Next**.
   - Agree to the policy, then **Create**.
3. Open the **Audience** tab (left side of the Google Auth Platform page).
   While your app is in **Testing**, only approved accounts can sign in, so
   scroll to **Test users**, click **+ Add users**, type your own Google email,
   and click **Save**. (Add anyone else you want to let in for the demo.)

### Step C — create the OAuth client (this is where the keys come from)

1. Still in **Google Auth Platform**, open the **Clients** tab on the left,
   then click **+ Create client** (older UI: **APIs & Services →
   Credentials → + Create Credentials → OAuth client ID**).
2. **Application type:** choose **Web application**.
3. **Name:** `Veo Web` (this name is just for you; it is not shown to users).
4. Scroll to **Authorized redirect URIs**, click **+ Add URI**, and paste the
   redirect URL from the box at the top of this section, exactly:

   ```
   http://localhost:3000/api/auth/callback/google
   ```

   (You can leave **Authorized JavaScript origins** empty.)
5. Click **Create**.

### Step D — copy the two keys into `.env.local`

1. A panel titled **OAuth client created** pops up showing **Client ID** and
   **Client secret** (if it closes, reopen the client from the **Clients** tab
   to see them again — or click the download icon).
2. Copy the **Client ID** into `.env.local` after `AUTH_GOOGLE_ID=`.
3. Copy the **Client secret** into `.env.local` after `AUTH_GOOGLE_SECRET=`.
   Example (your values will be longer and different):

   ```
   AUTH_GOOGLE_ID=1234567890-abcdefg.apps.googleusercontent.com
   AUTH_GOOGLE_SECRET=GOCSPX-xxxxxxxxxxxxxxxxxxxx
   ```

4. **Save** `.env.local` and **restart** the app (`npm run dev`) so it reads
   the new values. Now the "Sign in with Google" button will work.

> **Common first-time errors and the fix:**
> - `redirect_uri_mismatch` → the URI in Step C.4 does not match exactly. Go
>   back to the client and compare it character-for-character with the box at
>   the top of this section.
> - `Access blocked: Veo has not completed verification` / "app is being
>   tested" → the signing-in email is not in **Test users** (Step B.3). Add it.
>
> When the app is deployed later (Task 12), come back to the same **Clients →
> Veo Web** screen and add a second redirect URI for the live site, e.g.
> `https://YOUR-APP.vercel.app/api/auth/callback/google`.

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
