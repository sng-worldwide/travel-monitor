# Travel Monitor

A visa and tax compliance tracker: Schengen 90/180 balance and stay planner, tax-year day counts for the countries that matter to you, a log of every trip, and a globe of where you've been.

It runs as a static site (GitHub Pages) with Supabase for sign-in and storage. Each person who signs in gets their own private trip list; the database rules stop anyone, signed in or not, from reading or changing someone else's rows. Reading travel documents with Claude is optional and runs through a Supabase Edge Function, so the Claude API key never reaches the browser.

## What's in here

| Path | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `adapter.js` | Connects the app to Supabase: sign-in, storage, live updates, document reading |
| `config.js` | **Your settings**: Supabase URL and anon key |
| `supabase.js`, `d3.min.js`, `topojson-client.min.js`, `pdf.min.js`, `pdf.worker.min.js` | Libraries served from this site, so nothing loads from third-party script hosts |
| `countries-110m.json`, `us-states-10m.json` | Map outlines for the globe |

## Set up (about 20 minutes)

### 1. Supabase project
1. Create a free account at https://supabase.com and a **New project**. Pick the region nearest you and save the database password somewhere safe.
2. **SQL Editor → New query**, paste all of `supabase/schema.sql`, **Run**. It's safe to run again later.
3. **Project Settings → API**: copy the **Project URL** and the **anon public** key.

### 2. Configure and publish on GitHub
1. Put the two values from step 1.3 into `config.js`.
2. Create a GitHub repository (public is fine: no secrets or trips are in these files) and upload every file in this folder. There are no subfolders.
3. **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, branch `main`, folder `/ (root)`, **Save**. After a minute the site is at `https://<your-username>.github.io/<repo-name>/`.

### 3. Sign-in links
In Supabase, **Authentication → URL Configuration**:
- **Site URL**: your GitHub Pages address from step 2.3
- **Redirect URLs**: add the same address

Email sign-in is on by default. Supabase's built-in email sender is limited to a few emails an hour, which is fine for you and a few friends; for more, add your own SMTP server under **Authentication → Emails**.


### 4. Reading travel documents with Claude (optional)
Skip this and the import section simply says it isn't set up; everything else works.
1. Create a key at https://console.anthropic.com (API usage is billed separately from a Claude subscription; add a little credit).
2. Install the Supabase CLI (https://supabase.com/docs/guides/cli), then in this folder:
   ```
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
   supabase functions deploy read-documents
   ```
   (You can also create the function in the dashboard under **Edge Functions** and paste `index.ts`.)
3. Optional secrets:
   - `ANTHROPIC_MODEL`: the Claude model to use (default `claude-sonnet-5-5`; a Haiku model is cheaper and fine for typed descriptions)
   - `DAILY_LIMIT`: document reads per person per day (default 40), counted on the server
   - `ALLOWED_ORIGIN`: your site address, e.g. `https://yourname.github.io`, so only your site can call the function

A typical read costs a few cents or less. Set a monthly spend limit in the Anthropic Console as a backstop.

### 5. Bring over your existing trips
Use the `travel-monitor-backup.json` file you were given (it is **not** in this folder, because it holds your travel history; don't commit it). Sign in on your new site, open **Trip Log**, scroll to the bottom of **Trips**, choose **Restore from backup** and pick the file. You can make a fresh backup any time with **Download backup**, in either copy of Travel Monitor.

## Day to day

- **Friends**: send them the link. Each signs in with their own email and starts with an empty tracker plus the "About you" questions.
- **Backups**: Supabase's free plan has no automatic backups. Use **Download backup** at the bottom of the Trip Log now and then, or upgrade to Pro for daily backups.
- **Free plan pause**: a free Supabase project pauses after a week without use. Open the Supabase dashboard and press **Restore**; nothing is lost.
- **Deleting an account**: Supabase → **Authentication → Users** → delete the user. Their trips are deleted with them.

## Security notes

- The anon key in `config.js` is designed to be public. Access is controlled by row-level security in `schema.sql`: every row carries its owner's user id, and every read and write must match the signed-in user.
- Each person is capped at 5,000 stored documents, and document reading at `DAILY_LIMIT` per day.
- The page sends a strict Content Security Policy: scripts only from this site, network calls only to Supabase.
- Never put the Anthropic key or the Supabase **service_role** key in any file in this repository.

A tracking aid, not legal or tax advice.
