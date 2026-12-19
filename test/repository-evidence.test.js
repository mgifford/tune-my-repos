const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const evidence = require('../repository-evidence.js');
const validator = require('../policy/policy-validator.cjs');
const schema = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'policy', 'repository-evidence.schema.json'), 'utf8'
));

const NOW = new Date('2026-12-19T16:00:00.000Z');

function identity(overrides = {}) {
  return evidence.buildRepositoryIdentity({
    id: 101,
    full_name: 'example/project',
    html_url: 'https://github.com/example/project',
    private: false,
    default_branch: 'main',
    fork: false,
    archived: false,
    ...overrides
  });
}

function observation(overrides = {}) {
  return evidence.makeObservation({
    repository_id: 'github:example/project',
    repository_url: 'https://github.com/example/project',
    forge_repository_id: 101,
    metric: 'governance.license',
    value: 'present',
    state: 'measured',
    source_url: 'https://github.com/example/project/blob/main/LICENSE',
    method: 'repository-tree-location-check',
    observed_at: NOW,
    collected_at: NOW,
    confidence: 'high',
    limitations: [],
    establishes: 'A file was present at the recorded repository location.',
    ...overrides
  });
}

function bundle(overrides = {}) {
  const repo = overrides.repositories ? null : identity();
  return evidence.makeBundle({
    repositories: overrides.repositories || [repo],
    observations: overrides.observations || [observation()],
    findings: overrides.findings || [],
    profile: overrides.profile || 'basic',
    collectedAt: NOW,
    collection: { requests: { used: 2 } },
    ...overrides
  });
}

test('evidence identity is canonical and separates visibility and fork metadata', () => {
  const repo = identity({
    full_name: 'Example/Project',
    private: false,
    fork: true,
    parent: { id: 9, full_name: 'upstream/project' },
    previous_full_names: ['old-owner/project']
  });
  assert.equal(repo.repository_id, 'github:example/project');
  assert.equal(repo.forge_repository_id, 101);
  assert.equal(repo.visibility, 'public');
  assert.equal(repo.fork, true);
  assert.equal(repo.fork_upstream.repository_id, 'github:upstream/project');
  assert.deepEqual(repo.previous_repository_ids, ['github:old-owner/project']);
  assert.equal(evidence.buildRepositoryIdentity({ full_name: 'x/y', id: 3 }).visibility, 'unknown');
  assert.equal(evidence.buildRepositoryIdentity({ full_name: 'x/y', private: true }).visibility, 'private');
});

test('a cached result is eligible for stale fallback only when the immutable repository ID matches', () => {
  const result = { evidence: { repositories: [identity({ id: 101 })] } };
  assert.equal(evidence.resultMatchesRepositoryId(result, 101), true);
  assert.equal(evidence.resultMatchesRepositoryId(result, 999), false);
  assert.equal(evidence.resultMatchesRepositoryId({ evidence: { repositories: [identity({ id: null })] } }, 101), false);
  assert.equal(evidence.resultMatchesRepositoryId(null, 101), false);
});

test('observation IDs are deterministic and values can be explicitly null', () => {
  const first = observation({ metric: 'clas_requirement', value: null, state: 'not-measured' });
  const second = observation({ metric: 'clas_requirement', value: null, state: 'not-measured' });
  assert.equal(first.observation_id, second.observation_id);
  assert.equal(first.observation_id, 'github:example/project#clas_requirement');
  assert.equal(first.value, null);
  assert.equal(first.freshness, 'fresh');
  assert.equal(first.schema_version, '1.0');
  assert.throws(
    () => observation({ state: 'probably-fine' }),
    /Unknown evidence state/
  );
  assert.throws(
    () => evidence.makeObservation({
      repository_id: 'github:example/project',
      metric: 'x',
      state: 'measured',
      source_url: 'https://example.test',
      method: 'test'
    }),
    /missing value/
  );
});

test('a bundle validates against the schema while retaining OCC-required observation fields', () => {
  const one = bundle({
    findings: [{
      rule_id: 'governance.license-review',
      rule_version: '1.0',
      severity: 'important',
      status: 'needs-review',
      observation_ids: ['github:example/project#governance.license'],
      title: 'Review repository license evidence',
      recommendation: 'Inspect the license file and terms before drawing a conclusion.',
      automated_remediation: false
    }]
  });
  assert.deepEqual(validator.validatePolicySchema(one, schema), []);
  const occ = evidence.toOccImportPayload(one);
  assert.deepEqual(Object.keys(occ).sort(), ['collected_at', 'methodology', 'observations', 'schema_version', 'source']);
  const item = occ.observations[0];
  for (const key of ['repository_id', 'metric', 'value', 'state', 'observed_at', 'source_url', 'method']) {
    assert.ok(Object.prototype.hasOwnProperty.call(item, key), `missing OCC field ${key}`);
  }
  assert.equal(item.value, 'present');
  assert.equal(item.state, 'measured');
});

