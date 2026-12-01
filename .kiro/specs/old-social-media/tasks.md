# Implementation Plan: Old Social Media ("Veo")

## Overview

This plan turns the design into incremental coding steps for a single Next.js (TypeScript,
App Router) app. Each step builds on the previous one and ends by wiring new code into the
running app, so nothing is orphaned. Work proceeds shell-first (skeleton, database, real
sign-in), then posting and the feed, then the taste engine and Discovery "museum" (the
differentiator), then profiles and the anti-ad story, with live deployment and search as a
stretch. External service setup (Google, Cloudinary, embedding API, Neon Postgres) is
folded into the task that first needs it, with every key tracked in KEYS.md.

Property-based tests cover the six correctness properties in the design. Test sub-tasks are
marked optional with `*`; core implementation sub-tasks are never optional.

## Tasks

- [x] 1. Project skeleton and the keys checklist
  - Scaffold a Next.js app (TypeScript, App Router) that serves a placeholder home page.
  - Add Prisma and the Cloudinary and NextAuth dependencies (schema/config defined later).
  - Create a single `.env.local` template naming every required key, left blank.
  - Write KEYS.md mapping each key to the account it comes from, with click-by-click steps.
  - Verify `npm run dev` serves a page and the app can read an env var.
  - _Requirements: 1.1, 2.1, 5.1, 8.1_

- [x] 2. Database and core data model
  - [x] 2.1 Define the Prisma schema and connect to hosted Postgres
    - Define User, Post, Like, Comment, Follow, UserTaste models per the design ER diagram.
    - Store Post.embedding and UserTaste.vector as float arrays and UserTaste.tagWeights as JSON.
    - Include click-by-click steps to create a Neon Postgres database and get the connection string.
    - Run the first migration against the hosted database and generate the Prisma client.
    - _Requirements: 2.1, 3.1, 4.1, 4.2, 4.3, 5.1_

  - [x] 2.2 Add a seed script and verify persistence
    - Insert one user and one post, then read them back to confirm round-trip persistence.
    - _Requirements: 2.1, 3.1_

- [x] 3. Google sign-in (real OAuth)
  - [x] 3.1 Configure Auth.js with Google and the Prisma adapter
    - Generate AUTH_SECRET; create `auth.ts` and `app/api/auth/[...nextauth]/route.ts`.
    - Add the Google provider and Prisma adapter; create the User on first sign-in, retrieve it after.
    - Include click-by-click Google Cloud Console steps and the exact redirect URL.
    - Expose a session helper for server components and route handlers.
    - _Requirements: 1.1, 1.2, 1.3_

  - [x] 3.2 Wire sign-in/sign-out UI and a dev-only fallback
    - Show signed-in name/avatar, persist across refresh, and support sign-out.
    - Add a development-only test-user sign-in path, hidden in normal use.
    - _Requirements: 1.2, 1.3, 1.4_

- [x] 4. Upload a photo with a retro filter (Cloudinary)
  - [x] 4.1 Build the upload form and Cloudinary server route
    - Build an upload form (client component): image, filter choice, caption, tags.
    - Include click-by-click Cloudinary account + three-keys setup steps.
    - Upload to Cloudinary with the selected transformation; persist a Post with the filtered URL, caption, and tags.
    - On failure, inform the user and create no partial Post row.
    - _Requirements: 2.1, 2.2, 2.3, 2.4_

  - [x]* 4.2 Write property test for no partial posts
    - **Property 4: No partial posts**
    - **Validates: Requirements 2.4**

- [x] 5. The chronological home feed
  - Render posts newest-first with image, author, caption, and timestamp, in an ad-free layout.
  - Include no advertising or paid-placement constructs anywhere in the feed path.
  - _Requirements: 3.1, 3.2_

- [x] 6. Light social: likes, comments, follows
  - [x] 6.1 Implement likes, comments, and follows
    - Implement like/unlike with persisted counts.
    - Implement comment create and display with author.
    - Implement follow/unfollow with updated follower counts.
    - Add a "people you follow" feed filter restricting to the follow graph.
    - _Requirements: 3.3, 4.1, 4.2, 4.3_

  - [x]* 6.2 Write unit tests for social actions
    - Test like/unlike toggling, comment creation, and follow/unfollow count updates.
    - _Requirements: 4.1, 4.2, 4.3_

