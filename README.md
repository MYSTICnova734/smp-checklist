# Samarpana checklists

Samarpana gives each domain a reusable checklist and turns the work recorded there into an editable handover guide. A club head sees all 13 domains and a private **Club Heads** checklist. It has the same workflow and appears in the consolidated handover guide. A domain head opens directly into their own checklist.

## Try it on Windows in two commands

Install [Node.js 24 LTS](https://nodejs.org/en/download) if needed. Extract the ZIP first. Open the folder containing this README and `package.json`, then open PowerShell in that folder. The first install needs internet.

```powershell
npm.cmd ci
npm.cmd run demo
```

1. Keep that window running. Open [http://127.0.0.1:4173](http://127.0.0.1:4173).
2. In the project folder, open **.private/demo-accounts.json** in Notepad. The first launch creates this private file with 14 fresh passwords. Use `club_head` for the overview or `tech_head` for just Tech. Either the username or the listed email works.
3. Add a task. Write what to do and how to do it, with one step per line. Keep dates in the **Deadline** field. Add a resource link if useful.
4. Check the task, then choose **Generate Report**. Click any task text in the preview to edit it. Choose **Download Word (.docx)**. The checklist stays unchanged.
5. Stop with **Ctrl+C**. Restart with `npm.cmd run demo`. The same folder retains the demo data. Sign in again after a restart.

The demo runs on this computer using embedded PostgreSQL (PGlite), local test sessions and the non-AI report path. It uses the same database policies and checklist UI. The demo data stays separate from Supabase. Use the setup below for shared accounts, multiple devices or AI.

## How heads use the shared app

| Action | Domain head | Club head |
| --- | --- | --- |
| View, add, edit, delete and complete tasks | Own domain | All domains and Club Heads |
| Generate a handover guide | Own domain | Any domain |
| Generate Consolidated Report | No | All 14 checklists in one Word file |

- **All**, **Pending** and **Completed** filter the checklist. Both states always appear in a guide. Empty domains remain in the consolidated guide.
- Completion records the signed-in head's profile name. Unchecking clears it. A later edit by someone else keeps the original completion name. Refresh after another head saves a change.
- Checklist changes persist in PostgreSQL. Report edits live in the open preview. Download your copy before leaving. The guide has numbered headings, editable text, links and page numbers.
- Manage files and Drive sharing manually. Paste a link into notes if helpful. No files, proof, reminders, assignments or automatic reports are involved.

## Connect the club's Supabase project

Run commands in the project folder. If you already ran `npm.cmd ci`, the dependencies are installed.

1. Create a fresh [Supabase project](https://supabase.com/dashboard). In Authentication, enable email and password sign-in. Disable **Allow new users to sign up** and anonymous sign-ins. There is no registration screen. Accounts without an administrator-created profile cannot see club data.
2. In the Supabase SQL Editor, run [001_checklists.sql](supabase/migrations/001_checklists.sql), then [002_club_heads_checklist.sql](supabase/migrations/002_club_heads_checklist.sql), then [seed.sql](supabase/seed.sql). The seed adds 13 domains. Migration 002 adds the private Club Heads checklist.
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
| `VITE_LOGIN_DOMAIN` | .env.local and Pages | Email suffix without @. Defaults to `heads.example.org` for testing |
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

**Upgrading an existing Supabase project.** Run only [002_club_heads_checklist.sql](supabase/migrations/002_club_heads_checklist.sql) in the SQL Editor. It preserves existing tasks and accounts. Heads can use the new checklist with their current logins.

### Provision the 14 accounts

```powershell
npm.cmd run provision
notepad.exe .private\supabase-accounts.json
```

The script reads the domain slugs, creates one club head and one head per domain, and creates their profiles. It generates distinct random passwords, stores them privately before the first API call, and never prints passwords. A rerun with the same file skips existing profiles. Keep the file if setup is interrupted. Do not substitute the demo file.

Each username maps to an email such as `tech_head@heads.example.org`. Set a suffix controlled by the club before provisioning real accounts. Keep the same suffix in the deployed app. The script confirms temporary test emails without sending mail. Only give each person their own login. The credentials file contains plaintext passwords, so restrict the folder to the administrator and store credentials in a password manager. Remove the provisioning secret from the computer when finished.

Initially each head has a role-based display name such as **Tech Head**. To use a person's name, the project owner can run the following in the SQL Editor after replacing the example.

```sql
update public.profiles set display_name = 'Name of the current head'
where username = 'tech_head';
```

Previous completions retain the name recorded at the time. For annual handovers, rotate credentials in Supabase Auth and revoke outgoing sessions. The generated file only contains the original temporary passwords. If it is lost, recover it from the administrator's backup or reset the relevant passwords in Supabase.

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

For a **dedicated Supabase test project** with the generated accounts, run `npm.cmd run test:live`. It signs in all 14 users, checks database permissions and creates and removes a temporary task. To include the forbidden report requests, start the Pages emulator in another terminal and run the following.

```powershell
$env:SMP_REPORT_URL = 'http://127.0.0.1:8788/api/report'
npm.cmd run test:live
Remove-Item Env:SMP_REPORT_URL
```

See [TEST-RESULTS.md](TEST-RESULTS.md) for the checks completed on this package.

## Publish to GitHub and Cloudflare Pages

The source is prepared for [MYSTICnova734/smp-checklist](https://github.com/MYSTICnova734/smp-checklist). The ZIP excludes Git history. If that repository is still empty, use these commands in the extracted project folder. If it has since changed, clone it first and review the differences before copying the source into your checkout.

```powershell
git init -b main
git remote add origin https://github.com/MYSTICnova734/smp-checklist.git
git add .
git diff --cached --name-only
```

Confirm that the list contains only source, tests, examples and documentation. The private files must be absent.

```powershell
git commit -m "Add Samarpana checklists and editable handover guides"
git push -u origin main
```

1. In Cloudflare **Workers & Pages**, create a **Pages** project with Git integration and connect this GitHub repository. Use `smp-checklist` as the name. If a different name is needed, match it in `wrangler.toml`.
2. Choose `main`, the repository root, build command `npm run build` and output directory `dist`. Use Node 24. The root `functions/api/report.ts` supplies the backend. Uploading only the static build would omit it.
3. Set the Pages values from the table in both the build and runtime environment as applicable. Add `LLM_API_KEY` as an encrypted secret if using a provider. Leave all three LLM entries blank for direct reports. Use a separate test project for previews or leave previews unconfigured.
4. Deploy and sign in once per role. Check a domain guide and the consolidated guide. The deployed endpoint at `/api/report` should reject an unsigned POST. If using a custom Supabase host, include it in the `connect-src` rule in `public/_headers` before building.
5. Check current hosting and database allowances in the service dashboards. No paid plan or AI key is required to run the local demo. The app stores no documents or uploads.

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

Keep domain slugs stable when renaming a domain. Update the seed and reapply it for changes to display names or order. Create a new migration for schema changes. Back up the database before changes. To reuse checklists next year, download the final guides first, then reopen tasks and update deadlines. The system keeps current task state and downloaded guides, without an annual task history.

Further setup references include [Supabase Auth settings](https://supabase.com/docs/guides/auth/general-configuration), [Supabase keys](https://supabase.com/docs/guides/getting-started/api-keys), [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security), [Cloudflare Pages Functions](https://developers.cloudflare.com/pages/functions/) and [Pages configuration](https://developers.cloudflare.com/pages/functions/wrangler-configuration/).