test('an observation attributed to a different repository is rejected', () => {
  assert.throws(
    () => evidence.makeBundle({
      repositories: [identity()],
      observations: [observation({ repository_id: 'github:other/project' })]
    }),
    /EVIDENCE_IDENTITY_MISMATCH/
  );
});

test('a failed refresh retains the previous measured value as stale evidence', () => {
  const previous = observation({ value: 'present', state: 'measured', observed_at: '2026-11-01', collected_at: '2026-11-01T12:00:00Z' });
  const failed = observation({
    value: null,
    state: 'permission-denied',
    observed_at: NOW,
    collected_at: NOW,
    state_detail: 'HTTP 403'
  });
  const merged = evidence.mergeObservations([previous], [failed], { now: NOW });
  const retained = merged.find((item) => item.observation_id === previous.observation_id);
  assert.equal(retained.value, 'present');
  assert.equal(retained.state, 'stale');
  assert.equal(retained.freshness, 'stale');
  assert.equal(retained.retained, true);
  assert.equal(retained.observed_at, '2026-11-01');
  assert.equal(retained.last_attempt.state, 'permission-denied');
  assert.equal(retained.last_attempt.detail, 'HTTP 403');
  assert.ok(retained.limitations.some((line) => /retained/.test(line)));
});

test('a failed refresh does not invent a value when there was no previous evidence', () => {
  const failed = observation({ value: null, state: 'rate-limited' });
  const merged = evidence.mergeObservations([], [failed], { now: NOW });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].value, null);
  assert.equal(merged[0].state, 'rate-limited');
  assert.equal(merged[0].retained, undefined);
});

test('marking a saved bundle stale preserves evidence and adds the failed attempt', () => {
  const previous = bundle();
  const stale = evidence.markBundleStale(previous, {
    at: NOW,
    state: 'rate-limited',
    detail: 'HTTP 429'
  });
  assert.equal(stale.observations[0].value, 'present');
  assert.equal(stale.observations[0].state, 'stale');
  assert.equal(stale.observations[0].retained, true);
  assert.equal(stale.observations[0].last_attempt.state, 'rate-limited');
  assert.equal(stale.collected_at, previous.collected_at);
  assert.deepEqual(validator.validatePolicySchema(stale, schema), []);
});

test('an observation omitted by a later collection is retained as stale, not deleted', () => {
  const previous = observation({ metric: 'cla_requirement', value: 'not_detected' });
  const incoming = observation();
  const merged = evidence.mergeObservations([previous], [incoming], { now: NOW });
  const kept = merged.find((item) => item.metric === 'cla_requirement');
  assert.equal(kept.value, 'not_detected');
  assert.equal(kept.state, 'stale');
  assert.equal(kept.collection_status, 'not-attempted');
});

test('a rename is accepted only when immutable forge IDs agree and observations follow the new ID', () => {
  const oldRepo = identity({ full_name: 'old-owner/project', html_url: 'https://github.com/old-owner/project' });
  const newRepo = identity({ full_name: 'new-owner/project', html_url: 'https://github.com/new-owner/project' });
  const oldObs = observation({
    repository_id: 'github:old-owner/project',
    repository_url: oldRepo.repository_url,
    observation_id: 'github:old-owner/project#governance.license'
  });
  const newObs = observation({
    repository_id: 'github:new-owner/project',
    repository_url: newRepo.repository_url,
    observation_id: 'github:new-owner/project#governance.license'
  });
  const previous = evidence.makeBundle({ repositories: [oldRepo], observations: [oldObs], collectedAt: '2026-11-01T00:00:00Z' });
  const incoming = evidence.makeBundle({ repositories: [newRepo], observations: [newObs], collectedAt: NOW });
  const merged = evidence.mergeBundles(previous, incoming, { now: NOW });
  assert.equal(merged.repositories[0].previous_repository_ids.includes('github:old-owner/project'), true);
  const repoIds = new Set(merged.observations.map((item) => item.repository_id));
  assert.deepEqual([...repoIds], ['github:new-owner/project']);
  const noSuffix = merged.observations.find((item) => item.observation_id.endsWith('#governance.license'));
  assert.equal(noSuffix.value, 'present');
  assert.equal(merged.observations.length, 1, 'a rename must not leave a stale ghost under the old ID');
  assert.equal(merged.observations.some((item) => item.observation_id.startsWith('github:old-owner/project#')), false);
});

