# JobTrack
A complete student-friendly full-stack job application tracker.

## Features
- Register, sign in and sign out using individual accounts.
- Add, edit, delete and search job applications.
- Track Saved, Applied, Interview, Offer and Rejected statuses.
- Store company, role, dates, job link and notes.
- Dashboard shows application counts and due follow-ups.
- Responsive desktop/mobile UI; actual persistent SQLite database.

## Technology
React + Vite (frontend), Express + Node.js (REST API), SQLite (database). Passwords are salted with scrypt; sessions use random tokens stored hashed in the database and HttpOnly cookies. Account-scoped queries prevent access to other users' data.

## Run it on your laptop
1. Install Node.js 24 LTS (Node >=22.13).
2. Extract the ZIP, open the extracted job-tracker folder in VS Code.
3. Run in the terminal:
   ```sh
   npm ci
   npm run build
   npm start
   ```
4. Open http://localhost:3000 and create an account. No database setup or API key needed.

For development use two terminals: `npm start` for the backend and `npm run dev` for Vite; open the URL Vite prints. For testing run `npm run build` then `npm test`.

## Understand the code
- `src/main.jsx`: React components, forms, dashboard, API calls.
- `src/style.css`: responsive styling.
- `server.mjs`: API routes, SQLite tables, account authentication and access checks.
- `test.mjs`: integration test for login, actual database CRUD, isolation and persistence.
- `data/tracker.sqlite`: auto-created on the first run; keep it private. Do not commit it.

## API
GET /api/me, POST /api/register, POST /api/login, POST /api/logout.
GET/POST /api/jobs, PATCH/DELETE /api/jobs/:id (all job endpoints require an active session).
The server is intended as a local portfolio project. For public production use HTTPS with COOKIE_SECURE=true and review rate limits, backups and email verification.

## Version 2 update: Professional dashboard
- Status distribution, interactive metric cards, application search and filters.
- Progress timeline automatically logs new applications and status changes. Older local rows retain their current status as an "Existing status" baseline; unknown past changes are not invented.
- Interview date/time, an agenda, and in-app upcoming/today/overdue follow-up reminders. Reminders appear when the app is open; they do not send emails or background notifications.
- Existing SQLite data stays in the original data/tracker.sqlite. Migration only adds a column and a table.

### Update an existing installation (preserve all local data)
1. Stop your running terminal with Ctrl+C.
2. Back up the original data folder separately.
3. Extract this ZIP and copy the contents of its job-tracker folder into your existing job-tracker folder. Replace source files when Windows asks. Do not delete or replace data/.
4. In VS Code terminal, run npm ci (only if node_modules is missing), npm run build, and npm start.
5. Open http://localhost:3000 and log in using your original local account.

### Hosted PostgreSQL mode (Supabase)
For a new Supabase project, apply supabase-schema.sql once. Copy cloud-config.example.json to cloud-config.json and fill in your project URL and publishable key, or set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in .env. Both local files are ignored. Never use a service role key.
Stop the local server (Ctrl+C). Run npm run build then npm run start:cloud. Open http://localhost:3000 and create a separate cloud account. If email confirmation is required, verify your email and then sign in. Do not reuse a password from any unrelated service.
SQLite account credentials and data are not automatically uploaded to the cloud. Keep your existing local data safely in place. Cloud mode uses Supabase Auth and PostgreSQL with per-user row policies, and the same React and Express interface. To return to local mode, stop the server and run npm start.
For deployment of the website itself, configure the Supabase email redirect/site URL to your deployed HTTPS domain, set COOKIE_SECURE=true, configure reliable transactional SMTP and review production security. The database is hosted; the Node website itself is still a local project.

## Version 3 · Match inbox

Sign in and open Match inbox above the dashboard. Choose **Upload résumé** for a text-based PDF (up to 20 pages), DOCX body text or UTF-8 TXT up to 5 MB. The browser reads the file locally and combines suggestions with existing skills for review. Check extraction order and removed formatting. For scans, use OCR first or paste plain text and select **Suggest skills from text**. Remove incidental or negated mentions and add relevant skills manually. Choose role keywords or comma-separated alternatives, a location or Pan India, remote preference, experience in years and an alert threshold. Select **Save profile & find jobs**. Search includes low-scoring jobs. Filters apply to new alerts and Search, leaving older decisions intact.

