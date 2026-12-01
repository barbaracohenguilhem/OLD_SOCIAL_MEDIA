/**
 * Seed script for Veo ("Old Social Media").
 *
 * Purpose (Task 2.2): insert one User and one Post referencing that user, then
 * read both back to confirm round-trip persistence against the hosted Postgres
 * database.
 *
 * Run it with:  npm run db:seed
 * (that npm script loads .env.local so DATABASE_URL is available).
 *
 * This script is idempotent: it upserts the demo user by email and reuses /
 * creates a single demo post, so you can run it repeatedly without hitting
 * unique-constraint errors.
 *
 * Requirements: 2.1 (post persists referencing a stored image URL),
 * 3.1 (feed reads posts back with image, author, caption, timestamp).
 */

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEMO_EMAIL = "seed-demo@veo.example";
const DEMO_CAPTION = "First light — golden hour over the rooftops.";

async function main() {
  console.log("Seeding Veo demo data...\n");

  // --- 1. Insert (or reuse) one user ---------------------------------------
  const user = await prisma.user.upsert({
    where: { email: DEMO_EMAIL },
    update: {},
    create: {
      name: "Seed Demo User",
      email: DEMO_EMAIL,
      image: "https://example.com/avatar/seed-demo.png",
    },
  });
  console.log(`Inserted user:  ${user.id}  (${user.email})`);

  // --- 2. Insert one post referencing that user ----------------------------
  // Reuse an existing demo post if one is already present, so re-runs stay
  // idempotent (Post has no natural unique key to upsert on).
  const existingPost = await prisma.post.findFirst({
    where: { authorId: user.id, caption: DEMO_CAPTION },
  });

  const post =
    existingPost ??
    (await prisma.post.create({
      data: {
        authorId: user.id,
        imageUrl:
          "https://res.cloudinary.com/demo/image/upload/sample.jpg",
        caption: DEMO_CAPTION,
        tags: ["sunrise", "rooftops", "goldenhour"],
        embedding: [], // filled by the taste engine in Task 8
      },
    }));
  console.log(`Inserted post:  ${post.id}  (author ${post.authorId})`);

  // --- 3. Read both back and confirm the round-trip ------------------------
  const readBack = await prisma.post.findUnique({
    where: { id: post.id },
    include: { author: true },
  });

  if (!readBack) {
    throw new Error(
      "Round-trip FAILED: the post could not be read back after writing."
    );
  }
  if (!readBack.author || readBack.author.id !== user.id) {
    throw new Error(
      "Round-trip FAILED: the post's author relation did not resolve to the seeded user."
    );
  }
  if (readBack.caption !== DEMO_CAPTION) {
    throw new Error(
      `Round-trip FAILED: caption mismatch (got "${readBack.caption}").`
    );
  }

  console.log("\nRound-trip verified:");
  console.log(`  post ${readBack.id}`);
  console.log(`  by   ${readBack.author.name} <${readBack.author.email}>`);
  console.log(`  cap  "${readBack.caption}"`);
  console.log(`  tags [${readBack.tags.join(", ")}]`);
  console.log(`  at   ${readBack.createdAt.toISOString()}`);
  console.log("\nSeed complete. Write + read round-trip confirmed. ✅");
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    console.error("\nSeed failed:");
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
