# Monorepo reproducibility — validation evidence

Date: 2026-12-07. Published source checkpoint: `ef4aca6edd6446cc14c5e8b6c8d2236b13c7f8c9` (`build: centralize monorepo tooling and document local setup`).

Both the existing workspace and a detached Windows Git worktree passed `pnpm run verify`. The new checkout contained no existing node_modules, generated Prisma client, dist/.next directories or listed private .env files. Frozen installation using pnpm 12.8.1 linked 965 packages from the existing store in 29.8 s, then regenerated Prisma Client 7.10.1 in 108 ms. All six component builds completed. Component tests: 422 engine + 9 database + 58 worker + 128 web = 617; API: 334 in 35 suites (37.058 s), no skips or failures. Total 951/951. API coverage: statements 85.90%, branches 81.51%, functions 87.12%, lines 86.63%. API/web lint passed and both dependency audits reported no known vulnerabilities. Both worktrees were clean after verification.

The isolated PostgreSQL target was checked before API tests; existing isolated infrastructure and pnpm cache were reused. No main database migration or environment-file copy was performed by this workflow. A new database provision, an empty dependency cache, Linux CI and full production deployment were not demonstrated by this run. The secondary web lockfile and migration lock are retained; line endings are unchanged. The 16 standalone integration/HTTPS cases remain for 5.5.6, not part of the 951 count.

See [LOCAL_SETUP.md](LOCAL_SETUP.md) for commands. Clean checkout marker: `CLEAN CHECKOUT VERIFICATION PASSED`.
