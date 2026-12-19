const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const policy = require('../contribution-policy.js');
const cases = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', 'fixtures', 'contribution-policy', 'cases.json'), 'utf8'
)).cases;

function classify(name, extra = []) {
  return policy.classifyContributionPolicy({ documents: [...cases[name], ...extra] });
}

test('contribution policy: an explicit CLA requirement is required and measured', () => {
  const result = classify('required_cla');
  assert.equal(result.cla.value, 'required');
  assert.equal(result.cla.state, 'measured');
  assert.ok(result.cla.matches.some((match) => match.status === 'required'));
});

test('contribution policy: optional and explicitly negated CLA statements are distinct', () => {
  assert.equal(classify('optional_cla').cla.value, 'optional');
  assert.equal(classify('optional_cla').cla.state, 'measured');
  const negated = classify('not_required_cla');
  assert.equal(negated.cla.value, 'not_required');
  assert.equal(negated.cla.state, 'measured');
});

test('contribution policy: an educational README discussing CLAs is not a requirement', () => {
  const result = classify('educational_readme');
  assert.equal(result.cla.value, 'mentioned');
  assert.notEqual(result.cla.value, 'required');
  assert.equal(result.cla.state, 'partial');
});

test('contribution policy: quoting another project\'s agreement is not this project\'s requirement', () => {
  const result = classify('quoted_agreement');
  assert.equal(result.cla.value, 'mentioned');
  assert.notEqual(result.cla.value, 'required');
  assert.ok(result.cla.matches.some((match) => match.status === 'quoted'));
});

test('contribution policy: a DCO mention without an obligation is not a requirement', () => {
  const result = classify('dco_mention_only');
  assert.equal(result.dco.value, 'mentioned');
  assert.notEqual(result.dco.value, 'required');
});

test('contribution policy: CISCO and MEXICO do not trigger whole-word DCO detection', () => {
  const result = classify('false_dco_words');
  assert.equal(result.dco.value, 'not_detected');
  assert.equal(policy.DCO_TERM.test('CISCO'), false);
  assert.equal(policy.DCO_TERM.test('MEXICO'), false);
  assert.equal(policy.DCO_TERM.test('DCO'), true);
});

test('contribution policy: the Red Flag Checker README excerpt is a mention, not a requirement', () => {
  const result = classify('rfc_readme_excerpt');
  assert.equal(result.cla.value, 'mentioned');
  assert.equal(result.dco.value, 'mentioned');
  assert.notEqual(result.cla.value, 'required');
  assert.notEqual(result.dco.value, 'required');
});

test('contribution policy: an inaccessible agreement leaves CLA unknown with an incomplete state', () => {
  const result = policy.classifyContributionPolicy({
    documents: [{
      path: 'CLA.md',
      source_url: 'https://github.com/example/project/blob/main/CLA.md',
      state: 'permission-denied',
      text: ''
    }]
  });
  assert.equal(result.cla.value, 'unknown');
  assert.equal(result.cla.state, 'not-measured');
  assert.equal(result.cla.unavailable_sources.length, 1);
  assert.match(result.cla.limitations.join(' '), /could not be read/);
});

test('contribution policy: one visible document plus an unavailable agreement stays provisional', () => {
  const result = policy.classifyContributionPolicy({
    documents: [
      ...cases.required_cla,
      { path: 'agreement.pdf', source_url: 'https://example.org/agreement.pdf', state: 'timeout', text: '' }
    ]
  });
  assert.equal(result.cla.value, 'required');
  assert.equal(result.cla.state, 'partial');
  assert.match(result.cla.limitations.join(' '), /not established/);
});

test('contribution policy: unsupported and invalid-url documents are unavailable, not measured absences', () => {
  for (const state of ['unsupported', 'invalid-url', 'not-measured']) {
    const result = policy.classifyContributionPolicy({
      documents: [
        ...cases.required_cla,
        { path: 'policy.pdf', source_url: 'https://example.org/policy.pdf', state, text: '' }
      ]
    });
    assert.equal(result.cla.state, 'partial', state);
    assert.equal(result.cla.unavailable_sources.length, 1, state);
    assert.match(result.cla.limitations.join(' '), /not established/, state);
  }
});

test('contribution policy: conflicting sources produce a review state, not a guessed winner', () => {
  const result = policy.classifyContributionPolicy({
    documents: [...cases.conflicting_required, ...cases.conflicting_not_required]
  });
  assert.equal(result.cla.value, 'conflicting');
  assert.equal(result.cla.state, 'partial');
  assert.deepEqual(result.conflicts, ['cla']);
  assert.match(result.cla.limitations.join(' '), /human review/);
});

test('contribution policy: historical CLA wording is not a current requirement', () => {
  const result = classify('historical_cla');
  assert.equal(result.cla.value, 'mentioned');
  assert.notEqual(result.cla.value, 'required');
  assert.ok(result.cla.matches.some((match) => match.signals.includes('historical-cue')));
});

test('contribution policy: DCO sign-off requirement is measured and separately recorded', () => {
  const result = classify('dco_required');
  assert.equal(result.dco.value, 'required');
  assert.equal(result.signoff.value, 'required');
  const optional = classify('dco_optional');
  assert.equal(optional.dco.value, 'optional');
  assert.equal(optional.signoff.value, 'optional');
});

test('contribution policy: a generic DCO explanation is only a mention', () => {
  const result = classify('generic_dco_example');
  assert.equal(result.dco.value, 'mentioned');
  assert.notEqual(result.dco.value, 'required');
  assert.notEqual(result.signoff.value, 'required');
});

test('contribution policy: inherited contribution guidelines can be analyzed with their source kind', () => {
  const result = classify('inherited_contributing');
  assert.equal(result.cla.value, 'required');
  const match = result.cla.matches.find((item) => item.status === 'required');
  assert.equal(match.source_kind, 'inherited');
  assert.match(match.source_url, /example\/\.github/);
});

test('contribution policy: fenced code examples do not create a requirement', () => {
  const result = policy.classifyContributionPolicy({
    documents: [{
      path: 'README.md',
      source_url: 'https://github.com/example/project/blob/main/README.md',
      text: 'A sample contribution agreement follows.\n\n```text\nContributors must sign a Contributor License Agreement (CLA).\n```\n'
    }]
  });
  assert.equal(result.cla.value, 'not_detected');
});

test('contribution policy: inbound=outbound is recorded as a mention, not a duty', () => {
  const result = policy.classifyContributionPolicy({
    documents: [{
      path: 'CONTRIBUTING.md',
      source_url: 'https://github.com/example/project/blob/main/CONTRIBUTING.md',
      text: 'This project uses inbound = outbound licensing for contributions.'
    }]
  });
  assert.equal(result.inbound_outbound.value, 'mentioned');
  assert.notEqual(result.inbound_outbound.value, 'required');
});
