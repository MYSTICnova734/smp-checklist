# Verification report — PR #3 compatibility follow-up

**2026-12-21** — isolated checkout of PR #3 head `6024502c7537305c4b0bea7541f6a0152ea61f54`. The following is current evidence; the old report below is retained only as history.

| Command or check | Actual result |
| --- | --- |
| Node / npm | Node 24.24.0 / npm 11.21.3 |
| npm ci | Installed 178 packages |
| Original PR npm test | 24 passed |
| Updated npm test | 33 passed, 0 failed |
| npm run build | TypeScript and Vite passed |
| npm run pages:build | Compiled Worker successfully |
| Auth browser test | Passed: full email login, recovery, reused and expired links, unapproved profile |
| Checklist browser test | Passed on extended-timeout rerun and in the final 2/2 Playwright suite: 15 rows, Military Relations exactly once, role workflows, task lifecycle, editable individual and consolidated DOCX XML contents |
| All 15 individual DOCX reports | Separate executable PGlite/Word XML check passed for each authorized scope, and consolidated report contained all 15 sample tasks; not manually opened in Word. |
| Original PR/fixed UI assets | Built CSS and JS hashes identical; no UI/shared/runtime source edits |
| Provision CLI loopback mock | 21 existing identities kept unchanged; one new account recovered after simulated interrupted profile insertion; read-only preview generated no credentials |
| Repository history | 6 commits scanned; no private configuration paths or common secret-format matches (not a comprehensive security audit) |
| Local Pages runtime | Not verified: wrangler pages dev compiled but could not start due to uv_interface_addresses system error in this environment |
| Live Auth, SMTP, real RLS, 21 account identities and actual Pages deployment | Not run; requires dedicated test project and owner dashboard verification |

Playwright's official Chromium download returned HTTP 403/reset, and the system executable was absent. Used a separate packaged Chromium 158 executable; no dependencies or lockfile changes. The first expanded checklist run reached final cleanup but exceeded its 70-second overall timeout; extended *only that test's* timeout to 150 seconds, then reran successfully. The current GitHub PR still has two failed Workers Builds checks. No production operations, email sends, merge or push were performed.

## Historical package verification (not current PR evidence)


## What ran

- Node.js 24.24 on Linux, TypeScript, Vite production build and the Cloudflare Pages Functions compiler.
- PostgreSQL 17.12, Supabase Auth 2.199.0 and PostgREST 16.8 running locally with a loopback routing adapter. The database received the packaged migration and seed.
- Playwright with Chromium 158, using the standalone demo and, separately, the production bundle together with the local services and compiled Pages Function in Cloudflare workerd.
- A local Qwen 2.5 0.5B Instruct model served by llama.cpp through a local OpenAI-compatible endpoint with synthetic task data. Failure cases used controlled test responses.
- LibreOffice Writer to open and render downloaded Word files, plus automated checks of the Word XML.

## Results

All **18 automated database, report and validation checks passed**. The browser workflow, local Supabase integration checks and local model trial were run separately.

| Check | Observed result |
| --- | --- |
| Startup and build | Vite started, TypeScript passed, production assets built and the Pages Function compiled. The local demo started with generated credentials. |
| Account provisioning | Created 13 domain heads and one club head. A second run left all existing profiles intact. All 14 accounts signed in on the local Supabase stack. Temporary passwords were distinct. |
| Sign-in and logout | Invalid credentials were rejected. Anonymous database reads were denied. A signed-out browser returned to sign-in after refresh. Both username and email login were exercised. |
| Role isolation | Club head received all 13 domains. Each domain head saw one. Direct requests for another domain's tasks could not read, create, edit or delete them. Attempts to change roles or forge completion fields were denied. |
| Report authorization | The Function rejected missing authorization. Requests by a domain head for another domain or for all domains returned HTTP 403. |
| Checklist | Added tasks, changed instructions and deadlines, filtered both states, checked and unchecked tasks, cancelled a deletion and confirmed a deletion. Completion needed no proof or upload. |
| Identity and persistence | Correct head name recorded and cleared on reopening. Refresh and a second browser session saw saved changes. The database rejected stale edits by matching the saved version. |
| Reports without AI | A missing key produced a labelled, editable guide. Both completed and pending tasks appeared. The consolidated download kept all 13 domains, including empty ones. |
| Report with AI | A browser click reached the local model through the compiled Function. It returned an accepted plan for a sample task. An edit made in the preview appeared in the Word download. The next immediate request used the direct guide. |
| Invalid answers and failures | Automated tests covered omitted, duplicated or unknown tasks, extra claims, bad labels, malformed JSON, invalid URL, empty or oversized lists, network failure, timeout and provider HTTP 401, 403, 429 and 500. |
| Word documents | Individual, consolidated and AI-edited DOCX files opened in LibreOffice. The guide included headings, links and page fields. The two-page consolidated example had all 13 numbered headings. The checklist deadline values were absent. Preview changes left stored instructions intact. |
| Desktop and mobile | Browser checks covered 1366 px desktop, 375 px mobile checklist and report, and 360 px mobile overview. No horizontal overflow was observed. |
| Secret handling | Generated credentials and local settings were excluded by Git. The handler test checked separation of the user token and model key. The source package excludes dependency folders, build output and local secrets. |

## Limits

No changes were pushed to GitHub or deployed to a hosted Supabase or Cloudflare account. The local Wrangler preview command encountered a network-interface restriction in the test environment. The compiled Function was run in workerd with a local HTTP adapter. A hosted OpenRouter or NVIDIA account was not used. Test your chosen provider, project settings and public deployment before sharing access.

The browser sessions ran on one computer. Windows PowerShell, physical phones and Microsoft Word itself were not exercised. Word files were checked using LibreOffice and the internal document XML.
