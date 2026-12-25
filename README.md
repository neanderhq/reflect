# Neander Performance Reviews

A performance review app for HR, managers and employees, inspired by Lattice and built with [Neander](https://neander.ai).

![Neander Performance Reviews workspace overview](.neander/screenshots/cover.png)

Plan review cycles, collect self/manager/upward/peer feedback, calibrate summaries, release results and track development actions. Neander Performance Reviews includes role-scoped access, private drafts, versioned result packets, acknowledgments, CSV imports, privacy-aware reports, CSV/PDF exports and an email outbox.

This repository is a reusable Neander template for a Next.js application. Using it in Neander copies a registered source revision into a normal project with fresh Git history. Normal Publish deploys the app with its database migrations and fictional sample data; subsequent prompting, code edits and republishing use the usual project workflow. Existing projects do not automatically receive later template changes.

Neander Performance Reviews is not affiliated with Lattice. [Source provenance](docs/source-provenance.md) records the delivered source revision and attribution.

## Run locally

Use Node **24.22.3**, pnpm **11.18.0**, and Docker for PostgreSQL. The production qualification uses the Firebase Auth emulator, a disposable PostgreSQL database and fictional native email and scheduling fixtures.

```sh
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env.local
docker compose -p reflect-dev -f compose.dev.yaml up -d --wait
set -a
. ./.env.local
set +a
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Sign in on a Neander preview or published app. The local commands above prepare an isolated database. Use `pnpm test:production` with the test recipe for fixture-backed local sign-in. The sample workspace ID is **`reflect-demo`**:

| Role | Email |
| --- | --- |
| HR | `hr@reflect.test` |
| Manager | `manager@reflect.test` |
| Employee | `alex@reflect.test` |

The local example password is `Reflect-demo-2026!`, configured by `DEMO_PASSWORD`. In Neander, `DEMO_PASSWORD` is generated per deployment; the project owner uses that deployment's configured value. These are fictional `.test` sign-in accounts. When SES is enabled, notifications addressed to `@reflect.test` or the legacy `@lattice.test` go to the SES success simulator rather than to a real inbox. This also applies to existing seeded users. Use your own accounts/passwords before storing real employee data.

Try Overview → Cycles, open Autumn growth reviews, review People, or sign in as Alex to inspect a private draft and released review history. Re-running `pnpm db:seed` preserves the entire existing sample workspace, including edited records and passwords. It does not import any delivered production workspace data.

Local Compose is separate from the production recipe. Stop only this project's database with `docker compose -p reflect-dev -f compose.dev.yaml down`; omit `--volumes` to preserve local data.

## Publishing configuration

`.neander/compose.yaml` is the canonical normal-Publish recipe. It uses PostgreSQL/Neon, `nextjs-drizzle` migrations and the standalone production image. Migrations and sample seeding run as explicit setup steps, not on every server startup.

| Setting | Source |
| --- | --- |
| `DATABASE_URL` | Provisioned PostgreSQL/Neon |
| `APP_ORIGIN` | Provisioned public app origin |
| `AUTH_TOKEN_KEY`, `SCHEDULER_SECRET`, `DEMO_PASSWORD` | Generated independently per deployment |
| Managed Auth, SES, Scheduler and declared function target | Provisioned by Neander through contract version 2 |

Neander provisions the native bindings. Neander Performance Reviews uses its managed identity tenant, transactional SES sender and the declared outbox function. Missing delivery bindings remain visible in the outbox. No separate cloud credentials or scheduler setup are required from the project owner. See [operations and recovery](docs/handover.md).

To start your workspace, publish in Neander, open Neander Performance Reviews and choose **Set up a new workspace**. Enter the email you used to publish, then open the sign-in link to create the first HR administrator.

## Verify changes

```sh
pnpm check
pnpm test
pnpm build
node tests/standalone-artifacts.mjs
```

The application suite exercises real disposable disk-backed PGlite/PostgreSQL-compatible storage, role/privacy policies, conflict handling, workflow transitions, email rendering and backup/restore with mocked email delivery. Production always requires PostgreSQL; the embedded database is restricted to synthetic local/testing use.

`pnpm test:template` is the production-image test used by template verification. It requires the shared verifier's disposable database, generated environment bundle and `NEANDER_TEMPLATE_IMAGE`; it checks browser login, populated data, HR/manager/employee permissions, repeat seeding and edit persistence across container restart. It also creates a company from an empty database and opens a delivered invitation and released result using isolated service fixtures. The public GitHub workflow runs the same test against native Linux/amd64 with PostgreSQL. Neander's private publisher additionally verifies the exact committed source and uploads registered releases; no private tooling or cloud credentials live here.

See [verification scope](docs/status.md) for provider and hosted-environment limits.

## Screenshots

In a clean checkout with the locked dependencies, Playwright Chromium and local
PostgreSQL tools installed, run `pnpm gallery`. It builds Neander Performance Reviews, starts its own
loopback app and disposable PostgreSQL cluster and uses the Firebase Auth emulator
with fictional accounts. It writes the cover and the five ordered screenshots to
`.neander/screenshots/`. Set `REFLECT_POSTGRES_BIN` if `initdb` and `pg_ctl` are
outside the standard PostgreSQL installation directories. Review the generated
PNGs on the application PR.

![Neander Performance Reviews people](.neander/screenshots/people.png)
![Neander Performance Reviews reviews](.neander/screenshots/reviews.png)

## License

MIT. Existing third-party UI foundation notices are retained in [public/neander-foundation-LICENSE.txt](public/neander-foundation-LICENSE.txt).

## Security

See [SECURITY.md](SECURITY.md) for private vulnerability reporting and the automated security checks.

## Contributing and checks

Use the pinned tools in `mise.toml`. Run `pnpm verify` for source validation;
see [development setup](docs/development.md) and [verification coverage](docs/testing.md)
for production-image tests and CI. Work through a feature branch and PR; preserve
the existing application, deployment recipe, fictional seeds and MIT license.