- [x] 7. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Fingerprints and the taste profile
  - [x] 8.1 Generate post embeddings on creation
    - On Post creation, generate and store a post embedding from caption + tags.
    - Include click-by-click embedding-API key setup steps.
    - Add a tag-only fallback when the embedding API is unavailable, so post creation still succeeds.
    - _Requirements: 5.1, 5.4_

  - [x] 8.2 Maintain the per-user taste profile
    - Maintain a UserTaste row per user: running-average taste vector plus tag weights.
    - Update the taste vector and tag weights on like and on search, using only that user's interactions.
    - Fall back to tag-weight updates when the embedding API is unavailable.
    - _Requirements: 5.2, 5.3, 5.4_

  - [x]* 8.3 Write property test for taste from own interactions only
    - **Property 2: Taste from own interactions only**
    - **Validates: Requirements 5.2**

  - [x]* 8.4 Write property test for learning within two interactions
    - **Property 3: Learns within two interactions**
    - **Validates: Requirements 5.3**

  - [x]* 8.5 Write property test for action resilience
    - **Property 5: Action resilience**
    - **Validates: Requirements 5.4**

- [x] 9. The Discovery "museum"
  - [x] 9.1 Rank and render the Discovery grid
    - Rank public posts by cosine similarity between the user's taste vector and post embeddings.
    - Use tag-weight ranking for cold-start users.
    - Render a Pinterest-style masonry grid with no paid placement or products.
    - _Requirements: 6.1, 6.2, 6.3_

  - [x] 9.2 Implement per-item explainability
    - For each Discovery item, record and expose the interaction(s) that caused it to surface.
    - _Requirements: 6.4_

  - [x]* 9.3 Write property test for no paid placement
    - **Property 1: No paid placement**
    - **Validates: Requirements 3.2, 6.3**

  - [x]* 9.4 Write property test for explainability
    - **Property 6: Explainability**
    - **Validates: Requirements 6.4, 7.2**

- [x] 10. Profiles and the anti-ad story
  - Build profile pages: the user's post grid and follower/following counts.
  - Add a reusable "Why this? / No ads, ever" panel explaining each Discovery item.
  - Apply a consistent retro visual identity and friendly empty states across screens.
  - _Requirements: 6.4, 7.1, 7.2, 7.3_

- [x] 11. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 12. Stretch: live deployment and search
  - [x] 12.1 Add tag/caption search that feeds the taste profile
    - Add search over tags and captions that returns matching posts.
    - Feed each search into the user's taste profile, reusing the taste-update path.
    - _Requirements: 8.2_

  - [x] 12.2 Deploy to Vercel and wire production keys
    - Deploy to Vercel; add the production OAuth redirect URL; move keys to Vercel env.
    - Verify the public URL works end-to-end.
    - _Requirements: 8.1_

## Notes

- Tasks marked with `*` are optional (property tests and unit tests) and can be skipped for
  a faster MVP; core sub-tasks are never optional.
- Each task references specific requirement clauses for traceability.
- Property tests map directly to the six correctness properties in design.md and are placed
  next to the code they validate so errors surface early. Property 6 validates both the
  Discovery explainability (6.4) and the anti-ad "Why this?" story (7.2).
- Checkpoints (tasks 7 and 11) ensure incremental validation at natural breaks.
- External service setup (Neon, Google, Cloudinary, embedding API) is folded into the task
  that first needs it, with all keys tracked in KEYS.md; fallbacks keep a live demo resilient.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "3.1"] },
    { "id": 3, "tasks": ["3.2", "4.1"] },
    { "id": 4, "tasks": ["4.2", "5"] },
    { "id": 5, "tasks": ["6.1"] },
    { "id": 6, "tasks": ["6.2"] },
    { "id": 7, "tasks": ["7"] },
    { "id": 8, "tasks": ["8.1"] },
    { "id": 9, "tasks": ["8.2"] },
    { "id": 10, "tasks": ["8.3", "8.4", "8.5"] },
    { "id": 11, "tasks": ["9.1"] },
    { "id": 12, "tasks": ["9.2"] },
    { "id": 13, "tasks": ["9.3", "9.4"] },
    { "id": 14, "tasks": ["10"] },
    { "id": 15, "tasks": ["11"] },
    { "id": 16, "tasks": ["12.1"] },
    { "id": 17, "tasks": ["12.2"] }
  ]
}
```
