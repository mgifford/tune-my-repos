# Repository evidence methodology

Version: 1.0. Reviewed: 2026-12-19.

This document describes the evidence layer added to Tune My Repos. The layer
collects repository facts, stores them in a versioned format, and lets policy
rules turn those facts into recommendations. It is not a compliance score and
does not replace legal, accessibility or security review.

## Four layers

1. **Collection** asks GitHub or a bounded public source for a fact. It records
   the source URL, the date, the method and any limits.
2. **Normalization** writes the fact as an observation. It keeps the evidence
   state separate from freshness.
3. **Policy interpretation** applies a versioned rule to one or more
   observations. It produces a finding with a stable rule ID.
4. **Recommendations** explain a possible action to a maintainer. They never
   prove a violation and never change an assessed repository.

The same observations can be reused by a different project with different
rules. A project should not need to repeat the collection to apply a different
policy.

## Schema and compatibility

The contract is [repository-evidence.schema.json](../policy/repository-evidence.schema.json).
Its top-level `schema_version` is `1.0`. The payload begins with the fields
required by OCC's [Atlas import schema](https://github.com/mgifford/occ/blob/main/schemas/atlas-import.schema.json):

- `schema_version`
- `source`
- `methodology`
- `observations`

Top-level `collected_at` is a `YYYY-MM-DD` date for OCC schema compatibility.
The collection's precise timestamp is in the additive `collected_at_time`.

Every observation includes the OCC fields `repository_id`, `metric`, `value`,
`state`, `observed_at`, `source_url` and `method`. It also carries
`observation_id`, `repository_url`, `forge_repository_id`, `collected_at`,
`commit_sha`, `methodology_version`, `collector_version`, `confidence`,
`freshness`, `limitations` and `establishes`.

`commit_sha` is `null` when a single commit is not the basis of the
observation. The current tree, metadata and aggregate activity collectors do
not claim a commit identity they did not collect; their source URL, branch and
`observed_at` remain the provenance boundary.

The extension is additive. OCC's schema permits additional properties. The
full bundle therefore retains provenance when a consumer accepts it directly.
For a consumer that requires the narrow shape,
`RepositoryEvidence.toOccImportPayload()` accepts an optional repository ID
and returns only the fields OCC needs. `toOccImportPayloads()` splits an
account export because OCC's current importer keys by metric only; import one
repository at a time until that upstream keying changes.
That narrowing deliberately drops extra fields, so it is not a lossless
round trip. The full bundle is the archival record.

The validated examples are:

- [sample-repository-evidence.json](../fixtures/evidence/sample-repository-evidence.json):
  synthetic, illustrative and not actual collected evidence.
- [occ-import-payload.json](../fixtures/evidence/occ-import-payload.json): the
  narrow OCC payload derived from the sample.
- [occ-atlas-import.schema.json](../fixtures/evidence/occ-atlas-import.schema.json):
  a snapshot of OCC's schema at commit `d8d2552bf4bf1fb4beb6a538418e071a68bcb4ee`.
  OCC is licensed AGPL-3.0. The upstream file remains authoritative.

Validate both fixtures with:

```bash
npm run evidence:validate
```

## Identity

A canonical identity looks like `github:owner/repository`. The mutable
owner/name pair is not the only key. When GitHub supplies a numeric repository
ID, the bundle stores it as `forge_repository_id`.

A rename or transfer is matched only when the immutable forge IDs agree.
Otherwise the merge is rejected with an identity mismatch. This prevents two
different repositories from sharing evidence because a name was reused.
`previous_repository_ids` records known aliases. Fork and upstream
relationships are stored separately from the canonical identity. Repository
URLs are retained for display but are not used as the primary key.

Tests cover renames, immutable-ID mismatches, alias carryover, dropped-repo
stale retention and duplicate-name rejection. Fork and upstream metadata have
their own identity tests; there is no fork-specific merge policy yet. The
merge never guesses a rename from a similar name.

## Evidence states and freshness

The `state` enum is the same vocabulary as OCC's import contract:

`measured`, `cached`, `stale`, `partial`, `rate-limited`, `timeout`, `pending`,
`not-found`, `permission-denied`, `unsupported`, `invalid-url`,
`not-applicable`, `not-measured`, `collection-error`.

`freshness` is a separate field: `fresh`, `stale`, `unknown` or
`not-applicable`. `last_attempt` records the latest failed attempt without
replacing the previous value. `collection_status` records whether collection
succeeded, was partial, failed or was not attempted.

Important distinctions:

