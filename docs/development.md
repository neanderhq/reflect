# Development

Next.js routes and pages are in `app/`; shared UI and server/database modules stay in their existing directories. `project.json` records this published template's identity; it is
not a deployment configuration or an acceptance/payment record.

Use Node 24.22.3 and pnpm 11.18.0 from `mise.toml`.
Run `pnpm install --frozen-lockfile` from the repository root. Python 3 and
`python3 -m pip install PyYAML==6.0.3` are also needed for repository/deployment checks.
Follow the existing [README](../README.md) database and environment instructions;
do not substitute a live database for a development database.

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Existing local development server |
| `pnpm check` | TypeScript checks |
| `pnpm test` | Existing app-specific unit and contract tests |
| `pnpm test:policy` | Repository, workflow and runtime-pin contract |
| `pnpm build` | Existing production build |
| `pnpm verify` | All four source checks above, including build |
| `pnpm test:production` | Existing built-image smoke suite; isolated database required |

`.neander/compose.yaml` is the deployment recipe; `.neander/Dockerfile` builds
the image. Read `docs/deployment-contract.md` where present and the existing
`.neander/blocks/` guides before extending database/auth capabilities.
`.neander/template.yaml` owns catalog metadata and initialization.
Keep these contracts, migrations, fictional sample data and tests together when
runtime needs change. Local credentials belong in ignored environment files.

Use feature branches and PRs with the included PR template. The default branch
requires passing repository/app/runtime and security checks plus maintainer
review. CODEOWNERS identifies the reviewer; it grants no repository access.
GitHub Actions runs untrusted code with read-only permissions and no saved checkout
credentials. Do not put private publisher/cloud credentials in public workflows.

This existing repository remains public under its current MIT license. New client
projects created from the private starter stay private through delivery review;
their publication is a separate owner decision. Commercial scope, prices and
freelancer negotiations belong outside source repositories.

## Interface design

Reflect is on the shadcn foundation (`shadcn@1.0.0`) with no recorded design
framework, so it uses the stock shadcn/ui fallback: the official neutral theme
(upstream `4aaea19d`), the system font at 16px, Lucide icons and default
component variants. Its main job is running performance reviews for HR,
managers and employees. No catalog framework covers that job. Attio was the closest
alternative and was not chosen, because records management is not the main job.
`app/globals.css` is foundation-owned. The stock tokens override it in
`app/style.css`. Status uses text and stock badges, not success or warning colors.
There are no approved exceptions.
