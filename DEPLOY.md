# DEPLOY.md — put Veo on the internet (click by click)

This guide takes the app from "runs on my laptop" to "anyone can open it at a
public web address." It is written for someone who does not code. Follow it top
to bottom; each step says exactly what to click and type.

You will use **Vercel** — a free host built for Next.js apps like this one. The
app itself is already set up to deploy there with no code changes.

> **Time:** about 20–30 minutes the first time.
> **Cost:** free. Vercel's Hobby plan, Neon, Cloudinary, and Google sign-in all
> have free tiers that comfortably cover a demo. The only thing that can cost
> money is the OpenAI embedding key, and even that is optional (the app falls
> back to tag matching if it is missing). You will not be charged anything by
> following this guide.

---

## Before you start — the one-time accounts you'll need

You already created most of these while building locally (see **KEYS.md**).
Deploying reuses the **same** accounts and the **same** key values. You will
need:

| Account | What you reuse from it | Set up in |
| ------- | ---------------------- | --------- |
| **GitHub** | A place to store the code so Vercel can read it | Step 1 |
| **Vercel** | The host that runs the app publicly | Step 2 |
| **Neon** | `DATABASE_URL` (same value as local) | KEYS.md → Database |
| **Google Cloud** | `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` + a new redirect URL | KEYS.md → Google, and Step 5 here |
| **Cloudinary** | the three `CLOUDINARY_*` values | KEYS.md → Cloudinary |
| **OpenAI** (optional) | `EMBEDDING_API_KEY` | KEYS.md → Embedding |

> 🔑 **Steps only you can do are marked with 🔑.** They need YOUR accounts and
> YOUR keys, so no one else (including the AI) can do them for you.

---

## Step 1 — 🔑 Put the code on GitHub

Vercel deploys by reading your code from a GitHub repository.

1. If you don't have a GitHub account, go to <https://github.com> and click
   **Sign up** (free).
2. Create an empty repository: click the **+** at the top right → **New
   repository**. Name it `veo` (or anything). Choose **Private** if you prefer.
   **Do NOT** tick "Add a README" — the project already has one. Click
   **Create repository**.
3. GitHub now shows a page titled **"…or push an existing repository from the
   command line."** Copy the two lines under it that look like:

   ```
   git remote add origin https://github.com/YOUR-NAME/veo.git
   git branch -M main
   ```

4. Open a terminal **in this project folder** and run, in order:

   ```
   git add -A
   git commit -m "Ready to deploy"
   git remote add origin https://github.com/YOUR-NAME/veo.git
   git branch -M main
   git push -u origin main
   ```

   (Use the exact `git remote add origin …` line GitHub gave you — it has your
   username in it.) If git asks you to sign in, follow the browser prompt.

5. Refresh the GitHub page. You should now see all the project files there.

> **Is this safe?** Yes. Your secret keys live in `.env.local`, which is listed
> in `.gitignore`, so git never uploads it. Only the blank template
> (`.env.example`) goes to GitHub. Double-check: on GitHub there should be a
> file called `.env.example` and **no** file called `.env.local`.

---

## Step 2 — 🔑 Import the project into Vercel

1. Go to <https://vercel.com> and click **Sign Up** (or **Log In**). Choose
   **Continue with GitHub** — this is the easiest path and lets Vercel see your
   repository.
2. On your Vercel dashboard click **Add New…** → **Project**.
3. You'll see a list of your GitHub repositories. Find **veo** and click
   **Import**. (If it isn't listed, click **Adjust GitHub App Permissions** and
   grant Vercel access to the repo, then come back.)
4. Vercel detects it's a **Next.js** app automatically. Leave **Framework
   Preset: Next.js**, **Build Command**, and **Output Directory** at their
   defaults — the app is zero-config.
5. **Do NOT click Deploy yet.** First open **Environment Variables** (next
   step). If you deploy without them, sign-in and the database won't work — but
   that's fixable: you'd just add the variables and redeploy.

---

## Step 3 — 🔑 Paste your keys into Vercel's Environment Variables

Still on the import screen (or later under **Project → Settings → Environment
Variables**), add each row below. For each one: type the **Name** exactly as
shown, paste the **Value** from the source listed, and leave the environment set
to **Production** (the default; you can also tick Preview/Development if you
want previews to work too). Click **Add** after each.

