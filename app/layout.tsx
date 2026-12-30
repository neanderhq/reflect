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
export const metadata = { title: "Neander Performance Reviews" };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body><PageIdentity product="Neander Performance Reviews" />{children}</body></html>;
}
