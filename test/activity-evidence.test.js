const test = require('node:test');
const assert = require('node:assert/strict');

const activity = require('../activity-evidence.js');

const NOW = new Date('2026-12-19T12:00:00Z');

function commit(date, login, type = 'User', name = null) {
  return { sha: `${login || 'unlinked'}-${date}`, date, author: { login, type, name } };
}

function getCommits() {
  return [
    commit('2026-12-10T12:00:00Z', 'dependabot[bot]', 'Bot'),
    commit('2026-12-01T12:00:00Z', 'alice', 'User'),
    commit('2026-11-20T12:00:00Z', 'bob', 'User'),
    commit('2026-10-15T12:00:00Z', 'alice', 'User'),
    commit('2026-09-01T12:00:00Z', 'alice', 'User'),
    commit('2026-08-01T12:00:00Z', 'alice', 'User'),
    commit('2026-07-01T12:00:00Z', 'bob', 'User'),
    commit('2026-06-01T12:00:00Z', 'carol', 'User')
  ];
}

test('activity: known bots, humans and ambiguous identities are distinguished', () => {
  assert.equal(activity.classifyContributor({ login: 'dependabot[bot]', accountType: 'Bot' }).classification, 'automated');
  assert.equal(activity.classifyContributor({ login: 'release-app[bot]' }).method, 'github-app-bot-suffix');
  assert.equal(activity.classifyContributor({ login: 'renovate-bot' }).classification, 'automated');
  assert.equal(activity.classifyContributor({ login: 'alice', accountType: 'User' }).classification, 'human');
  assert.equal(activity.classifyContributor({ login: 'abbot', accountType: 'User' }).classification, 'human');
  const ambiguous = activity.classifyContributor({ login: 'ci-helper', accountType: 'User' });
  assert.equal(ambiguous.classification, 'ambiguous');
  assert.equal(activity.classifyContributor({ name: 'Release Person' }).classification, 'unknown');
  assert.equal(activity.classifyContributor({ name: 'dependabot[bot]' }).classification, 'automated');
});

test('activity: empty measured data is a measured zero, not a numeric sentinel', () => {
  const result = activity.analyzeActivity({ commits: [], releases: [], now: NOW });
  assert.equal(result.commits_12m, 0);
  assert.equal(result.human_commits_12m, 0);
  assert.equal(result.active_contributors_12m, 0);
  assert.equal(result.latest_human_commit_at, null);
  assert.equal(result.concentration_12m.top_contributor_share, null);
  assert.equal(result.concentration_12m.contributors_for_50_percent, null);
  assert.equal(result.concentration_12m.denominator, 0);
  assert.equal(result.evidence_state, 'measured');
  assert.equal(result.commits_12m === -1, false);
  assert.equal(result.active_contributors_12m === -1, false);
});

test('activity: unavailable commit data does not become zero or a sentinel', () => {
  const result = activity.analyzeActivity({ commits: [], commitsState: 'rate-limited', releasesState: 'not-measured', now: NOW });
  assert.equal(result.commits_12m, null);
  assert.equal(result.active_contributors_12m, null);
  assert.equal(result.concentration_12m.top_contributor_share, null);
  assert.equal(result.commits_state, 'rate-limited');
  assert.match(result.limitations.join(' '), /rate-limited/);
  assert.equal(result.releases.count_12m, null);
});

test('activity: one contributor has a 100% share and one contributor accounts for half', () => {
  const commits = ['2026-12-01', '2026-10-01', '2026-08-01'].map((date) => commit(`${date}T12:00:00Z`, 'alice'));
  const result = activity.analyzeActivity({ commits, releases: [], now: NOW });
  assert.equal(result.active_contributors_12m, 1);
  assert.equal(result.concentration_12m.top_contributor_share, 1);
  assert.equal(result.concentration_12m.contributors_for_50_percent, 1);
  assert.equal(result.excluded_automated_contributors, 0);
});

test('activity: contributor concentration uses human commits and reports its sample', () => {
  const result = activity.analyzeActivity({ commits: getCommits(), releases: [], now: NOW });
  assert.equal(result.latest_commit_at, '2026-12-10T12:00:00Z');
  assert.equal(result.latest_human_commit_at, '2026-12-01T12:00:00Z');
  assert.equal(result.latest_automated_commit_at, '2026-12-10T12:00:00Z');
  assert.equal(result.commits_12m, 8);
  assert.equal(result.human_commits_12m, 7);
  assert.equal(result.active_contributors_12m, 3);
  assert.equal(result.concentration_12m.numerator, 4);
  assert.equal(result.concentration_12m.denominator, 7);
  assert.ok(Math.abs(result.concentration_12m.top_contributor_share - 4 / 7) < 0.000001);
  assert.equal(result.concentration_12m.contributors_for_50_percent, 1);
  assert.equal(result.excluded_automated_commits, 1);
  assert.equal(result.excluded_automated_contributors, 1);
  assert.equal(result.sample.examined_commits, 8);
  assert.equal(result.sample.human_commits_in_window, 7);
  assert.equal(result.sample.period_start, '2025-12-19');
  assert.equal(result.sample.period_end, '2026-12-19');
});

