import type { Metadata, Viewport } from "next";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { AssistantFab } from "@/components/AssistantFab";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SmartDine · Reserve, pre-order and dine smarter", template: "%s · SmartDine" },
  description: "Restaurant reservations with live table availability, pre-ordering, personalised recommendations and partner analytics.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#faf5ef",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" suppressHydrationWarning>
      <body>
        <SiteHeader />
        {children}
        <SiteFooter />
        <AssistantFab />
      </body>
    </html>
  );
}