test('a renamed observation that is missing from the incoming bundle is retained once under the new identity', () => {
  const oldRepo = identity({ full_name: 'old-owner/project', html_url: 'https://github.com/old-owner/project' });
  const newRepo = identity({ full_name: 'new-owner/project', html_url: 'https://github.com/new-owner/project' });
  const oldObs = observation({
    repository_id: 'github:old-owner/project', repository_url: oldRepo.repository_url,
    observation_id: 'github:old-owner/project#governance.license'
  });
  const newObs = observation({
    repository_id: 'github:new-owner/project', repository_url: newRepo.repository_url,
    observation_id: 'github:new-owner/project#activity.commits_12m', metric: 'activity.commits_12m', value: 3
  });
  const previous = evidence.makeBundle({ repositories: [oldRepo], observations: [oldObs], collectedAt: '2026-11-01T00:00:00Z' });
  const incoming = evidence.makeBundle({ repositories: [newRepo], observations: [newObs], collectedAt: NOW });
  const merged = evidence.mergeBundles(previous, incoming, { now: NOW });
  const retained = merged.observations.find((item) => item.observation_id === 'github:new-owner/project#governance.license');
  assert.ok(retained);
  assert.equal(retained.state, 'stale');
  assert.equal(merged.observations.some((item) => item.repository_id === 'github:old-owner/project'), false);
  assert.equal(merged.observations.length, 2);
});

test('a repository mismatch is rejected instead of merged', () => {
  const previous = evidence.makeBundle({
    repositories: [identity({ id: 1 })],
    observations: [observation({ forge_repository_id: 1 })]
  });
  const incoming = evidence.makeBundle({
    repositories: [identity({ id: 2, full_name: 'example/other', html_url: 'https://github.com/example/other' })],
    observations: [observation({
      repository_id: 'github:example/other',
      repository_url: 'https://github.com/example/other',
      forge_repository_id: 2,
      observation_id: 'github:example/other#governance.license'
    })]
  });
  assert.throws(() => evidence.mergeBundles(previous, incoming), /EVIDENCE_IDENTITY_MISMATCH/);
});

test('a multi-repository merge retains a dropped repository with its stale evidence rather than making an invalid bundle', () => {
  const a = identity();
  const b = identity({ id: 202, full_name: 'example/second', html_url: 'https://github.com/example/second' });
  const aObs = observation();
  const bObs = observation({
    repository_id: 'github:example/second', repository_url: b.repository_url,
    forge_repository_id: 202, observation_id: 'github:example/second#governance.license'
  });
  const previous = evidence.makeBundle({ repositories: [a, b], observations: [aObs, bObs], collectedAt: '2026-11-01T00:00:00Z' });
  const incoming = evidence.makeBundle({ repositories: [a], observations: [aObs], collectedAt: NOW });
  const merged = evidence.mergeBundles(previous, incoming, { now: NOW });
  assert.equal(merged.repositories.length, 2);
  assert.equal(merged.repositories.some((repo) => repo.repository_id === 'github:example/second'), true);
  assert.equal(merged.observations.find((item) => item.repository_id === 'github:example/second').state, 'stale');
  assert.doesNotThrow(() => evidence.toOccImportPayload(merged));
});

test('a multi-repository merge rejects a reused name with a different immutable forge ID', () => {
  const a = identity({ id: 1 });
  const b = identity({ id: 2, full_name: 'example/second', html_url: 'https://github.com/example/second' });
  const aObs = observation({ forge_repository_id: 1, observation_id: 'github:example/project#governance.license' });
  const bObs = observation({
    repository_id: 'github:example/second', repository_url: b.repository_url,
    forge_repository_id: 2, observation_id: 'github:example/second#governance.license'
  });
  const previous = evidence.makeBundle({ repositories: [a, b], observations: [aObs, bObs], collectedAt: '2026-11-01T00:00:00Z' });
  const aReused = identity({ id: 999 });
  const incoming = evidence.makeBundle({
    repositories: [aReused, b],
    observations: [observation({ forge_repository_id: 999 }), bObs],
    collectedAt: NOW
  });
  assert.throws(() => evidence.mergeBundles(previous, incoming, { now: NOW }), /EVIDENCE_IDENTITY_MISMATCH/);
});

