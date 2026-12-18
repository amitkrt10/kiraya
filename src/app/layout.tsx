import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kiraya — Rent, clearly managed",
  description: "A calm, clear space to manage your rental properties and stay in sync with tenants.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