| Name (type exactly) | Value comes from | Notes |
| ------------------- | ---------------- | ----- |
| `DATABASE_URL` | Neon connection string | Same value as your local `.env.local`. See KEYS.md → Database. |
| `AUTH_SECRET` | Your local `.env.local` | Reuse the same random string, or generate a fresh one with `npx auth secret`. |
| `AUTH_GOOGLE_ID` | Google Cloud Console | Same as local. See KEYS.md → Google. |
| `AUTH_GOOGLE_SECRET` | Google Cloud Console | Same as local. |
| `AUTH_TRUST_HOST` | Type `true` | Lets sign-in trust the Vercel/custom domain. Recommended. |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary dashboard | Same as local. See KEYS.md → Cloudinary. |
| `CLOUDINARY_API_KEY` | Cloudinary dashboard | Same as local. |
| `CLOUDINARY_API_SECRET` | Cloudinary dashboard | Same as local. |
| `EMBEDDING_API_KEY` | OpenAI (optional) | Same as local. If you skip it, discovery falls back to tag matching — the app still works. |

**Do NOT add these in production:**

- ❌ `AUTH_ENABLE_DEV_LOGIN` — leave it out entirely. The one-click "Dev Test
  User" shortcut is for your laptop only. The app refuses to honour it in
  production anyway (it checks `NODE_ENV` first), but leaving it unset keeps
  things clean and the fake-login button never appears on the live site.
- `APP_NAME` is harmless to add but not required in production.

> **About `AUTH_URL`:** you normally do **not** need it. On Vercel, the app
> works out its own address automatically. Add `AUTH_URL` (value: your full
> site address, e.g. `https://veo.vercel.app`, no trailing slash) **only** if,
> after deploying, Google sign-in redirects you to the wrong place — for
> example when you put the app on a custom domain of your own.

---

## Step 4 — 🔑 Deploy, and copy your public address

1. Click **Deploy**. Vercel installs dependencies, runs the build (which also
   runs `prisma generate` for you), and publishes the app. This takes 1–3
   minutes.
2. When it finishes you'll see a **Congratulations** screen with a preview
   image. Your public address is shown there, like:

   ```
   https://veo-xxxx.vercel.app
   ```

   Copy it — you need it for the next step. You can always find it again on the
   project's **Domains** page.

> The site is live now, but **sign-in will fail until you finish Step 5**,
> because Google doesn't yet know about this new address.

---

## Step 5 — 🔑 Tell Google about the live address

Google only allows sign-in redirects to addresses you've pre-approved. You
added the `localhost` one while building; now add the live one.

1. Go to <https://console.cloud.google.com> and make sure your **Veo** project
   is selected (project dropdown, top left).
2. Search for **Google Auth Platform** → open the **Clients** tab → click your
   **Veo Web** client.
3. Under **Authorized redirect URIs**, click **+ Add URI** and paste your live
   callback address — it is your Vercel address plus
   `/api/auth/callback/google`:

   ```
   https://YOUR-APP.vercel.app/api/auth/callback/google
   ```

   Replace `YOUR-APP.vercel.app` with the exact address from Step 4. No trailing
   slash. Keep the existing `http://localhost:3000/api/auth/callback/google`
   entry — having both lets sign-in work locally *and* live.
4. Click **Save**. Changes can take a minute or two to take effect.

> **If your account is still in "Testing" mode** (from KEYS.md → Google, Step
> B.3): only emails you added under **Test users** can sign in. Add any demo
> accounts there, or publish the app to production in the Google Auth Platform
> screens if you want anyone to sign in.

---

## Step 6 — 🔑 Create the database tables on the live database

Your Neon database needs the app's tables before the live site can store users,
posts, likes, and so on. You do this **once**, from your own computer, pointed
at the Neon database whose connection string you put in Vercel.

Which command you run depends on whether you already created a `migrations`
folder while building locally. Look inside the `prisma/` folder:

### Case A — there is **no** `prisma/migrations/` folder (most likely)

