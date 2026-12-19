const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { summarizeEvidenceBundle, main } = require('../scripts/summarize-evidence.cjs');
const sample = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'fixtures', 'evidence', 'sample-repository-evidence.json'), 'utf8'
));

test('offline evidence: a saved bundle can be summarized without network access', () => {
  const summaries = summarizeEvidenceBundle(sample);
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].repository_id, 'github:example/community-project');
  assert.equal(summaries[0].findings, 1);
  assert.match(summaries[0].coverage, /10 observation\(s\)/);
  assert.match(summaries[0].coverage, /collection profile detailed/);
  assert.equal(summaries[0].summaries.find((item) => item.label === 'Repository license').value, 'Apache-2.0');
  assert.equal(summaries[0].summaries.find((item) => item.label === 'Contribution agreement').value, 'Mentioned; terms not assessed');
  assert.match(summaries[0].markdown, /This is evidence and policy interpretation/);
});

test('offline evidence: the CLI rejects an invalid bundle and accepts a valid one', () => {
  let error = '';
  const originalError = console.error;
  console.error = (...values) => { error += values.join(' '); };
  try {
    assert.equal(main([]), 2);
    assert.match(error, /Usage/);
    error = '';
    assert.equal(main([path.join(__dirname, '..', 'fixtures', 'evidence', 'sample-repository-evidence.json'), '--json']), 0);
  } finally {
    console.error = originalError;
  }
  assert.equal(error, '');
});

test('offline evidence: the narrow OCC payload is not silently accepted as a summary bundle', () => {
  const occPath = path.join(__dirname, '..', 'fixtures', 'evidence', 'occ-import-payload.json');
  let message = '';
  const originalError = console.error;
  console.error = (...values) => { message += values.join(' '); };
  let code;
  try {
    code = main([occPath]);
  } finally {
    console.error = originalError;
  }
  assert.equal(code, 2);
  assert.match(message, /narrow OCC import payload/);
});
