// Human-friendly timestamps for the feed (Req 3.1).
//
// Turns a Date into a short, plain-language "how long ago" string like
// "just now", "5m ago", "3h ago", or "2d ago", falling back to an absolute
// calendar date for anything older than a week. This keeps the chronological
// feed readable without pulling in a date library (fewer moving parts).

/**
 * Format a timestamp as a friendly relative string.
 *
 * @param date  The post's createdAt.
 * @param now   The reference "now" (defaults to the current time). Passing this
 *              in keeps the function pure and easy to test.
 */
export function timeAgo(date: Date, now: Date = new Date()): string {
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  // Clock skew or a future date: treat as "just now" rather than a negative age.
  if (seconds < 45) return "just now";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;

  // Older than a week: show an absolute date, with the year when it differs.
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** A full, unambiguous timestamp for the `title`/`dateTime` attributes. */
export function fullTimestamp(date: Date): string {
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
