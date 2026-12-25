import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "./globals.css";
import "./style.css";
import "./family-controls.css";
import type { ReactNode } from "react";
export const metadata = { title: "Neander Performance Reviews" };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
