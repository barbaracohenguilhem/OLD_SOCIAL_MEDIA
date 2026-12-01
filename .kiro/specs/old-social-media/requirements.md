# Requirements Document

## Introduction

A photo-sharing social app that recreates the 2010 Instagram essence: people posting
pictures and genuinely connecting worldwide, with zero ads and zero paid placement.
Its distinguishing feature is a discovery system that works *for the user* — a
Pinterest-style "museum of your taste" that learns from real interactions (likes,
searches) after as few as two interactions, never from who paid. Built as a real,
deployable product with Google sign-in, Cloudinary image hosting, and hosted
embeddings for discovery.

## Glossary

- **Taste vector**: a numeric fingerprint of a user's interests, computed as the running
  average of the embedding vectors of content they have liked or searched.
- **Post embedding**: a numeric fingerprint of a post, generated from its caption + tags.
- **Cold start**: the state of a brand-new user with no interactions yet; discovery uses
  tag weights until embeddings accumulate.
- **Paid placement**: showing content because someone paid for visibility. Explicitly
  forbidden in this product.

## Requirements

### Requirement 1: Real account sign-in
**User Story:** As a visitor, I want to sign in with my Google account, so that I have a
real identity and my posts and interactions persist.

#### Acceptance Criteria
1. WHEN a visitor chooses "Sign in with Google" THEN the system SHALL authenticate via
   Google OAuth and create or retrieve the matching user record.
2. WHEN a user is signed in THEN the system SHALL display their name and avatar and keep
   the session across page refreshes.
3. WHEN a user signs out THEN the system SHALL clear the session.
4. IF Google OAuth is unavailable in a development environment THEN the system SHALL
   provide a development-only test-user sign-in path that does not appear in normal use.

### Requirement 2: Post a photo with a retro filter
**User Story:** As a user, I want to upload a photo with a retro filter, a caption, and
tags, so that I can share my art and moments.

#### Acceptance Criteria
1. WHEN a user submits the upload form with an image THEN the system SHALL store the image
   in Cloudinary and create a post record referencing the stored image URL.
2. WHEN a user selects a retro filter THEN the system SHALL apply it via Cloudinary
   transformation and persist the filtered image URL.
3. WHEN a user adds a caption and tags THEN the system SHALL persist them with the post.
4. IF the upload fails THEN the system SHALL inform the user and SHALL NOT create a
   partial post record.

### Requirement 3: Chronological home feed
**User Story:** As a user, I want a clean chronological feed of photos, so that I see what
people shared without an engagement-maximizing algorithm.

#### Acceptance Criteria
1. WHEN a user opens the home feed THEN the system SHALL display posts newest-first with
   image, author, caption, and timestamp.
2. WHEN the feed renders THEN the system SHALL NOT display any advertising or paid
   placement.
3. WHEN a user chooses "people you follow" THEN the system SHALL restrict the feed to
   posts from followed users.

### Requirement 4: Light social: likes, comments, follows
**User Story:** As a user, I want to like, comment, and follow, so that connection is
visible and reciprocal.

#### Acceptance Criteria
1. WHEN a user likes or unlikes a post THEN the system SHALL persist the change and update
   the like count.
2. WHEN a user comments on a post THEN the system SHALL persist and display the comment
   with its author.
3. WHEN a user follows or unfollows another user THEN the system SHALL persist the change
   and update follower counts.

### Requirement 5: Taste profile that learns fast
**User Story:** As a user, I want the app to learn what I like from my own interactions,
so that discovery reflects my genuine taste rather than advertisers' interests.

#### Acceptance Criteria
1. WHEN a post is created THEN the system SHALL generate and store a post embedding from
   its caption and tags.
2. WHEN a user likes a post or performs a search THEN the system SHALL update that user's
   taste vector and tag weights.
3. WHEN a user has made at least two interactions THEN the system SHALL have a non-empty
   taste vector that measurably reflects the interacted-with content.
4. IF the embedding service is unavailable THEN the system SHALL fall back to tag-weight
   ranking without failing the user action.

### Requirement 6: Discovery "museum"
**User Story:** As a user, I want a Pinterest-style discovery grid that reflects my taste,
so that I can explore the world's photos through what genuinely interests me.

#### Acceptance Criteria
1. WHEN a user opens Discovery THEN the system SHALL display a grid of public posts ranked
   by closeness between their taste vector and each post's embedding.
2. WHEN a user is in cold start THEN the system SHALL rank by tag weights so results are
   still relevant.
3. WHEN Discovery renders THEN the system SHALL NOT include any paid placement or
   product-to-buy content.
4. WHEN a user views a Discovery item THEN the system SHALL be able to explain in plain
   language which of the user's interactions caused it to surface.

### Requirement 7: Profiles and the anti-ad story
**User Story:** As a user, I want profile pages and a clear statement of why I see what I
see, so that the app's honesty is visible.

#### Acceptance Criteria
1. WHEN a user opens a profile THEN the system SHALL show that user's posts grid and
   follower/following counts.
2. WHEN a Discovery item is shown THEN the system SHALL offer a "Why this?" explanation and
   state that no one paid for the placement.
3. WHEN any screen renders THEN the visual identity SHALL be consistent and ad-free.

### Requirement 8: (stretch) Live deployment and search
**User Story:** As a user, I want the app live at a real URL with search, so that it is a
real product others can try.

#### Acceptance Criteria
1. WHEN the app is deployed THEN the system SHALL be reachable at a public URL and function
   end-to-end.
2. WHEN a user searches a term THEN the system SHALL return matching posts and SHALL feed
   the search into the user's taste profile.
