# Reflect operations

Reflect supports HR, manager and employee review workflows. Each template deployment owns its database, accounts, email provider and scheduler configuration. No original workspace records or provider credentials are included.

## Email and reminders

Neander provides the managed Auth tenant and native SES sender. Reflect stores company roles locally and sends encrypted one-time invitations and recovery links through its durable outbox. The outbox distinguishes accepted mail, rejected mail, and unknown delivery. Messages omit private review content.

Reflect reconciles one recurring schedule inside the Neander Scheduler group. Its application function invokes the same protected outbox against the scoped app origin. Preview and publication receive their own managed resources. The app needs no separately configured email or cron provider.

Reminders apply to open draft reviews within seven days of deadline. Submitted reviews, closed or archived cycles, and deactivated people stop generating reminders. Explicit throttling can retry. An ambiguous SES outcome requires reconciliation because the send may already have succeeded.

## Administration and recovery

HR imports people using the downloadable CSV template, manages review templates/cycles, calibrates summaries, releases versioned packets and exports JSON/CSV/PDF. Managers approve nominations, write reviews/summaries and track development actions. Employees submit reviews and acknowledge released results. Draft answers remain private to their author; reporting respects current scope and minimum-group policy.

Export a company backup as HR. Restore only into a separate migrated database using `DATABASE_URL=... pnpm exec tsx scripts/restore-export.ts BACKUP.json`. The restore refuses an existing company; native identity bindings and password hashes are excluded, so recover access through the managed sender after a restore. Private advice is excluded from the HR company export and its restore. Operator-managed database backups include advice and require the same restricted access as the live database. Database provider backup retention and point-in-time recovery belong to the deployment owner. Never test restoration over live data.
