import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "./globals.css";
import "./style.css";
import "./family-controls.css";
import type { ReactNode } from "react";
import "./house/motion.css";
import "./house/standard.css";
import "./house/bridge.css";
import { themeScript } from "./house/theme";
import { PageIdentity } from "./house/page-identity";
export const metadata = { icons: { icon: [{ url: "/product-mark.svg?v=1703ea174cae", sizes: "any", type: "image/svg+xml" }, { url: "/product-mark-16.png?v=1703ea174cae", sizes: "16x16", type: "image/png" }, { url: "/product-mark-32.png?v=1703ea174cae", sizes: "32x32", type: "image/png" }, { url: "/product-mark-48.png?v=1703ea174cae", sizes: "48x48", type: "image/png" }], apple: [{ url: "/product-mark-180.png?v=1703ea174cae", sizes: "180x180", type: "image/png" }] }, title: "Neander Performance Reviews" };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body><PageIdentity product="Neander Performance Reviews" />{children}</body></html>;
}
