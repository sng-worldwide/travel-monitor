/* Travel Monitor settings. Fill these in from your Supabase project: Project Settings → API.
   The anon key is meant to be public; your data is protected by the database rules in supabase/schema.sql. */
window.TM_CONFIG = {
  supabaseUrl: "https://jselinreusirnwpmtwnt.supabase.co",
  supabaseAnonKey: "sb_publishable_CrvnyjwMCQTHRS3cWpzlsQ_gQhJfN3W",
  inviteOnly: true,        // only emails on your approved list (Supabase table allowed_emails) can sign up
  allowGuest: false,       // true shows "Try it without saving" to anyone who opens the site
  googleSignIn: false,     // true once you've turned on Google under Authentication → Providers
  readDocuments: true      // false hides travel document import (no Claude API costs)
};
/* libraries are served from this site, so nothing loads from third-party script hosts */
window.TM_ASSETS = { d3: "d3.min.js", topojson: "topojson-client.min.js", pdfBase: "./" };