- **Measured** means a source was observed directly.
- **Partial** means some scope, sample or interpretation is missing.
- **Not found** means a checked scope returned a definite absence.
- **Not measured** means no usable value was collected.
- **Not applicable** means the measure does not apply.
- A missing measurement is `null`, not `-1`, `0` or an empty string.
- A verified false or zero is a real measured value.
- A failed refresh does not erase a previous value. `mergeBundles()` and
  `mergeObservations()` keep it, set `state` and `freshness` to `stale`, and add
  `last_attempt` and a limitation. Tests call this "stale retention."

The browser uses a per-profile one-hour analysis cache and a 24-hour
per-repository cache. The previous entry is preserved separately when a cache
entry expires or its push timestamp changes. A failed force refresh shows the
saved results with a plain warning and marks the observations stale. The cache
is not overwritten by the failure.

## Findings and policy interpretation

A finding includes:

- `rule_id` and `rule_version`, so a scan can be compared reproducibly
- `severity` from the existing Tune My Repos scale
- `status` such as `needs-review` or `action-recommended`
- one or more `observation_ids`
- `automated_remediation`, normally `false`

Examples are `governance.cla-review`,
`license.metadata-document-disagreement`, `governance.contributing-missing`
and `testing.workflow-missing`. Existing maturity and priority mechanisms are
kept. No new composite maturity score was added. Activity evidence never
creates a finding and never changes maturity.

A finding with no observation reference remains in the legacy UI and analysis
JSON for backward compatibility, but it is not written into the evidence
contract's `findings` array. The main governance, license, contribution,
activity, README, About, CI, community-template, page and site checks now
record observations and cite them. This rule prevents an undocumented
assumption from being presented as shared evidence.

## Governance inheritance allowlist

GitHub's [default community health file documentation](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/creating-a-default-community-health-file)
was checked on 2026-12-19. Inheritance only applies to documented file types
from a **public** `.github` repository. A repository license is never
inherited. The implementation uses an explicit allowlist in
[governance-resolution.js](../governance-resolution.js), not a filename
heuristic.

Inheritable types in the allowlist include `ACCESSIBILITY.md`,
`CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `FUNDING.yml`, `SECURITY.md`,
`SUPPORT.md`, the documented issue, pull request and discussion forms, and
`VULNERABILITY_REPORT.yml` or `.yaml`. The current checklist evaluates
`ACCESSIBILITY.md`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md` and `SECURITY.md`.
The allowlist also records supported file types that the checklist does not
yet recommend.

Not inheritable in this implementation:

- `LICENSE`, `LICENSE.md`, `COPYING` and other repository license files
- `CHANGELOG.md`, `CHANGELOG.txt` and equivalent release history files
- `SUSTAINABILITY.md`
- arbitrary documentation files

The resolver distinguishes:

| Outcome | Meaning |
|---|---|
| `present` | The canonical root filename is in the repository tree. |
| `alternate-location` | A supported name exists in `.github/`, `docs/` or another recognised filename. |
| `inherited` | A supported type exists in the public organization `.github` repository. |
| `linked-external` | The README links to outside guidance; this is not a repository file. |
| `not-found` | The checked scope returned no matching file. |
| `not-checked` | The organization lookup did not complete. |
| `lookup-failed` | The lookup failed and absence is not established. |

An organization `.github` `LICENSE` is recorded as a limitation, not as an
inherited license. A private `.github` repository does not supply defaults.
The tool fetches one organization metadata response and one tree response per
owner, then reuses them for the files it recommends. It does not make one
contents request per file.

External README guidance is useful evidence, but it is not treated as a
repository file. For a license it also does not replace an included license
file because a link does not travel with a clone or package. In code blocks,
links are ignored. The URL guard rejects userinfo, non-HTTP schemes, loopback,
private, link-local, mapped, reserved and common internal hostnames, and it
validates every redirect hop before following it. The Node collector also
resolves linked hostnames and rejects private addresses; the browser cannot
perform a DNS resolution check, so the syntax and redirect checks are its
boundary, not a guarantee against DNS rebinding. Page and sitemap fetches use
the same guard.

Regression tests are in
[test/governance-resolution.test.js](../test/governance-resolution.test.js) and
[test/analyzer-evidence.test.js](../test/analyzer-evidence.test.js).

## License evidence

A name such as `LICENSE` is evidence of a file. It is not proof that its text
grants an open-source license. The tool keeps these observations separate:

- GitHub-reported SPDX metadata, including `NOASSERTION`
- recognised root license files and their paths
- REUSE-related paths such as `REUSE.toml`, `.reuse/dep5` and `LICENSES/`
- heuristic SPDX candidates found in sampled license text
- agreement or disagreement between metadata and text candidates
- indicators that more than one license or expression may apply
- README links to external licensing references