test('activity: tie at half the sample is deterministic and does not infer authority', () => {
  const commits = [
    commit('2026-12-01T12:00:00Z', 'alice'),
    commit('2026-12-02T12:00:00Z', 'bob')
  ];
  const result = activity.analyzeActivity({ commits, releases: [], now: NOW });
  assert.equal(result.concentration_12m.top_contributor_share, 0.5);
  assert.equal(result.concentration_12m.contributors_for_50_percent, 1);
  assert.match(result.limitations.join(' '), /not a measure of quality, decision authority/);
});

test('activity: ambiguous and unlinked contributions are excluded and counted separately', () => {
  const commits = [
    ...getCommits(),
    commit('2026-12-02T12:00:00Z', 'ci-helper', 'User'),
    commit('2026-12-03T12:00:00Z', 'ci-helper', 'User'),
    commit('2026-12-04T12:00:00Z', null, null),
    { sha: 'x', date: '2026-12-05T12:00:00Z', author: { login: 'human', type: 'User' } }
  ];
  const result = activity.analyzeActivity({ commits, releases: [], now: NOW });
  assert.equal(result.excluded_ambiguous_commits, 2);
  assert.equal(result.excluded_unknown_commits, 1);
  assert.equal(result.active_contributors_12m, 4);
  assert.equal(result.human_commits_12m, 8);
  assert.equal(result.bot_identification.ambiguous_contributors, 1);
  assert.equal(result.latest_human_commit_at, '2026-12-05T12:00:00Z');
});

test('activity: a capped sample is partial and says so', () => {
  const result = activity.analyzeActivity({
    commits: getCommits(),
    commitsState: 'measured',
    commitsTruncated: true,
    commitsCap: 8,
    releases: [],
    now: NOW
  });
  assert.equal(result.evidence_state, 'partial');
  assert.equal(result.sample.truncated, true);
  assert.equal(result.sample.cap, 8);
  assert.equal(result.concentration_12m.denominator, 7);
  assert.match(result.limitations.join(' '), /cap/);
});

test('activity: an older commit is outside the 12-month sample but remains the latest observed human commit', () => {
  const result = activity.analyzeActivity({
    commits: [commit('2024-01-01T12:00:00Z', 'alice')],
    releases: [],
    now: NOW
  });
  assert.equal(result.latest_human_commit_at, '2024-01-01T12:00:00Z');
  assert.equal(result.commits_12m, 0);
  assert.equal(result.human_commits_12m, 0);
  assert.equal(result.active_contributors_12m, 0);
  assert.equal(result.concentration_12m.top_contributor_share, null);
});

test('activity: release cadence uses a bounded sample and reports its denominator', () => {
  const releases = [
    { tag_name: 'v4', published_at: '2026-10-01T00:00:00Z' },
    { tag_name: 'v3', published_at: '2026-07-01T00:00:00Z' },
    { tag_name: 'v2', published_at: '2026-04-01T00:00:00Z' },
    { tag_name: 'v1', published_at: '2026-01-01T00:00:00Z' },
    { tag_name: 'draft', published_at: '2026-12-01T00:00:00Z', draft: true }
  ];
  const result = activity.analyzeActivity({ commits: getCommits(), releases, now: NOW });
  assert.equal(result.releases.state, 'measured');
  assert.equal(result.releases.count_12m, 4);
  assert.equal(result.releases.latest_at, '2026-10-01');
  assert.equal(result.releases.interval_sample_size, 3);
  assert.ok(result.releases.median_interval_days > 80 && result.releases.median_interval_days < 100);
  assert.equal(result.releases.truncated, false);
});

test('activity: the aggregate contains no contributor logins, names or email addresses', () => {
  const result = activity.analyzeActivity({ commits: getCommits(), releases: [], now: NOW });
  const serialized = JSON.stringify(result);
  for (const value of ['alice', 'bob', 'carol', 'dependabot[bot]', '@example']) {
    assert.equal(serialized.includes(value), false, value);
  }
});
