import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Marca Plexo Consulting (igual que plexoconsulting.com)
        navy: { DEFAULT: "#1a365d", 700: "#0f2440", 50: "#EEF2F7", 100: "#D5DEEA" },
        gold: { DEFAULT: "#c8a84e", 600: "#b08f36" },
        amberx: "#c8a84e",
      },
      fontFamily: { sans: ["Inter", '"Segoe UI"', "Arial", "sans-serif"], display: ['"Space Grotesk"', "Inter", "sans-serif"] },
    },
  },
  plugins: [],
} satisfies Config;
