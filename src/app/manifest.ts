import type { MetadataRoute } from "next";

/**
 * Install metadata for the hosted Averidi Dashboard.
 *
 * The manifest is served beneath Next.js basePath (/dashboard/app). Relative
 * start_url, scope and icon paths therefore stay inside the Dashboard route.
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
        src: "brand/android-chrome-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "brand/android-chrome-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
    categories: ["business", "productivity"],
    prefer_related_applications: false,
  };
}
