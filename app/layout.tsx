import type { Metadata } from "next";
import "./globals.css";
import AuthButtons from "./AuthButtons";

export const metadata: Metadata = {
  title: "Veo — Old Social Media",
  description: "Photo sharing the way it used to be. No ads, ever.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        {/*
          Global header. The sign-in / sign-out UI (AuthButtons) lives here so it
          is visible on every page, including the home page (Task 3.2). Because
          AuthButtons reads the database-backed session on the server, the
          signed-in state persists across refreshes.
        */}
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "1rem",
            padding: "0.9rem 1.5rem",
            borderBottom: "1px solid #eee",
            fontFamily: "system-ui, sans-serif",
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: "1.25rem" }}>
            <a
              href="/"
              style={{
                fontWeight: 800,
                fontSize: "1.25rem",
                color: "#2b2440",
                textDecoration: "none",
                letterSpacing: "-0.01em",
              }}
            >
              Veo
            </a>
            {/* Discovery is reachable from every page via the header (Task 9.1). */}
            <a
              href="/discover"
              style={{
                fontWeight: 600,
                fontSize: "0.95rem",
                color: "#8a5a2b",
                textDecoration: "none",
              }}
            >
              Discover
            </a>
            {/* Search is reachable from every page via the header (Task 12.1). */}
            <a
              href="/search"
              style={{
                fontWeight: 600,
                fontSize: "0.95rem",
                color: "#8a5a2b",
                textDecoration: "none",
              }}
            >
              Search
            </a>
          </div>
          <AuthButtons />
        </header>
        {children}
      </body>
    </html>
  );
}
