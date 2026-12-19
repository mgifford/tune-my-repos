#!/usr/bin/env node
/**
 * Offline reader for a previously collected shared evidence bundle. It starts
 * no network request and makes no fresh measurement. It groups observations
 * by canonical repository identity and presents the same text summary used
 * by the page. This is the reusable "offline profile" path.
 *
 * Usage:
 *   node scripts/summarize-evidence.cjs fixtures/evidence/sample-repository-evidence.json
 *   node scripts/summarize-evidence.cjs bundle.json --json
 */

const fs = require('node:fs');
const path = require('node:path');
const view = require('../evidence-view.js');
const { validateEvidenceValue } = require('./validate-evidence.cjs');

/**
 * @param {object} bundle - a full shared evidence bundle
 * @returns {Array<{repository_id:string, repository_url:string, summaries:Array, coverage:string, markdown:string, findings:number}>}
 */
function summarizeEvidenceBundle(bundle) {
  const repositories = Array.isArray(bundle.repositories) ? bundle.repositories : [];
  const observations = Array.isArray(bundle.observations) ? bundle.observations : [];
  const findings = Array.isArray(bundle.findings) ? bundle.findings : [];
  return repositories.map((repository) => {
    const repositoryObservations = observations.filter((item) => item.repository_id === repository.repository_id);
    const observationIds = new Set(repositoryObservations.map((item) => item.observation_id));
    const repositoryFindings = findings.filter((finding) =>
      Array.isArray(finding.observation_ids) && finding.observation_ids.some((id) => observationIds.has(id)));
    const result = {
      repository: repository.full_name,
      findings: repositoryFindings,
      evidence: {
        ...bundle,
        repositories: [repository],
        observations: repositoryObservations,
        findings: repositoryFindings
      }
    };
    return {
      repository_id: repository.repository_id,
      repository_url: repository.repository_url,
      findings: repositoryFindings.length,
      summaries: view.buildEvidenceSummary(result),
      coverage: view.coverageSummary(result),
      markdown: view.markdownEvidence(result)
    };
  });
}

function main(args) {
  if (args.length === 0) {
    console.error('Usage: node scripts/summarize-evidence.cjs <bundle.json> [--json]');
    return 2;
  }
  const asJson = args.includes('--json');
  const file = args.find((arg) => arg !== '--json');
  if (!file) {
    console.error('Pass a bundle JSON file.');
    return 2;
  }
  let bundle;
  try {
    bundle = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), file), 'utf8'));
  } catch (error) {
    console.error(`Cannot read evidence bundle: ${error.message}`);
    return 1;
  }
  const problems = validateEvidenceValue(bundle);
  if (problems.length > 0) {
    console.error(`Evidence bundle is invalid (${problems.length} problem(s)):`);
    for (const problem of problems.slice(0, 20)) console.error(`  - ${problem}`);
    return 1;
  }
  if (!Array.isArray(bundle.repositories) || bundle.repositories.length === 0) {
    console.error('This is a narrow OCC import payload without repository display metadata. Pass the full shared evidence bundle to summarize findings and coverage.');
    return 2;
  }
  const summaries = summarizeEvidenceBundle(bundle);
  if (asJson) {
    console.log(JSON.stringify(summaries, null, 2));
    return 0;
  }
  for (const summary of summaries) {
    console.log(`# ${summary.repository_id}\n`);
    console.log(summary.markdown);
  }
  return 0;
}

module.exports = { summarizeEvidenceBundle, main };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