This means you built the app but hadn't set up the real database tables yet.
The simplest, safest way to create them is **`prisma db push`**, which makes the
database match the app's data model directly — no migration files to manage.

1. Open a terminal **in this project folder**.
2. Run:

   ```
   npx dotenv -e .env.local -- prisma db push
   ```

   This reads `DATABASE_URL` from your `.env.local` (your Neon string) and
   creates every table the app needs. On a brand-new empty database it only
   **adds** tables; it does not delete your data.
3. You should see **"Your database is now in sync with your Prisma schema."**

### Case B — there **is** a `prisma/migrations/` folder

You already generated migrations locally. Apply them to the database with the
production-safe command, which only runs existing migrations and never deletes
data:

```
npx dotenv -e .env.local -- prisma migrate deploy
```

You should see it list the migration(s) and finish with **"All migrations have
been successfully applied."**

> **Using a separate production database?** If your Vercel `DATABASE_URL` points
> at a *different* Neon database than your local `.env.local`, run the command
> with that production string instead, e.g.:
>
> ```
> DATABASE_URL="postgresql://…your-PROD-neon-string…" npx prisma db push
> ```
>
> Most people reuse one Neon database for both local and live, in which case the
> plain command above is all you need.

> **When do I run this again?** Only if the app's data model changes later. For
> now, once is enough.

---

## Step 7 — ✅ Verify the live site works end-to-end

Open your public address (`https://YOUR-APP.vercel.app`) in a normal browser
window and check each of these. This mirrors the whole app, not just sign-in:

1. **Home loads.** You see the Veo home page with no error.
2. **Sign in with Google.** Click **Sign in with Google**, pick your account,
   approve. You're returned to the site and your name/avatar show in the header.
   - If you get `redirect_uri_mismatch`: the address in Step 5 doesn't match
     exactly — compare it character for character with your real Vercel address.
   - If you get `Access blocked` / "app is being tested": your email isn't in
     Google's **Test users** list (Step 5 note).
3. **Upload a photo.** Go to `/upload`, choose a photo, pick a retro filter, add
   a caption and a tag or two, and share it. It should upload and send you to
   the feed.
   - If upload fails: re-check the three `CLOUDINARY_*` values in Vercel
     (Settings → Environment Variables), then **redeploy** (Step 8).
4. **See it in the feed.** The home feed shows your new photo, newest first,
   with your name, the caption, and the timestamp — and no ads anywhere.
5. **Open Discovery.** Go to `/discover`. With the OpenAI key set you'll see a
   taste-ranked grid; without it, a tag-matched grid. Either way it loads and
   each tile can explain *why this?* with no paid placement.

If all five pass, Veo is live. 🎉

---

## Step 8 — redeploying after a change

Whenever you change code or an environment variable:

- **Code change:** commit and push to GitHub (`git add -A && git commit -m "…"
  && git push`). Vercel automatically builds and redeploys within a minute or
  two.
- **Environment variable change:** after editing a variable in **Settings →
  Environment Variables**, open the **Deployments** tab, find the latest
  deployment, click the **⋯** menu → **Redeploy**. (Env changes only take
  effect on a new deployment.)

---

## Quick troubleshooting

| Symptom | Most likely cause | Fix |
| ------- | ----------------- | --- |
| `redirect_uri_mismatch` on sign-in | Live redirect URI not added or has a typo | Redo Step 5; match the Vercel address exactly, no trailing slash |
| Sign-in loops / "configuration" error | `AUTH_SECRET` missing, or `AUTH_TRUST_HOST` not set | Add both in Vercel env, then redeploy (Step 8) |
| Feed/profile pages error on load | `DATABASE_URL` wrong, or tables not created | Re-check the Neon value in Vercel; run Step 6 |
| Photo upload fails | A `CLOUDINARY_*` value is wrong | Re-check all three in Vercel, redeploy |
| Discovery looks "dumb" / tag-only | No `EMBEDDING_API_KEY` (this is the built-in fallback) | Optional: add the OpenAI key in Vercel and redeploy |
| The fake "Dev Test User" button appears live | It can't — it's disabled in production. If you somehow see it, make sure `AUTH_ENABLE_DEV_LOGIN` is **not** set in Vercel | Remove that variable, redeploy |
