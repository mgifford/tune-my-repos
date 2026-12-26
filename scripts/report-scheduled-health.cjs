#!/usr/bin/env node
'use strict';

/**
 * Usage:
 *   node scripts/report-scheduled-health.cjs --rollup maintenance-rollup.public.json [--out scheduled-health.md]
 *
 * Reads the repository list from a rollup, then asks GitHub about each one:
 * two read-only requests per repository, plus one per failing workflow whose
 * last success is older than the 100 newest scheduled runs. No model calls.
 */

const fs = require('fs');
const { githubFetch } = require('./generate-maintenance-rollup.cjs');
const { findProblems, renderHealth } = require('../policy/scheduled-health.cjs');

function arg(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1] ?? null;
}

async function checkRepository(repo, fetchApi = githubFetch) {
  const unknown = { repo, failing: [], disabled: [], unknown: true };
  const workflows = await fetchApi(`/repos/${repo}/actions/workflows?per_page=100`);
  if (!workflows.ok) return unknown;
  if (workflows.data.workflows.length === 0) return { repo, failing: [], disabled: [] };

  const runs = await fetchApi(`/repos/${repo}/actions/runs?event=schedule&status=completed&per_page=100`);
  if (!runs.ok) return unknown;

  const problems = findProblems(workflows.data.workflows, runs.data.workflow_runs);
  for (const item of problems.failing) {
    if (item.last_success) continue;
    const success = await fetchApi(`/repos/${repo}/actions/workflows/${item.workflow_id}/runs?event=schedule&status=success&per_page=1`);
    item.last_success = success.data?.workflow_runs?.[0]?.created_at ?? null;
  }
  return { repo, ...problems };
}

async function main() {
  const rollupPath = arg('--rollup');
  if (!rollupPath) {
    console.error('--rollup <rollup.json> is required');
    process.exit(2);
  }
  const { repositories } = JSON.parse(fs.readFileSync(rollupPath, 'utf8'));
  const names = repositories.map((entry) => entry.full_name);
  const results = [];
  for (let i = 0; i < names.length; i += 5) {
    results.push(...await Promise.all(names.slice(i, i + 5).map((name) => checkRepository(name))));
  }
  const markdown = renderHealth(results, new Date().toISOString());
  const out = arg('--out');
  if (out) fs.writeFileSync(out, markdown);
  else process.stdout.write(markdown);
}

module.exports = { checkRepository };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
