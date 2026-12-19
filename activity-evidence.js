/**
 * Bounded human/bot activity evidence.
 *
 * A commit count is not a quality or governance score. Bot identification is
 * conservative: definitive indicators exclude a contribution from the human
 * sample; ambiguous identifiers are separate; an unlinked commit author is
 * unknown rather than silently counted as a person.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ActivityEvidence = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const KNOWN_BOT_LOGINS = new Set([
    'dependabot', 'dependabot-preview', 'renovate', 'renovate-bot', 'github-actions',
    'mergify', 'semantic-release-bot', 'greenkeeper', 'greenkeeperio-bot',
    'codecov', 'sonarcloud', 'allcontributors', 'snyk-bot', 'pre-commit-ci',
    'pre-commit-ci[bot]', 'netlify', 'cypress-app', 'imgbot', 'depfu'
  ]);
  const BOT_SUFFIX = /\[bot\]$/i;
  const AMBIGUOUS_LOGIN = /(?:^|[-_.])(?:bot|automation|automated|ci)(?:$|[-_.])/i;
  const KNOWN_NAME = /(?:^|\W)(?:dependabot|renovate|github-actions|mergify|semantic-release)(?:\W|$)/i;

  function clean(value) {
    return String(value || '').trim();
  }

  /**
   * @param {object} identity - login, accountType/type, and optionally the
   * commit author name. Email is deliberately never needed or retained.
   */
  function classifyContributor(identity = {}) {
    const login = clean(identity.login);
    const accountType = clean(identity.accountType || identity.type);
    const name = clean(identity.name);
    const lower = login.toLowerCase();
    const reasons = [];

    if (accountType.toLowerCase() === 'bot') {
      reasons.push('forge-account-type');
      if (BOT_SUFFIX.test(login) || BOT_SUFFIX.test(name)) reasons.push('github-app-bot-suffix');
      return { classification: 'automated', method: 'forge-account-type', reasons };
    }
    if (BOT_SUFFIX.test(login) || BOT_SUFFIX.test(name)) {
      return { classification: 'automated', method: 'github-app-bot-suffix', reasons: ['github-app-bot-suffix'] };
    }
    if (lower && KNOWN_BOT_LOGINS.has(lower)) {
      return { classification: 'automated', method: 'recognized-bot-login', reasons: ['recognized-bot-login'] };
    }
    if (!lower && name && KNOWN_NAME.test(name)) {
      return { classification: 'automated', method: 'recognized-bot-author-name', reasons: ['recognized-bot-author-name'] };
    }
    if (lower && AMBIGUOUS_LOGIN.test(login)) {
      return { classification: 'ambiguous', method: 'bot-like-login-convention', reasons: ['bot-like-login-convention'] };
    }
    if (lower) {
      return {
        classification: 'human',
        method: accountType.toLowerCase() === 'user' ? 'forge-user-account-type' : 'login-without-automation-indicator',
        reasons: ['no-automation-indicator-observed']
      };
    }
    return {
      classification: 'unknown',
      method: 'no-linked-forge-account',
      reasons: ['commit-author-not-linked-to-a-forge-account']
    };
  }

  function normaliseCommit(raw = {}) {
    const commit = raw.commit || {};
    const author = raw.author || {};
    const date = commit.author?.date || commit.committer?.date || raw.date || null;
    const parsed = date ? Date.parse(date) : NaN;
    return {
      sha: raw.sha || null,
      date: date || null,
      timestamp: Number.isFinite(parsed) ? parsed : null,
      login: author.login || null,
      accountType: author.type || raw.account_type || null,
      name: commit.author?.name || null,
      is_merge: Array.isArray(raw.parents) ? raw.parents.length > 1 : Boolean(raw.is_merge)
    };
  }

  function classifyCommit(raw) {
    const commit = normaliseCommit(raw);
    const result = classifyContributor({
      login: commit.login,
      accountType: commit.accountType,
      name: commit.name
    });
    return { ...commit, ...result, contributor_key: commit.login ? commit.login.toLowerCase() : null };
  }

  function median(values) {
    if (!Array.isArray(values) || values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0
      ? (sorted[middle - 1] + sorted[middle]) / 2
      : sorted[middle];
  }

  function isComputedState(state) {
    return ['measured', 'cached', 'stale', 'partial'].includes(state);
  }

  /**
   * Compute aggregate observations from a bounded commit sample. The output
   * contains no contributor names, logins, email addresses or per-person
   * activity rows.
   */
  function analyzeActivity({
    commits = [],
    commitsState = 'measured',
    commitsTruncated = false,
    commitsCap = null,
    releases = [],
    releasesState = 'measured',
    releasesTruncated = false,
    releasesCap = null,
    archived = null,
    now = new Date()
  } = {}) {
    const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
    const reference = Number.isFinite(nowMs) ? nowMs : Date.now();
    const start = reference - 365 * 24 * 60 * 60 * 1000;
    const startDate = new Date(start).toISOString().slice(0, 10);
    const endDate = new Date(reference).toISOString().slice(0, 10);
    const commitStateLabel = commitsState || 'not-measured';
    const releaseStateLabel = releasesState || 'not-measured';
    const commitAvailability = isComputedState(commitsState) ? commitsState : null;

    let output = {
      archived: typeof archived === 'boolean' ? archived : null,
      commits_state: commitStateLabel,
      commits_truncated: Boolean(commitsTruncated),
      commits_cap: Number.isFinite(commitsCap) ? commitsCap : null,
      latest_commit_at: null,
      latest_human_commit_at: null,
      latest_automated_commit_at: null,
      commits_12m: null,
      human_commits_12m: null,
      active_contributors_12m: null,
      concentration_12m: {
        top_contributor_share: null,
        contributors_for_50_percent: null,
        numerator: null,
        denominator: null,
        value: null
      },
      excluded_automated_contributors: null,
      excluded_automated_commits: null,
      excluded_ambiguous_commits: null,
      excluded_unknown_commits: null,
      bot_identification: {
        methods: {},
        automated_contributors: 0,
        ambiguous_contributors: 0,
        unknown_commits: 0
      },
      sample: {
        examined_commits: 0,
        human_commits_in_window: 0,
        period_start: startDate,
        period_end: endDate,
        cap: Number.isFinite(commitsCap) ? commitsCap : null,
        truncated: Boolean(commitsTruncated)
      },
      releases: {
        state: releaseStateLabel,
        count_12m: null,
        latest_at: null,
        median_interval_days: null,
        interval_sample_size: 0,
        truncated: Boolean(releasesTruncated),
        cap: Number.isFinite(releasesCap) ? releasesCap : null
      },
      limitations: []
    };

    if (commitAvailability) {
      const classified = (commits || []).map(classifyCommit);
      const inWindow = classified.filter((item) => item.timestamp !== null && item.timestamp >= start && item.timestamp <= reference);
      const dated = classified.filter((item) => item.timestamp !== null);
      const human = inWindow.filter((item) => item.classification === 'human' && item.contributor_key);
      const automated = inWindow.filter((item) => item.classification === 'automated');
      const ambiguous = inWindow.filter((item) => item.classification === 'ambiguous');
      const unknown = inWindow.filter((item) => item.classification === 'unknown'
        || !['human', 'automated', 'ambiguous'].includes(item.classification));

      const methods = {};
      for (const item of [...classified].filter((entry) => entry.classification === 'automated' || entry.classification === 'ambiguous')) {
        const key = `${item.classification}:${item.method}`;
        methods[key] = (methods[key] || 0) + 1;
      }
      const automatedContributors = new Set(automated.map((item) => item.contributor_key || 'unlinked-automated'));
      const ambiguousContributors = new Set(ambiguous.map((item) => item.contributor_key || 'unlinked-ambiguous'));

      const counts = new Map();
      for (const item of human) counts.set(item.contributor_key, (counts.get(item.contributor_key) || 0) + 1);
      const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const totalHuman = human.length;
      let contributorsForHalf = null;
      let topShare = null;
      if (totalHuman > 0) {
        const top = ordered[0][1];
        topShare = top / totalHuman;
        let cumulative = 0;
        for (let index = 0; index < ordered.length; index++) {
          cumulative += ordered[index][1];
          if (cumulative * 2 >= totalHuman) {
            contributorsForHalf = index + 1;
            break;
          }
        }
      }

      const latest = (entries) => entries.length > 0
        ? entries.slice().sort((a, b) => b.timestamp - a.timestamp)[0].date
        : null;

      output = {
        ...output,
        latest_commit_at: latest(dated),
        latest_human_commit_at: latest(dated.filter((item) => item.classification === 'human' && item.contributor_key)),
        latest_automated_commit_at: latest(dated.filter((item) => item.classification === 'automated')),
        commits_12m: inWindow.length,
        human_commits_12m: totalHuman,
        active_contributors_12m: counts.size,
        concentration_12m: {
          top_contributor_share: topShare,
          contributors_for_50_percent: contributorsForHalf,
          numerator: totalHuman > 0 ? ordered[0][1] : null,
          denominator: totalHuman,
          value: null,
          value_meaning: 'top contributor commit count divided by included human commits in the observed sample'
        },
        excluded_automated_contributors: automatedContributors.size,
        excluded_automated_commits: automated.length,
        excluded_ambiguous_commits: ambiguous.length,
        excluded_unknown_commits: unknown.length,
        bot_identification: {
          methods,
          automated_contributors: automatedContributors.size,
          ambiguous_contributors: ambiguousContributors.size,
          unknown_commits: unknown.length
        },
        sample: {
          examined_commits: classified.length,
          human_commits_in_window: totalHuman,
          period_start: startDate,
          period_end: endDate,
          cap: Number.isFinite(commitsCap) ? commitsCap : null,
          truncated: Boolean(commitsTruncated)
        }
      };
      if (totalHuman > 0) {
        output.concentration_12m.value_percent = Math.round((topShare * 1000) / 10);
      }
      if (classified.length === 0) {
        output.limitations.push('The commit response was measured and empty; zero commits were observed in this sample.');
      }
      output.limitations.push('Commit counts are sampled activity evidence, not a measure of quality, decision authority or community health.');
      if (commitsTruncated) output.limitations.push('The commit sample reached its collection cap; contributor concentration may be incomplete.');
      if (ambiguous.length > 0) output.limitations.push('Contributors with bot-like names but no definitive indicator were excluded from the human concentration sample and counted separately.');
      if (unknown.length > 0) output.limitations.push('Commits without a linked forge account were excluded from contributor concentration and latest-human identification.');
      if (automated.length > 0) output.limitations.push('Automated contributions were excluded from human activity using account type and naming indicators; human accounts can still run automated tools.');
      output.limitations.push('Bot identification is heuristic; an automated contribution can be made through a human account and a human contribution can use automation.');
    } else {
      output.limitations.push(`Commit evidence is ${commitsState}; no commit activity or concentration values were inferred.`);
      output.limitations.push('Commit counts are sampled activity evidence, not a measure of quality, decision authority or community health.');
    }

    const releaseAvailability = isComputedState(releasesState);
    if (releaseAvailability) {
      const parsed = (releases || []).map((release) => {
        const timestamp = Date.parse(release.published_at || release.created_at || '');
        return Number.isFinite(timestamp) ? { timestamp, date: new Date(timestamp).toISOString().slice(0, 10), draft: Boolean(release.draft), prerelease: Boolean(release.prerelease) } : null;
      }).filter(Boolean).filter((release) => !release.draft).sort((a, b) => a.timestamp - b.timestamp);
      const inWindow = parsed.filter((release) => release.timestamp >= start && release.timestamp <= reference);
      const intervals = [];
      for (let index = 1; index < inWindow.length; index++) {
        intervals.push((inWindow[index].timestamp - inWindow[index - 1].timestamp) / (24 * 60 * 60 * 1000));
      }
      output.releases = {
        state: releasesState,
        count_12m: inWindow.length,
        latest_at: inWindow.length > 0 ? inWindow[inWindow.length - 1].date : null,
        median_interval_days: median(intervals) === null ? null : Math.round(median(intervals) * 10) / 10,
        interval_sample_size: intervals.length,
        truncated: Boolean(releasesTruncated),
        cap: Number.isFinite(releasesCap) ? releasesCap : null
      };
      output.limitations.push('Release cadence counts GitHub releases only; the documented release channel may be external (for example a forge mirror or package registry).');
      if (releasesTruncated) output.limitations.push('The release sample reached its collection cap; cadence may be incomplete.');
    } else {
      output.releases = { ...output.releases, state: releaseStateLabel };
      output.limitations.push(`Release evidence is ${releaseStateLabel}; no release cadence was inferred.`);
    }

    const commitState = commitAvailability || 'not-measured';
    const releaseState = releaseAvailability ? releasesState : 'not-measured';
    if (!commitAvailability && !releaseAvailability) {
      output.evidence_state = 'not-measured';
    } else if (commitsTruncated || releasesTruncated || commitState === 'partial' || releaseState === 'partial'
      || !commitAvailability || !releaseAvailability) {
      output.evidence_state = 'partial';
    } else if (commitState === 'stale' || releaseState === 'stale') {
      output.evidence_state = 'stale';
    } else if (commitState === 'cached') {
      output.evidence_state = 'cached';
    } else {
      output.evidence_state = 'measured';
    }
    return output;
  }

  return {
    KNOWN_BOT_LOGINS,
    classifyContributor,
    normaliseCommit,
    classifyCommit,
    analyzeActivity
  };
});
