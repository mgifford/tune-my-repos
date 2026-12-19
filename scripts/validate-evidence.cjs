#!/usr/bin/env node
/**
 * Validate shared repository evidence against the local versioned contract and
 * the OCC Atlas import contract. Also checks identity and finding references,
 * which a structural JSON Schema alone cannot express.
 *
 * Usage: node scripts/validate-evidence.cjs <bundle.json> [<bundle.json> ...]
 */

const fs = require('node:fs');
const path = require('node:path');
const { validatePolicySchema } = require('../policy/policy-validator.cjs');
const evidence = require('../repository-evidence.js');

const SCHEMA_PATH = path.join(__dirname, '..', 'policy', 'repository-evidence.schema.json');
const OCC_SCHEMA_PATH = path.join(__dirname, '..', 'fixtures', 'evidence', 'occ-atlas-import.schema.json');

function readSchema(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function isOccPayload(value) {
  return value && typeof value === 'object'
    && value.schema_version === '1.0'
    && Array.isArray(value.observations)
    && !Array.isArray(value.repositories);
}

/**
 * @returns {string[]} problems; empty when valid
 */
function validateEvidenceValue(value, localSchema = readSchema(SCHEMA_PATH), occSchema = readSchema(OCC_SCHEMA_PATH)) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['$: expected an object'];
  if (isOccPayload(value)) {
    return validatePolicySchema(value, occSchema).map((problem) => `OCC import: ${problem}`);
  }

  const problems = validatePolicySchema(value, localSchema);
  if (problems.length > 0) return problems;
  // The full bundle keeps additive fields. OCC permits additional properties,
  // so check the shared top-level and observation shape directly as well.
  problems.push(...validatePolicySchema(value, occSchema).map((problem) => `OCC full bundle: ${problem}`));

  const repositoryIds = new Set((value.repositories || []).map((repo) => repo.repository_id));
  const observationIds = new Set();
  for (const observation of value.observations || []) {
    if (!repositoryIds.has(observation.repository_id)) {
      problems.push(`${observation.observation_id}: repository is not listed in repositories[]`);
    }
    if (observationIds.has(observation.observation_id)) {
      problems.push(`duplicate observation_id: ${observation.observation_id}`);
    }
    observationIds.add(observation.observation_id);
    if (!['measured', 'partial'].includes(observation.state) && observation.value === -1) {
      problems.push(`${observation.observation_id}: unavailable evidence uses the numeric sentinel -1`);
    }
  }
  for (const finding of value.findings || []) {
    for (const id of finding.observation_ids) {
      if (!observationIds.has(id)) problems.push(`${finding.rule_id}: unknown observation_id ${id}`);
    }
  }

  try {
    for (const occPayload of evidence.toOccImportPayloads(value)) {
      problems.push(...validatePolicySchema(occPayload, occSchema).map((problem) => `OCC import: ${problem}`));
    }
  } catch (error) {
    problems.push(`OCC import: ${error.message}`);
  }
  return problems;
}

function validateEvidenceFile(filePath, localSchema, occSchema) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    return [`cannot read file: ${error.code || error.message}`];
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return ['not valid JSON'];
  }
  return validateEvidenceValue(value, localSchema, occSchema);
}

function main(files) {
  if (files.length === 0) {
    console.error('Usage: node scripts/validate-evidence.cjs <bundle.json> [<bundle.json> ...]');
    return 2;
  }
  const localSchema = readSchema(SCHEMA_PATH);
  const occSchema = readSchema(OCC_SCHEMA_PATH);
  let failed = false;
  for (const file of files) {
    const problems = validateEvidenceFile(file, localSchema, occSchema);
    if (problems.length === 0) {
      console.log(`${file}: valid shared repository evidence`);
    } else {
      failed = true;
      console.error(`${file}: ${problems.length} problem(s)`);
      for (const problem of problems.slice(0, 20)) console.error(`  - ${problem}`);
    }
  }
  return failed ? 1 : 0;
}

module.exports = { SCHEMA_PATH, OCC_SCHEMA_PATH, validateEvidenceValue, validateEvidenceFile };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
