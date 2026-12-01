# KEYS.md — where every key comes from

This app keeps **all** its secret keys in one file: `.env.local` (in this same
folder). Nothing else needs editing. This guide tells you, click by click,
where each key comes from and exactly where to paste it.

> **Going live?** Once the app runs locally, see **[DEPLOY.md](./DEPLOY.md)**
> for a click-by-click guide to publishing it on the internet with Vercel
> (pushing to GitHub, pasting these same keys into Vercel, adding the live
> Google redirect URL, and verifying the public site).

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
| `AUTH_ENABLE_DEV_LOGIN` | You set it (dev-only shortcut)     | Task 3 (optional) |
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
> `https://YOUR-APP.vercel.app/api/auth/callback/google`. The full click-by-click
> deployment guide is in **[DEPLOY.md](./DEPLOY.md)**.

---

## `AUTH_ENABLE_DEV_LOGIN` — the developer test-user shortcut (optional, dev only)

Setting up Google sign-in (above) takes about ten minutes. If you just want to
**see what the app looks like when you are signed in** — your name and avatar in
the header, the **Sign out** button, pages that greet you by name — you can turn
on a shortcut that signs you in as a fake **"Dev Test User"** with one click, no
Google needed.

This is a **development-only** convenience. It is designed so it can never be
used on the live site: even if the flag were left on, the app ignores it when
running in production, and the button is never rendered there.

### How to turn it on

1. Open `.env.local`.
2. Set:

   ```
   AUTH_ENABLE_DEV_LOGIN=true
   ```

3. **Save** and restart the app (`npm run dev`).
4. On the home page you will now see a dashed button labelled
   **"Developer sign-in (test user)"** next to *Sign in with Google*. Click it
   to sign in instantly. Click **Sign out** in the header to sign back out.

To hide it again, set the value back to blank (`AUTH_ENABLE_DEV_LOGIN=`) and
restart.

> **One requirement:** this shortcut still needs a database, because the app
> stores every sign-in session in the database (see `DATABASE_URL` above). If
> `DATABASE_URL` is blank, clicking the button shows a yellow note asking you to
> add it first. So the quickest "see the signed-in UI" path is: set
> `DATABASE_URL` (Neon, ~5 min) **and** `AUTH_ENABLE_DEV_LOGIN=true` — then you
> can sign in without ever touching Google.
>
> **Safety:** never set `AUTH_ENABLE_DEV_LOGIN=true` in your deployed/production
> environment. The app already refuses to honour it there, but leaving it unset
> in production keeps things unambiguous.

---

## Cloudinary — image hosting + retro filters (needed at Task 4)

Cloudinary is a free service that **stores every photo people upload** and
**applies the retro filter** (sepia, black & white, warm vintage, cool tone)
for you. One free account gives you all three values at once, and the free tier
is far more than a demo needs.

You need **three** values, and they all live in the same box on the dashboard:

| Key in `.env.local`     | Label on the Cloudinary dashboard |
| ----------------------- | --------------------------------- |
| `CLOUDINARY_CLOUD_NAME` | **Cloud name**                    |
| `CLOUDINARY_API_KEY`    | **API Key**                       |
| `CLOUDINARY_API_SECRET` | **API Secret**                    |

### Step A — create the free account

1. Go to <https://cloudinary.com> and click **Sign up for free** (top right).
2. The fastest path is **Continue with Google** — one click, no password to
   remember. (Email + password works too.)
3. Cloudinary may ask a couple of onboarding questions (your role, what you're
   building). Any answers are fine — pick whatever is closest, or skip. If it
   asks you to choose a **product**, choose **Programmable Media / DAM** (the
   image-and-video one); that is the default.
4. Confirm your email if it asks (check your inbox and click the link).

### Step B — find the dashboard with your three keys

1. Once signed in you land in the Cloudinary **Console**. In the left sidebar,
   click the **gear / Settings** area, or look for **Dashboard** / the home
   icon — newer accounts open on a **Getting started** page.
2. Find the panel titled **Product Environment Credentials** (older accounts
   call it **Account Details**). It sits near the top and shows exactly the
   three values you need, usually formatted like:

   ```
   Cloud name:  dxxxxxxxx
   API Key:     123456789012345
   API Secret:  ••••••••••••••••••••••••  [ 👁 reveal ]
   ```

   If you can't find it: in the left menu go to **Settings** (the gear) →
   **API Keys**, or open the account menu (top-right) → the credentials are
   shown there too.

### Step C — copy the three values into `.env.local`

Open `.env.local` in this folder and paste each value to the right of its `=`,
with **no quotes and no spaces**:

