const test = require('node:test');
const assert = require('node:assert/strict');

const { detectEcosystems, buildDependabotYml, parseArgs, plannedActions, readState, readCodeql, describeCodeql } = require('../scripts/enable-security-defaults.cjs');

const allOff = { alerts: false, securityUpdates: false, secretScanning: false, pushProtection: false, privateReporting: false };

test('detectEcosystems: maps manifests and workflows, deduplicated and sorted', () => {
  assert.deepEqual(
    detectEcosystems(['package.json', 'requirements.txt', 'pyproject.toml', 'README.md'], true),
    ['github-actions', 'npm', 'pip'],
  );
});

test('detectEcosystems: no manifests means no ecosystems', () => {
  assert.deepEqual(detectEcosystems(['README.md'], false), []);
});

test('buildDependabotYml: weekly, grouped, with cooldown', () => {
  const yml = buildDependabotYml(['npm']);
  assert.match(yml, /package-ecosystem: "npm"/);
  assert.match(yml, /interval: "weekly"/);
  assert.match(yml, /default-days: 3/);
  assert.match(yml, /"minor"/);
  assert.doesNotMatch(yml, /"major"/);
});

test('parseArgs: dry run by default; --apply must be explicit', () => {
  assert.equal(parseArgs(['--owner', 'mgifford']).apply, false);
  assert.equal(parseArgs(['--owner', 'mgifford', '--apply']).apply, true);
});

test('parseArgs: rejects missing/invalid owner and unknown flags', () => {
  assert.throws(() => parseArgs([]));
  assert.throws(() => parseArgs(['--owner', 'bad/owner']));
  assert.throws(() => parseArgs(['--owner', 'mgifford', '--nope']));
});

test('plannedActions: public repo gets all four settings', () => {
  const names = plannedActions({ full_name: 'o/r', private: false }, allOff).map((a) => a.name);
  assert.equal(names.length, 4);
});

test('plannedActions: private repo skips secret scanning and private reporting', () => {
  const names = plannedActions({ full_name: 'o/r', private: true }, allOff).map((a) => a.name);
  assert.deepEqual(names, ['Dependabot alerts', 'Dependabot security updates']);
});

test('plannedActions: idempotent when already at baseline', () => {
  const on = { alerts: true, securityUpdates: true, secretScanning: true, pushProtection: true, privateReporting: true };
  assert.deepEqual(plannedActions({ full_name: 'o/r', private: false }, on), []);
});

const allOn = { alerts: true, securityUpdates: true, secretScanning: true, pushProtection: true, privateReporting: true };
const publicRepo = { full_name: 'o/r', private: false };
const jsReady = { status: 'not-configured', languages: ['actions', 'javascript-typescript'], hasWorkflow: false };

// Replies from a { route: { status, data } } map; any other route is a 404.
const fakeApi = (replies) => async (method, route) => replies[route] || { status: 404, data: null };
const SETUP = '/repos/o/r/code-scanning/default-setup';
const WORKFLOWS = '/repos/o/r/contents/.github/workflows';

test('parseArgs: CodeQL is opt-in', () => {
  assert.equal(parseArgs(['--owner', 'mgifford']).codeql, false);
  assert.equal(parseArgs(['--owner', 'mgifford', '--codeql']).codeql, true);
});

test('plannedActions: enables CodeQL default setup when it is off and languages were detected', () => {
  const actions = plannedActions(publicRepo, { ...allOn, codeql: jsReady });
  assert.deepEqual(actions, [{
    name: 'CodeQL default setup', method: 'PATCH', route: SETUP, body: { state: 'configured' },
  }]);
});

test('plannedActions: leaves CodeQL alone when not requested, configured, unsupported, unknown or run by a workflow', () => {
  for (const codeql of [
    undefined,
    { ...jsReady, status: 'configured' },
    { ...jsReady, languages: [] },
    { status: 'unknown', languages: [], hasWorkflow: false },
    { ...jsReady, hasWorkflow: true },
  ]) {
    assert.deepEqual(plannedActions(publicRepo, { ...allOn, codeql }), []);
  }
});

test('readCodeql: reads status and languages, dropping the duplicate JavaScript names', async () => {
  const api = fakeApi({
    [SETUP]: { status: 200, data: { state: 'not-configured', languages: ['actions', 'javascript', 'javascript-typescript', 'typescript'] } },
  });
  assert.deepEqual(await readCodeql(api, publicRepo), jsReady);
});

test('readCodeql: an unreadable setting is unknown, not off', async () => {
  assert.equal((await readCodeql(fakeApi({ [SETUP]: { status: 403, data: {} } }), publicRepo)).status, 'unknown');
});

test('readCodeql: detects an existing CodeQL workflow, which default setup would disable', async () => {
  const api = fakeApi({
    [SETUP]: { status: 200, data: { state: 'not-configured', languages: ['python'] } },
    [WORKFLOWS]: { status: 200, data: [{ name: 'codeql-analysis.yml' }] },
  });
  assert.equal((await readCodeql(api, publicRepo)).hasWorkflow, true);
});

test('readCodeql: an unreadable workflow folder makes the result unknown', async () => {
  const api = fakeApi({
    [SETUP]: { status: 200, data: { state: 'not-configured', languages: ['python'] } },
    [WORKFLOWS]: { status: 403, data: null },
  });
  assert.equal((await readCodeql(api, publicRepo)).status, 'unknown');
});

test('describeCodeql: explains why nothing would change', () => {
  assert.match(describeCodeql({ ...jsReady, status: 'configured' }), /already on/);
  assert.match(describeCodeql({ ...jsReady, languages: [] }), /no supported language/);
  assert.match(describeCodeql({ ...jsReady, hasWorkflow: true }), /existing CodeQL workflow/);
  assert.match(describeCodeql({ status: 'unknown', languages: [], hasWorkflow: false }), /could not be read/);
  assert.match(describeCodeql(jsReady), /off; would scan actions, javascript-typescript/);
});

test('readState: reads secret scanning from the repository itself, because the list omits it', async () => {
  const api = fakeApi({
    '/repos/o/r': { status: 200, data: { security_and_analysis: {
      secret_scanning: { status: 'enabled' }, secret_scanning_push_protection: { status: 'disabled' },
    } } },
  });
  const state = await readState(api, publicRepo);
  assert.equal(state.secretScanning, true);
  assert.equal(state.pushProtection, false);
});

test('readState: secret scanning that cannot be read is unknown and is left alone', async () => {
  for (const reply of [{ status: 403, data: null }, { status: 200, data: {} }]) {
    const state = await readState(fakeApi({ '/repos/o/r': reply }), publicRepo);
    assert.equal(state.secretScanning, null);
    assert.equal(state.pushProtection, null);
    assert.ok(!plannedActions(publicRepo, state).some((a) => a.name.startsWith('Secret scanning')));
  }
});
