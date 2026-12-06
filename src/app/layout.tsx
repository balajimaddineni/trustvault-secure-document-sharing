import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vaultline — Secure document sharing",
  description:
    "Share sensitive documents with private storage and owner-controlled access.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