1. **Cloud name** → copy it and paste after `CLOUDINARY_CLOUD_NAME=`
2. **API Key** → copy it and paste after `CLOUDINARY_API_KEY=`
3. **API Secret** → it is hidden by default. Click the **eye / reveal** icon
   (or **Copy**) next to it, then paste after `CLOUDINARY_API_SECRET=`

When done, those three lines should look like this (your values will differ):

```
CLOUDINARY_CLOUD_NAME=dxxxxxxxx
CLOUDINARY_API_KEY=123456789012345
CLOUDINARY_API_SECRET=abcDEFghiJKLmnoPQRstuVWXyz0
```

### Step D — save and restart

1. **Save** `.env.local`.
2. **Stop** the app (press `Ctrl + C` in the terminal running it) and start it
   again with `npm run dev`, so it reads the new values.
3. Open <http://localhost:3000/upload>, pick a photo, choose a filter, and
   click **Share photo**. It should upload and send you back to the feed.

> **Keep the API Secret private** — treat it like a password. It is already in
> `.gitignore`, so it won't be committed. Never paste it into chat, a public
> repo, or a screenshot.
>
> **Common issues:**
> - *"Image hosting isn't set up yet"* on the upload page → one of the three
>   values is still blank, or you didn't restart the app after saving.
> - *Upload fails* → re-check the **API Secret** (it's the easiest one to copy
>   with a stray space or only half-revealed). Reveal it fully, copy again,
>   paste, save, restart.

---

## `EMBEDDING_API_KEY` — embedding provider (needed at Task 8)

The embedding API turns a post's caption and tags into the numbers that power
the discovery "museum of your taste." We use **OpenAI's** embeddings API with
the **`text-embedding-3-small`** model. It was chosen because it needs just
**one** key (no project id, region, or extra setup to get wrong), it is cheap,
and it is a standard, well-documented service.

> **Good to know about cost.** This model is OpenAI's low-cost embedding tier —
> a tiny fraction of a cent per post, and a demo's worth of posts costs
> effectively nothing. New OpenAI accounts usually need a small prepaid credit
> balance (often a $5 minimum) before the API will respond; there is no
> subscription. **You do not have to add any money to keep building** — if this
> key is blank or the service is down, the app still works and every post still
> succeeds; discovery just falls back to simple tag matching until the key is
> set (that is the fallback from Req 5.4).

### Step A — create an OpenAI account

1. Go to <https://platform.openai.com> and click **Sign up** (or **Log in** if
   you already have an account). Signing in with Google is the fastest path.
2. Complete any email/phone verification it asks for.

### Step B — (if needed) add a small credit balance

New accounts often must add a little prepaid credit before the API will answer.
You can skip this and come back later — the app runs fine without it.

1. Open **Settings** → **Billing** (left menu), or go straight to
   <https://platform.openai.com/settings/organization/billing/overview>.
2. Click **Add payment details**, add a card, and add the minimum credit it
   offers (often **$5**). Turning OFF auto-recharge keeps you from ever being
   surprised by a charge.

### Step C — create the API key

1. Go to the **API keys** page: <https://platform.openai.com/api-keys>
   (left menu → **API keys**).
2. Click **+ Create new secret key**.
3. Give it a name like `veo` and click **Create secret key**.
4. OpenAI shows the key **once** — a long string starting with `sk-`. Click
   **Copy** now; you will not be able to see it again. (If you lose it, just
   delete that key and create a new one.)

### Step D — paste it into `.env.local`

1. Open `.env.local` in this folder.
2. Paste the key after `EMBEDDING_API_KEY=`, with no quotes and no spaces:

   ```
   EMBEDDING_API_KEY=sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   ```

3. **Save** the file and **restart** the app (`npm run dev`) so it reads the
   new value.

That's it. From now on, each new post's caption + tags are turned into a taste
fingerprint automatically.

### Optional — switching provider or model (advanced, skip this)

You normally do not touch these. Two optional lines in `.env.local` let a more
advanced user point at a different model or an OpenAI-compatible endpoint
without changing any code:

```
# Optional. Defaults to OpenAI's text-embedding-3-small.
EMBEDDING_MODEL=
# Optional. Defaults to https://api.openai.com/v1/embeddings
EMBEDDING_API_URL=
```

Leave both blank to use the sensible defaults.

> **Keep the key private** — treat it like a password. `.env.local` is already
> in `.gitignore`. Never paste it into chat, a public repo, or a screenshot.
>
> **If this key is missing or the service is down, the app still works:**
> posting always succeeds and discovery falls back to simple tag matching, so
> no action ever fails (Req 5.4).
