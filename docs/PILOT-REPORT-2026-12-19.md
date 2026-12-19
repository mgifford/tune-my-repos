# Repository evidence pilot report

Date: 2026-12-19.

This was a bounded live pilot of public repositories. It followed the
deterministic test suite (`npm test`: 572 passing tests at the pilot cutoff) and
the schema checks. It did not change any assessed repository.

The raw full evidence bundles were kept in a local temporary directory and were
not committed. The sanitized aggregate is
[pilot-2026-12-19-summary.json](pilot-2026-12-19-summary.json). It contains no
contributor logins, email addresses or credentials.

## Method

- Baseline: `main` at commit `5e89aa1`, the pre-change analyzer. It ran in
  process with the contributor count enabled.
- New Basic: the new analyzer through `scripts/collect-evidence.cjs`, Basic
  profile, with the contributor count enabled to match the baseline comparison.
- New Detailed: the same collector, Detailed profile, with contribution and
  activity evidence.
- The local maintainer GitHub CLI session supplied a read-only token in the
  process environment. The token was not written to an output file or printed.
- Requests are counted by a fetch wrapper for the baseline and by the
  analyzer's own endpoint counters for the new runs. The detailed evidence
  request count matched the observed API calls.
- The nine repositories were selected for distinct cases: self-assessment,
  evidence interoperability, community health alignment, the Red Flag Checker's
  known keyword cases, a large Apache project, an explicit DCO project, an
  explicit CLA project, a small single-maintainer project, and an organization
  fork whose owner `.github` repository contains a LICENSE.

The old analyzer was read from the baseline commit; no Python checker or other
runtime dependency was executed.

## Primary-source verification

I reviewed the actual public licensing and contribution documents before
interpreting the scan. The evidence scanner is not a substitute for these
sources.

