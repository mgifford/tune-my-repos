const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const validator = require('../policy/policy-validator.cjs');
const ev = require('../repository-evidence.js');
const { validateEvidenceValue } = require('../scripts/validate-evidence.cjs');

const samplePath = path.join(__dirname, '..', 'fixtures', 'evidence', 'sample-repository-evidence.json');
const occPath = path.join(__dirname, '..', 'fixtures', 'evidence', 'occ-import-payload.json');
const sampleText = fs.readFileSync(samplePath, 'utf8');
const sample = JSON.parse(sampleText);
const occPayload = JSON.parse(fs.readFileSync(occPath, 'utf8'));
const localSchema = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'policy', 'repository-evidence.schema.json'), 'utf8'));
const occSchema = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'evidence', 'occ-atlas-import.schema.json'), 'utf8'));

test('evidence schema: the public sample validates and round-trips without losing provenance', () => {
  assert.deepEqual(validator.validatePolicySchema(sample, localSchema), []);
  assert.deepEqual(validateEvidenceValue(sample), []);
  assert.deepEqual(validator.validatePolicySchema(sample, occSchema), [], 'the full bundle keeps an OCC-compatible collected_at date');
  assert.equal(sample.collected_at, '2026-12-19');
  assert.equal(sample.collected_at_time, '2026-12-19T16:00:00.000Z');
  const roundTrip = JSON.parse(JSON.stringify(sample));
  assert.deepEqual(roundTrip, sample);
  assert.equal(roundTrip.observations[3].observation_id, sample.observations[3].observation_id);
  assert.equal(roundTrip.observations[3].source_url, sample.observations[3].source_url);
  assert.equal(roundTrip.observations[3].method, sample.observations[3].method);
  assert.equal(roundTrip.observations[3].limitations[0], sample.observations[3].limitations[0]);
  assert.equal(roundTrip.observations[3].state, 'partial');
});

test('evidence schema: the narrow OCC import payload validates against the OCC snapshot and this validator', () => {
  assert.deepEqual(validator.validatePolicySchema(occPayload, occSchema), []);
  assert.deepEqual(validateEvidenceValue(occPayload), []);
  assert.equal(occPayload.observations.some((item) => item.metric === 'contribution.cla_requirement'), true);
  const required = ['repository_id', 'metric', 'value', 'state', 'observed_at', 'source_url', 'method'];
  for (const item of occPayload.observations) {
    for (const key of required) assert.ok(Object.prototype.hasOwnProperty.call(item, key), `${key} missing`);
  }
});

test('evidence schema: the full export can be narrowed to the OCC contract with the same observations', () => {
  const narrowed = ev.toOccImportPayload(sample);
  assert.deepEqual(validator.validatePolicySchema(narrowed, occSchema), []);
  assert.equal(narrowed.observations.length, sample.observations.length);
  assert.equal(narrowed.observations.find((item) => item.metric === 'activity.archived').value, false);
  assert.equal(narrowed.observations.find((item) => item.metric === 'contribution.cla_requirement').state, 'partial');
});

test('evidence schema: a finding cannot cite an observation that does not exist', () => {
  const broken = JSON.parse(sampleText);
  broken.findings[0].observation_ids = ['github:someone/else#missing'];
  const problems = validateEvidenceValue(broken);
  assert.ok(problems.some((problem) => /unknown observation_id/.test(problem)));
});

test('evidence schema: an observation attributed to another repository is rejected', () => {
  const broken = JSON.parse(sampleText);
  broken.observations[0].repository_id = 'github:other/project';
  const problems = validateEvidenceValue(broken);
  assert.ok(problems.some((problem) => /not listed in repositories/.test(problem)));
});

test('evidence schema: unavailable evidence cannot use a numeric -1 sentinel', () => {
  const broken = JSON.parse(sampleText);
  broken.observations[0].state = 'not-measured';
  broken.observations[0].value = -1;
  const problems = validateEvidenceValue(broken);
  assert.ok(problems.some((problem) => /numeric sentinel/.test(problem)));
});

test('evidence schema: a missing required provenance field is a schema violation', () => {
  const broken = JSON.parse(sampleText);
  delete broken.observations[0].method;
  const problems = validator.validatePolicySchema(broken, localSchema);
  assert.ok(problems.some((problem) => /missing required property "method"/.test(problem)));
});
