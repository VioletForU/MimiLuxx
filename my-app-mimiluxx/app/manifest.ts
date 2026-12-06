import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MimiLuxx",
    short_name: "MimiLuxx",
    description: "Sync your people, drive your mission.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#E8EAEF",
    theme_color: "#E5252A",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}