- Listings come from the [Ashby public posting API](https://developers.ashbyhq.com/docs/public-job-posting-api) for eight boards listed in discovery.mjs. This is a sample of the market. Only listed posts with official Ashby links appear. A missing board is reported separately. A previously saved listing may have closed.
- Matching compares the editable skill list with known terms and custom phrases in each title and description. Title and requirement sentence terms count twice. The percentage is matched weight divided by detected weight. It can include incidental mentions or miss synonyms. Experience uses the lowest detected years in experience-related sentences. Check location, eligibility, seniority, required credentials and employer restrictions manually.
- The client checks on sign-in with a saved profile, on profile save and every 30 minutes while open. Browser throttling may delay checks. A server cache holds public listings for 15 minutes. Browser polling pauses when closed. Optional cloud search continues separately. Browser storage holds the skill list, filters and notification decisions separately by origin and account. This storage is device-local and unencrypted. Use a private browser profile and one active tab. The clear button removes local preferences and alerts. Pasted text and unsaved drafts are held in memory. Download reviewed drafts outside the repository.
- Saved is a review queue. Apply on Ashby opens the official form. Review the employer rules and submit there yourself. Only choose **I applied** after submitting. Confirming uses today's local date and the existing jobs API to insert an Applied row or promote a Saved tracker row for the same Ashby URL. Later statuses are preserved. This is self-reporting without receipt verification. The link check cannot prevent simultaneous submissions across devices or recognize a manually entered job without its link.
- Tailor résumé creates a separate editable text draft with the target and overlapping keywords found in the source. Review source evidence, wording, ordering and accuracy. No AI service, automatic form submission or employer messaging is involved.
- Existing tracker tables are unchanged. Daily cloud search uses separate tables described below. Use the normal build and start commands for a fresh server. For a parallel Windows preview in a new PowerShell window use a free port and a separate build directory.

```powershell
npm.cmd run build -- --outDir dist-v3
$env:JOBTRACK_PREVIEW = "1"
$env:PORT = "3002"
npm.cmd run start:cloud
# Open http://127.0.0.1:3002
```

Run `npm test` for synthetic matching, tracking, isolation and upgrade checks. The tests do not contact employers.

## Daily search on Supabase

In cloud mode save the profile, verify the skills and filters shown under Daily background search, then select Enable daily search. The opt-in is separate from saving on the device. Use Update cloud search after editing, or Load cloud settings to restore them. Disable & delete cloud alerts removes the remote preference row and its notifications. Clearing local browser data does not opt out. No email or OS push is sent. The laptop can be off. Reopen JobTrack to see alerts, or use Refresh sync. The open tab polls cloud state every 15 minutes and also checks live listings separately.

The worker reads a maximum of five profiles per daily cycle, oldest check first. At larger scale additional profiles wait for another cycle. It ranks up to 100 matches per profile, deduplicates by owner and application link, and retains notifications for 90 days. The app loads the newest 500 records. Device-local history is separate. Saved skills, filters, job summaries and review states sync when enabled. Files, source résumé text and draft text stay in the browser. Do not enter contact or résumé text into skills and filters. No tracker database migration or account import is required.

### Server setup for a fresh project only

The existing JobTrack project is already configured. Do not rerun the initial migrations there.

1. Apply jobtrack-cloud/01.sql after substituting the target project reference for PROJECT_REF. Check schema permissions and run the rollback-only checks in jobtrack-cloud/verify.sql on a clean test instance.
2. Deploy jobtrack-cloud/index.js as jobtrack-daily with discovery.mjs and src/match.mjs beside it (flatten filenames). The function uses the Supabase-provided server environment only. Gateway JWT verification is disabled specifically for this worker because it authenticates requests with a random one-use ticket consumed by an atomic DELETE before reading profiles. Expiry is two minutes. No service key belongs in cron SQL or the UI.
3. Run SELECT jobtrack_internal.dispatch(true) as the database owner for a synthetic read-only feed probe. Check the returned request ID in net._http_response. Without a valid ticket POST must return 403.
4. Apply jobtrack-cloud/02.sql once. Confirm cron.job shows jobtrack-daily-v3 active at 03:30 UTC daily. Check cron.job_run_details for dispatch and the worker response for actual completion. With no opt-ins the job skips external requests. SQL cleanup still runs daily.
5. The existing Express cloud server serves /api/background. Future Vercel hosting must retain authenticated same-origin API routing and secure cookie settings. Nothing here deploys a website.

References: https://supabase.com/docs/guides/functions/schedule-functions and https://supabase.com/docs/guides/cron/quickstart.
