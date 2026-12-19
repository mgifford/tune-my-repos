#!/usr/bin/env node
/**
 * Run the existing browser analyzer logic from Node for one public repository
 * and write its shared evidence bundle. It uses the same analyzer and
 * collection budgets as the page; it does not start a service.
 *
 * Usage:
 *   GITHUB_TOKEN=... node scripts/collect-evidence.cjs owner/repo \
 *     --profile=detailed --out=evidence.json [--result-out=result.json]
 *     [--include-contributors] [--budget=18]
 *
 * A token is optional in theory, but GitHub's unauthenticated 60-request
 * hourly limit makes a detailed multi-repository pilot impractical without
 * one. Never pass a token on the command line or write it to an artifact.
 */

const fs = require('node:fs');
const path = require('node:path');
const helpers = require('../analyzer-helpers.js');
const { validateEvidenceValue } = require('./validate-evidence.cjs');

global.window = { AnalyzerHelpers: helpers, debugMode: false };
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { GitHubAnalyzer } = require('../analyzer.js');

function usage() {
  console.log('Usage: node scripts/collect-evidence.cjs owner/repo --profile=detailed --out=evidence.json [--result-out=result.json] [--include-contributors] [--budget=18]');
}

function parseArgs(argv) {
  const options = { profile: 'basic', out: null, resultOut: null, budget: null, includeContributors: false };
  let target = null;
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg.startsWith('--profile=')) options.profile = arg.slice('--profile='.length);
    else if (arg.startsWith('--out=')) options.out = arg.slice('--out='.length);
    else if (arg.startsWith('--result-out=')) options.resultOut = arg.slice('--result-out='.length);
    else if (arg.startsWith('--budget=')) options.budget = Number(arg.slice('--budget='.length));
    else if (arg === '--include-contributors') options.includeContributors = true;
    else if (arg.startsWith('--')) throw new Error(`Unknown option ${arg}`);
    else if (!target) target = arg;
    else throw new Error(`Unexpected argument ${arg}`);
  }
  if (!target || !/^[^/]+\/[^/]+$/.test(target)) throw new Error('Pass exactly one owner/repo target');
  if (!['basic', 'detailed', 'scheduled'].includes(options.profile)) throw new Error('--profile must be basic, detailed or scheduled');
  if (options.budget !== null && (!Number.isFinite(options.budget) || options.budget < 1)) throw new Error('--budget must be a positive number');
  return { target, ...options };
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    usage();
    return 2;
  }
  if (parsed.help) {
    usage();
    return 0;
  }
  const [owner, repo] = parsed.target.split('/');
  const analyzer = new GitHubAnalyzer(process.env.GITHUB_TOKEN || null);
  // Node has no browser CORS boundary. Resolve linked hostnames and reject
  // public-looking names that resolve to loopback or private addresses.
  analyzer.resolveExternalHosts = true;
  const options = {
    profile: parsed.profile,
    includeContributors: parsed.profile !== 'basic' || parsed.includeContributors
  };
  if (parsed.budget !== null) options.requestBudget = parsed.budget;

  const result = await analyzer.analyzeRepository(owner, repo, null, options);
  const problems = validateEvidenceValue(result.evidence);
  if (problems.length > 0) {
    console.error(`Evidence validation failed for ${parsed.target}:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    return 1;
  }

  if (parsed.out) {
    const out = path.resolve(process.cwd(), parsed.out);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(result.evidence, null, 2)}\n`);
  }
  if (parsed.resultOut) {
    const out = path.resolve(process.cwd(), parsed.resultOut);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  }
  const states = {};
  for (const observation of result.evidence.observations) states[observation.state] = (states[observation.state] || 0) + 1;
  console.log(JSON.stringify({
    repository: result.repository,
    repository_id: result.evidence.repositories[0].repository_id,
    profile: result.evidence.collection_profile,
    classification: result.classification,
    repository_context: result.repository_context?.intent || null,
    observations: result.evidence.observations.length,
    states,
    findings: result.findings.length,
    evidence_findings: result.evidence.findings.length,
    requests: result.evidence.collection.requests,
    out: parsed.out || null,
    result_out: parsed.resultOut || null
  }, null, 2));
  return 0;
}

main().then((code) => { process.exitCode = code; }).catch((error) => {
  console.error(error.stack || error.message || error);
  process.exitCode = 1;
});
