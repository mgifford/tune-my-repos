# Draft upstream proposals for the OSS Red Flag Checker

Status: drafts for human review. **Not submitted.** Check the upstream tracker
again before posting because issues and pull requests can change after this
snapshot.

Snapshot: 2026-12-19. Existing open pull requests at that time were
[#157](https://github.com/dbsystel/oss-red-flag-checker/pull/157) (find
CONTRIBUTING files in `.github` on Windows) and
[#158](https://github.com/dbsystel/oss-red-flag-checker/pull/158) (match DCO
only as a whole word). Open issue
[#9](https://github.com/dbsystel/oss-red-flag-checker/issues/9) concerns
non-OSI licenses. None of the drafts below asks for those changes again.

These proposals are optional follow-ups. They came from reading the current
implementation and from a public pilot of Tune My Repos. They do not assume
that the Red Flag Checker should abandon its CLI or become a service.

## 1. Separate evidence collection from evaluation policy

**Suggested title:** Separate collected repository facts from policy-based
findings

**Suggested labels:** enhancement, design, licensing

### Context

The current analyzer mixes collection with interpretation. For example,
`_analysis.py` turns `cla_files` or `dco_files` directly into red or green
analysis entries. `_licensing.py` knows both where to look and what the result
means. A different project may need the same facts with a different policy, a
different repository type, or no verdict at all.

This also makes provenance incomplete: a finding can say that a phrase was
found but cannot carry all the collection context needed by another consumer.

### Proposal

Define a small versioned evidence record that answers:

- what metric was observed;
- its value and evidence state;
- the repository identity and source URL;
- when it was observed;
- how it was collected;
- the collector and methodology version;
- what remains unknown.

Keep the existing default policy producing today's red, yellow and green
analysis, but implement that policy as a separate step over evidence. A
consumer should be able to export observations without accepting the
maintainer's interpretation.

Tune My Repos now documents a compatible pattern in its
[repository evidence methodology](https://github.com/mgifford/tune-my-repos/blob/main/docs/REPOSITORY-EVIDENCE.md)
and has an [OCC-compatible import fixture](https://github.com/mgifford/tune-my-repos/blob/main/fixtures/evidence/occ-import-payload.json).

### Acceptance criteria

- [ ] Collection functions return evidence without assigning a red, yellow or
  green verdict.
- [ ] A versioned policy maps evidence to the existing analysis categories.
- [ ] Existing text and JSON output can be reproduced with the default policy.
- [ ] Tests use deterministic fixtures and do not need live GitHub access.
- [ ] A policy can mark a rule as not applicable without deleting the
  observation.

### Non-goals

- No shared service, database or network dependency is required.
- No immediate breaking change to the default CLI output.

### Duplicate check

No matching issue or pull request was found in the 2026-12-19 snapshot. This
is not a duplicate of #157 or #158, which fix matching mechanics.

## 2. Represent skipped, failed and unknown checks explicitly

**Suggested title:** Add explicit states for skipped, unavailable and failed
checks

**Suggested labels:** enhancement, reliability, reporting

### Context

`RepoReport.impossible_checks_` records that some checks could not run, but
individual findings do not carry a state. The JSON report has a `json_version`
and a list of disabled checks, but a "no match" result, a skipped check, a
permission failure and a rate limit are not represented in the same vocabulary.
Some fields also use `-1` as a missing value, for example
`maintainer_dominance` and `days_since_last_human_commit`.

A missing result is not evidence that the thing is absent. A numeric sentinel
can also be a valid measurement elsewhere, so consumers cannot reliably tell
missing from measured.

### Proposal

Adopt an explicit state on each observation or check result, for example:

`measured`, `partial`, `not-found`, `not-measured`, `not-applicable`,
`unsupported`, `permission-denied`, `rate-limited`, `timeout`,
`collection-error`, `cached` and `stale`.

Use `null` for a missing value and keep the state and any `last_attempt` detail.
Keep freshness separate from collection status. A failed refresh should retain
a previous measured value with a stale marker rather than erasing it.

The vocabulary should align with the OCC/Atlas exchange states where practical.
Tune My Repos publishes a
[schema](https://github.com/mgifford/tune-my-repos/blob/main/policy/repository-evidence.schema.json)
and has regression tests for verified absence, unavailable data and stale
retention.

### Acceptance criteria

- [ ] Every check exposes a state in machine-readable output.
- [ ] Text and JSON distinguish an absent thing from a check that did not run.
- [ ] A permission error, rate limit or timeout never becomes "not found".
- [ ] Missing values are `null`, not `-1`; a measured zero stays zero.
- [ ] Failed refresh behavior is covered by a deterministic test.
- [ ] Existing JSON consumers get a documented version or additive field.

### Non-goals

- No decision about which states affect a score belongs in the collector.
- This is not a request to add a new score.

### Duplicate check

No matching issue or pull request in the snapshot. Issue #9 concerns license
classification policy, not evidence states.

## 3. Replace maintainer dominance with transparent contributor concentration

**Suggested title:** Use bounded, understandable contributor concentration
instead of a dominance formula

**Suggested labels:** enhancement, contributions, metrics

### Context

`_contributions.py` fetches up to 30 contributors and computes
`1 - (sum of next 10 contributions / main contributor contributions)`.
The result is `1` for one contributor and `-1` when the data is unavailable.
`_analysis.py` treats one contributor and more than 75% "dominance" as red or
yellow signals and narrower distributions as green.

That number is hard to explain and hides several decisions: whether the data
is all-time or a period, how many contributors were sampled, which automated
accounts were excluded, and whether the sample is complete. A single
maintainer can be appropriate for a small or mature library. Commit
concentration does not establish decision authority.

### Proposal

Report descriptive measures with their denominator and period, for example:

- top contributor's share of measured human commits;
- number of contributors whose cumulative share reaches at least half;
- active contributors over the previous 12 months;
- sample size, cap, period, truncation and excluded automated/ambiguous or
  unlinked contributors.

Do not use a single inherited "acceptable distribution" verdict or a numeric
sentinel. Leave policy to a configurable rule. Align terminology with CHAOSS
contribution-distribution concepts without claiming CHAOSS conformance.

Tune My Repos has an original JavaScript reference implementation and tests in
[activity-evidence.js](https://github.com/mgifford/tune-my-repos/blob/main/activity-evidence.js).

### Acceptance criteria

- [ ] The formula is documented with a worked example.
- [ ] Zero, one, multiple, tied, capped and incomplete samples are tested.
- [ ] Excluded automated and ambiguous identities are counted separately.
- [ ] The output includes numerator, denominator, period, cap and truncation.
- [ ] No commit-count measure is described as authority or quality.
- [ ] A stable rule can be disabled or marked not applicable by context.

### Non-goals

- Do not add a composite community-health score.
- Do not treat stars, forks or downloads as health.

### Duplicate check

No existing issue or pull request covers the concentration calculation. This
does not duplicate #158's DCO word-boundary fix.

## 4. Improve CLA and DCO context detection

**Suggested title:** Classify CLA/DCO context instead of treating every
mention as a requirement

**Suggested labels:** enhancement, licensing, false-positive

### Context

`_licensing.py` searches README and CONTRIBUTING text for CLA and DCO keywords.
It correctly needs whole-word DCO matching, which
[open PR #158](https://github.com/dbsystel/oss-red-flag-checker/pull/158)
addresses, and Windows path handling is in
[open PR #157](https://github.com/dbsystel/oss-red-flag-checker/pull/157).
Those mechanical fixes should be reviewed on their own merits.

Beyond those fixes, a keyword match does not establish a project requirement:

- "This project does not require a CLA" contains a CLA keyword.
- "Some projects require a CLA" is an educational statement.
- A block quote can be another project's agreement.
- A changelog or historical section can describe an old practice.
- The project's own README can list CLA and DCO checks as features.
- An agreement can exist but be optional, inaccessible or under different terms.

The current evaluation treats a CLA mention as a red flag and a DCO mention as
a positive green flag. That can be misleading in both directions.

### Proposal

Record a context classification per term: `required`, `optional`,
`not_required`, `mentioned`, `not_detected`, `unknown` and `conflicting`.
Return evidence state separately. Ignore fenced examples and quoted external
policies for requirement decisions. Record the source path or URL and a bounded
excerpt. Read explicitly linked contribution policies with a bounded request
budget and report fetch failures.

Never infer that a CLA is unlawful or that a DCO mention proves good
governance. Do not accept agreements or select licenses.

The Tune My Repos [contribution-policy fixtures](https://github.com/mgifford/tune-my-repos/tree/main/fixtures/contribution-policy)
cover negation, optional wording, quotations, educational discussion, the Red
Flag Checker's own README, inaccessible sources, historical wording, DCO
sign-off and conflicts. A port should keep the explicit Red Flag Checker
README case because it is a realistic false positive.

### Acceptance criteria

- [ ] `CISCO` and `MEXICO` do not match whole-word DCO.
- [ ] "does not require a CLA" is `not_required`.
- [ ] an educational mention is `mentioned`, not `required`.
- [ ] quoted another-project guidance is not this project's requirement.
- [ ] a required DCO is distinguished from a mention.
- [ ] source failures are unknown or partial, not not-detected.
- [ ] conflicting policies are surfaced for human review.
- [ ] terms are not assessed and no legal conclusion is emitted.
- [ ] PRs #157 and #158 remain the place for their mechanical fixes.

### Duplicate check

PR #158 already covers `\DCO\b`; do not open another issue for that bug.
This proposal is about the larger contextual classification. No existing issue
covers that work.

## 5. Add machine-readable provenance and stable finding identity

**Suggested title:** Add a versioned provenance model and stable rule IDs to
the JSON report

**Suggested labels:** enhancement, interoperability, schema

### Context

`JSON_VERSION = "1.0"` exists, but the report is a dataclass dump. Analysis
entries contain an indicator string and an ignored boolean. They do not carry
a stable rule ID, observation reference, source URL, observation date, method
or limitation. Contributor debug lists and temporary underscore fields are
partly removed in normal mode. Different runs cannot reliably match findings
to see what is new, changed or resolved.

Other projects are starting to exchange repository observations. Stable
identity and provenance are required to avoid attaching one repository's
evidence to another.

### Proposal

Add a versioned JSON Schema and a small evidence object. Include:

- canonical repository identity, such as `github:owner/repository`;
- immutable forge ID where available, plus URL and fork/upstream context;
- stable observation ID and metric;
- source URL, commit or release identity where relevant;
- observation date, collector and methodology version;
- evidence state, confidence, limitations and sample information;
- finding `rule_id`, `rule_version`, observation references and status.

Keep existing JSON fields readable during a compatibility period. Do not put
contributor emails or full policy files in exported evidence. Use bounded
excerpts and references. Add schema and round-trip tests.

Tune My Repos has a compatible
[schema](https://github.com/mgifford/tune-my-repos/blob/main/policy/repository-evidence.schema.json),
[synthetic fixture](https://github.com/mgifford/tune-my-repos/blob/main/fixtures/evidence/sample-repository-evidence.json)
and validators in
[scripts/validate-evidence.cjs](https://github.com/mgifford/tune-my-repos/blob/main/scripts/validate-evidence.cjs).

### Acceptance criteria

- [ ] A JSON Schema is published and versioned.
- [ ] Every finding references at least one stable observation ID.
- [ ] Repository identity includes the immutable ID when available.
- [ ] Re-serializing a report preserves provenance.
- [ ] A duplicate or mismatched repository identity is rejected.
- [ ] Tests cover missing, stale, partial and conflicting observations.
- [ ] Exports exclude private repository data, credentials and emails.
- [ ] Existing JSON v1 fields remain or a migration note is provided.

### Non-goals

- No live cross-project dependency or service is required.
- No composite maturity score is proposed.

### Duplicate check

No provenance or schema issue existed in the snapshot. #9 is about license
classification, not report provenance.

## 6. Make assessment criteria configurable by repository context

**Suggested title:** Allow repository type and lifecycle context to control
which recommendations apply

**Suggested labels:** enhancement, configuration, policy

### Context

The default analysis uses one set of expectations for every repository. A
single-maintainer library, a documentation site, a policy repository, a fork
and an archived project can all receive the same generic maintenance advice.
For example, a low contributor count or an old commit may be a meaningful red
or yellow flag for an active production application but not for a mature
utility or an archived historical record.

The CLI already has disabled checks and an ignore list. That is useful, but it
is not the same as a documented context model that says why a criterion is not
applicable.

### Proposal

Add a small optional policy document that declares:

- repository context or intent, with the evidence for it;
- which rules apply to that context;
- rule severity or "informational" status;
- whether a rule is disabled or not applicable;
- the policy version used for the run.

Use documented project intent when available. Keep unknown classification as
unknown and do not penalize criteria that are not applicable. The default
behavior should remain the current behavior unless a repository or
organization opts in.

### Acceptance criteria

- [ ] Policy schema and example are versioned and validated.
- [ ] Unknown classification does not silently become "experimental" or
  "mature".
- [ ] Archived and documentation repositories can suppress inapplicable
  recommendations with a reason.
- [ ] Fork relationships are considered separately from the fork's local
  governance.
- [ ] Default output is unchanged when no policy is provided.
- [ ] Findings retain rule IDs so a policy change is inspectable.
- [ ] The policy is not a composite score.

### Non-goals

- No requirement to add a new LLM or classifier.
- No automatic change to any assessed repository.

### Duplicate check

No matching issue or pull request in the snapshot. Existing ignore and
disable options are lower-level switches, not a context policy.

## 7. Document CHAOSS alignment and remove unqualified health language

**Suggested title:** Document CHAOSS alignment and describe counts as
evidence, not health

**Suggested labels:** documentation, metrics, CHAOSS

### Context

The README calls the project's health assessments "highly vague" and uses
red, yellow and green flags for what are often raw counts. For example, one
contributor and a recent human commit become a red flag, while more
contributors become a green flag. That framing can imply a quality or
governance judgment that the data does not support.

CHAOSS defines community-health metrics with explicit periods, samples and
interpretation limits. Stars, forks and downloads are adoption context; they
do not measure maintenance or quality. Activity can be appropriately low in a
mature library or an archived repository.

### Proposal

Add a mapping document that states, for each metric:

- the CHAOSS concept it relates to, without claiming conformance;
- the window, denominator, sample cap and excluded identities;
- whether the measure is activity, contribution distribution or adoption
  context;
- what it cannot establish;
- how repository classification changes interpretation.

Prefer neutral terms such as "activity evidence" and "contributor
concentration" over "health score". Keep any existing score only with a clear
coverage statement and no missing-as-zero behavior.

### Acceptance criteria

- [ ] Each metric maps to a defined CHAOSS concept or is explicitly outside
  CHAOSS.
- [ ] Every percentage has a numerator, denominator and period.
- [ ] Adoption context is separated from community activity.
- [ ] Documentation says that missing values are not zero.
- [ ] Text output avoids unqualified "healthy", "unhealthy" or "quality"
  conclusions from raw counts.
- [ ] The docs explain single-maintainer and external-channel cases.
- [ ] No claim of CHAOSS conformance or a new composite score is made.

### Duplicate check

No CHAOSS mapping issue existed in the snapshot. #9 is about non-OSI license
classification; this is a measurement and documentation proposal.
