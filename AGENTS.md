# CivicResolve frontend

- Work within frontend/ only. Inspect Git status and applicable parent instructions before editing. Preserve concurrent work. Leave backend/ and root configuration untouched.
- Do not switch branches, commit, merge or push without explicit approval.
- Run npm from frontend/ and keep package-lock.json synchronized. Keep secrets out of source and VITE_* variables. Update .env.example with public settings only.
- Keep routes in src/routes, shell in src/layouts, views in src/pages and domain components in src/features. Reuse src/components/ui and tokens in src/styles/app.css.
- Keep fetch calls in src/services/http.ts and sample records in src/services/mock.ts. Review the contract in README.md with the backend developer before changing integration behavior. Never invent agent activity.
- Support keyboard navigation, reduced motion, narrow layouts, loading, failures and empty results. Each interactive control needs an action.
- Run npm run lint, npm run typecheck, npm test, npm run test:e2e and npm run build before handoff. Report skipped checks and unresolved integration questions.