# Copilot Instructions for tune-my-repos

## Primary instruction source

**Always read [`/AGENTS.md`](../AGENTS.md) first.**

`AGENTS.md` is the authoritative governance document for this repository. It defines the agent's role (Compliance Lead / OSPO Head), non-negotiable principles, output requirements, and the full evaluation rubric. All coding and review work must conform to the rules stated there. If any instruction in this file conflicts with `AGENTS.md`, follow the stricter rule.

---

## Repository overview

**Type:** Web application (client-side only, no build step)  
**Deployment:** GitHub Pages  
**Stack:** Vanilla JavaScript (classic scripts), HTML5, CSS3 — no framework, no bundler, no runtime dependencies. npm is used only to run the tests

This tool analyzes GitHub repositories against open source best-practice standards and produces prioritized, actionable recommendations.

---

## Key files and their roles

| File | Purpose |
|---|---|
| `index.html` | Entry point — loads classic scripts with `<script src="...">` |
| `analyzer.js` | Core logic: repo classification, governance checks, fork analysis |
| `analyzer-helpers.js` | Deterministic helpers: technology/infrastructure detection, README topic suggestions, result sorting, page metadata |
| `templates.js` | Deterministic starter-file templates for CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, CHANGELOG, SUSTAINABILITY, ACCESSIBILITY, README, and PR/issue templates. Used by the copy buttons and as AI prompt bases. |
| `app.js` | UI rendering, event handling, caching orchestration, debug mode |
| `styles.css` | Responsive layout with dark-mode support |
| `cache.js` | localStorage-backed 1-hour result cache for a single target; `repo-cache.cjs` adds a 24-hour per-repository cache during account scans |
| `env-loader.js` | Loads `.env` on localhost/`file://` only; no-op in production |
| `config.js` | Optional local-development token only (not committed; see `config.example.js`). The published site has no sign-in |
| `priorities.json` / `priorities.yaml` | Configurable finding sort order (see `PRIORITIES_CONFIG.md`) |
| `maintenance.html` / `maintenance.js` / `maintenance.css` | Separate maintenance control-plane dashboard (security alerts, Dependabot status, policy-derived risk states) |
| `maintenance-policy.json` / `maintenance-policy.yml` | Versioned policy: dependency classification and merge eligibility rules. JSON is loaded; YAML is the documented source (same pattern as `priorities.json`/`priorities.yaml`) |
| `policy/policy-engine.cjs` | Deterministic classifier (`classifyUpdate`) — pure function, no network access, no AI |
| `policy/policy-validator.cjs`, `policy/*.schema.json` | Dependency-free JSON Schema validation for the policy file and the maintenance rollup data model |
| `policy/public-redaction.cjs` | Strips exact Dependabot alert counts before rendering/export on the unauthenticated maintenance.html page — only `has_urgent_alerts` (boolean) is ever shown publicly; exact counts stay in the private workflow artifact |
| `fixtures/maintenance-rollup.sample.json` | Static sample rollup so the maintenance dashboard works without credentials |
| `policy/pr-view.cjs`, `policy/coverage-help.cjs`, `policy/library-advice.cjs`, `policy/scan-state.cjs` | Pure helpers for the maintenance dashboard and scan: PR age/blockers/live state, coverage-gap explanations, library-change rules, scan rotation |
| `scripts/enable-security-defaults.cjs` | Dry-run-by-default script that enables GitHub security settings across an account's public repositories |
| `scripts/generate-maintenance-rollup.cjs` | Read-only GitHub API inventory script; discovers repos via `maintenance-policy.json`'s `discovery` section when `repositories.include` has a glob, classifies PRs via the policy engine, redacts/caps output, writes `maintenance-rollup.json` (gitignored; published as a workflow artifact) |
| `maintenance-scan-state.json` / `policy/scan-state.cjs` | Committed skip-cache: tracks per-repo `last_scanned`/`last_pushed_at` so unchanged repos skip expensive PR/CI-status work (alerts are always re-checked) |
| `.github/workflows/maintenance-inventory.yml` | Scheduled/manual workflow running the inventory script. Dry-run by default on manual dispatch. Never writes to a *scanned* repository. Does commit `maintenance-scan-state.json` in *this* repo, via a PR that passes the same required `npm test` check as any other change — not a ruleset bypass. Third-party actions pinned by commit SHA |
| `.github/workflows/ci.yml` | Runs `npm test` on PRs and pushes to main — the required status check enforced by the `main` branch ruleset |
| `.github/dependabot.yml` | Dependabot config for this repo, scoped to `github-actions` only (no other dependencies exist today) |
| `.github/workflows/dependabot-pilot.yml`, `.github/scripts/classify-dependabot-pr.cjs` | Phase 3 pilot (tune-my-repos only): labels Dependabot PRs deterministically; requests GitHub's native auto-merge only for policy-eligible updates, only when the `MAINTENANCE_AUTOMERGE_ENABLED` repo variable is `true`. Never bypasses the required `npm test` check |
| `test/*.test.js` | Unit tests (Node's built-in `node:test`, run via `npm test`) for the policy engine, schema validator, rollup generator, and fixture conformance |
| `SECURITY.md` | Vulnerability reporting policy (GitHub private reporting; no public email) |
| `docs/AGENT-LEARNINGS.md` | Durable, evidence-based notes shared between agent sessions; not policy |
| `SUSTAINABILITY.md` | Resource-use policy, measurement boundaries, and change checklist |
| `AGENTS.md` | **Full governance ruleset — read before every task** |

---

## Working conventions

### No build step
There is no `npm install`, `npm run build`, or compilation step. Edit source files directly. Validate changes by opening `index.html` in a browser or running `python -m http.server 8000`.

### JavaScript style
- Vanilla ES2020+ (no TypeScript, no transpilation).
- Classic scripts loaded with `<script src="...">`; do not convert them to modules without checking every page.
- Debug logging uses `debugLog()` / `errorLog()` helpers defined at the top of `app.js`. Do **not** use bare `console.log` for new code.
- Debug mode is toggled with `Ctrl+Shift+D`; state persists in `localStorage`. See `DEBUGGING.md`.

### Error handling
- `showError()` in `app.js` creates DOM elements directly — do **not** set `innerHTML` with user-supplied strings.
- The global `unhandledrejection` handler in `app.js` suppresses browser-extension noise while surfacing real app errors.

### Caching
- Analysis results are cached for 1 hour in `localStorage` using the key format `tune-my-repos-cache-{target}-skipForks:{boolean}`.
- `cache.js` stores `analysisStats` alongside results; legacy entries without stats assume zero failures.
- Force-refresh is available via the "Force refresh" checkbox.

### GitHub API
- Unauthenticated: 60 req/hr. Authenticated: 5 000 req/hr.
- Organizations use `/orgs/:org/repos`, not `/users/:username/repos`.
- Organization-level governance files (from the owner's `.github` repo) are checked and cached in `orgGithubCache` inside `analyzer.js`.

### Findings display
- Top 5 findings are shown prominently; the rest are in a `<details>` collapsible element.
- Display order is controlled by `priorities.json`.

### Accessibility
- The UI targets **WCAG 2.2 AA**. Maintain keyboard operability, visible focus indicators, semantic HTML, and proper ARIA labels.
- An automated accessibility scan runs via `.github/workflows/accessibility.yml` against the live GitHub Pages URL.

---

## Generated Markdown

When you write or edit a Markdown file (README, SECURITY, SUSTAINABILITY,
ACCESSIBILITY, CONTRIBUTING, CODE_OF_CONDUCT, CHANGELOG, or similar), use
GitHub Flavored Markdown (GFM): one H1, standard headings, Markdown links,
lists, tables, and fenced code blocks only for literal code. Do not wrap the
whole file in a code fence and do not return HTML unless Markdown cannot
express it. The UI's "Copy AI Prompt" buttons include this instruction.

## Related documentation in this repository

| Document | Topic |
|---|---|
| `README.md` | User-facing setup and usage guide |
| `SECURITY.md` | Vulnerability reporting policy |
| `SUSTAINABILITY.md` | Resource-use policy and measurement boundaries |
| `DEBUGGING.md` | Debug mode, console logging, troubleshooting |
| `PRIORITIES_CONFIG.md` | Customizing finding sort order via `priorities.json` |
| `SETUP.md` | Local development setup (optional local token) |

---

## Related external standards referenced by AGENTS.md

- **agents.md standard** — <https://agents.md/>
- **ACCESSIBILITY.md template** — <https://github.com/mgifford/ACCESSIBILITY.md>  
  Open standard for project accessibility transparency.
- **SUSTAINABILITY.md template** — <https://github.com/mgifford/SUSTAINABILITY.md>  
  Template for documenting digital sustainability practices.

> **Note:** `SUSTAINABILITY.md` now exists at the repository root and is maintained
> as project policy. `ACCESSIBILITY.md` does not currently exist; the link above
> points to the upstream template. Adding it is a recommended future improvement
> (see `AGENTS.md` → *Default recommendation order*). Do **not** create it
> automatically — it requires human review and evidence.

---

## Change guidelines (summary from AGENTS.md)

1. **Do not invent facts** — only state what can be verified from repo contents or GitHub API data.
2. **Do not change runtime behavior** without explicit human instruction.
3. **Prefer small, reviewable changes** over large rewrites.
4. **Do not add dependencies** without justification and a rollback path.
5. **Do not automate** LICENSE changes, dependency upgrades, security policy edits, or code refactors.
6. **Batch limits**: max 5 files and 200 lines per automated change batch.
7. Bug fixes require a failing test added before the fix wherever feasible.