test('combining bundles keeps repository identity and deduplicates only exact findings', () => {
  const one = bundle();
  const two = evidence.makeBundle({
    repositories: [identity({ id: 202, full_name: 'example/second', html_url: 'https://github.com/example/second' })],
    observations: [observation({
      repository_id: 'github:example/second',
      repository_url: 'https://github.com/example/second',
      forge_repository_id: 202,
      observation_id: 'github:example/second#governance.license'
    })],
    profile: 'basic',
    collectedAt: NOW
  });
  const combined = evidence.combineBundles([one, two]);
  assert.equal(combined.collection_profile, 'mixed');
  assert.equal(combined.repositories.length, 2);
  assert.equal(combined.observations.length, 2);
  assert.deepEqual(validator.validatePolicySchema(combined, schema), []);
  const payloads = evidence.toOccImportPayloads(combined);
  assert.equal(payloads.length, 2);
  for (const payload of payloads) {
    assert.equal(new Set(payload.observations.map((item) => item.repository_id)).size, 1);
    assert.equal(payload.observations.length, 1);
  }
  const second = evidence.toOccImportPayload(combined, 'github:example/second');
  assert.equal(second.observations[0].repository_id, 'github:example/second');
});

test('public export excludes private, unknown and non-public findings', () => {
  const publicRepo = identity();
  const privateRepo = identity({ id: 202, full_name: 'example/private', private: true, html_url: 'https://github.com/example/private' });
  const pubObs = observation();
  const privObs = observation({
    repository_id: 'github:example/private', repository_url: privateRepo.repository_url,
    forge_repository_id: 202, observation_id: 'github:example/private#governance.license'
  });
  const all = evidence.makeBundle({
    repositories: [publicRepo, privateRepo],
    observations: [pubObs, privObs],
    findings: [
      { rule_id: 'a', rule_version: '1.0', severity: 'recommended', status: 'informational', observation_ids: [pubObs.observation_id], title: 'public', recommendation: 'review', automated_remediation: false },
      { rule_id: 'b', rule_version: '1.0', severity: 'recommended', status: 'informational', observation_ids: [privObs.observation_id], title: 'private', recommendation: 'review', automated_remediation: false }
    ],
    collectedAt: NOW
  });
  const safe = evidence.publicBundle(all);
  assert.deepEqual(safe.repositories.map((repo) => repo.repository_id), ['github:example/project']);
  assert.equal(safe.observations.length, 1);
  assert.deepEqual(safe.findings.map((item) => item.rule_id), ['a']);
  assert.equal(evidence.publicBundle(evidence.makeBundle({
    repositories: [privateRepo],
    observations: [privObs],
    collectedAt: NOW
  })), null);
});

test('public excerpts redact credentials and email addresses and are bounded', () => {
  const text = 'Mail jane@example.org or use ghp_abcdefghijklmnopqrstuvwxyz0123456789. Bearer abcdefghijklmnopqrstuvwxyz. '
    + 'AKIAABCDEFGHIJKLMNOP xoxb-1234567890-abcdef npm_abcdefghijklmnopqrstuvwxyz glpat-abcdefghijklmnopqrstuv '
    + 'password=hunter2 -----BEGIN PRIVATE KEY----- secretmaterial -----END PRIVATE KEY-----';
  const safe = evidence.publicSafeExcerpt(text, 500);
  assert.equal(safe.includes('jane@example.org'), false);
  assert.equal(safe.includes('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), false);
  assert.equal(safe.includes('abcdefghijklmnopqrstuvwxyz.'), false);
  assert.equal(safe.includes('AKIAABCDEFGHIJKLMNOP'), false);
  assert.equal(safe.includes('xoxb-1234567890-abcdef'), false);
  assert.equal(safe.includes('npm_abcdefghijklmnopqrstuvwxyz'), false);
  assert.equal(safe.includes('glpat-abcdefghijklmnopqrstuv'), false);
  assert.equal(safe.includes('hunter2'), false);
  assert.equal(safe.includes('secretmaterial'), false);
  assert.ok(safe.length <= 500);
});
