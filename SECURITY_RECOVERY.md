# Security, testing, and recovery

## Security boundaries

- The browser receives only `VITE_SUPABASE_URL` and the Supabase publishable/anon key. Never add `service_role`, `sb_secret_`, database passwords, or Groq keys to a `VITE_` variable.
- Campus data isolation is enforced by Supabase RLS, not by hiding buttons in React. Keep Storage buckets private and test policies with separate student, teacher, campus-admin, and anonymous accounts.
- `20261211080000_revoke_anon_security_definer.sql` removes anonymous execution from public-schema `SECURITY DEFINER` functions while keeping authenticated helper functions available. Apply schema changes through reviewed migrations.
- For every new database function exposed through the public API, explicitly review `EXECUTE` grants. The managed project does not allow changing PostgreSQL default privileges, so new functions need their own fail-closed grants in the migration.
- The API and Edge Functions validate the user's Supabase access token and active profile before privileged reads. Rate limits are per server instance and are abuse controls, not a durable quota.
- Use HTTPS, exact production origins, Vercel's security headers, and private Supabase Storage. Do not collect Aadhaar or other identity numbers without a reviewed legal and security requirement.

## Checks before release

Run from the project root:

```powershell
npm ci
npm test
npm run build
```

GitHub Actions runs the same test and production-build checks for pushes to `main` and pull requests. These automated checks do not log into Supabase and cannot prove that production RLS, Auth, Storage, Groq secrets, or Vercel environment variables are configured correctly. Keep a staging project for role-based smoke tests.

## If the site or a release fails

1. Check the Vercel deployment and function logs, Supabase Auth/Database/Edge Function logs, and the browser's Network panel. Record the time, deployment ID, function name, and HTTP status; never paste tokens or keys into tickets.
2. For a broken frontend deployment, use Vercel's **Instant Rollback** to restore the last working deployment. Then fix the code and push a new commit. A Vercel rollback does not roll back Supabase schema changes or environment variables.
3. For a bad database migration, stop further writes if data integrity is at risk. Restore a database backup to a separate/staging project first, validate it, then follow a reviewed recovery plan. Do not run `schema.sql` on an existing database and do not run ad hoc reverse SQL against production.
4. For a suspected leaked secret, rotate the affected key in its provider, update only the corresponding server/Edge Function secret, redeploy the affected function, and review provider logs. Rotating a Supabase publishable key is not a substitute for protecting RLS.
5. For an outage without data loss, confirm Supabase project status, Vercel deployment health, DNS, and environment variable names/target environment before changing schema or restoring data.

## Free-plan database backups

Supabase Free does not include automatic daily database backups. Create a manual database backup regularly and store it **outside this repository and outside the Supabase project**, preferably on an encrypted drive or encrypted private storage. The helper script creates a timestamped schema dump and public-data dump:

```powershell
.\scripts\backup-supabase.ps1 -ProjectRef tojjzkxpkdwpqukrfdja -BackupRoot 'D:\CampusBackups\MasterCampus' -KeepDays 14
```

Prerequisites: log in to the Supabase CLI, link/authorize the project, have Docker available for the CLI dump workflow, and choose a backup folder with restricted access. Schedule the command with Windows Task Scheduler (for example, nightly). Keep one additional copy on a different device/location. The script verifies non-empty files and records SHA-256 hashes; this confirms file integrity, not that restore will succeed.

**Important limits:** Supabase CLI database dumps omit the managed `auth` and `storage` schemas and do not include uploaded PDF/CSV object bytes. A database-only dump is not a complete campus recovery. Keep separate, access-controlled exports of Auth users and Storage objects using a reviewed process, and verify what can be restored for your plan. Never put dumps in GitHub or email them. Data dumps contain student and staff personal information.

## Restore rehearsal

At least once before onboarding a real campus, rehearse on a separate Supabase project:

1. Create a clean recovery project and record its project ref securely.
2. Verify the backup checksums, restore the schema and public data using the Supabase CLI/Postgres tooling appropriate for the source and target versions, then apply any migrations that were made after the dump.
3. Recreate private Storage buckets, restore object files and their metadata, and restore/rehydrate Auth users through an approved export/import workflow.
4. Set new project URL, publishable key, server keys, and Edge Function secrets in the correct Vercel/Supabase environments. Redeploy `campus-ai` and `campus-register`.
5. Sign in with test student, teacher, and campus-admin accounts. Check branch/session visibility, RLS isolation, private file access, attendance, assignment upload, and quiz generation.

Do not treat a backup as recoverable until this rehearsal has succeeded. For point-in-time recovery and provider-managed daily backups, use a plan that includes those features; a manual free-plan export can lose data since the last export.

## Mobile-app readiness

The app is a responsive PWA today. A future Android/iOS wrapper should continue calling the same Supabase Auth/API/Edge Function interfaces; keep all privileged logic server-side, use short-lived user sessions, restrict deep links/origins, and review platform-specific secure storage before publishing. CI and the recovery guide apply to the web build, but native packaging needs its own signing, device, and store-release checks.
