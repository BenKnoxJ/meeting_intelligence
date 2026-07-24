// The interface is white-label: name and accent come from config because
// this class of product ships in a customer's brand, not the vendor's.
// NEXT_PUBLIC_ values are inlined at build time, so a rebrand means a
// rebuild — fine for per-customer builds, worth knowing for runtime-env
// deploys.
export const BRAND = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME ?? "Meeting Intelligence",
  tagline: process.env.NEXT_PUBLIC_BRAND_TAGLINE ?? "Every answer cites its source.",
  accent: process.env.NEXT_PUBLIC_BRAND_ACCENT,
  accentDark: process.env.NEXT_PUBLIC_BRAND_ACCENT_DARK,
};
