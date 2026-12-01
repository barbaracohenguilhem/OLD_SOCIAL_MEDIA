# Design Document

## Overview

Old Social Media ("Veo") is a single Next.js (TypeScript, App Router) application that
serves both the UI and the server logic. It rebuilds the 2010 Instagram essence — photo
posting, a chronological feed, and light social connection — with a discovery system that
learns from a user's own interactions and never from paid placement.

A single project was chosen over a split frontend/backend because the builder is a
non-coder directing the AI; fewer moving parts means fewer silent failure points. External
services are limited to three, each a single account with keys pasted into one
`.env.local` file:

- **Google OAuth** (via Auth.js / NextAuth v5) for real sign-in.
- **Cloudinary** for image hosting and retro-filter transformations.
- **A hosted embedding API** for taste/discovery fingerprints.

Data persists in a hosted Postgres database accessed through Prisma, avoiding any local
database install.

## Architecture

```mermaid
flowchart TD
    U[User in browser] --> N[Next.js App Router]
    N -->|Sign in with Google| A[Auth.js + Google OAuth]
    N -->|Upload photo| C[Cloudinary: store + filter]
    N -->|Posts, likes, comments, follows| DB[(Postgres via Prisma)]
    N -->|On new post: fingerprint| E[Embedding API]
    E --> DB
    N -->|Discovery: rank by taste vector| DB
```

### Technology decisions and tradeoffs

- **Next.js App Router (TypeScript).** One deployable unit; native fit with Auth.js,
  Cloudinary SDK, and fetch-based embedding calls. Chosen for the fewest moving parts.
- **Postgres (hosted free tier, e.g. Neon) via Prisma.** Prisma lets the data model be
  described declaratively and generates safe queries. Hosted Postgres avoids a local DB
  install. The embedding vector is stored as a JSON/float array column for simplicity
  (a dedicated vector extension is a later optimization, not needed at demo scale).
- **Embeddings over caption+tags text, not raw pixels.** Pixel embeddings (CLIP) are more
  impressive but add a heavier, costlier API and more failure surface. Text embeddings of
  caption+tags deliver real semantic "museum of taste" behavior at far lower complexity;
  tags remain the explainable instant layer. Swapping in image embeddings is a clean
  future enhancement.
- **Auth.js / NextAuth v5.** Root `auth.ts` config, a route handler at
  `app/api/auth/[...nextauth]/route.ts`, and an `AUTH_SECRET` from `npx auth secret`.

### Fallbacks (reliability)

- If Google OAuth misconfigures in development, a dev-only test-user sign-in keeps work
  moving; it is not shown in normal use.
- If the embedding API is unavailable, discovery and taste updates fall back to tag-weight
  ranking so no user action fails.

## Components and Interfaces

### Authentication (Req 1)
- `auth.ts` exports `handlers, signIn, signOut, auth` from NextAuth with the Google
  provider and a Prisma adapter.
- On first sign-in, a `User` row is created; subsequent sign-ins retrieve it.
- A session helper exposes the current user to server components and route handlers.

### Upload + storage (Req 2)
- An upload form (client component) posts image + filter choice + caption + tags to a
  server route.
- The server uploads to Cloudinary with the selected transformation and persists a `Post`
  with the resulting URL, caption, and tags. Failure aborts without creating a partial row.

### Feed (Req 3)
- A server component queries `Post` newest-first and renders a clean, ad-free layout.
- A "following" toggle restricts to posts from users in the follow graph.

### Social (Req 4)
- Server routes for like/unlike, comment create, follow/unfollow; each persists and
  updates counts. Like and follow updates also trigger taste updates (Req 5).

### Taste engine (Req 5)
- On `Post` creation, generate an embedding from caption+tags and store it on the post.
- Maintain a `UserTaste` row per user: a running-average taste vector plus a tag-weight map.
- On like or search, update the taste vector (incremental average) and bump tag weights.
- Two interactions yield a non-empty, directionally meaningful taste vector.

### Discovery (Req 6)
- Rank public posts by cosine similarity between the user's taste vector and each post
  embedding; cold-start users ranked by tag-weight overlap.
- Render a masonry grid. Each item can explain which interaction(s) pulled it in and state
  that no one paid for placement.

### Profiles + anti-ad story (Req 7)
- Profile pages show a user's post grid and follower/following counts.
- A reusable "Why this? / No ads, ever" panel renders the plain-language reason for a
  Discovery item.

### Deployment + search (Req 8, stretch)
- Deploy to Vercel; add the production OAuth redirect URL; move keys to Vercel env.
- Search over tags/captions; searches feed the taste profile.

## Data Models

```mermaid
erDiagram
    User ||--o{ Post : authors
    User ||--o{ Like : gives
    User ||--o{ Comment : writes
    User ||--o{ Follow : "follows (follower)"
    User ||--o{ Follow : "followed (following)"
    User ||--|| UserTaste : has
    Post ||--o{ Like : receives
    Post ||--o{ Comment : receives

    User { string id PK; string name; string email; string image }
    Post { string id PK; string authorId FK; string imageUrl; string caption; string[] tags; float[] embedding; datetime createdAt }
    Like { string id PK; string userId FK; string postId FK }
    Comment { string id PK; string userId FK; string postId FK; string body; datetime createdAt }
    Follow { string id PK; string followerId FK; string followingId FK }
    UserTaste { string id PK; string userId FK; float[] vector; json tagWeights; int interactionCount }
```

## Error Handling

- **Upload failures:** report to the user; do not create partial `Post` rows.
- **Embedding API down:** catch and fall back to tag-weight ranking; the user action
  (post, like, search) still succeeds.
- **OAuth failure in dev:** dev-only test-user path.
- **Empty states:** feed, discovery, and profiles render friendly empty states rather than
  errors when there is no data yet.

## Testing Strategy

- **Per-task visible demo:** each task ends in something observable in the browser, so the
  non-coder builder can confirm progress without reading code.
- **Seed script:** inserts a user and post to verify DB persistence early (Req-independent
  smoke test).
- **Taste check:** after two likes, assert the taste vector is non-empty and shifted toward
  liked content (Req 5.3).
- **Discovery check:** a user who liked a themed set sees similar content ranked up; a
  cold-start user still sees tag-relevant results (Req 6.1, 6.2).
- **No-ads invariant:** feed and discovery views contain no paid-placement constructs
  (Req 3.2, 6.3) — enforced by there being no such code path at all.

## Correctness Properties

### Property 1: No paid placement
For any feed or discovery view, no item is ordered or included because of payment. No code
path accepts payment-for-visibility; ranking depends only on recency (feed) or taste
similarity / tag weight (discovery).

**Validates: Requirements 3.2, 6.3**

### Property 2: Taste from own interactions only
A user's taste vector is a pure function of that same user's likes and searches. No other
user's or advertiser's data influences it.

**Validates: Requirements 5.2**

### Property 3: Learns within two interactions
After a user's second like or search, the taste vector is non-empty and its direction
reflects the interacted-with content.

**Validates: Requirements 5.3**

### Property 4: No partial posts
A Post row exists only if its image upload to Cloudinary succeeded. A failed upload leaves
no post record.

**Validates: Requirements 2.4**

### Property 5: Action resilience
A like, post, or search always succeeds from the user's perspective even when the embedding
API is unavailable, via the tag-weight fallback.

**Validates: Requirements 5.4**

### Property 6: Explainability
For any discovery item, the system can name the specific user interaction(s) that caused it
to surface.

**Validates: Requirements 6.4, 7.2**
