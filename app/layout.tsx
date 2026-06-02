import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DCFD Front Desk (Demo)",
  description:
    "Demo AI front desk for families — instant answers grounded in the City of Albuquerque DCFD family handbook. Not a live childcare line.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Avenir Next is loaded + applied via globals.css (Brightwheel design system).
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
