# Project Standards and Engineering Rules

## Architecture Overview
- **Go Core (`cmd/`, `internal/`, `pkg/`)**: Reverse tunnel server and CLI binary (`publish`).
- **Control-Plane API (`api/`)**: TypeScript + Express 5 + Prisma ORM + PostgreSQL + Vitest.
  - Public API routes live under `/api/v1/*` (`api/src/routes/`).
  - Go tunnel-server internal callbacks live under `/internal/v1/*` (`api/src/routes/internal.ts`) and must stay isolated from browser/public routes with internal shared-secret auth and atomic DB checks/locking.
- **Web Portal (`portal/`)**: Next.js 16 (App Router) + React 19 + Tailwind CSS v4 + `@base-ui/react` + `next-intl` + Playwright.

## Stack and Dependency Rules
- **No Prettier**: Prettier (`prettier`, `eslint-plugin-prettier`, `.prettierrc`) is intentionally removed. Code cleanliness and formatting consistency are enforced via ESLint rules in `api/eslint.config.mjs` and `portal/eslint.config.mjs`.
- **No Zod / No Hono**: Keep Express 5 + Prisma in `api/`, and use explicit TypeScript request/form validation modules in `api/src/` and `portal/src/` (React Hook Form + custom validators). Do not introduce Zod or Hono.
- **Database Access (`api/`)**: Use Prisma ORM (`api/prisma/`) cleanly with transactions and row locking where concurrency matters (such as tunnel quota/subdomain reservation checks in `api/src/routes/internal.ts`).

## Code Quality and Cleanliness Rules
- Zero ESLint errors or warnings allowed; TypeScript strict mode (`tsc --noEmit`) must pass with zero errors in both `api/` and `portal/`.
- Never use `any` (`@typescript-eslint/no-explicit-any` is enforced) or leave unused imports/variables/files (`knip` dead-code check in `portal/`).
- Keep functions small, focused, and free of duplicated logic; extract shared helpers rather than copying code blocks.
- Keep `max-lines` and complexity under control; keep `eslint` rules cleanly satisfied without disabling lint rules unless genuinely unavoidable and documented.
- **Portal i18n & UI**:
  - Keep all user-facing strings in `portal/src/messages/en.json` via `next-intl` instead of hardcoding UI copy.
  - Use theme-matched custom dropdown/select components rather than unstyled native browser `<select>` popups.
  - Keep read-only identity fields (e.g., account email in profile settings) disabled and immutable in the UI and API where required.
  - Keep brand assets (`portal/src/app/icon.svg`, `BrandLogo`) accessible and excluded from auth/subdomain proxy rewrites in `portal/src/proxy.ts`.

## Git Hooks and Required Checks (Husky)
- Husky is configured at the repository root (`package.json` + `.husky/pre-commit`).
- Every commit automatically runs `.husky/pre-commit`:
  - `pnpm --dir api run lint`
  - `pnpm --dir api run type-check`
  - `pnpm --dir portal run lint`
  - `pnpm --dir portal run type-check`
  - `pnpm --dir portal run dead-code`
  - `go vet ./...` (when `go` is installed)
- Before finishing any code change, run `pnpm run check` from `/var/www/html/publish` (and `pnpm --dir api test` / `pnpm --dir portal run build` when runtime or UI logic changed).
- Never bypass pre-commit checks with `--no-verify`.
- Use `./start.sh` and `./stop.sh` at the repository root for managing local development services cleanly.
