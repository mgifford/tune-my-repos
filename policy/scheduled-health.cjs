'use strict';

/**
 * Scheduled workflow health: which scheduled GitHub Actions workflows are
 * failing now, and which ones GitHub switched off for inactivity.
 *
 * A failing scheduled run blocks nothing, so it is easy to miss for months.
 * Pure functions, no I/O.
 */

const FAILED = new Set(['failure', 'timed_out', 'startup_failure', 'cancelled']);

/**
 * @param {object[]} workflows - from GET /repos/{repo}/actions/workflows
 * @param {object[]} runs - completed scheduled runs, any order
 * @returns {{failing: object[], disabled: object[]}}
 */
function findProblems(workflows, runs) {
  const failing = [];
  const disabled = [];
  for (const workflow of workflows) {
    if (workflow.state === 'disabled_inactivity') {
      disabled.push({ workflow: workflow.name });
      continue;
    }
    if (workflow.state !== 'active') continue;

    const own = runs
      .filter((run) => run.workflow_id === workflow.id && (FAILED.has(run.conclusion) || run.conclusion === 'success'))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const firstSuccess = own.findIndex((run) => run.conclusion === 'success');
    const streak = firstSuccess === -1 ? own.length : firstSuccess;
    if (streak === 0) continue;
    failing.push({
      workflow: workflow.name,
      workflow_id: workflow.id,
      failures: streak,
      // Without a success in the runs we read, the streak may be longer.
      at_least: firstSuccess === -1,
      last_success: firstSuccess === -1 ? null : own[firstSuccess].created_at,
      url: own[0].html_url,
    });
  }
  return { failing, disabled };
}

/**
 * @param {{repo: string, failing: object[], disabled: object[], unknown?: boolean}[]} results
 * @param {string} timestamp - ISO 8601
 */
function renderHealth(results, timestamp) {
  const failing = results.flatMap((r) => r.failing.map((f) => ({ repo: r.repo, ...f })))
    .sort((a, b) => b.failures - a.failures || a.repo.localeCompare(b.repo));
  const disabled = results.flatMap((r) => r.disabled.map((d) => ({ repo: r.repo, ...d })));
  const unknown = results.filter((r) => r.unknown).map((r) => r.repo);

  const lines = ['# Scheduled workflow health', '', `Run: ${timestamp}. Repositories checked: ${results.length - unknown.length}.`, ''];
  if (failing.length === 0) lines.push('No scheduled workflow is failing.', '');
  else {
    lines.push('## Failing now', '');
    for (const f of failing) {
      const count = `${f.at_least ? 'at least ' : ''}${f.failures} in a row`;
      const last = f.last_success ? `last success ${f.last_success.slice(0, 10)}` : 'no success found';
      lines.push(`- ${f.repo}: [${f.workflow}](${f.url}), ${count}, ${last}`);
    }
    lines.push('');
  }
  if (disabled.length > 0) {
    lines.push('## Switched off by GitHub for inactivity', '');
    for (const d of disabled) lines.push(`- ${d.repo}: ${d.workflow}`);
    lines.push('');
  }
  if (unknown.length > 0) {
    lines.push('## Could not be checked', '');
    for (const repo of unknown) lines.push(`- ${repo}`);
    lines.push('');
  }
  return lines.join('\n');
}

module.exports = { findProblems, renderHealth };
