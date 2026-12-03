import type { Metadata, Viewport } from "next";
import { schoolName } from "@/lib/domain";
import "./globals.css";
export const metadata: Metadata = {
  title: `${schoolName} · QR Attendance`,
  description: `Student Time In and Time Out for ${schoolName}`,
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
