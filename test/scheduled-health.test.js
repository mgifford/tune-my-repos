const test = require('node:test');
const assert = require('node:assert/strict');

const { findProblems, renderHealth } = require('../policy/scheduled-health.cjs');
const { checkRepository } = require('../scripts/report-scheduled-health.cjs');

const active = { id: 1, name: 'Daily scan', state: 'active' };
const run = (day, conclusion, workflow_id = 1) => ({
  workflow_id, conclusion, created_at: `2026-12-${day}T09:00:00Z`, html_url: `https://example.org/${day}`,
});

test('counts failures since the last success, whatever the order of runs', () => {
  const { failing } = findProblems([active], [run('10', 'success'), run('12', 'timed_out'), run('11', 'failure'), run('09', 'failure')]);
  assert.equal(failing.length, 1);
  assert.equal(failing[0].failures, 2);
  assert.equal(failing[0].last_success, '2026-12-10T09:00:00Z');
  assert.equal(failing[0].url, 'https://example.org/12');
  assert.equal(failing[0].at_least, false);
});

test('a workflow that recovered is not reported', () => {
  assert.deepEqual(findProblems([active], [run('11', 'failure'), run('12', 'success')]).failing, []);
});

test('skipped runs neither fail a workflow nor hide a failure', () => {
  assert.deepEqual(findProblems([active], [run('12', 'skipped')]).failing, []);
  assert.equal(findProblems([active], [run('11', 'failure'), run('12', 'skipped')]).failing[0].failures, 1);
});

test('deleted and manually disabled workflows are ignored; inactivity is reported', () => {
  const workflows = [{ id: 2, name: 'Paused', state: 'disabled_manually' }, { id: 3, name: 'Asleep', state: 'disabled_inactivity' }];
  const result = findProblems(workflows, [run('12', 'failure', 2), run('12', 'failure', 9)]);
  assert.deepEqual(result, { failing: [], disabled: [{ workflow: 'Asleep' }] });
});

test('looks up an older success only when the first page has none', async () => {
  const calls = [];
  const result = await checkRepository('a/x', async (endpoint) => {
    calls.push(endpoint);
    if (endpoint.includes('status=success')) return { ok: true, data: { workflow_runs: [run('01', 'success')] } };
    if (endpoint.includes('/actions/runs')) return { ok: true, data: { workflow_runs: [run('12', 'failure')] } };
    return { ok: true, data: { workflows: [active] } };
  });
  assert.equal(calls.length, 3);
  assert.equal(result.failing[0].last_success, '2026-12-01T09:00:00Z');
  assert.equal(result.failing[0].at_least, true);
});

test('a repository that cannot be read is unknown, not healthy', async () => {
  const result = await checkRepository('a/x', async () => ({ ok: false, status: 403, data: null }));
  assert.equal(result.unknown, true);
  const text = renderHealth([result], '2026-12-26T09:00:00Z');
  assert.match(text, /Repositories checked: 0\./);
  assert.match(text, /## Could not be checked\n\n- a\/x/);
});

test('report lists the longest failure first', () => {
  const failing = (failures) => [{ workflow: 'W', failures, at_least: false, last_success: null, url: 'u' }];
  const text = renderHealth([{ repo: 'a/short', failing: failing(1), disabled: [] }, { repo: 'a/long', failing: failing(9), disabled: [] }], 't');
  assert.ok(text.indexOf('a/long') < text.indexOf('a/short'));
});
