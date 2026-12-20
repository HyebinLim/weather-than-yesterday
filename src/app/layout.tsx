import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

export const metadata: Metadata = {
  title: "Weather than Yesterday",
  description: "어제보다 오늘, 체감 차이로 고르는 나만의 옷차림",
  applicationName: "Weather than Yesterday",
  appleWebApp: { capable: true, title: "어제보다", statusBarStyle: "default" },
  icons: { icon: "/icons/icon.svg", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6fa" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1120" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full font-sans">
        <div className="mx-auto min-h-dvh w-full max-w-md px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-10">
          {children}
        </div>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
