const test = require('node:test');
const assert = require('node:assert/strict');

const view = require('../evidence-view.js');
const evidence = require('../repository-evidence.js');

function obs(metric, value, state = 'measured', extra = {}) {
  return evidence.makeObservation({
    repository_id: 'github:example/project',
    repository_url: 'https://github.com/example/project',
    forge_repository_id: 101,
    metric,
    value,
    state,
    source_url: 'https://example.test/source',
    method: 'test-method',
    observed_at: '2026-12-19',
    collected_at: '2026-12-19T12:00:00Z',
    limitations: [],
    establishes: 'Test observation.',
    ...extra
  });
}

function result(observations, findings = []) {
  const repo = evidence.buildRepositoryIdentity({ id: 101, full_name: 'example/project', private: false });
  return {
    repository: 'example/project',
    findings,
    evidence: evidence.makeBundle({
      repositories: [repo],
      observations,
      findings,
      profile: 'detailed',
      collectedAt: '2026-12-19T12:00:00Z',
      collection: { requests: { used: 5, budget_limit: 18 } }
    })
  };
}

test('evidence view: NOASSERTION is shown as uncharacterized, not as an absent license', () => {
  const data = result([obs('license.metadata', { spdx_id: 'NOASSERTION' }, 'measured')]);
  const item = view.buildEvidenceSummary(data).find((entry) => entry.label === 'Repository license');
  assert.equal(item.value, 'NOASSERTION: license not characterized');
  assert.equal(item.state, 'measured');
});

test('evidence view: a stale license comparison is labelled stale, not left as fresh partial', () => {
  const data = result([
    obs('license.metadata', { spdx_id: 'Apache-2.0' }),
    obs('license.document_identification', { candidates: [{ spdx_id: 'MIT' }], expressions: [] }, 'partial'),
    obs('license.metadata_document_agreement', { status: 'disagreement', document_candidates: ['MIT'] }, 'partial')
  ]);
  data.evidence = evidence.markBundleStale(data.evidence, { at: '2026-12-19T12:00:00Z', state: 'rate-limited' });
  const item = view.buildEvidenceSummary(data).find((entry) => entry.label === 'Repository license');
  assert.equal(item.value, 'Metadata and license text candidates disagree; review needed');
  assert.equal(item.state, 'stale');
});

test('evidence view: missing measurements are text, not zero or a failure conclusion', () => {
  const data = result([]);
  const items = view.buildEvidenceSummary(data);
  assert.equal(items.find((entry) => entry.label === 'Contribution agreement').value, 'Not measured');
  assert.equal(items.find((entry) => entry.label === 'Human activity').value, 'Not measured');
  assert.equal(items.find((entry) => entry.label === 'Contributor concentration').value, 'Not measured');
  assert.match(items.find((entry) => entry.label === 'Organizational diversity').value, /do not identify organizational affiliation/);
});

test('evidence view: contribution wording keeps agreement terms unassessed', () => {
  const data = result([
    obs('contribution.cla_requirement', 'mentioned', 'partial'),
    obs('contribution.dco_requirement', 'not_detected', 'measured')
  ]);
  const items = view.buildEvidenceSummary(data);
  assert.equal(items.find((entry) => entry.label === 'Contribution agreement').value, 'Mentioned; terms not assessed');
  assert.equal(items.find((entry) => entry.label === 'DCO requirement').value, 'Not detected in reviewed sources');
});

test('evidence view: a measured empty concentration sample is not rendered as 0% concentration', () => {
  const data = result([
    obs('activity.contributor_concentration', {
      top_contributor_share: null,
      contributors_for_50_percent: null,
      numerator: null,
      denominator: 0,
      value: null
    })
  ]);
  const item = view.buildEvidenceSummary(data).find((entry) => entry.label === 'Contributor concentration');
  assert.match(item.value, /Not available: no included human commits/);
  assert.equal(item.value.includes('0%'), false);
});

test('evidence view: a failed robots or sitemap check is not rendered as a verified absence', () => {
  const data = result([
    obs('site.robots', { present: false }, 'collection-error'),
    obs('site.sitemap', { present: false }, 'collection-error')
  ]);
  const rows = view.evidenceRows(data);
  assert.equal(rows[0].value, 'Collection error');
  assert.equal(rows[1].value, 'Collection error');
  assert.equal(rows[0].value.includes('Not found'), false);
});

test('evidence view: coverage reports observation states and the request budget without a score', () => {
  const data = result([
    obs('activity.commits_12m', 5, 'measured'),
    obs('activity.human_commits_12m', 3, 'partial'),
    obs('activity.release_cadence', null, 'not-measured')
  ]);
  const text = view.coverageSummary(data);
  assert.match(text, /3 observation\(s\)/);
  assert.match(text, /1 measured/);
  assert.match(text, /1 partial/);
  assert.match(text, /1 not measured/);
  assert.match(text, /collection profile detailed/);
  assert.match(text, /5 GitHub API request\(s\) used of a 18 request budget/);
  assert.equal(/score/i.test(text), false);
});

test('evidence view: evidence rows carry state labels, dates, methods and sources', () => {
  const data = result([obs('license.metadata', { spdx_id: 'MIT' })]);
  const row = view.evidenceRows(data)[0];
  assert.equal(row.label, 'GitHub license metadata');
  assert.equal(row.state_label, 'Measured');
  assert.equal(row.observed_at, '2026-12-19');
  assert.equal(row.method, 'test-method');
  assert.equal(row.source_url, 'https://example.test/source');
});

test('evidence view: Markdown escapes repository text and links the provenance record', () => {
  const data = result([
    obs('license.metadata', { spdx_id: 'MIT [not a link](https://evil.test)' })
  ], [{
    rule_id: 'license.test', rule_version: '1.0', severity: 'recommended', status: 'needs-review',
    observation_ids: ['x'], title: 'A *title*', recommendation: 'Review', automated_remediation: false
  }]);
  const markdown = view.markdownEvidence(data);
  assert.match(markdown, /### Repository evidence/);
  assert.match(markdown, /MIT \\\[not a link\\\]/);
  assert.match(markdown, /not a compliance or legal conclusion/);
  assert.match(markdown, /\[source\]\(https:\/\/example\.test\/source\)/);
});
