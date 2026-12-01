import type { MetadataRoute } from "next";

/**
 * Install metadata for the hosted Averidi Dashboard.
 *
 * Relative start_url, scope, and icon paths resolve from this manifest URL,
 * keeping the PWA inside Next.js basePath (/dashboard/app) without duplicating
 * that deployment prefix in multiple places.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "./",
    name: "Averidi Dashboard",
    short_name: "Averidi",
    description: "Averidi Dashboard — business analytics and reporting.",
    start_url: "./",
    scope: "./",
    display: "standalone",
    orientation: "any",
    background_color: "#f7f9fc",
    theme_color: "#174f76",
    icons: [
      {
        src: "brand/averidi-pwa-icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "brand/averidi-pwa-icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
    categories: ["business", "productivity"],
    prefer_related_applications: false,
  };
}