`NOASSERTION` means GitHub could not characterise the license. It is never
turned into "no license exists." A missing metadata field means the metadata
did not supply an identifier. A GitHub-reported identifier, a heuristic
candidate and a legal assessment are three different things.

The phrase matcher checks a small set of common license texts and explicit
`SPDX-License-Identifier` headers. It records candidate IDs and confidence. It
does not select a license, decide compatibility, assess patent or
redistribution terms, or claim that every file uses the same license. SPDX's
[license list](https://spdx.org/licenses/), the
[OSI license list](https://opensource.org/licenses/) and the
[REUSE specification](https://reuse.software/spec-3.3/) are the reference
points. The tool does not download either list at runtime.

The implementation reads at most three root license files and caps each at
120,000 characters. Its output records the sample size and truncation. A
`LICENSE` file with unfamiliar text is "unidentified", not "open source". A
metadata/text disagreement creates a `license.metadata-document-disagreement`
finding for human review.

## Contribution licensing evidence

The detailed profile classifies `cla_requirement`, `dco_requirement`,
`signoff_requirement` and `inbound_outbound` with these values:

| Value | Meaning |
|---|---|
| `required` | Current wording explicitly imposes the requirement. |
| `optional` | Current wording explicitly makes it optional. |
| `not_required` | Current wording explicitly says it is not required. |
| `mentioned` | Wording exists, but the meaning is unclear, quoted or tied to an example. |
| `not_detected` | The documented search scope was read and contained no matching statement. |
| `conflicting` | Available sources make incompatible current statements. |
| `unknown` | A relevant source was unavailable or the scope was empty. |

This is not a CLA/DCO compliance decision. A required CLA can be reasonable;
an optional DCO is not a failure. The CLA review finding says exactly that the
terms have not been assessed. It asks a maintainer to identify the agreement,
the rights it grants and its governance context. The tool never accepts an
agreement or assigns a license.

The detector reads bounded text sources:

- the README
- the local or allowlisted inherited `CONTRIBUTING.md`
- other relevant governance, contribution, CLA or DCO text files, capped at
  three extra files
- up to two explicitly linked external contribution policies
- at most eight documents in total

It ignores fenced code examples. It does not count a block quote, a quotation
from another project, a generic educational explanation or a historical
statement as the current project's requirement. Whole-word matching prevents
`CISCO` and `MEXICO` from matching `DCO`. Optional wording is checked before an
imperative phrase. A source failure becomes an unavailable-source record and,
where it leaves the conclusion open, a finding labelled
`governance.contribution-evidence-incomplete`.

The detailed profile also reads inherited contribution guidelines, retains
their `source_kind` as `inherited`, and records the source URL. Selected pull
request checks and commit statuses are not sampled in this phase. Their
absence from this search is not evidence of "not required."

The regression fixtures are in
[fixtures/contribution-policy/cases.json](../fixtures/contribution-policy/cases.json)
with attribution in its [README](../fixtures/contribution-policy/README.md).
They cover explicit negation, optional and required CLA wording, educational
discussion, a quotation from another project, a DCO mention without an
obligation, `CISCO` and `MEXICO`, the OSS Red Flag Checker README excerpt,
inaccessible sources, conflicts, historical wording, DCO sign-off and an
inherited guide.

## Human and automated activity

The detailed profile samples up to 300 default-branch commits over three pages
and one page of up to 100 GitHub releases. The basic profile does neither.
The observations record:

- the newest commit date
- the newest date from a linked forge account not identified as automated
- the newest date whose author had an automated-account indicator
- commits in the preceding 12 months within the bounded sample
- included human commits in that period
- active linked contributor accounts in that period
- top contributor's share of included human commits
- the number of contributors whose cumulative share reaches at least half
- excluded automated, ambiguous and unlinked commit counts, plus the excluded
  automated contributor count
- release count, latest release and median interval in the sample
- archived status

The concentration definition uses human commits in a defined sample and
period. It reports numerator, denominator, sample size and truncation. An
empty sample has a `null` share, not a score of zero or one. A top share is
not decision-making authority. A single-maintainer project can be healthy.
Stars, forks and watchers remain adoption context only.

Bot identification combines:

1. GitHub's account `type` when it is `Bot`
2. the GitHub App `[bot]` login or author-name suffix
3. a bounded set of recognised bot logins
4. a separate `ambiguous` class for bot-like names without a definitive
   indicator

Ambiguous and unlinked identities are excluded from the human concentration
sample and reported separately. These are heuristics. A human account can run
automation, and an automated account can publish human-reviewed changes. The
limitations say so. No activity observation creates a finding.

The 12-month window uses 365 days back from the collection time. Release
cadence counts GitHub releases only. It can be incomplete when a project
releases through an external channel, so that limitation is explicit.

## Repository context

The existing repository classification is kept. A separate `repository_context`
records a documented intent where the description or topics provide one:

- experimental
- library
- application
- CLI tool
- documentation repository
- standards repository
- policy repository
- educational demonstration
- fork
- archived repository

`fork` and `archived` are also flags, so an archived fork does not lose either
fact. A generic library is not called "mature" without documented evidence.
A web application is not called production-ready without evidence. If the
signals do not support a type, the intent stays `unknown`.

The context can suppress an inapplicable recommendation. For example, a
documentation, policy, educational or archived repository is not asked to add
a generic CI workflow. Maturity stays a heuristic in the existing UI. No
classifier result is a quality verdict.

## Collection profiles and budgets

| Profile | Purpose | Per-repository API budget |
|---|---|---:|
| Basic | Metadata, tree, governance, license metadata | 8 |
| Detailed | Adds contribution policy text and bounded activity | 18 |
| Scheduled | Operator-run, budgeted detailed collection; no workflow is enabled | 12 |
| Offline | Validate and summarize a previously collected bundle | 0 |

The limits are constants in [analyzer.js](../analyzer.js). Every response
increments a counter by endpoint bucket. The evidence bundle records requests
used, bucket counts, the limit, whether the budget was exhausted, non-API web
reads and the observed duration. Optional
commit and release calls check the budget before spending; they return a
`not-measured` observation with a reason rather than inventing zero. Core
metadata and the repository tree are not silently skipped.

The browser UI offers **Basic** and **Detailed**. A detailed profile is only
used for a single repository. An account scan always uses Basic, because
making a commit-history request for every repository would be wasteful.
`scripts/collect-evidence.cjs --profile=scheduled` exposes the scheduled
profile to a controlled operator. It still uses the same in-process analyzer
and per-repository budget; no new scheduled GitHub Actions workflow was added.
`scripts/summarize-evidence.cjs` reads a saved bundle offline, validates it
and produces the same text summary without making a request. It does not add a
browser upload flow.
The existing per-repository cache, one-hour analysis cache and scheduled
maintenance workflows remain in use. No new server was introduced.

The browser sends no credentials from the public site. A local developer can
optionally set a read-only token in an ignored file. The site never asks a
visitor to paste one. Raw file reads from `raw.githubusercontent.com` do not
spend GitHub REST requests and are bounded by size and time.

## Privacy and public export

The opt-in **Export evidence JSON** button is separate from the existing
analysis export. It:

- includes only repositories whose visibility is known to be public
- excludes private and unknown-visibility repositories
- excludes credentials and never includes an authentication header
- stores evidence references and bounded excerpts, not full policy files
- records the bounded sample and limitations
- redacts email-shaped text and common token, key and password-shaped strings
  from excerpts; this is a bounded pattern filter, not a guarantee that every
  possible secret shape is caught

Private analysis remains local to the user's browser or local tooling. The
application still never publishes private repository information. External
repository content is treated as text data and is never executed. No code
from an assessed repository is run. The tool never creates, comments on,
submits or merges changes in an assessed repository.

The existing JSON, Markdown and CSV downloads are local analysis exports and
include every result in the current browser analysis, including private
results when a local token was used. Only the evidence export filters to
public repositories. Do not publish those analysis files without reviewing
their contents.

See [docs/RESOURCE-PRIVACY.md](RESOURCE-PRIVACY.md) for the existing resource
privacy rules and [SECURITY.md](../SECURITY.md) for reporting a vulnerability.

## Compatibility with existing exports

The three original exports keep working:

- **JSON** includes the existing repository results and now contains the
  additive `evidence` bundle on each result. A top-level
  `evidence_schema_version` and `retained_count` were added.
- **Markdown** includes the existing analysis and adds a concise evidence
  section with source links and a coverage statement.
- **CSV** keeps its existing columns and meaning. It does not carry the full
  evidence contract. Use the evidence JSON for that.

The evidence schema version is separate from the analysis JSON shape and from
the maintenance rollup schema. If a future change needs to alter an existing
field meaning, it needs a new schema version or a new optional field. It must
not silently change a consumer's interpretation.

## Manual verification guidance

Automated evidence is a starting point. For a real decision:

1. Open each linked source and confirm it is the authoritative document.
2. Check whether a file is present in the repository, in a supported inherited
   location, or merely linked.
3. Read license terms with legal advice when rights or obligations matter.
4. Read the actual contribution agreement. Check what it grants, who signs,
   whether it is optional and how it relates to the outbound license.
5. Treat a contributor count as a sample. Ask whether automation, unlinked
   identities or a capped sample change the picture.
6. Check whether release, issue or contribution work happens outside GitHub.
7. Do not use a finding as proof of non-compliance. Record a human decision
   and its basis separately.

False positives to look for include a README that explains CLAs generally, a
quoted other-project policy, a historical agreement mentioned in a changelog,
a `LICENSE` file with unfamiliar or proprietary terms, a closed or capped
sample, a private `.github` repository, an organization license that GitHub
does not inherit, and a repository that uses an external issue or release
channel.

## Alignment with CHAOSS

The work is informed by the [CHAOSS metrics](https://chaoss.community/kb/)
and the [OCC Community Health v2 methodology](https://github.com/mgifford/occ/blob/main/docs/software/community-health-methodology-v2.md).
Activity counts, contributor distribution, release cadence and coverage
boundaries overlap in subject matter with CHAOSS activity, contributor and
release measures. The project does not claim CHAOSS conformance.

Concentration is not a replacement for a bus-factor or governance model. It
reports a bounded descriptive statistic. It does not say that a contributor
controls decisions. The existing issue response metric remains separate. No
missing measure is entered as zero, and no composite CHAOSS score is created.

The relevant conceptual mappings are:

| Evidence | CHAOSS-related question |
|---|---|
| Commits in the period and active contributors | Who contributes, and how has activity changed? |
| Top contributor share and contributors reaching half | How concentrated is measured contribution? |
| Release cadence | How often does the project release? |
| Limits, sample size and excluded automated contributions | What is the coverage and measurement boundary? |

Stars, forks and watchers are displayed for adoption context and do not enter
maturity or evidence-state judgments.

## Attribution and upstream sources

This phase was developed by adapting methods and lessons, not by copying
implementation code:

- **OCC** (AGPL-3.0): evidence states, identity, evidence exchange and
  Community Health v2 methodology.
- **DPI Ecosystem Atlas** (AGPL-3.0): provenance and quality dimensions,
  missing-versus-zero rules, and GitHub enrichment design.
- **DB Systel OSS Red Flag Checker** (Apache-2.0): the questions around CLA,
  DCO and contributor concentration. Its implementation was reviewed to find
  false-positive cases; no Python implementation was copied or executed.
- **REUSE**, **SPDX** and **OSI**: licensing vocabulary and document structure.
- **CHAOSS**: community measurement concepts and interpretation cautions.
- **Upstream First** (MIT): contribution context and upstream-first practice.

The README excerpt fixture is attributed in
[fixtures/contribution-policy/README.md](../fixtures/contribution-policy/README.md).
The OCC schema snapshot is attributed in
[fixtures/evidence/README.md](../fixtures/evidence/README.md).

## Current boundaries and deferred work

- No OCC, Atlas or Red Flag Checker implementation changes were made.
- No upstream issue was opened or comment posted.
- No new shared service or composite maturity score was introduced.
- No mandatory Python runtime or direct Red Flag Checker execution was added.
- Selected pull request checks and commit statuses are not yet sampled.
- Full issue responsiveness, review effort and org-level diversity are not
  measured. Forge accounts do not establish organizational affiliation.
- The Scheduled profile is available through the collection CLI and the
  Offline profile through the summarizer CLI. A dedicated scheduled workflow
  and a browser import flow are deferred to the following phase.
- GraphQL was reviewed as a possible collection option but was not assumed to
  be cheaper. The current implementation uses the existing REST and raw-file
  paths with explicit budgets.

Run the deterministic checks:

```bash
npm test
npm run evidence:validate
# after (cd .github/actions/site-check && npm ci --ignore-scripts)
npm run evidence:ui-check
```

The UI check serves the site, mocks GitHub, uses the detailed profile, runs
keyboard activation, exports evidence and runs axe-core in light and dark
mode with no contrast preference, more and less, and in forced-colours emulation. It reports detector results, not
conformance. Automated tools do not cover screen-reader output, zoom, reflow
or every keyboard context. Those still require manual testing.

The first bounded public-repository pilot is recorded in
[PILOT-REPORT-2026-12-19.md](PILOT-REPORT-2026-12-19.md) with its sanitized
[summary JSON](pilot-2026-12-19-summary.json).