| Repository | Primary evidence checked | Policy context |
|---|---|---|
| `mgifford/tune-my-repos` | [LICENSE](https://github.com/mgifford/tune-my-repos/blob/main/LICENSE), [CONTRIBUTING](https://github.com/mgifford/tune-my-repos/blob/main/CONTRIBUTING.md) | AGPL-3.0; no CLA or DCO requirement found in the checked contribution text. |
| `mgifford/occ` | [LICENSE](https://github.com/mgifford/occ/blob/main/LICENSE), [CONTRIBUTING](https://github.com/mgifford/occ/blob/main/CONTRIBUTING.md) | AGPL-3.0; contribution guide describes licensing rules and review, not a CLA or DCO requirement. |
| `mgifford/dpg-dpi-govstack-map` | [LICENSE](https://github.com/mgifford/dpg-dpi-govstack-map/blob/main/LICENSE), [docs/ACCESSIBILITY.md](https://github.com/mgifford/dpg-dpi-govstack-map/blob/main/docs/ACCESSIBILITY.md), [docs/SUSTAINABILITY.md](https://github.com/mgifford/dpg-dpi-govstack-map/blob/main/docs/SUSTAINABILITY.md), [CONTRIBUTING](https://github.com/mgifford/dpg-dpi-govstack-map/blob/main/CONTRIBUTING.md) | AGPL-3.0. The accessibility and sustainability files exist in `docs/`, not at the root. |
| `dbsystel/oss-red-flag-checker` | [README](https://github.com/dbsystel/oss-red-flag-checker/blob/main/README.md), [CONTRIBUTING](https://github.com/dbsystel/oss-red-flag-checker/blob/main/CONTRIBUTING.md), [LICENSE](https://github.com/dbsystel/oss-red-flag-checker/blob/main/LICENSE) | Apache-2.0. README lists CLA and DCO terms as features it checks; the contribution guide does not impose either. The README also contains general security and OpenSSF references that are not a SECURITY policy. |
| `apache/kafka` | [LICENSE](https://github.com/apache/kafka/blob/trunk/LICENSE), [CONTRIBUTING](https://github.com/apache/kafka/blob/trunk/CONTRIBUTING.md), [apache/.github CODE_OF_CONDUCT](https://github.com/apache/.github/blob/main/.github/CODE_OF_CONDUCT.md) | Apache-2.0. The contribution guide describes a license grant by submission. The organization `.github` repository holds a nested `.github/CODE_OF_CONDUCT.md` that old root-only code did not find. |
| `prometheus/client_python` | [LICENSE](https://github.com/prometheus/client_python/blob/master/LICENSE), [CONTRIBUTING](https://github.com/prometheus/client_python/blob/master/CONTRIBUTING.md#L13-L15) | Apache-2.0. The guide says contributions "must be signed off under the Developer Certificate of Origin". |
| `hashicorp/terraform` | [LICENSE](https://github.com/hashicorp/terraform/blob/main/LICENSE), [.github/CONTRIBUTING.md](https://github.com/hashicorp/terraform/blob/main/.github/CONTRIBUTING.md#L194) | The license file is Business Source License 1.1, a source-available license, not an OSI open-source license. The guide says a first-time contributor will be asked to sign a CLA. GitHub metadata reports `NOASSERTION`. |
| `mgifford/upstream-first` | [LICENSE](https://github.com/mgifford/upstream-first/blob/main/LICENSE), [CONTRIBUTING](https://github.com/mgifford/upstream-first/blob/main/CONTRIBUTING.md) | MIT; no CLA or DCO requirement found in the checked text. It is a small project with few recent commits. |
| `dbsystel/github-intro` | [repository tree](https://github.com/dbsystel/github-intro/tree/main), [owner-level LICENSE](https://github.com/dbsystel/.github/blob/main/LICENSE) | A fork with no local LICENSE. The owner `.github` LICENSE is not a repository license and must not satisfy the check. |

## Before and after

The baseline and new Basic runs cover the same scope. `Requests` are GitHub REST
API calls. `Findings` is the count of recommendations, not a quality score.

| Repository | Requests old -> Basic -> Detailed | Findings old -> Basic -> Detailed |
|---|---:|---:|
| `mgifford/tune-my-repos` | 4 -> 4 -> 8 | 4 -> 4 -> 4 |
| `mgifford/occ` | 4 -> 4 -> 8 | 3 -> 3 -> 3 |
| `mgifford/dpg-dpi-govstack-map` | 4 -> 4 -> 7 | 7 -> 5 -> 5 |
| `dbsystel/oss-red-flag-checker` | 8 -> 5 -> 8 | 7 -> 7 -> 8 |
| `apache/kafka` | 8 -> 5 -> 9 | 5 -> 4 -> 4 |
| `prometheus/client_python` | 4 -> 4 -> 8 | 10 -> 10 -> 10 |
| `hashicorp/terraform` | 7 -> 5 -> 9 | 2 -> 2 -> 3 |
| `mgifford/upstream-first` | 4 -> 4 -> 6 | 3 -> 3 -> 3 |
| `dbsystel/github-intro` | 11 -> 5 -> 7 | 11 -> 12 -> 12 |
| **Total** | **54 -> 40 -> 70** | **52 -> 50 -> 52** |

The Basic run used 14 fewer API calls than the baseline: 54 to 40, a 25.9%
reduction. The principal reason is one organization metadata call and one tree
call per owner, reused instead of a contents request for each missing file.
Detailed adds 30 calls over Basic to collect bounded commit history, releases
and contributor evidence. No run exhausted its per-repository budget: maximum
observed was 9 calls for Detailed against a limit of 18.

Observed elapsed time was 29.2 s for the in-process baseline, 33.4 s for Basic
and 67.4 s for Detailed. The new runs each launched a separate Node process,
so the duration is reportable but is not a controlled speed comparison. API
request counts and coverage are the comparable measures here.

One repository gained two governance files between early pilot passes. The
baseline and new runs were repeated against the same final snapshot, so the
table compares like with like.

### Corrected false positives and false negatives

The final output removed three verified missing-file false positives:

- `mgifford/dpg-dpi-govstack-map`: `docs/ACCESSIBILITY.md` and
  `docs/SUSTAINABILITY.md` exist. The old lookup only considered the root and
  `.github` locations.
- `apache/kafka`: the supported organization default
  `.github/.github/CODE_OF_CONDUCT.md` exists in `apache/.github`. The old
  contents lookup missed the nested location.

It added one correctly detected missing license:

- `dbsystel/github-intro`: the repository has no local LICENSE. Its owner's
  `.github` repository does. The baseline wrongly marked the organization
  license as inherited; GitHub does not inherit repository licenses. This is a
  false-negative correction, not an additional quality penalty.

Several issues surfaced during detailed passes and review, and were fixed
before final measurement, so they are not in the final counts:

- Three AGPL projects (Tune My Repos, OCC and the Atlas) were reported as
  metadata/text disagreements. In the AGPL body, a reference to the GNU GPL was
  mistaken for a second license candidate. The detector now uses the first GNU
  license title and treats a GitHub family ID such as `AGPL-3.0` as compatible
  with the more specific `-only` or `-or-later` document candidate. This removed
  three false `license.metadata-document-disagreement` findings.
- A later review found that the GNU "How to Apply" appendix could make a plain
  AGPL-3.0 license text look like `-or-later`. The detector now ignores that
  template notice when interpreting the project's grant.
- The Red Flag Checker README's general "OpenSSF ... focus on security" link was
  classified as linked SECURITY guidance. Context matching is now stricter:
  a general security mention no longer substitutes for a security policy
  reference.

## Contribution licensing results

The detailed pass kept the contribution states separate from recommendation
severity. "Mentioned" is not a requirement, and "not detected" is limited to
the documented search scope.

| Repository | CLA | DCO | Sign-off | Inbound/outbound |
|---|---|---|---|---|
| `mgifford/tune-my-repos` | not detected | not detected | not detected | not detected |
| `mgifford/occ` | not detected | not detected | not detected | not detected |
| `mgifford/dpg-dpi-govstack-map` | not detected | not detected | not detected | not detected |
| `dbsystel/oss-red-flag-checker` | mentioned | mentioned | not detected | mentioned |
| `apache/kafka` | not detected | not detected | not detected | not detected |
| `prometheus/client_python` | not detected | required | required | not detected |
| `hashicorp/terraform` | required | not detected | not detected | not detected |
| `mgifford/upstream-first` | not detected | not detected | not detected | not detected |
| `dbsystel/github-intro` | not detected | not detected | not detected | not detected |

The two `needs-review` findings were Terraform's CLA requirement and the Red
Flag Checker's CLA mention. Neither says that a CLA is a compliance failure.
The Red Flag README case did not become a requirement. Prometheus's explicit
DCO requirement was correctly detected. No PR status sampling was attempted in
this phase, so its absence is not counted as evidence.

## Activity and coverage

Detailed collection produced 336 observations:

- 277 measured
- 53 partial
- 5 not found
- 1 not applicable

Partial states include heuristic license text matches, capped commit samples
and policy text mentions. Coverage is not a percentage score.

| Repository | Active human contributors, 12 months | Top share | Contributors reaching half | Sample denominator | Commit evidence state |
|---|---:|---:|---:|---:|---|
| `mgifford/tune-my-repos` | 1 | 100% | 1 | 107 | measured |
| `mgifford/occ` | 2 | 98% | 1 | 300 | partial |
| `mgifford/dpg-dpi-govstack-map` | 2 | 84% | 1 | 140 | measured |
| `dbsystel/oss-red-flag-checker` | 2 | 92% | 1 | 26 | measured |
| `apache/kafka` | 95 | 5% | 17 | 300 | partial |
| `prometheus/client_python` | 50 | 11% | 10 | 92 | partial |
| `hashicorp/terraform` | 19 | 57% | 1 | 297 | partial |
| `mgifford/upstream-first` | 1 | 100% | 1 | 6 | measured |
| `dbsystel/github-intro` | 0 | not available | not available | 0 | measured |

These are bounded sample descriptions. They do not establish decision-making
authority. A high concentration or a small contributor count did not create a
finding. The fork's empty 12-month sample remained a measured zero, not an
unknown or a negative quality judgment.

## Uncertain findings and disagreements

- Direct execution of the Python Red Flag Checker was not part of this phase.
  A qualitative comparison of its documented keyword approach shows the main
  difference: it treats CLA and DCO mentions as positive detection signals.
  Tune My Repos now calls the Red Flag Checker README's own wording
  `mentioned`, not `required`, and labels both scan-required limitations.
- On Terraform both approaches would find the CLA mention. Tune My Repos also
  records that the license text is BUSL-1.1 while GitHub says `NOASSERTION`,
  and does not relabel it open source.
- No live OCC or Atlas import was performed. The shared contract and fixtures
  were validated against OCC's schema snapshot only.
- The old analyzer's unresolved false negatives and the new partial states are
  limitations, not grounds for a compliance claim.

## Reproduction

```bash
npm test
npm run evidence:validate
npm run evidence:ui-check

GITHUB_TOKEN=... node scripts/collect-evidence.cjs owner/repo \
  --profile=detailed --out=evidence.json --result-out=result.json
```

The browser UI check used a deterministic mock repository. It confirmed the
skip link receives first focus, the native evidence disclosure opens with Enter
and closes with Space, a failed refresh retains stale evidence, the evidence
export validates, and axe reported no violations in light, dark,
contrast-more or forced-colours runs. Those are detector results. They do not
cover screen-reader output, all keyboard contexts, zoom or reflow; manual
checks remain required.
