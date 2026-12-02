import type { Metadata, Viewport } from "next";
import "./globals.css";
import { cookies } from "next/headers";
import { PwaProvider } from "@/components/pwa-provider";
export const metadata: Metadata = {
  title: "SocialPlug · Votre espace social",
  description: "Votre gestionnaire personnel de réseaux sociaux.",
  applicationName: "SocialPlug",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/icons/socialplug.svg", type: "image/svg+xml" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
  appleWebApp: {
    capable: true,
    title: "SocialPlug",
    statusBarStyle: "default",
  },
};
export const viewport: Viewport = { themeColor: "#0866ff" };
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const theme = (await cookies()).get("socialplug_theme")?.value;
  return (
    <html lang="fr" className={theme === "dark" ? "dark" : undefined}>
      <body>
        <PwaProvider>{children}</PwaProvider>
      </body>
    </html>
  );
}
