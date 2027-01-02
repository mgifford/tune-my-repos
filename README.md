# tune-my-repos

AI-powered repository analysis and improvement tool based on open source and inner source best practices.

## Purpose

This tool evaluates repositories against established compliance, security, accessibility, and governance standards defined in [AGENTS.md](AGENTS.md). It acts as a **Compliance Lead and Head of the Open Source Program Office (OSPO)**, providing actionable recommendations to improve repository quality and sustainability.

## Project policies and templates

- [SECURITY.md](SECURITY.md) — how to report a vulnerability privately (GitHub private vulnerability reporting; no public email is published)
- [SUSTAINABILITY.md](SUSTAINABILITY.md) — resource-use policy, measurement boundaries, and change checklist
- [AGENTS.md](AGENTS.md) — repository governance and review rules
- [Agent learnings](docs/AGENT-LEARNINGS.md) — durable, evidence-based notes shared between agent sessions (not policy)
- [ACCESSIBILITY.md template](https://github.com/mgifford/ACCESSIBILITY.md) — accessibility commitment and evidence template
- [SUSTAINABILITY.md template](https://github.com/mgifford/SUSTAINABILITY.md) — upstream template this policy is based on

## Features

- **Repository classification** - Automatically identifies repo type (library, webapp, CLI, docs, etc.)
- **Shared repository evidence** - Records versioned observations with identity, source, date, method, confidence, limitations and freshness under `schema_version` 1.0
- **Evidence collection profiles** - Basic keeps scans light; Detailed adds bounded contribution-policy and activity evidence for one repository at a time
- **Fork analysis** - Detects forks and reports the upstream; ahead/behind counts are a known limitation
- **Governance evaluation** - Checks LICENSE, CONTRIBUTING.md, CODE_OF_CONDUCT.md, SECURITY.md, CHANGELOG.txt, ACCESSIBILITY.md, and SUSTAINABILITY.md
- **Technology-aware accessibility** - Recommends ACCESSIBILITY.md with guidance for the detected stack and infrastructure (it does not claim WCAG conformance)
- **Correct governance inheritance** - Uses GitHub's explicit community-health allowlist and a public organization `.github` repository; a LICENSE, CHANGELOG or SUSTAINABILITY policy is not inherited
- **License evidence** - Keeps GitHub SPDX metadata, license file locations, heuristic text candidates, REUSE structure, multiple-license indicators and disagreements separate; `NOASSERTION` is not treated as no license
- **Contribution licensing evidence** - Distinguishes required, optional, negated, mentioned, not detected, unknown and conflicting CLA, DCO and sign-off wording without a legal assessment
- **Human and automated activity** - In Detailed mode, records bounded latest human/automated commit dates, 12-month activity, contributor concentration, release cadence and bot-identification limits
- **About box metadata** - Validates repository description, website, and topics for better discoverability
- **README topic suggestions** - Suggests GitHub topics from README keywords when the About box has no topics (public READMEs; private repositories fall back to the generic recommendation)
- **Community signals (adoption context)** - Shows stars, forks, watchers, and (single-repo only) contributors separately from maturity, with a transparent community-reach sort
- **GitHub Pages discoverability** - Checks the deployed page title, description, canonical URL, language, viewport, robots/noindex, Open Graph, JSON-LD, H1 structure, favicon (SVG plus fallback), and site-level robots.txt/sitemap.xml
- **Flexible result sorting** - Sort by last updated, name, maturity, number of findings, or community reach
- **Governance templates above the fold** - ACCESSIBILITY.md and SUSTAINABILITY.md template links stay visible when those files are missing
- **GitHub Flavored Markdown prompts** - Every "Copy AI Prompt" asks the assistant for valid GFM, not a prose blob or an HTML fragment
- **Explained recommendations** - Findings include a "Why this matters" line, not only a file name
- **Dependency manifest detection** - Identifies dependency manifests; vulnerability scanning is reported as a limitation, not performed
- **CI visibility** - Checks whether workflows exist; it does not measure coverage or verify that tests run on every trigger
- **Smart caching** - Results are cached for 1 hour per target and profile; account scans also use a 24-hour per-repository cache. A failed refresh keeps the previous evidence and marks it stale
- **Prioritized checklist** - Findings are ordered P1, P2, … using `priorities.json` and severity; the top five are visible, the rest expandable
- **Deterministic starter files** - For common governance files, a **Copy starter file** button copies a repo-aware template with TODO markers; no AI is required. The AI prompt includes the same starter as a base.
- **Configurable priorities** - Customize which findings appear first using `priorities.json` (see [PRIORITIES_CONFIG.md](PRIORITIES_CONFIG.md))
- **Export options** - Download results as JSON, Markdown, or CSV, plus an opt-in public, OCC-compatible evidence JSON export
- **Debug mode** - Enhanced error logging and debugging (press `Ctrl+Shift+D` to toggle)

## Usage

### Web Interface (GitHub Pages)

1. **Open in browser:**
   ```bash
   python3 -m http.server 8000 --bind 127.0.0.1
   # Visit http://localhost:8000
   ```

2. **Analyze repositories:**
   - **User/Org:** Enter `mgifford` or `civicactions` to scan all repos
   - **Single repo:** Enter `mgifford/tune-my-repos` to analyze one repo
   - **Skip forks:** Check to exclude forked repositories (recommended)
   - **Force refresh:** Check to bypass the 1-hour cache and fetch fresh data
   - **Evidence collection profile:** Choose **Basic** for metadata and governance checks. Choose **Detailed** for additional contribution-policy and bounded activity evidence. Account scans always use Basic.

3. **Caching behavior:**
   - Analysis results are automatically cached for **1 hour** per target and profile; account scans also keep each repository for **24 hours**
   - A green indicator shows when cached results are being displayed
   - Use "Force refresh" checkbox to bypass cache and fetch fresh data
   - Cache is stored in browser localStorage. Different entries are kept for skip-forks and collection-profile settings
   - An expired or changed entry is not silently discarded. The previous result is kept so a failed refresh can show it as stale, with a clear warning

4. **Debugging and Troubleshooting:**
   - Press `Ctrl+Shift+D` to toggle debug mode
   - When enabled, detailed logs appear in the browser console (F12)
   - See [DEBUGGING.md](DEBUGGING.md) for complete debugging guide
   - Error messages now include helpful tips and context

5. **Rate limits and sign-in:**

   The published site has **no sign-in**. A static GitHub Pages site cannot complete
   GitHub's OAuth flow without a server that holds the OAuth client secret, and asking
   visitors to paste access tokens is not acceptable, so the site runs unauthenticated:

   - Public repositories only, at GitHub's limit of 60 API requests/hour per network
   - Single repositories (`owner/repo`) fit comfortably; large accounts may be analyzed partly
   - Repeated scans within 1 hour use cached data
   - For a whole account, use the [Maintenance Control Plane](maintenance.html): a scheduled
     workflow scans with the repository's own token and publishes the results

   **For local development only**, you can raise the limit to 5,000 requests/hour by putting
   a Personal Access Token in `.env` (copy `.env.example`) or `config.js`. Never commit it.

6. **Export results:**
   - **JSON** - Complete analysis data for further processing
   - **Markdown** - Human-readable report
   - **CSV** - Spreadsheet with repo name, classification, maturity, issue counts
   - **Export evidence JSON** - Opt-in shared evidence for public repositories only. It includes observations, provenance and bounded excerpts, not credentials or full policy files

   The existing JSON, Markdown and CSV buttons download the current local
   analysis. If a local token was used, they include private results too. Only
   **Export evidence JSON** filters to public repositories.

7. **Sort results:** Use the **Sort by** control above the result cards to order
   repositories by last updated (default), name A–Z, maturity (low first),
   number of findings, or community reach. Sorting is display-only and does not
   change the exports.

8. **Use the AI prompts:** Buttons labelled **Copy AI Prompt** copy a prompt that
   asks the assistant for **GitHub Flavored Markdown** (GFM), with a single H1,
   standard headings, Markdown links, and fenced code blocks only for literal
   code. The prompt asks for the finished file content, not a wrapper or an HTML
   fragment. Review the output before committing it.

9. **Review suggested topics:** When a repository has no About-box topics, the
   tool extracts candidate topics from README keywords and lists them in the
   finding. Treat them as suggestions and remove anything that does not describe
   the project.

### GitHub Actions (Automated Analysis)

This repository does not currently include a separate `analyze.yml` workflow.
Scheduled account scans use the [Maintenance Control Plane](#maintenance-control-plane)
below; pull requests run `npm test`, the shared evidence fixture validation,
the site check and the browser evidence check.

## Standards and Compliance

All evaluations follow the rules defined in [AGENTS.md](AGENTS.md), which include:

- Open source and inner source best practices
- Security and legal risk reduction
- Accessibility guidance against WCAG 2.2 AA (the tool does not claim conformance)
- OpenChain ISO/IEC 5230 and CHAOSS signals only where the tool can verify them;
  otherwise the limitation is reported rather than hidden

## Output Formats

- **Console** - Human-readable summary with prioritized recommendations
- **JSON** - Machine-readable for CI/CD integration
- **Markdown** - GitHub Issues or discussion format
- **CSV** - Spreadsheet summary of repositories, maturity, and issue counts
- **Evidence JSON** - Opt-in, public-only observations and findings compatible with the OCC Atlas import contract

### Shared repository evidence

The evidence layer separates four things that the original checks mixed
together: collection, normalization, policy interpretation and
recommendations. Each observation records the repository identity, metric,
value, state, source URL, observation date, method, confidence, limitations
and collector version. Findings cite observation IDs and have stable rule IDs.
Activity counts never change maturity, and a missing measurement is never a
zero.

The 1.0 contract is documented in
[docs/REPOSITORY-EVIDENCE.md](docs/REPOSITORY-EVIDENCE.md). The main points:

- `measured`, `partial`, `stale`, `not-measured`, `not-found`,
  `not-applicable`, `rate-limited`, `permission-denied` and collection errors
  have distinct meanings.
- `NOASSERTION` does not mean no license. A `LICENSE` filename does not prove
  an open-source license.
- CLA, DCO and sign-off wording is classified with context. A mention,
  quotation, example or historical note is not a requirement.
- Contributor concentration includes its numerator, denominator, sample,
  period and exclusions. Commit counts do not infer decision authority.
- A supported organization `.github` default is inherited only when it is on
  GitHub's allowlist. Repository licenses are never inherited.

Validate the contract and examples:

```bash
npm run evidence:validate
```

The sample and the narrow OCC import payload are in
[fixtures/evidence](fixtures/evidence/README.md). To collect and validate a
live repository from Node, or summarize a previously collected bundle offline:

```bash
GITHUB_TOKEN=... node scripts/collect-evidence.cjs owner/repo \
  --profile=detailed --out=evidence.json --result-out=result.json
node scripts/summarize-evidence.cjs evidence.json
```

`--profile=scheduled` is available to a controlled operator for budgeted
collection; no scheduled evidence workflow is enabled in this phase. The
offline summarizer makes no network request.

The first nine-repository pilot, including before-and-after false-positive
results and request counts, is in
[docs/PILOT-REPORT-2026-12-19.md](docs/PILOT-REPORT-2026-12-19.md). The
follow-on implementation note for the Atlas is
[docs/INTEROPERABILITY-ATLAS.md](docs/INTEROPERABILITY-ATLAS.md), and the
unsubmitted Red Flag Checker drafts are
[docs/UPSTREAM-PROPOSALS.md](docs/UPSTREAM-PROPOSALS.md).

### Prioritized checklist and starter files

Each result card is a prioritised checklist. P1 is the first item to address;
the ranking comes from `priorities.json`, then severity. The same rank is kept
when additional findings are expanded, so the checklist remains readable.

For common governance files, the tool offers **Copy starter file**:
a deterministic, repo-aware template that needs no AI. Starters are available
for:

- `CONTRIBUTING.md`
- `CODE_OF_CONDUCT.md` (adopts Contributor Covenant 2.1 by reference)
- `SECURITY.md` (GitHub private reporting; no invented email)
- `README.md` (purpose, audience, scope, setup, license, AI disclosure)
- `CHANGELOG.txt`
- `SUSTAINABILITY.md`
- `ACCESSIBILITY.md` (uses the detected stack and infrastructure)
- `.github/PULL_REQUEST_TEMPLATE.md`
- `.github/ISSUE_TEMPLATE/bug_report.md`

The templates use only repository facts already in the analysis: repository
name, default branch, description, license, language, topics, and detected
accessibility context. Anything unverifiable is a `TODO`, not a guess. The
license itself is never templated; that is a legal decision.

The **Copy AI Prompt** button for these findings includes the starter text as a
base and asks the AI to adapt it, keep the TODOs that need a human decision, and
avoid inventing commands, contacts, versions, or measurements.

### Community signals (adoption context)

Each result can show a small adoption-context line: stars, forks, watchers
(`subscribers_count`), and
(for a single-repository analysis only) a contributor count. These values are
**not** a maturity score and never change the maturity level. The **Community
reach** sort is lexicographic — contributors when measured, then stars, forks,
watchers, then recency — so it does not invent weights.

This follows the distinction in [OCC's Community Health v2 methodology](https://github.com/mgifford/occ/blob/main/docs/software/community-health-methodology-v2.md):
stars, forks and downloads are adoption context, displayed but given **0%**
weight in the health score. A high-star repository may still be under-maintained;
a low-star repository may be essential infrastructure. Use the signal to decide
what to look at first, not as a quality verdict.

Contributor counts cost one extra GitHub API request and are fetched only for a
single-repository analysis. Account scans use stars, forks and watchers from the
repository metadata, which are free. The count includes anonymous contributors
(`anon=1`), so it can differ from the number shown on the repository page.

### GitHub Pages discoverability (SEO, AEO, favicons)

When a repository has GitHub Pages enabled, the analyzer fetches the deployed
page and inspects its `<head>` metadata and favicon links. It reports findings
for a missing or empty title, missing meta description, missing canonical URL,
missing `html lang`, missing viewport, an accidental `noindex`, missing Open
Graph metadata, missing JSON-LD, heading problems, a missing SVG favicon (or
any favicon at all), a missing `robots.txt` or `sitemap.xml`, a wildcard
`Disallow: /`, and an invalid or empty sitemap.

Here, **AEO** means making the page’s entity and topic legible to answer
engines, not a formal standard with a conformance test. These are
**discoverability signals**, not ranking guarantees or an “AEO conformance”
claim. The check reads page metadata and the two site-level files; it does not
judge content quality, crawl the site, or verify that a search engine has
indexed it.

A missing tag is only reported when the page was actually fetched. If the fetch
is blocked by CORS, times out, or returns a non-HTML response, the result is
recorded as a limitation rather than as a missing tag. The JSON export includes
`page_checks` and `site_files` objects with the URLs and what was observed.

Favicon recommendations ask for an SVG primary (`<link rel="icon"
type="image/svg+xml" href="/favicon.svg">`) with a PNG/ICO fallback and an
`apple-touch-icon`, so the tab, bookmark, and share surfaces are covered.

## Architecture

- **index.html** - Main web interface (repository analysis)
- **analyzer.js** - Core analysis logic, collectors and request accounting
- **analyzer-helpers.js** - Deterministic helpers for technology detection, README topic suggestions, result sorting, and page metadata
- **repository-evidence.js** - Versioned evidence contract helpers: identity, observations, merge, stale retention and OCC payload compatibility
- **governance-resolution.js** - Explicit GitHub community-health inheritance allowlist and file/link outcome resolver
- **license-evidence.js** - License file, REUSE, text-candidate and metadata comparison helpers
- **contribution-policy.js** - Context-aware CLA, DCO, sign-off and inbound/outbound text classification
- **activity-evidence.js** - Bounded commit, bot-identification, concentration and release evidence
- **evidence-view.js** - Text-first evidence summaries and Markdown export helpers
- **templates.js** - Deterministic starter-file templates used by the copy buttons and as AI prompt bases
- **app.js** - UI interactions and result rendering
- **policy/repository-evidence.schema.json** - Versioned shared evidence schema
- **scripts/collect-evidence.cjs** - Shared analyzer CLI for a single repository
- **scripts/validate-evidence.cjs** - Schema, identity and OCC-compatibility validation
- **scripts/summarize-evidence.cjs** - Offline reader for a saved bundle
- **scripts/check-evidence-ui.cjs** - Deterministic browser and axe check for the evidence UI
- **maintenance.html** - Maintenance control plane dashboard (security visibility, Dependabot status)
- **maintenance.js** - Maintenance dashboard rendering and rollup loading
- **favicon.svg** / **favicon-32.png** / **apple-touch-icon.png** - Site icon set (SVG primary, PNG fallback, Apple touch icon)
- **robots.txt** / **sitemap.xml** - Crawl policy and canonical page list for the published site
- **styles.css** / **maintenance.css** - Responsive design with dark mode, contrast and forced-colours support
- **AGENTS.md** - Complete governance rules and standards

All analysis runs client-side using the GitHub REST API. No backend required.

## Maintenance Control Plane

`maintenance.html` is a separate, deterministic dashboard for ongoing repository maintenance: security
alert visibility, open Dependabot update PRs, and which updates are eligible for a low-risk merge path.
It is **not** an autonomous coding system and does not merge anything itself — normal repository CI
remains the merge gate for every change.

### What this proves, and what it doesn't

- It reports **evidence and policy-derived classifications**, not compliance or security guarantees.
- A repository with zero alerts shown may simply have `not_available` or `unknown` coverage for that
  signal (shown explicitly in the "Unavailable or unknown data" section) — absence of a finding is not
  the same as absence of risk.
- "Eligible for low-risk merge" means the policy in `maintenance-policy.yml` classifies the update as
  low-risk *once required CI passes* — it is a routing decision, not a merge action.
- No AI or LLM is involved in collecting evidence, classifying updates, or rendering this dashboard.

### Policy and data model

- **`maintenance-policy.yml`** (documented) / **`maintenance-policy.json`** (loaded) - versioned,
  conservative policy: which repositories are in scope, their tier, and how dependency updates are
  classified into risk states (`eligible`, `needs_review`, `needs_repair`, `blocked`, `ignored`). No
  implicit allow-all: an update that cannot be classified is always `needs_review`.
- **`policy/policy-engine.cjs`** - deterministic classifier (`classifyUpdate`) that applies the policy to
  one dependency update. Pure function, no network access, fully unit tested.
- **`policy/policy-validator.cjs`** - dependency-free JSON Schema validator used for both the policy file
  and the rollup data file.
- **`policy/policy.schema.json`** / **`policy/rollup.schema.json`** - the two schemas.
- **`fixtures/maintenance-rollup.sample.json`** - static sample rollup so the dashboard can be reviewed
  without any GitHub credentials.
- **`scripts/generate-maintenance-rollup.cjs`** - calls the GitHub REST API read-only for every repository
  in policy scope (every API call it makes to a *scanned* repository is a read), classifies each open
  Dependabot PR through `policy/policy-engine.cjs`, redacts anything token-shaped, caps text fields, and
  writes a schema-conformant `maintenance-rollup.json`. Runs with reduced coverage (reported as
  `unknown`, never guessed) when no token is available.
- **Private repositories are never scanned** - every output of the scan is public (the published
  rollup and the committed `maintenance-scan-state.json`), so private repositories are dropped at
  discovery, any repository whose visibility cannot be confirmed as public is skipped, and scan-state
  entries for repositories that are no longer public candidates are pruned on the next run. This is
  not configurable.
- **Repository discovery and scan scope** (`maintenance-policy.yml`'s `discovery` section) - when
  `repositories.include` contains an `"owner/*"` glob, candidate repositories are discovered via the
  GitHub API across `discovery.owners` (default: `mgifford`, `CivicActions`) rather than listed by hand.
  `discovery.exclude_forks` / `exclude_archived` (both default `true`) drop noise before anything is
  scanned; `repositories.include`/`exclude` patterns are still applied afterward as the final filter, so
  widening `discovery.owners` alone does not widen what is actually scanned. The shipped policy scans
  `"mgifford/*"` (public, non-fork, non-archived), up to `max_repos_per_run` (200) per run.
- **`maintenance-scan-state.json`** (committed) / **`policy/scan-state.cjs`** - tracks when each
  repository was last scanned. A repository whose `pushed_at` is unchanged since its last scan skips the
  expensive PR/CI-status work (`discovery.rescan_prs_after_days`, default 7, forces a rescan regardless)
  — but Dependabot alerts are always re-checked every run, since a new alert can appear against an
  unchanged dependency with no new push. `discovery.max_repos_per_run` (default 50) caps how many
  repositories one run processes. Ordering (`orderByActivityThenStaleness`) prioritizes coverage first
  (never-scanned repositories always come before already-scanned ones) and, within each of those two
  groups, more recently pushed-to repositories before long-dormant ones — so actively maintained work
  surfaces issues first, while coverage of everything still builds up over several scheduled runs rather
  than one very long/expensive run. Forks and archived repositories are excluded entirely before this
  ordering ever runs (`discovery.exclude_forks` / `exclude_archived`, both default `true`) — this
  project's own work takes priority over code merely hosted in the same account.
- **`.github/workflows/maintenance-inventory.yml`** - runs the script daily or on demand.
  Defaults to dry-run on manual dispatch (prints the rollup, writes nothing); scheduled runs publish the
  rollup as a 90-day workflow artifact. It never writes to, labels, comments on, or merges anything in
  any repository it *scans*. It does commit one file in *this* repository —
  `maintenance-scan-state.json` — and does so through a small pull request that must pass the same
  required `npm test` check as any other change to `main`, rather than bypassing branch protection.
  Works with or without the optional `MAINTENANCE_RO_TOKEN` repository secret (see
  [Setting up MAINTENANCE_RO_TOKEN](#setting-up-maintenance_ro_token)); without it, Dependabot alerts,
  security settings and classic branch protection report as `unknown` rather than failing the run.

### Setting up MAINTENANCE_RO_TOKEN

The scan works without a token, but several signals then read "could not be read" on the Maintenance
page. A read-only, fine-grained token fills them in:

1. GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token.
2. **Resource owner:** the account being scanned. **Repository access:** All repositories (private
   repositories are never scanned or published, whatever the token can see).
3. **Repository permissions, all Read-only:**
   - **Dependabot alerts** - alert severity (only the critical/high yes-or-no is published)
   - **Administration** - whether secret scanning and Dependabot security updates are on, and classic
     branch protection (rulesets are read without it)
   - Metadata is added automatically. Grant nothing else, and nothing with write access.
4. Set an expiry and a reminder to renew it.
5. In this repository: Settings → Secrets and variables → Actions → New repository secret named
   `MAINTENANCE_RO_TOKEN`.

The "Unavailable or unknown data" section on the Maintenance page groups every remaining gap and names
the permission or setting that would fill it. These instructions are also on that page.

### Use it for your own account

Nothing in the code is tied to one account; the account to scan is configuration.

1. **Fork or copy this repository** under your user or organization.
2. **Point the policy at your account:** in both `maintenance-policy.json` (read by the code) and
   `maintenance-policy.yml` (its documented mirror), set `discovery.owners` to your login and
   `repositories.include` to `"<your-login>/*"`. Replace the example `tiers.pilot` entries with your
   own repositories, or leave the list empty. The scan prints a warning on the Actions run if it is
   running under an account the policy does not name.
3. **Optional token:** add `MAINTENANCE_RO_TOKEN` as described above. Without it, each run scans at
   most 8 repositories to stay inside GitHub's 60 requests/hour unauthenticated limit.
4. **Enable GitHub Pages** (Settings → Pages, deploy from the default branch) to publish the dashboards.
5. **Add a branch ruleset** on the default branch requiring the `npm test` check, so the scan's
   automated data PRs, and any Dependabot auto-merge, are gated by tests.
6. **Dependabot pilot in other repositories (optional):** copy `.github/workflows/dependabot-pilot.yml`
   and `.github/scripts/` into a repository, then set the repository variable
   `MAINTENANCE_POLICY_REPO` to your copy (for example `your-login/tune-my-repos`). Otherwise it reads
   the policy from `mgifford/tune-my-repos`. Setting `MAINTENANCE_POLICY_REF` to a tag or commit SHA
   pins the policy, so a later change to the policy repository cannot change what auto-merges until
   you move the pin.

### Security alert visibility on the dashboard (sign-in required)

GitHub Pages for a public repository cannot require authentication, and the dashboard's rollup says which
repositories have unpatched urgent alerts. Hiding it with client-side JavaScript would not protect it, so the
data is **not published from this repository at all**:

- The scheduled workflow writes `maintenance-rollup.public.json` (no exact alert counts —
  `policy/public-redaction.cjs`) to a **private** repository, `mgifford/tune-my-repos-data`, using the
  `MAINTENANCE_DATA_TOKEN` secret. The full rollup with exact counts remains a private 90-day workflow artifact.
- `maintenance.html` shows only a sign-in form. After you paste a read-only fine-grained personal access token
  (Contents: read on the data repository), the page fetches the file straight from `api.github.com`. The token is
  held in `sessionStorage` (cleared when the tab closes or you press "Sign out") and is sent nowhere else.
  GitHub's OAuth/device flows cannot be used from a static page (no CORS, client secret required), so a token
  is the simplest gate that genuinely keeps the data private.
- The sign-in form has a visible label, keyboard-operable controls, errors announced via `role="alert"`, and
  focus moves to the data heading after a successful sign-in.
- Limitation: earlier versions of this repository committed `maintenance-rollup.public.json`; it remains in
  git history. Treat that older snapshot as public.
- Setup steps are in SETUP.md.

### Tests

Run `npm test` (uses Node's built-in test runner, no dependencies) to run the policy engine, schema
validator, rollup generator, and fixture-conformance test suites in `test/`.

`npm run browser:regressions` checks the dynamic loading state with axe in light and dark, with
more and less contrast, and verifies that the local `config.js` and `.env` token paths are wired. It uses the browser packages
installed by the site-check action; run `npm ci --prefix .github/actions/site-check` first.

### Shared site check for other repositories

`.github/actions/site-check` checks a built static site on a pull request, in the Chrome that GitHub's
runners already have. Only problems the live site does not already have fail it.

| Result | Effect |
| --- | --- |
| axe failure for a WCAG 2.2 A or AA rule, in light or dark mode | Blocks |
| JavaScript error, missing file or broken internal link | Blocks |
| axe result marked incomplete, or sideways page scrolling at 320 CSS pixels | Listed for human review |
| Third-party request that failed | Listed |

It loads pages in their first state only. It does not test keyboard use, focus, open menus, form errors,
forced colours or assistive technology, and a pass does not show WCAG conformance. The
[site check guide](docs/SITE-CHECK.md) covers setup, settings, running it on your computer and what it cannot
catch. [ACCESSIBILITY.md](ACCESSIBILITY.md) lists the
repositories that use it and where to find the results.

### Keeping monitoring cheap

Nothing here calls a model at runtime. Three mechanisms keep the cost of watching many repositories low:

- **Conditional requests.** A repository that looks unchanged by `pushed_at` is confirmed with one
  request for its open issue and pull request list, sent with the stored ETag. A 304 reply keeps the
  skip, costs no primary rate limit, and catches pull requests from forks and new issues that a push
  check cannot see. Any other outcome, including an unreadable list, does the full PR work. The run log
  prints counts of the three outcomes.
- **Delta digest.** `node scripts/generate-digest.cjs --previous <old> --current <new>` writes a short
  Markdown list of what changed between two rollups: new urgent alerts, newly failing update PRs, new
  pull requests from people, changed recommended actions, repositories added or removed. A quiet run is
  one line. The workflow writes it to the private data repository only, because it names repositories
  with urgent alerts. It is not uploaded as an artifact.
- **Scheduled workflow health.** `node scripts/report-scheduled-health.cjs --rollup <rollup>` lists the
  scheduled workflows that are failing now, for how many runs in a row and since when, plus any that
  GitHub switched off for inactivity. It makes two requests per repository. The workflow writes it to
  the private data repository beside the digest.
- **Summary.** `node scripts/generate-digest.cjs --current <rollup> --summary` prints about ten lines of
  totals. Give a reviewer (a person or a model) the digest and the summary, not the rollup.

`templates/dependabot.yml` is a baseline for other repositories: weekly schedule, minor and patch
updates grouped, majors kept separate, and a short cooldown for version updates.

## Resource Accounting

Tune My Repos now has a deterministic, local resource-accounting layer for the
work it performs. It is deliberately **not** a single sustainability score and
it does not use AI to measure, classify, aggregate, or explain resources.

```text
local command / CodeCarbon CSV / AI usage record
                    |
                    v
      versioned resource evidence (schema 1.0.0)
                    |
                    v
      local ledger + task records (gitignored)
                    |
                    v
   sanitized aggregate rollup (JSON, Markdown, CSV)
```

### Status

- **Phase 1 (local baseline): implemented.** CodeCarbon 3.3.3 CSV units were
  audited, the original `emissions.csv` is analyzed in
  [docs/CODECARBON.md](docs/CODECARBON.md), and `scripts/resource-run.cjs`
  measures any command with optional offline CodeCarbon.
- **Phase 2 (CLEER-ready telemetry): implemented.** Provider-neutral AI request
  records, token-category normalization, model matching, a versioned per-token
  factor interface, uncertainty preservation, synthetic fixtures, and an
  accessible static dashboard.
- **Monthly resource cycle:** `.github/workflows/resource-cycle.yml` runs on
  the first day of each month at 08:00 UTC (and on demand). It dry-runs the
  inventory, aggregates API/Actions evidence, validates it, and publishes the
  sanitized report to the private data repository. It does **not** use
  CodeCarbon and does not publish to Pages.
- **Quarterly cache check:** `.github/workflows/inventory-cache-check.yml` runs
  on the first day of January, April, July and October (and on demand). It uses
  the current scan state and previous public rollup to measure conditional
  request/304 reuse, then records aggregate cache history privately. It does
  not use CodeCarbon and does not publish to Pages.
- **Not implemented:** live AI-assisted maintenance, actual CLEER per-token
  coefficients, portfolio-wide CI consumption beyond the current inventory
  run, portfolio-wide evidence import, and a published production resource
  report. GitHub API counters are emitted by the inventory generator; Actions
  run/job metadata is opt-in. See
  [docs/AI-RESOURCE-ACCOUNTING.md](docs/AI-RESOURCE-ACCOUNTING.md) for the
  handoff and the CLEER licence/coefficient blocker.

### What it measures, and what it does not

| Component | Evidence | Boundary |
|---|---|---|
| Local command | `/usr/bin/time` CPU, peak RSS, wall clock; optional CodeCarbon energy/emissions | tracked process and descendants |
| Remote AI inference | provider-reported token categories; CLEER/EcoLogits estimates only when a licensed local factor dataset exists | accelerator inference (or the dataset's labelled boundary) |
| GitHub Actions | workflow/job metadata and elapsed time; run/jobs API collection is opt-in for occasional runs | hosted runner elapsed time, **not** CPU time or electricity |
| GitHub API | request/status/304/cache/byte/security-check counters from the instrumented inventory generator | request counts, never converted to energy by an arbitrary factor |

CodeCarbon is optional. The Node.js application and the full test suite work
without Python or CodeCarbon. No telemetry is sent to CodeCarbon's services; the
wrapper uses offline mode so no geographic lookup is made. Raw measurements,
ledgers, task labels and evidence paths stay in `.resource-cache/` (gitignored).
Only explicitly sanitized aggregates are publishable.

### Commands

```bash
# Measure one command with process accounting only
node scripts/resource-run.cjs \
  --activity=test-suite --task=maintenance-baseline -- npm test

# Measure with optional offline CodeCarbon
CODECARBON_BIN="$HOME/.venvs/codecarbon/bin/codecarbon" \
  node scripts/resource-run.cjs \
    --activity=repository-inventory --task=incremental-inventory \
    --codecarbon -- node scripts/generate-maintenance-rollup.cjs

# Controlled benchmark: repetitions, median, variability, overhead
node scripts/resource-benchmark.cjs --workload=test-suite --repetitions=3
node scripts/resource-benchmark.cjs --workload=noop --repetitions=5 --codecarbon

# Task lifecycle (a successful command is not a verified outcome)
node scripts/resource-task.cjs start repository-inventory \
  --activity=repository-inventory --deliverable=inventory
node scripts/resource-task.cjs verify repository-inventory \
  --evidence-kind=artifact --evidence=reports/resources/RESOURCE-SUMMARY.md

# One instrumented inventory run (API counters only; do not loop it)
node scripts/generate-maintenance-rollup.cjs --dry-run \
  --resource-out=maintenance-inventory.resource.jsonl
node scripts/import-resource-evidence.cjs \
  --events=maintenance-inventory.resource.jsonl

# Sanitized reports (JSON + Markdown + CSV) and schema validation
npm run resource:report
npm run resource:sample
npm run resource:validate -- fixtures/resource/resource-events.synthetic.jsonl

# Quarterly cache/304 measurement (manual trigger; scheduled quarterly)
gh workflow run inventory-cache-check.yml --ref main

# Monthly local energy evidence (Option B)
# 1. Measure locally with CodeCarbon
CODECARBON_BIN="$HOME/.venvs/codecarbon/bin/codecarbon" \
  node scripts/resource-run.cjs \
    --activity=test-suite --task=monthly-local-baseline \
    --label="Monthly local CodeCarbon baseline" --codecarbon -- npm test
# 2. Export only sanitized local evidence
node scripts/export-local-resource-evidence.cjs \
  --out=local-resource-evidence.jsonl --activity=test-suite --latest=1
# 3. Commit local-resource-evidence.jsonl to the PRIVATE data repository
#    (never this public repository). The monthly workflow fetches it there.

# Static dashboard (defaults to the published sanitized aggregate)
python3 -m http.server 8000 --bind 127.0.0.1
# http://localhost:8000/resources.html
```

### Files and documents

- `scripts/resource-run.cjs` — optional CodeCarbon wrapper; preserves exit
  status; unique raw directory per measurement; overlap detection.
- `scripts/resource-benchmark.cjs` — configurable, fixture-only benchmark
  facility; no repeated GitHub API traffic.
- `scripts/generate-resource-rollup.cjs` — aggregate-only, privacy-scanned
  reports.
- `scripts/import-resource-evidence.cjs` — CodeCarbon CSV, AI usage, CLEER
  dashboard coverage import.
- `policy/resource-evidence.schema.json`, `resource-task.schema.json`,
  `resource-factor.schema.json`, `resource-rollup.schema.json` — versioned
  contracts.
- [docs/RESOURCE-METHODOLOGY.md](docs/RESOURCE-METHODOLOGY.md) — units,
  boundaries, uncertainty, functional units.
- [docs/RESOURCE-BASELINE.md](docs/RESOURCE-BASELINE.md) — the measured local
  baseline, benchmark table and its limits.
- [docs/CODECARBON.md](docs/CODECARBON.md) — the actual CSV audit and Apple
  Silicon limits.
- [docs/AI-RESOURCE-ACCOUNTING.md](docs/AI-RESOURCE-ACCOUNTING.md) — AI
  telemetry, CLEER findings and handoff.
- [docs/RESOURCE-PRIVACY.md](docs/RESOURCE-PRIVACY.md) — privacy review.
- [docs/RESOURCE-PUBLICATION-PLAN.md](docs/RESOURCE-PUBLICATION-PLAN.md) — staged,
  privacy-gated publication plan.
- [`resource-data/`](resource-data/README.md) — the published sanitized
  aggregate and its provenance.
- [docs/DRUPAL-CORE-LAB-ALIGNMENT.md](docs/DRUPAL-CORE-LAB-ALIGNMENT.md) —
  shared evidence format.

### Publishing the sanitized Pages aggregate

The monthly workflow now fetches `local-resource-evidence.jsonl` from the
private data repository and rejects it when it is older than 45 days. This is
the Option B path: local CodeCarbon energy plus GitHub API/Actions evidence in
one sanitized report.

The public page now reads the sanitized aggregate in
[`resource-data/`](resource-data/README.md), which combines GitHub API/Actions
evidence with the monthly sanitized local CodeCarbon evidence. The synthetic
sample remains available as a comparison source.

After each successful monthly cycle, `.github/workflows/publish-resource-pages.yml`
copies the reviewed aggregate into `resource-data/` and opens a pull request.
It never auto-merges; the normal CI/site checks and a person must approve it.
Do not commit the raw ledger, task records, raw CSVs or any report containing
repository names. See
[docs/RESOURCE-PUBLICATION-PLAN.md](docs/RESOURCE-PUBLICATION-PLAN.md).

The existing accessibility, security, governance and verification
requirements are unchanged. Resource accounting cannot bypass private
repository exclusions, private maintenance reporting, ETag/cache validation,
scan prioritization, or required CI gates.

### Phase 3 pilot: Dependabot auto-merge (tune-my-repos only)

`tune-my-repos` is currently the **only** repository running the Dependabot pilot
(`.github/workflows/dependabot-pilot.yml` + `.github/dependabot.yml`, scoped to the `github-actions`
ecosystem only — this repo has no other dependencies today). The pilot:

- Labels every Dependabot PR with its computed dependency class, update type, and risk state
  (`maintenance:github-actions`, `maintenance:patch`, `maintenance:eligible`, etc.)
- Requires branch protection on `main` with `npm test` as a required status check (configured via a
  repository ruleset; this was a prerequisite, not something this workflow sets up itself)
- Only *requests* GitHub's native auto-merge (`gh pr merge --auto`) for PRs the policy classifies as
  `eligible` — it never bypasses or overrides the required check; GitHub itself still waits for `npm test`
  to pass before merging anything
- Is **off by default**: auto-merge only activates when the repository variable
  `MAINTENANCE_AUTOMERGE_ENABLED` is set to `true` in Settings → Secrets and variables → Actions → Variables.
  Labeling runs regardless, so you can review classifications before opting in to auto-merge.
- Never auto-merges: major updates, anything outside policy scope, anything the title parser can't
  classify, or anything a human hasn't enabled auto-merge for at the repository level.

#### Rollout checklist for additional pilot repositories

Before copying this pilot to another repository:

1. [ ] Add the repository to `maintenance-policy.yml`'s `repositories.include` and to the `pilot` tier
   (or `standard`, once past the pilot stage), and regenerate `maintenance-policy.json` to match.
2. [ ] Confirm the repository's actual dependency ecosystems (npm, pip, etc.) and write a
   `.github/dependabot.yml` scoped to what's really there — do not copy this repo's github-actions-only
   config blindly. (A repository relying on GitHub's native Dependabot security-updates toggle instead
   of a scheduled `dependabot.yml` works too; the pilot doesn't require one specifically.)
3. [ ] Set up branch protection / a ruleset on the repository's default branch requiring at least one
   real CI check to pass (the repository's own test suite, not `tune-my-repos`' `npm test`). Use the
   check's exact reported name (visible on any past PR's checks list or via
   `gh api repos/OWNER/REPO/commits/BRANCH/check-runs`) — a close-but-not-exact name (e.g. a job's
   display label instead of its real check-run name) will never be satisfied and silently blocks every
   merge on the repository. Also pin the ruleset to the correct repository — editing a ruleset on the
   wrong repo's settings page is an easy, hard-to-notice mistake, confirm the URL first.
4. [ ] Copy `.github/workflows/dependabot-pilot.yml`, `.github/scripts/classify-dependabot-pr.cjs`,
   `.github/scripts/ensure-maintenance-labels.sh`, and `.github/scripts/maintenance-label-names.cjs` as-is
   — no path edits needed. The workflow fetches a fresh, read-only copy of the policy engine (`policy/`,
   `scripts/`, `maintenance-policy.json`) from `mgifford/tune-my-repos` on every run (see
   `POLICY_ROOT` in `classify-dependabot-pr.cjs`), so these four files are the only things that live in
   the pilot repository itself; a future policy or bug fix in `tune-my-repos` takes effect on the next PR
   event with no manual re-sync.
5. [ ] Two GitHub repository settings are required for auto-merge to actually complete, separate from
   everything above, and both default to **off** on every repository — confirm or set both before
   expecting auto-merge to work, or every attempt will fail with a `GraphQL: Resource not accessible by
   integration` error that looks like a permissions bug in the workflow itself (it is not):
   - **Settings → General → Pull Requests → "Allow auto-merge"** (`allow_auto_merge` via the API)
   - **Settings → Actions → General → Workflow permissions → "Allow GitHub Actions to create and
     approve pull requests"** (`can_approve_pull_request_reviews` via the API) — without this, the
     workflow's own token can label and request auto-merge but can never actually complete a merge,
     regardless of any permissions set in the workflow YAML itself.
6. [ ] Leave `MAINTENANCE_AUTOMERGE_ENABLED` unset (auto-merge off) for at least one full review cycle of
   labeled-but-not-merged PRs before enabling it.
7. [ ] Confirm with the repository's actual maintainer(s) — not just `mgifford` — before enabling
   auto-merge on a repository with other contributors.
8. [ ] A PR already open before the pilot workflow was added (or before the workflow itself changes
   later) has its required checks pinned to its own stale base commit, and will keep failing even after
   a fix is merged to the default branch until its branch is explicitly updated
   (`gh api -X PUT repos/OWNER/REPO/pulls/NUMBER/update-branch`, or the "Update branch" button in the
   GitHub UI). This is normal GitHub behavior, not a bug — expect to do this once per already-open PR
   the first time the pilot is enabled on a repository.

### Library-change suggestions

For each public repository, the scan reads the root `package.json` and flags direct npm dependencies
that are compromised, deprecated, unmaintained (no npm release in over two years) or replaceable by a
built-in API or a lighter package. Sources are a short curated list in `policy/library-advice.cjs` and
npm registry facts; no AI. Suggestions appear in the "Library suggestions" section of the Maintenance
page and are never applied automatically. Limits: npm only, root manifest only, direct dependencies
only.

## GitHub Actions Integration

Use the provided workflow to analyze repositories automatically:

```yaml
# .github/workflows/analyze.yml
# Trigger manually or on schedule
```

## Standards and Compliance

All evaluations follow the rules defined in [AGENTS.md](AGENTS.md), including:

- Open source and inner source best practices
- Security and legal risk reduction
- Accessibility guidance against WCAG 2.2 AA (the tool does not claim conformance)
- OpenChain ISO/IEC 5230 and CHAOSS signals only where the tool can verify them;
  otherwise the limitation is reported rather than hidden

## Frequently Asked Questions

### Why is there no "Sign in with GitHub"?

GitHub's OAuth web flow needs a server to exchange the login code using a client secret, and
GitHub's device flow cannot be called from a browser. A static GitHub Pages site has neither, so
a working sign-in would mean running and securing a separate proxy service. That is more
infrastructure to maintain than the benefit is worth here, so the published site is unauthenticated.
For a full, regularly updated view of an account, use the scheduled
[Maintenance Control Plane](maintenance.html).

### How do I use a token locally?

For local development only: copy `.env.example` to `.env` (or `config.example.js` to `config.js`)
and set `GITHUB_TOKEN` to a fine-grained, read-only Personal Access Token. Both files are
gitignored; `config.js` is no longer tracked. The loader accepts both on local development
origins (localhost, 127.0.0.1, [::1], file://, or a `.local` hostname). The browser console
logs whether a token is present.

### How does organization-level governance file detection work?

Organizations and personal accounts can put some default community health files in a public repository named `.github`. GitHub uses those defaults for other repositories that do not have their own file of that type. The tool follows GitHub's
[default community health file documentation](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/creating-a-default-community-health-file)
as checked on 2026-12-19.

**Examples:**
- https://github.com/chaoss/.github - CHAOSS organization-level files
- https://github.com/civicactions/.github - CivicActions organization-level files

**How tune-my-repos handles this:**
1. It checks the repository tree first, including supported alternate locations and filenames.
2. If a supported file type is missing locally, it reads one tree from the owner's public `.github` repository. Private `.github` repositories do not supply inherited defaults.
3. It marks a supported file as **inherited** only when its type is on the explicit allowlist and the file is at a documented location.
4. It records a README link as **linked external guidance**, not as a repository file or an inherited default.
5. If the lookup could not run, it reports **not checked** or **lookup failed**. It does not claim the file is missing.

The allowlist includes `ACCESSIBILITY.md`, `CODE_OF_CONDUCT.md`,
`CONTRIBUTING.md`, `FUNDING.yml`, `SECURITY.md`, `SUPPORT.md`, the documented
issue, pull request and discussion forms, and `VULNERABILITY_REPORT.yml`
or `.yaml`. The current checklist evaluates ACCESSIBILITY, CODE_OF_CONDUCT,
CONTRIBUTING and SECURITY. It also recognises supported alternate locations
such as `docs/` and nested files in the `.github` repository.

**Not inherited: `LICENSE`, `CHANGELOG`, `SUSTAINABILITY.md` or arbitrary
documentation.** An organization-level LICENSE is useful context, but GitHub
does not apply it to each repository and this tool does not let it satisfy the
repository license check. Regression tests cover these boundaries and the
exact source date of the allowlist.

## Related Resources

This tool recommends governance files based on open standards:

- **[ACCESSIBILITY.md template](https://github.com/mgifford/ACCESSIBILITY.md)** - Open standard for project accessibility transparency and WCAG conformance tracking
- **[SUSTAINABILITY.md template](https://github.com/mgifford/SUSTAINABILITY.md)** - Project instructions for reducing digital emissions and environmental impact
- **[agents.md](https://agents.md/)** - The agents.md standard for AI agent instructions
- **[Open Care Commons](https://github.com/mgifford/occ)** - Community Health v2 methodology and evidence exchange
- **[DPI Ecosystem Atlas](https://github.com/mgifford/dpg-dpi-govstack-map)** - Community health provenance and GitHub enrichment
- **[OSS Red Flag Checker](https://github.com/dbsystel/oss-red-flag-checker)** - Prior CLA/DCO and contribution-risk checks, reviewed for false-positive lessons
- **[CHAOSS](https://chaoss.community/)** - Community health metric definitions and context
- **[REUSE](https://reuse.software/)** - Machine-readable licensing information
- **[SPDX license list](https://spdx.org/licenses/)** and **[OSI license list](https://opensource.org/licenses/)** - Authoritative license references

## AI Disclosure

This project was built with AI assistance. The following AI tools have been used:

### GitHub Copilot (code generation and maintenance)

**Used to build this project.** GitHub Copilot and the GitHub Copilot Agent have been used to:
- Generate and refactor JavaScript source code (`analyzer.js`, `app.js`, `cache.js`, `env-loader.js`, and the since-removed `auth.js`)
- Draft and update documentation (`README.md`, `AGENTS.md`, and other Markdown files)
- Implement feature branches and bug fixes (evidenced by branches prefixed `copilot/` and, in git history, the former `IMPLEMENTATION_SUMMARY.md` file)

The `.github/copilot-instructions.md` file configures Copilot's behavior for this repository.

### Claude Code (code generation, review and documentation)

**Used to build this project.** Anthropic's Claude Code has been used to write and test changes to the
maintenance scan, the dashboards, the workflows and the documentation, including the removal of the
sign-in, private-repository exclusion, Dependabot PR triage and library-change suggestions. Its
commits carry a `Co-Authored-By: Claude` trailer. Each change went through a pull request that the
maintainer reviewed and merged.

### Runtime AI use

**No AI is used at runtime.** When the application runs in a browser, it calls the GitHub REST API directly using vanilla JavaScript. No LLM or AI inference service is invoked during normal operation. The resource-accounting scripts, ledger, aggregation, reports and dashboard are also deterministic; they do not call a model. The AI usage records in `fixtures/resource/` are synthetic test fixtures, not live provider requests.

### AI-assisted development (DeepSeek Harness)

The resource-accounting implementation, tests and documentation, and the later
analyzer/UI changes (result sorting, community signals, README topic
suggestions, technology-aware accessibility guidance, GitHub Flavored Markdown
prompt notes, SECURITY.md, and SUSTAINABILITY.md), and the shared repository
evidence layer were developed with an AI coding agent (DeepSeek Harness)
under human review. The analysis is deterministic; the agent did not make live
AI requests, did not measure resources with AI, and is not part of the runtime
system. Any future AI-assisted maintenance must follow the task, evidence,
budget and verification requirements in `AGENTS.md` and
`docs/AI-RESOURCE-ACCOUNTING.md`.

### Browser-based AI

**No browser-based AI is used.** The application does not use browser built-in AI APIs (e.g., the Chrome `window.ai` API), WebLLM, ONNX Runtime Web, or any other client-side model inference. All logic is pure JavaScript with no on-device model inference.

---

## License

AGPL

## Security

See [SECURITY.md](SECURITY.md). Report vulnerabilities through GitHub's private
vulnerability reporting on the repository's **Security** tab. No public security
email is published.

---

**Note**: This tool provides recommendations and evidence signals. It does not claim compliance or make legal determinations. Consult appropriate experts for legal, security, and accessibility decisions.
