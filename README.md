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
