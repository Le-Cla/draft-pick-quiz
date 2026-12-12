import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Draft Pick Quiz — 17Lands MTG Limited Trainer",
  description:
    "Test your MTG Limited intuition with Higher/Lower and an accurate 8-seat Draft Simulator powered by 17Lands, Scryfall, and MTGJSON.",
};

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var saved = localStorage.getItem('dpq-theme');
    if (saved === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
  } catch (e) {
    document.documentElement.classList.add('dark');
  }
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className="dark">
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased transition-colors duration-200">
        {children}
      </body>
    </html>
  );
}
