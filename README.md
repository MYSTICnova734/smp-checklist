# Samarpana checklists

Samarpana gives each domain a reusable checklist and turns the work recorded there into an editable handover guide. A club head sees all 14 normal domains, including **Military Relations**, and a private **Club Heads** checklist. It has the same workflow and appears in the consolidated handover guide. A domain head opens directly into their own checklist.

## Try it on Windows in two commands

Install [Node.js 24 LTS](https://nodejs.org/en/download) if needed. Extract the ZIP first. Open the folder containing this README and `package.json`, then open PowerShell in that folder. The first install needs internet.

```powershell
npm.cmd ci
npm.cmd run demo
```

1. Keep that window running. Open [http://127.0.0.1:4173](http://127.0.0.1:4173).
2. In the project folder, open **.private/demo-accounts.json** in Notepad. The first launch creates this private file with 15 synthetic passwords. Use `club_head` for the overview or `tech_head` for just Tech. Sign in using the listed full email address and password, not the username. The synthetic demo includes one head per normal domain; this is **not** the real account roster.
3. Add a task. Write what to do and how to do it, with one step per line. Keep dates in the **Deadline** field. Add a resource link if useful.
4. Check the task, then choose **Generate Report**. Click any task text in the preview to edit it. Choose **Download Word (.docx)**. The checklist stays unchanged.
5. Stop with **Ctrl+C**. Restart with `npm.cmd run demo`. The same folder retains the demo data. Sign in again after a restart.

The demo runs on this computer using embedded PostgreSQL (PGlite), local test sessions and the non-AI report path. It uses the same database policies and checklist UI. The demo data stays separate from Supabase. Use the setup below for shared accounts, multiple devices or AI.

## How heads use the shared app

| Action | Domain head | Club head |
| --- | --- | --- |
| View, add, edit, delete and complete tasks | Own domain | All domains and Club Heads |
| Generate a handover guide | Own domain | Any domain |
| Generate Consolidated Report | No | All 15 checklists in one Word file |

- **All**, **Pending** and **Completed** filter the checklist. Both states always appear in a guide. Empty domains remain in the consolidated guide.
- Completion records the signed-in head's profile name. The shared Club Heads account has one identity: it cannot distinguish which individual used it, and its AI report cooldown is shared. Unchecking clears it. A later edit by someone else keeps the original completion name. Refresh after another head saves a change.
- Checklist changes persist in PostgreSQL. Report edits live in the open preview. Download your copy before leaving. The guide has numbered headings, editable text, links and page numbers.
- Manage files and Drive sharing manually. Paste a link into notes if helpful. No files, proof, reminders, assignments or automatic reports are involved.

## Connect the club's Supabase project

Run commands in the project folder. If you already ran `npm.cmd ci`, the dependencies are installed.

1. Create a fresh [Supabase project](https://supabase.com/dashboard). In Authentication, enable email and password sign-in. Disable **Allow new users to sign up** and anonymous sign-ins. There is no registration screen. Accounts without an administrator-created profile cannot see club data.
2. In the Supabase SQL Editor, run [001_checklists.sql](supabase/migrations/001_checklists.sql), then [002_club_heads_checklist.sql](supabase/migrations/002_club_heads_checklist.sql), then [003_military_relations.sql](supabase/migrations/003_military_relations.sql), then [seed.sql](supabase/seed.sql). The seed adds the original 13 normal domains; migrations add Club Heads and Military Relations, for 15 total.
3. Copy the project's URL and **publishable key** from the project settings. Create the local configuration files once.

```powershell
Copy-Item .env.example .env.local
Copy-Item .dev.vars.example .dev.vars
New-Item -ItemType Directory -Force .private | Out-Null
notepad.exe .env.local
notepad.exe .dev.vars
notepad.exe .private\provision.env
```

Set these values. Save each file with its exact name. Avoid an extra `.txt` extension.

| Variable | Where to set it | Value |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | .env.local and Pages | Project URL such as `https://PROJECT.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | .env.local and Pages | Public project key, or a legacy anon key |
| `SUPABASE_URL` | .dev.vars and Pages | Same project URL |
| `SUPABASE_PUBLISHABLE_KEY` | .dev.vars and Pages | Same public project key |
| `SUPABASE_SERVICE_ROLE_KEY` | .private/provision.env on the administrator's computer only | Supabase secret key or legacy service role key |
| `LLM_API_KEY` | .dev.vars and Pages secret, optional | Provider credential |
| `LLM_BASE_URL` | .dev.vars and Pages, optional | HTTPS API root including any version path |
| `LLM_MODEL` | .dev.vars and Pages, optional | Exact provider model ID |

The provisioning file contains a single line. Replace the placeholder locally.

```dotenv
SUPABASE_SERVICE_ROLE_KEY=replace-with-admin-secret
```

Only public settings belong in variables starting with `VITE_`. Keep the admin key off Cloudflare. Never commit `.private`, `.env.local` or `.dev.vars`. The ZIP contains no reusable passwords or project keys.

**Existing Supabase project: do not rerun 001 or the seed.** First run [verify_readiness.sql](supabase/verify_readiness.sql) in SQL Editor. Expect 14 normal domains, one Club Heads row, one canonical Military Relations row and 15 total. If Military Relations is already correctly present, do not insert it again. If only Military Relations is missing, back up the database and review [003_military_relations.sql](supabase/migrations/003_military_relations.sql) before applying it. It preserves existing UUIDs and positions and aborts if a differently named/sluggified Military Relations entry exists. Re-run the read-only verification afterwards. Migration 002 is only required if the private checklist is not already installed. Never reinstall a populated database.

### Approved accounts and provisioning

The intended shared login is **samarpana@pes.edu** with role `club_head` and no domain assignment. Domain heads use their individual Gmail addresses. The reported production roster currently has 21 accounts and can grow; multiple heads may share a domain, but each account has one assigned domain. No public sign-up or invitation email is required for an already-provisioned account.

Copy the intentionally incomplete, non-runnable roster template:

```powershell
Copy-Item examples/account-roster.example.json .private/account-roster.json
notepad.exe .private/account-roster.json
```

Replace every placeholder with the approved username, exact profile display name, domain slug and full email. Include all existing approved profiles, matching their Auth UUID/email and role/domain; never guess or change their usernames. Set `pending: false` (or omit it) for email-ready heads; a head intentionally waiting for an email may have `pending: true` and `email: ""`. Add additional entries for multiple heads in a domain. The preview reports uncovered domains and pending emails. Do not provision placeholders.

```powershell
npm.cmd run provision
```

This is a genuinely read-only preview: no Auth or profile writes, no credential generation or file writes. It checks the existing profiles and Auth users, reports conflicts, and refuses to attach an unrelated existing Auth user. An existing manually provisioned profile with the correct Auth email, role and domain can be verified without its original password file. The private file, if present, must match this project and roster.

Only the project owner, after reviewing the output and backing up the database/private credentials, may run the next commands. Use the dedicated test project first. Do **not** use the production URL until explicitly authorized.

```powershell
$env:SMP_PROVISION_CONFIRM_PROJECT = 'https://YOUR-VERIFIED-TEST-PROJECT.supabase.co'
npm.cmd run provision -- --apply
Remove-Item Env:SMP_PROVISION_CONFIRM_PROJECT
```

If intentionally provisioning a partial roster with uncovered domains, the owner must additionally pass `--allow-incomplete` after reviewing the preview. The script saves newly generated passwords privately before the Auth write, then inserts profiles only. It never updates or resets existing accounts. An interrupted Auth-only account is recoverable only with a matching saved identity and proven password. If a crash leaves `.private/provision.lock`, verify no provisioning process is running before removing it manually. Do not run provisioners concurrently from different machines. If credentials are lost for an orphaned Auth-only user, stop and resolve ownership manually.

Keep the private credentials file access-controlled; it contains the initial passwords for accounts created by this script, not necessarily every existing account or their current passwords. Distribute new credentials privately or arrange a controlled password reset. Do not send reset emails to actual users during tests. The shared Club Heads login means completion attribution and cooldown are shared; use separate account design only if the club later approves that change.

### Start with Supabase

```powershell
npm.cmd run dev
```

Use the local address Vite prints, usually [http://127.0.0.1:5173](http://127.0.0.1:5173). This includes the same report handler used in Pages. Vite reads server settings from `.dev.vars` and can use the public project settings from `.env.local` when the two server-side Supabase entries are absent. Restart after configuration changes.

To build and run the Pages emulator instead, use `npm.cmd run pages:dev`. The default local URL is [http://127.0.0.1:8788](http://127.0.0.1:8788).

## Optional AI documentation

Leave the three LLM settings empty for a complete **Non-AI guide** with no model calls. To enable AI, use an OpenAI-compatible Chat Completions provider that supports JSON object output. For example, set `LLM_BASE_URL` to `https://openrouter.ai/api/v1` or `https://integrate.api.nvidia.com/v1`, then supply a key and a model ID available to your account. The handler appends `/chat/completions`. Check the model's price and quota first. Only choose a free model if the club wants zero provider spend.

A report click sends the domain ID, or a consolidated request, to the Pages Function. It validates the Supabase session and reloads allowed tasks under the caller's database permissions. Only domain names, temporary task references, titles and instruction lines go to the model. Notes and their links are attached locally to the guide structure. Keep sensitive content out of titles and instructions.

The model orders tasks and classifies the supplied lines as overview, preparation, instructions, checks or resources. The app accepts exactly one entry per task and a valid label per line. It uses the original text for all facts. This prevents invented instructions and links. The report query excludes the deadline field, status and completion identity. Dates typed into ordinary prose or added during editing can still appear, so keep dates in the separate field.

At most one AI request per user per minute is allowed. The limit is atomic across tabs and deployments sharing the same database. Requests exceeding 100 tasks or 32,000 input characters, empty lists, missing keys, errors, invalid output or an 18-second provider timeout use the labelled direct guide. No tasks are truncated. Downloading does not make another AI request.

## Tests and builds

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run pages:build
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

The automated browser test uses a separate local database under `.private/test` and resets only that test checklist. It does not touch the regular demo. If Chromium is already installed, set `$env:CHROMIUM_PATH` to the executable before running the browser test.

For a **dedicated Supabase test project** with the generated accounts, run `npm.cmd run test:live`. It signs in every account in the dedicated test credentials file, checks 15-checklist access, Military Relations reporting, and creates and removes a temporary task. Use controlled test identities (including Tech, Design and Military Relations); never use production credentials or send recovery mail to actual heads. To include the forbidden report requests, start the Pages emulator in another terminal and run the following.

```powershell
$env:SMP_TEST_PROJECT_URL = 'https://YOUR-VERIFIED-TEST-PROJECT.supabase.co'
$env:SMP_REPORT_URL = 'http://127.0.0.1:8788/api/report'
npm.cmd run test:live
Remove-Item Env:SMP_REPORT_URL
Remove-Item Env:SMP_TEST_PROJECT_URL
```

See [TEST-RESULTS.md](TEST-RESULTS.md) for the checks completed on this package.

## Publish to GitHub and Cloudflare Pages

Work on a feature branch of [MYSTICnova734/smp-checklist](https://github.com/MYSTICnova734/smp-checklist). Run all tests, review the exact diff, and obtain approval before pushing, merging or triggering production deployment. Never commit real environment files, private rosters or credentials.

1. In Cloudflare **Workers & Pages**, verify that this is a **Pages** project (not a Workers Builds integration), or create a **Pages** project with Git integration and connect this GitHub repository. Use `smp-checklist` as the name. If a different name is needed, match it in `wrangler.toml`.
2. Choose `main`, the repository root, build command `npm run build` and output directory `dist`. Use Node 24. The root `functions/api/report.ts` supplies the backend. Uploading only the static build would omit it.
3. Set the Pages values from the table in both the build and runtime environment as applicable. Add `LLM_API_KEY` as an encrypted secret if using a provider. Leave all three LLM entries blank for direct reports. Use a separate test project for previews or leave previews unconfigured.
4. Deploy and sign in once per role. Check a domain guide and the consolidated guide. The deployed endpoint at `/api/report` should reject an unsigned POST. If using a custom Supabase host, include it in the `connect-src` rule in `public/_headers` before building.
5. In Supabase Authentication → URL Configuration, set Site URL to the **verified production Pages origin** (do not guess it from the project name). Allow the exact production `/auth/callback` and `/auth/callback?type=recovery` URLs. If invitation links are deliberately used, allow `/auth/callback?type=invite` as well. For isolated test projects, add the exact local origins being used: `http://127.0.0.1:5173/auth/callback`, `http://127.0.0.1:5173/auth/callback?type=recovery`, and equivalents for the Pages emulator at port 8788. Add preview URLs only to the test project; avoid broad wildcards. The app uses `window.location.origin + '/auth/callback?type=recovery'`.
6. Verify password reset email delivery (use a controlled test address and configured SMTP if necessary). For a token-hash recovery template on the intended project's Site URL, the href is `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery`; the existing Continue screen verifies the token after the user clicks. Default recovery redirects are also supported by the callback parser. Confirm cross-device behavior, expiry and link reuse on a test project before production. The Site URL template always targets that project's Site URL; do not point test reset emails at production. Verify email/password provider and closed sign-ups; minimum password policy should agree with the frontend (at least eight characters).
7. Check current hosting and database allowances in the service dashboards. No paid plan or AI key is required to run the local demo. The app stores no documents or uploads.

## Maintenance map

| Path | Purpose |
| --- | --- |
| `src/` | React, Vite, TypeScript and Tailwind UI, Supabase client, Word export with docx |
| `supabase/` | PostgreSQL migration, row policies, completion trigger, report queries and domain seed |
| `shared/` | Shared types, section labels and validation |
| `functions/api/report.ts`, `server/report.ts` | Cloudflare route, authorization and provider integration |
| `scripts/` | Admin provisioning and the separate local demo |
| `tests/` | Database, report, browser and live integration tests |
| `public/`, `wrangler.toml` | Browser security headers, function routing and Pages configuration |

Keep domain slugs stable when renaming a domain. Use reviewed forward migrations for production metadata/schema changes; do not blindly reapply the base seed to existing production data. Back up the database before changes. To reuse checklists next year, download the final guides first, then reopen tasks and update deadlines. The system keeps current task state and downloaded guides, without an annual task history.

Further setup references include [Supabase Auth settings](https://supabase.com/docs/guides/auth/general-configuration), [Supabase keys](https://supabase.com/docs/guides/getting-started/api-keys), [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/) and [Pages configuration](https://developers.cloudflare.com/pages/functions/wrangler-configuration/).
