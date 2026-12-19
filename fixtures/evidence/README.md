# Shared repository evidence fixtures

`sample-repository-evidence.json` is an illustrative, synthetic bundle. It is not a real repository assessment and is not collected evidence. It exists to exercise the versioned contract, identity checks, observation references and finding references.

`occ-import-payload.json` is the narrow OCC Atlas import payload derived from the sample with `RepositoryEvidence.toOccImportPayload()`. It contains only the fields the OCC evidence exchange needs.

OCC's current importer keys by `metric` only. For an account export, call
`RepositoryEvidence.toOccImportPayloads(bundle)` and import one repository at a
time.

`occ-atlas-import.schema.json` is a verbatim snapshot of OCC's [`schemas/atlas-import.schema.json`](https://github.com/mgifford/occ/blob/d8d2552bf4bf1fb4beb6a538418e071a68bcb4ee/schemas/atlas-import.schema.json), retrieved 2026-12-19. OCC is licensed AGPL-3.0; the snapshot is used here only to test that this repository's export can be imported without schema translation. The upstream schema remains authoritative and may change independently.

Validate both payloads with:

```bash
npm run evidence:validate
```

The snapshot is upstream data, not a normative source for this repository's own extension fields. If OCC changes its contract, refresh the snapshot and record the new upstream commit.
