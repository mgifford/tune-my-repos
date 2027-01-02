# Agent learnings

**Last reviewed:** 2026-12-19 against `main` at `5e89aa1`.

Durable, evidence-based notes shared between agent sessions. This file is
**not policy**; [AGENTS.md](../AGENTS.md) and explicit human instructions
override it.

## How this is shared

`AGENTS.md` is re-read at the start of each session but is not a memory store.
This file is the shared memory: agents read it at the start of a task and append
verified lessons after a task. The commit is the handoff; chat history is not
available to the next query.

## Rules

- Record only reusable, verified lessons: a working command, a failure mode, a
  source of truth, or a correction.
- Include date, scope, lesson, evidence, confidence, and a review-after date.
- Do not store secrets, tokens, private repository names, prompts, transcripts,
  personal data, or unverified guesses.
- Re-verify older entries before relying on them. Delete or correct entries that
  are wrong.
- Keep entries short. Link to the evidence instead of copying it.
- Do not treat a learning as a recommendation without the context in `AGENTS.md`.

## Entry format

```text
### YYYY-MM-DD — short title
- Scope:
- Lesson:
- Evidence:
- Confidence: high | medium | low
- Review after: YYYY-MM-DD
- Status: current | superseded | wrong
```

## Review log

- **2026-12-19** — Reviewed all entries against `main` at `5e89aa1`, re-checked their
  evidence and opened focused issues for the two unresolved lessons
  ([#179](https://github.com/mgifford/tune-my-repos/issues/179) token configuration, [#180](https://github.com/mgifford/tune-my-repos/issues/180) dynamic-state accessibility coverage). One
  correction: the 2026-12-11 contrast entry covered the rendered results view
  only; the loading state still failed. Added the 2026-12-19 entry below.
  No secrets or private data were recorded.
- **2026-12-19 wrap-up** — Resolved #179 (token configuration) and #180 (dynamic
  loading-state browser check) in this PR. Added `test/config-token.test.js` and
  `scripts/check-browser-regressions.cjs`; the site-check workflow now runs the
  browser regressions.

## Entries

### 2026-12-19 — Dynamic loading state was missing from contrast checks
- Scope: accessibility, `styles.css`, site check, colour contrast.
- Lesson: a clean axe run on the idle page and the rendered results view did
  not cover the visible loading state. `#loadingSection p` used
  `--primary-color` (`#0969da`) on the dark background (`#0d1117`) — 3.64:1 at
  16px normal weight. The fix is a per-element dark override to `var(--link)`
  for `#loadingSection p` and the spinner top border; do not change the global
  primary token because it is also a button background. Test every state in
  which a colour can appear, including loading and progress, in light and dark.
  The PR site check passed before this fix because it never triggers analysis.
- Evidence: Accessibility Insights for Web 2.49.0 / axe-core 4.11.3 on
  `https://mgifford.github.io/tune-my-repos/?u=gsa`, element `#progressText`
  (3.64:1); [PR #170](https://github.com/mgifford/tune-my-repos/pull/170), commit `389a7f7`; `styles.css` dark-mode block; local
  axe-core 4.11.3 with `#loadingSection` shown reports zero violations in
  light and dark. Tracking: [#180](https://github.com/mgifford/tune-my-repos/issues/180).
- Confidence: high
- Review after: 2027-03-31
- Status: fixed 2026-12-19 (see [#180](https://github.com/mgifford/tune-my-repos/issues/180))
- Resolution: `scripts/check-browser-regressions.cjs` shows the loading state and
  runs axe in light and dark; the site-check workflow runs it after installing
  the browser packages. It also checks the `config.js` / `.env` token paths.

### 2026-12-11 — Deterministic starters beat AI for boilerplate
- Scope: `templates.js`, recommendation actions.
- Lesson: common governance files can be generated from repository facts
  (name, branch, license, detected stack) with TODOs for commands, contacts,
  versions, and claims. This is deterministic and works without AI; the AI
  prompt can include the starter as a base for customization. Never template
  LICENSE or invent a contact.
- Evidence: `templates.js`, `test/templates.test.js`, and the "Copy starter
  file" button in `app.js`.
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-11 — robots.txt and sitemap.xml are site-level, not page-level
- Scope: `analyzer.js`, SEO/AEO checks.
- Lesson: `robots.txt` lives at the origin root, while `sitemap.xml` may be
  under the project path or at the root. Check both and follow a `Sitemap:`
  declaration from robots.txt first. If a declared sitemap is unreadable, report
  unknown, not missing; a 404 is absent and can be reported.
- Evidence: `checkSiteFiles` in `analyzer.js`; `siteFileFindings` in
  `analyzer-helpers.js`; tests cover valid, absent, unreadable, wildcard
  disallow, and empty sitemap cases.
- Confidence: high
- Review after: 2027-03-31
- Status: current

### 2026-12-11 — GitHub Pages allows browser metadata fetches
- Scope: `analyzer.js`, SEO/AEO checks.
- Lesson: GitHub Pages responses include `access-control-allow-origin: *`, so
  the deployed HTML can be fetched from the browser for head-metadata checks.
  A failed fetch is unknown, not evidence that the tags are missing. The checks
  inspect metadata only; they do not rank, crawl, or prove AEO.
- Evidence: `curl -H "Origin: http://localhost:8765"` to the live site returned
  `access-control-allow-origin: *`; `analyzePageMetadata` in
  `analyzer-helpers.js`; unit tests cover good, thin, noindex, and invalid
  JSON-LD pages.
- Confidence: high
- Review after: 2027-03-31
- Status: current

### 2026-12-11 — SVG favicon needs a raster fallback
- Scope: `index.html`, `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`.
- Lesson: A single SVG favicon works in current browsers, but a 32px PNG
  fallback and a 180px `apple-touch-icon` cover older/iOS surfaces. The tool
  flags a missing icon, then a missing SVG when only a raster icon exists.
- Evidence: head tags in `index.html`, `maintenance.html`, `resources.html`;
  `seoAeoFindings` checks `hasIcon` and `hasSvgIcon`.
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-11 — Adoption context is not maturity
- Scope: community health, prioritization, OCC comparison.
- Lesson: stars, forks, watchers, and downloads are adoption context. They may
  inform a triage order but must not be folded into maturity or a health score.
  OCC's Community Health v2 methodology gives adoption context 0% weight for
  this reason.
- Evidence: `docs/software/community-health-methodology-v2.md` and
  `docs/software/community-health-v2-scoring.md` in
  [mgifford/occ](https://github.com/mgifford/occ); our `analyzer-helpers.js`
  `sortResults(..., 'community')` uses a transparent lexicographic order.
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-11 — Contributor count costs one API request
- Scope: `analyzer.js`, community signals.
- Lesson: `/repos/{owner}/{repo}/contributors?per_page=1&anon=1` exposes a
  `Link` header with `rel="last"`; its page number is the contributor count.
  One request is acceptable for a single-repository analysis, not for every
  repository in an account scan. Batch mode uses stars, forks, and watchers.
- Evidence: `analyzer.js` `fetchContributorCount`; `test/analyzer.test.js`
  covers the Link header, the no-Link fallback, and a failed request (unknown,
  not zero).
- Confidence: high
- Review after: 2027-03-31
- Status: current

### 2026-12-11 — README keywords come from raw.githubusercontent.com
- Scope: topic suggestions.
- Lesson: `raw.githubusercontent.com` supports CORS for a plain `text/plain`
  fetch and does not spend GitHub API quota. It is suitable for public README
  keyword extraction; private repositories fall back to the generic
  recommendation.
- Evidence: response headers on a raw README request include
  `access-control-allow-origin: *`; implementation in `analyzer.js`
  `fetchReadmeText`.
- Confidence: high
- Review after: 2027-03-31
- Status: current

### 2026-12-11 — Results-view contrast was failing
- Scope: accessibility, results UI.
- Lesson: axe 4.10.2 found `.badge-important` at 2.91:1 and, in dark mode,
  `.maturity-high` at 3.72:1 and the details summary at 3.64:1. The fixed tokens
  and dark overrides now produce zero axe violations in light and dark on the
  local results view.
- Evidence: axe runs on `index.html` with rendered result cards; `styles.css`
  tokens and dark-mode overrides; `test/analyzer-helpers.test.js` covers sorting,
  not axe.
- Correction: this entry covered the rendered results view only. The loading
  state still failed until PR #170; see the 2026-12-19 entry.
- Confidence: high
- Review after: 2027-03-31
- Status: current (scope corrected 2026-12-19)

### 2026-12-11 — Local token configuration is still not wired
- Scope: `config.js`, `env-loader.js`, `app.js`.
- Lesson: `config.js` declares `const CONFIG`, but `getGitHubToken()` reads
  `window.CONFIG`, which is undefined for a top-level `const`. A token placed in
  `config.js` is ignored, and `.env` loading also fails when `config.js` exists.
  This was reported in the review but not fixed in the recommendation/UI change; filed as [#179](https://github.com/mgifford/tune-my-repos/issues/179).
- Evidence: browser evaluation showed `typeof CONFIG === "object"` and
  `window.CONFIG === "undefined"`; `getGitHubToken()` returned `""` after
  setting `CONFIG.GITHUB_TOKEN`.
- Confidence: high
- Review after: 2027-03-31
- Status: fixed 2026-12-19 (see [#179](https://github.com/mgifford/tune-my-repos/issues/179))
- Resolution: `config.example.js` sets `window.CONFIG`; `config.js` is untracked; the
  loader loads an optional local `config.js` on development origins and `.env`
  overrides it. `test/config-token.test.js` and the browser regressions cover both paths.

### 2026-12-11 — OCC has no AGENTS.md
- Scope: mgifford/occ.
- Lesson: OCC has no root or nested `AGENTS.md`; it uses dated handover files
  under `docs/handover/`, a knowledge search/MCP surface, and attribution
  records for learning and provenance. Those are not agent instructions and are
  not automatically loaded by coding agents.
- Evidence: `find` over a fresh clone found no `AGENTS.md`; raw
  `AGENTS.md` returned 404; `docs/handover/` exists.
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-19 — Keep prior evidence through a failed refresh
- Scope: `repository-evidence.js`, `cache.js`, `repo-cache.cjs`, `app.js`.
- Lesson: a cache miss caused by expiry, a changed push time or a failed
  refresh must not delete the last verified result. Keep it separately, merge
  observations by stable ID, mark the retained value `stale`, and record
  `last_attempt`. A failed refresh also must not overwrite the cache entry.
- Evidence: `mergeObservations`, `mergeBundles`, `markBundleStale` and
  `AnalysisCache.getPrevious`; deterministic merge/cache tests; the browser
  check simulates a 500 and confirms the UI shows Stale and keeps the entry.
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-19 — GitHub inheritance needs an allowlist and the org tree
- Scope: `governance-resolution.js`, `analyzer.js`.
- Lesson: check the repository tree (root, `.github`, `docs` and supported
  names) before inheritance. Only a public organization `.github` repository
  supplies supported community-health defaults. Licenses, changelogs and
  SUSTAINABILITY policies are not inherited. One tree read per owner avoids
  per-file contents requests and finds nested files the old root lookup missed.
- Evidence: the live pilot removed two missing-ACCESSIBILITY/SUSTAINABILITY
  findings in `mgifford/dpg-dpi-govstack-map` and one CODE_OF_CONDUCT finding
  in `apache/kafka`; a DB Systel fork correctly gained its missing LICENSE
  finding. See `docs/PILOT-REPORT-2026-12-19.md`.
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-19 — Raw GitHub README responses are text/plain
- Scope: `analyzer.js` raw text readers.
- Lesson: raw.githubusercontent.com serves Markdown as `text/plain` (or
  `text/markdown`), so rejecting every non-HTML content type discards the
  README before analysis. Accept text-like responses, cap the read and still
  treat the content as untrusted data.
- Evidence: `fetchReadmeText` now accepts `text/*`; `test/analyzer-evidence.test.js`
  has a text/plain response fixture.
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-19 — Evidence UI checks need a settled colour transition
- Scope: `scripts/check-evidence-ui.cjs`, `styles.css`.
- Lesson: the existing button background transition can make an immediate axe
  scan after an OS colour-scheme change sample an intermediate low-contrast
  background. Wait for the transition to settle before measuring. The committed
  check waits 350 ms and runs axe in light, dark, contrast-more and
  forced-colours modes.
- Evidence: the first dark-mode scan reported five `secondary-btn` contrast
  failures during the transition; after settling, all four scans had zero
  violations. This is a detector result, not a conformance claim.
- Confidence: high
- Review after: 2027-03-31
- Status: current

### 2026-12-29 — Select axe rules by WCAG tag, not by impact
- Scope: `.github/actions/site-check/site-check.cjs`.
- Lesson: axe leaves `target-size` off by default, so a default run filtered by
  impact never tests WCAG 2.2 target size, and an impact filter hides moderate
  A and AA failures. Name the A and AA tags, including `wcag22aa`, instead.
- Evidence: the "tests dark mode, WCAG 2.2 A and AA rules" test in
  `test/site-check.test.js`, with axe-core 4.14.1.
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-31 — Check that offline support really installs
- Scope: GitHub Pages sites with a service worker.
- Lesson: a page can log that a service worker registered when it never installs.
  Three causes to look for: precache paths that miss the repository name, so one
  404 rejects `cache.addAll`; a script kept in `assets/js/`, which can only cover
  that folder; and testing registration instead of loading a page with the
  network off. All `mgifford.github.io` projects share one origin, so prefix cache
  and `localStorage` names, and delete only caches with that prefix.
- Evidence: [inclusive-emergency-readiness#107](https://github.com/mgifford/inclusive-emergency-readiness/pull/107);
  saved pages opened on the live site with Chrome offline.
- Confidence: high for Chrome; not tested in Safari or Firefox
- Review after: 2027-06-30
- Status: current

### 2026-12-31 — What a passing site check leaves untested
- Scope: `.github/actions/site-check`, repositories that use it.
- Lesson: the check blocks service workers, does not press buttons, and opens only
  the listed pages. It passed while offline use, two display switches and the
  previous and next links on unlisted pages were broken. List one page for each
  layout, and test switches, saved settings and offline use separately. axe also
  cannot decide contrast over a gradient, so check that text by hand.
- Evidence: [inclusive-emergency-readiness#107](https://github.com/mgifford/inclusive-emergency-readiness/pull/107) and
  [#108](https://github.com/mgifford/inclusive-emergency-readiness/pull/108).
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-31 — Smooth scrolling hides sideways scrolling from a script
- Scope: scripted WCAG 1.4.10 Reflow checks at 320 CSS pixels.
- Lesson: with `scroll-behavior: smooth`, reading `scrollX` straight after
  `scrollTo()` returns 0, so every page seems to pass. Use
  `scrollTo({ left: 9999, behavior: 'instant' })`. Confirm the script reports a
  page known to scroll before trusting a clean result.
- Evidence: a first run reported 0 pages on a site where 15 of 44 scrolled;
  [inclusive-emergency-readiness#106](https://github.com/mgifford/inclusive-emergency-readiness/pull/106).
- Confidence: high
- Review after: 2027-06-30
- Status: current

### 2026-12-31 — Trace an unfamiliar package before keeping it
- Scope: npm dependencies, Dependabot.
- Lesson: a package nobody recognises usually came with another tool. In
  inclusive-emergency-readiness, `basic-ftp` came with Pa11y, through Puppeteer's
  proxy support. It was not part of the low-bandwidth design. Removing Pa11y
  removed it, and Dependabot closed its own pull request. `npm ls <package>` or
  `npm explain <package>` shows the chain.
- Evidence: `package-lock.json` at `48abcc9` in that repository;
  [#104](https://github.com/mgifford/inclusive-emergency-readiness/pull/104).
- Confidence: high
- Review after: 2027-12-31
- Status: current

### 2026-12-31 — Promise only what volunteers can keep
- Scope: accessibility statements and starter files.
- Lesson: do not generate a response time. Ask the maintainer, and word it as
  something the project tries to do. A statement promised a reply within 24 hours
  for a project run mostly by one volunteer.
- Evidence: maintainer decision, 2026-12-31, for inclusive-emergency-readiness.
- Confidence: high
- Review after: 2027-12-31
- Status: current

### 2026-12-31 — Dead links: keep the record, or point to something current
- Scope: link fixes in all repositories.
- Lesson: for a dead link in a past talk or post, link to an archive.org copy and
  keep the original wording, because it is part of the record. First check that
  the capture is the page and not a redirect. If the old page covers an outdated
  version of a standard or tool, link to a current source instead.
- Evidence: maintainer decisions, December 2026.
- Confidence: high
- Review after: 2027-12-31
- Status: current

### 2027-01-01 — Clear saved settings between browser preference tests
- Scope: scripted checks of colour mode and contrast preferences.
- Lesson: a site that saves the system theme on the first visit keeps it after a
  reload, so changing the emulated preference and reloading measures the first
  theme again. Clear cookies, local storage and session storage before each mode.
  If two modes measure exactly the same colours, treat that as a warning.
- Evidence: the "theme saved on the first visit" test in
  `test/site-check.test.js`; on a copy of the live top-task-finder home page, the
  old check gave 8.38:1 to 17.92:1 in both modes, and dark mode is really 7.38:1 to
  14.18:1.
- Confidence: high
- Review after: 2027-12-31
- Status: current

### 2027-01-02 — axe-core misreads text colour under Windows contrast themes
- Scope: axe-core 4.14.1 `color-contrast` with `forced-colors: active`, in Chrome and Edge.
- Lesson: axe can report the site's own text colour against the system background,
  so a button painted white on black is listed as 1.26:1. Firefox does not show this.
  Compare `getComputedStyle` colours instead, which matched the painted pixels.
- Evidence: `#analyzeBtn` in Chrome, reported as `#010409` on `#000000` while the
  screenshot pixels were `#ffffff` on `#000000`; [#218](https://github.com/mgifford/tune-my-repos/pull/218).
- Confidence: high for these versions
- Review after: 2027-06-30
- Status: current

### 2027-01-02 — Build a GitHub Pages site with its own Sass version
- Scope: local checks of Jekyll sites that use the `github-pages` gem.
- Lesson: that gem uses Sass 3.7.4, which passes `@use` through as plain text. A
  current Sass loads the file it names, so a local build can show problems that the
  live site does not have. If a local result and CI disagree, compare the builds first.
- Evidence: ox.ca, where a local build loaded the theme and showed 1.18:1 text that
  was not on the live site; [ox.ca#71](https://github.com/mgifford/ox.ca/pull/71).
- Confidence: high
- Review after: 2027-06-30
- Status: current
