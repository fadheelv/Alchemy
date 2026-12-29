/** True only in the public demo build (VITE_DEMO=1), which never talks to Supabase or the AI server. */
export const IS_DEMO = import.meta.env.VITE_DEMO === "1";

/** The demo runs on made up data, so it carries the project's own name instead of the company's. */
export const BRAND = IS_DEMO ? "Alchemy" : "Kerry";

export const DEMO_EMAIL = "operator@demo.alchemy";
