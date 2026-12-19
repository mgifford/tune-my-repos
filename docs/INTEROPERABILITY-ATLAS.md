# Interoperability handoff for the DPI Ecosystem Atlas

Status: handoff note for the next implementation phase, 2026-12-19. No Atlas
code or data has been changed.

## What Tune My Repos now produces

Tune My Repos emits an OCC-compatible evidence bundle with a `findings` layer
and an opt-in public export. The contract is
[repository-evidence.schema.json](../policy/repository-evidence.schema.json)
version `1.0`. A validated synthetic example is
[fixtures/evidence/sample-repository-evidence.json](../fixtures/evidence/sample-repository-evidence.json).

The top-level body already satisfies the shape required by OCC's
[atlas-import schema](https://github.com/mgifford/occ/blob/main/schemas/atlas-import.schema.json):

```json
{
  "schema_version": "1.0",
  "source": "tune-my-repos",
  "methodology": "tune-my-repos-repository-evidence-1.0",
  "collected_at": "2026-12-19",
  "collected_at_time": "2026-12-19T16:00:00.000Z",
  "observations": []
}
```

`collected_at` is date-only to match OCC's `format: date`. The precise time
is retained in the additive `collected_at_time` field.

Each observation has the required `repository_id`, `metric`, `value`, `state`,
`observed_at`, `source_url` and `method`. Additional fields carry identity,
confidence, freshness, limitations, sample bounds and the collector version.
OCC's schema permits extra properties, so a single-repository full bundle can
be consumed without losing that provenance. If an importer requires the narrow
shape, `RepositoryEvidence.toOccImportPayload()` accepts an optional
repository ID and returns only the required fields. That narrow form
intentionally loses the extra fields and is not the archival copy.

**Import one repository at a time with OCC's current importer.** Its
`merge_import` implementation keys only by `metric`, so a multi-repository
payload can overwrite or reject observations that share a metric. Use
`RepositoryEvidence.toOccImportPayloads(bundle)` to split an account export
into per-repository payloads. This is a compatibility boundary in OCC, not an
identity rule to relax here. A future change that keys by
`(repository_id, metric)` can relax it in the Atlas side.

## Identity rules

- Use `github:owner/repository` as the canonical string.
- Use `forge_repository_id` whenever it is available.
- Do not match or merge on display name or URL alone.
- Accept a rename or transfer only when the immutable numeric IDs agree.
- Keep `previous_repository_ids` and the upstream/parent relationship.
- Reject an observation whose `repository_id` is not in the bundle's
  `repositories` array.
- Keep fork evidence separate from its upstream's evidence. A shared URL is
  not shared identity.

The same rules apply to the Atlas's local records. An imported alias should
help resolve identity, not silently attach observations to a different
repository.

## Suggested Atlas implementation steps

1. Read the schema and fixture. Add a small typed import boundary for the
   OCC-compatible subset. Keep unknown extension fields intact.
2. Resolve every observation's `repository_id` against the Atlas's canonical
   repository record. Reject unresolved or mismatched identities.
3. Compare the incoming observation with the local value using the merge rules
   below. Do not average conflicting values.
4. Persist the original observation provenance, import date, source and
   methodology version. Make the imported value importable only when the
   rules allow it.
5. Recompute shown evidence coverage from states, not from a count of
   repositories or popularity. Keep adoption context separate.
6. Add fixture tests for accepted, stale, failed, renamed and conflicting
   observations before any scheduled import.
7. Only after that, wire a scheduled refresh and compare a small sample with
   an independent collection method.

## Suggested merge rules

These extend the OCC evidence exchange rules. They are constraints for the
follow-on Atlas work, not an implementation of the Atlas.

| Incoming evidence | Existing local evidence | Action |
|---|---|---|
| Valid measurement, newer | Any | Accept, with provenance |
| Valid measurement, same or older | Valid measurement | Keep local; report the other as a disagreement or older sample |
| Failed, stale or unmeasured | Valid measurement | Keep local; record `last_attempt`, do not zero |
| Valid measurement | Missing, failed or not measured | Fill the gap |
| Conflicting source values | Local valid measurement | Show both or flag conflict; never average |
| Unknown repository ID | Anything | Reject with diagnostics |
| Different repository ID, same display name | Anything | Reject unless IDs prove a rename or transfer |

A failed import must not overwrite local evidence. A failed *refresh* of an
already identified repository follows the same rule: retain the previous
measurement as stale and make the latest attempt visible.

## State and interpretation

The state vocabulary is shared with OCC's import contract:
`measured`, `cached`, `stale`, `partial`, `rate-limited`, `timeout`, `pending`,
`not-found`, `permission-denied`, `unsupported`, `invalid-url`,
`not-applicable`, `not-measured`, `collection-error`.

The producer's rules and value labels belong in the policy layer, not in the
observation. For example, Tune My Repos uses:

- `contribution.cla_requirement`: `required`, `optional`, `not_required`,
  `mentioned`, `not_detected`, `conflicting` or `unknown`
- `activity.contributor_concentration`: an object with a numerator,
  denominator, top share and count of contributors reaching half
- `license.metadata`: GitHub's metadata object, including the literal
  `NOASSERTION`
- `license.metadata_document_agreement`: a comparison object

The Atlas should render the raw state as coverage. It should not turn a
missing observation into a zero contribution to a health score. It should not
copy Tune My Repos's finding severity into the Atlas score. A finding is a
recommendation from one project's policy, not an upstream fact.

## What the Atlas can reuse

- Repository identity and observation provenance fields
- Public-only export filtering and excerpt redaction
- Evidence state and freshness semantics
- The validator, schema and fixture pattern
- The bounded request-budget model and endpoint counters
- The explicit inheritance allowlist, rather than a filename heuristic
- The CHAOSS-aware definitions in [REPOSITORY-EVIDENCE.md](REPOSITORY-EVIDENCE.md)

The Atlas can add its own metrics and rules without changing the identity or
provenance model. A new metric should use the shared observation shape and an
OCC-compatible state.

## What the Atlas should not reuse

- Tune My Repos's browser UI or its maintenance rollup
- Its maturity heuristic as a cross-project score
- A repository's counts as evidence of decision authority or organizational
  diversity
- A CLA, DCO or license phrase match as a legal or compliance decision
- Private repository details or authentication tokens
- The snapshot of the OCC schema as if it were the Atlas's schema

## Test and compatibility checks

The local checks used by this phase are:

```bash
npm test
npm run evidence:validate
```

`evidence:validate` validates the full sample against the local schema and
against the snapshot of OCC's `atlas-import.schema.json`. The snapshot is in
[fixtures/evidence/occ-atlas-import.schema.json](../fixtures/evidence/occ-atlas-import.schema.json)
and is attributed in that directory's README. OCC's upstream schema remains
authoritative.

The import boundary should preserve unknown fields instead of stripping them.
If a future version changes the meaning of a field, add a new version or a new
optional field. Do not silently reinterpret version `1.0`.

## Open questions for the Atlas implementation

- Which Atlas records are canonical when an identity is a fork rather than a
  rename?
- Does the Atlas want one observation per metric or one aggregate observation
  per dimension? Tune My Repos deliberately emits separate observations so a
  consumer can apply a different policy.
- Should a conflict be an explicit `conflicting` observation state, a display
  flag, or both? Tune My Repos uses `partial` plus `conflicts_with` to remain
  inside OCC's state enum. The Atlas can show a conflict without inventing a
  fifth value for the shared enum.
- What observation retention policy applies after archival? Preserve it as
  historical evidence rather than deleting it.
- Which methodology version should the Atlas record: the collector's, the
  importing policy's, or both? Record both. They answer different questions.

## Sequence

The next prompt should implement Atlas collection and export using this
contract. OCC should then implement import and reconciliation before any
healthcare-specific interpretation. Upstream issues to the Red Flag Checker
should cite demonstrated cases from this work, not assumptions. No live
cross-project dependency is required for any of these steps.
