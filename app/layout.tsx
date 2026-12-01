import type { Metadata } from "next";
import "./globals.css";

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
      <body>{children}</body>
    </html>
  );
}
