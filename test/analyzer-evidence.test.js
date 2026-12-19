const test = require('node:test');
const assert = require('node:assert/strict');

const helpers = require('../analyzer-helpers.js');
const validator = require('../policy/policy-validator.cjs');
const evidenceSchema = require('../policy/repository-evidence.schema.json');
global.window = { AnalyzerHelpers: helpers, debugMode: false };
global.localStorage = { getItem: () => null };
const { GitHubAnalyzer } = require('../analyzer.js');

const MIT_TEXT = 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.';

function baseResult(repository = 'example/project') {
  return { repository, findings: [], limitations: [] };
}

function repoData(overrides = {}) {
  return {
    id: 101,
    full_name: 'example/project',
    html_url: 'https://github.com/example/project',
    private: false,
    default_branch: 'main',
    archived: false,
    fork: false,
    ...overrides
  };
}

function orgContext(files, overrides = {}) {
  return {
    status: 'available',
    public: true,
    default_branch: 'main',
    repository_url: 'https://github.com/example/.github',
    files,
    ...overrides
  };
}

function response(body, { status = 200, link = null, contentType = 'application/json' } = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(name) {
        if (name.toLowerCase() === 'content-type') return contentType;
        if (name.toLowerCase() === 'link') return link;
        return null;
      }
    },
    json: async () => body,
    text: async () => typeof body === 'string' ? body : JSON.stringify(body)
  };
}

test('analyzer evidence: README raw text accepts text/plain instead of rejecting it', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  global.fetch = async () => response('# Project', { contentType: 'text/plain; charset=utf-8' });
  try {
    assert.equal(await analyzer.fetchReadmeText('example', 'project', 'main', new Set(['README.md'])), '# Project');
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer evidence: an organization LICENSE never satisfies the repository license check', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  await analyzer.checkGovernanceFiles(
    new Set(['README.md']),
    result,
    'example',
    orgContext(['LICENSE']),
    repoData(),
    { readmeChecked: true, readmeText: '# Project', branch: 'main', profile: 'basic' }
  );
  assert.ok(result.findings.some((finding) => finding.title === 'Missing LICENSE'));
  const license = result.evidence.observations.find((item) => item.metric === 'governance.license');
  assert.equal(license.value, 'not-found');
  assert.equal(license.limitations.some((line) => /does not inherit/.test(line)), true);
  assert.equal(license.source_kind, 'repository-tree');
});

test('analyzer evidence: allowlisted organization CONTRIBUTING.md is inherited without a missing-file finding', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  await analyzer.checkGovernanceFiles(
    new Set(['README.md', 'LICENSE']),
    result,
    'example',
    orgContext(['CONTRIBUTING.md']),
    repoData(),
    { readmeChecked: true, readmeText: '# Project', branch: 'main', profile: 'basic' }
  );
  assert.equal(result.findings.some((finding) => finding.title === 'Missing CONTRIBUTING.md'), false);
  const contributing = result.evidence.observations.find((item) => item.metric === 'governance.contributing');
  assert.equal(contributing.value, 'inherited');
  assert.equal(contributing.source_kind, 'organization');
  assert.match(contributing.source_url, /example\/\.github\/blob\/main\/CONTRIBUTING\.md/);
  assert.ok(result.limitations.some((line) => /CONTRIBUTING\.md inherited/.test(line)));
});

test('analyzer evidence: a README link is labelled as linked guidance and does not satisfy a repository file check', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  await analyzer.checkGovernanceFiles(
    new Set(['README.md', 'LICENSE']),
    result,
    'example',
    false,
    repoData(),
    {
      readmeChecked: true,
      readmeText: 'See the [contributing guide](https://example.org/contributing) before opening a pull request.',
      branch: 'main',
      profile: 'basic'
    }
  );
  assert.ok(result.findings.some((finding) => finding.title === 'Missing CONTRIBUTING.md'));
  const contribution = result.evidence.observations.find((item) => item.metric === 'governance.contributing');
  assert.equal(contribution.value, 'linked-external');
  assert.equal(contribution.source_kind, 'documentation-link');
});

test('analyzer evidence: NOASSERTION is not converted into a missing-license finding', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const data = repoData({ license: { spdx_id: 'NOASSERTION', name: 'Other' } });
  await analyzer.checkLicenseEvidence(new Set(['README.md']), result, 'example', data, {
    branch: 'main', readmeChecked: true, readmeText: '', profile: 'basic'
  });
  await analyzer.checkGovernanceFiles(new Set(['README.md']), result, 'example', false, data, {
    readmeChecked: true, readmeText: '', branch: 'main', profile: 'basic'
  });
  assert.equal(result.findings.some((finding) => finding.title === 'Missing LICENSE'), false);
  assert.ok(result.findings.some((finding) => finding.title === 'Review repository license evidence'));
  const metadata = result.evidence.observations.find((item) => item.metric === 'license.metadata');
  assert.equal(metadata.value.spdx_id, 'NOASSERTION');
  assert.equal(metadata.state, 'measured');
});

test('analyzer evidence: robust license phrase matching records a metadata disagreement for review', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).startsWith('https://raw.githubusercontent.com/example/project/main/LICENSE')) {
      return response(MIT_TEXT, { contentType: 'text/plain' });
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  try {
    await analyzer.checkLicenseEvidence(
      new Set(['LICENSE']),
      result,
      'example',
      repoData({ license: { spdx_id: 'Apache-2.0', name: 'Apache License 2.0' } }),
      { branch: 'main', readmeChecked: true, readmeText: '', profile: 'basic' }
    );
  } finally {
    global.fetch = originalFetch;
  }
  const identification = result.evidence.observations.find((item) => item.metric === 'license.document_identification');
  assert.equal(identification.value.candidates[0].spdx_id, 'MIT');
  const comparison = result.evidence.observations.find((item) => item.metric === 'license.metadata_document_agreement');
  assert.equal(comparison.value.status, 'disagreement');
  assert.ok(comparison.conflicts_with.length >= 2);
  assert.ok(result.findings.some((finding) => finding.rule_id === 'license.metadata-document-disagreement'));
});

test('analyzer evidence: an inherited contribution guide is read and classified in the detailed profile', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url) === 'https://raw.githubusercontent.com/example/.github/main/CONTRIBUTING.md') {
      return response('All contributors must sign a Contributor License Agreement before a pull request can be merged.', { contentType: 'text/plain' });
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  try {
    await analyzer.checkContributionPolicyEvidence(
      new Set(['README.md']),
      result,
      'example',
      orgContext(['CONTRIBUTING.md']),
      repoData(),
      {
        profile: 'detailed', branch: 'main',
        readmePath: 'README.md', readmeUrl: 'https://github.com/example/project/blob/main/README.md',
        readmeText: 'Welcome to the project.'
      }
    );
  } finally {
    global.fetch = originalFetch;
  }
  const cla = result.evidence.observations.find((item) => item.metric === 'contribution.cla_requirement');
  assert.equal(cla.value, 'required');
  assert.equal(cla.state, 'measured');
  const sources = result.evidence.observations.find((item) => item.metric === 'contribution.policy_sources');
  assert.ok(sources.value.some((source) => source.source_kind === 'inherited'));
  const finding = result.findings.find((item) => item.rule_id === 'governance.cla-review');
  assert.ok(finding);
  assert.deepEqual(finding.observation_ids, [cla.observation_id]);
  assert.equal(finding.automated_remediation, false);
});

test('analyzer evidence: basic profile makes no commit, release or contribution-text requests', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls += 1; throw new Error('basic profile should not fetch'); };
  try {
    const result = baseResult();
    const data = repoData();
    await analyzer.checkContributionPolicyEvidence(new Set(['README.md']), result, 'example', false, data, {
      profile: 'basic', branch: 'main'
    });
    await analyzer.checkActivityEvidence(new Set(['README.md']), result, 'example', data, {
      profile: 'basic', branch: 'main'
    });
    const cla = result.evidence.observations.find((item) => item.metric === 'contribution.cla_requirement');
    const activity = result.evidence.observations.find((item) => item.metric === 'activity.commits_12m');
    assert.equal(cla.value, null);
    assert.equal(cla.state, 'not-measured');
    assert.equal(activity.value, null);
    assert.equal(activity.state, 'not-measured');
    assert.equal(calls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer evidence: detailed activity stops at the explicit request budget', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  let calls = 0;
  const commits = Array.from({ length: 100 }, (_, index) => ({
    sha: `sha-${index}`,
    commit: { author: { name: 'Developer', date: '2026-12-01T12:00:00Z' } },
    author: { login: 'developer', type: 'User' },
    parents: [{ sha: 'parent' }]
  }));
  global.fetch = async (url) => {
    calls += 1;
    if (String(url).includes('/commits?')) return response(commits);
    if (String(url).includes('/releases?')) return response([]);
    throw new Error(`Unexpected URL ${url}`);
  };
  analyzer.requestCounts = { used: 0, by_endpoint: {} };
  analyzer.requestBudgetLimit = 2;
  analyzer.budgetExhausted = false;
  try {
    const result = baseResult();
    await analyzer.checkActivityEvidence(new Set(['README.md']), result, 'example', repoData(), {
      profile: 'detailed', branch: 'main', now: new Date('2026-12-19T12:00:00Z')
    });
    assert.equal(calls, 2);
    assert.equal(analyzer.requestCounts.used, 2);
    assert.equal(analyzer.budgetExhausted, true);
    assert.equal(result.activity.commits_state, 'partial');
    assert.equal(result.activity.sample.examined_commits, 200);
    assert.ok(result.limitations.some((line) => /budget was exhausted/.test(line)));
    const commits12m = result.evidence.observations.find((item) => item.metric === 'activity.commits_12m');
    assert.equal(commits12m.state, 'partial');
    assert.equal(commits12m.value, 200);
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer evidence: a full basic analysis produces schema-valid, referenced evidence without expensive calls', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  const tree = [
    'LICENSE', 'README.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md',
    'CHANGELOG.md', 'ACCESSIBILITY.md', 'SUSTAINABILITY.md', 'package.json',
    '.github/workflows/ci.yml'
  ];
  global.fetch = async (url) => {
    const value = String(url);
    if (value === 'https://api.github.com/repos/example/project') {
      return response(repoData({
        description: 'A library for examples',
        homepage: '',
        topics: ['library'],
        has_pages: false,
        license: { spdx_id: 'MIT', name: 'MIT License', key: 'mit', url: 'https://api.github.com/licenses/mit' }
      }));
    }
    if (value === 'https://api.github.com/repos/example/.github') {
      return response({ message: 'Not Found' }, { status: 404 });
    }
    if (value.includes('/repos/example/project/git/trees/main?recursive=1')) {
      return response({ sha: 'tree-sha', truncated: false, tree: tree.map((path) => ({ path, type: 'blob', sha: null })) });
    }
    if (value.includes('/repos/example/project/contributors?')) {
      return response([{ login: 'contributor' }], { link: '<https://api.github.com/repositories/1/contributors?per_page=1&anon=1&page=1>; rel="last"' });
    }
    if (value === 'https://raw.githubusercontent.com/example/project/main/LICENSE') {
      return response(MIT_TEXT, { contentType: 'text/plain' });
    }
    throw new Error(`Unexpected URL ${value}`);
  };
  let result;
  try {
    result = await analyzer.analyzeRepository('example', 'project', null, {
      includeContributors: true,
      profile: 'basic'
    });
  } finally {
    global.fetch = originalFetch;
  }

  assert.deepEqual(validator.validatePolicySchema(result.evidence, evidenceSchema), []);
  assert.ok(result.evidence.observations.length > 10);
  assert.equal(result.evidence.collection_profile, 'basic');
  assert.equal(result.evidence.collection.requests.by_endpoint.commits, undefined);
  assert.equal(result.evidence.collection.requests.by_endpoint.releases, undefined);
  assert.ok(Number.isFinite(result.evidence.collection.duration_ms));
  assert.ok(result.evidence.collection.web_reads >= 1);
  assert.equal(result.repository_context.base_classification, 'library');
  assert.equal(result.evidence.findings.length, result.findings.length);
  assert.ok(result.findings.every((finding) => finding.rule_id));
  const ids = new Set(result.evidence.observations.map((item) => item.observation_id));
  assert.ok(result.findings.every((finding) => Array.isArray(finding.observation_ids)
    && finding.observation_ids.length > 0
    && finding.observation_ids.every((id) => ids.has(id))));
  assert.ok(result.findings.some((finding) => finding.rule_id === 'documentation.repository-website-missing'));
});

test('analyzer evidence: project context distinguishes documentation, policy, fork and archive without inventing maturity', () => {
  const analyzer = new GitHubAnalyzer();
  const docs = analyzer.classifyRepositoryContext(
    new Set(['README.md', 'docs/guide.md']),
    { description: 'Documentation for a standard specification', fork: false, archived: false },
    'docs'
  );
  assert.equal(docs.intent, 'standards_repository');
  const policy = analyzer.classifyRepositoryContext(
    new Set(['README.md', 'policy/rules.yml']),
    { description: 'A policy registry', fork: false, archived: false },
    'config'
  );
  assert.equal(policy.intent, 'policy_repository');
  assert.equal(policy.assessment_considerations.ci_workflow_expected, false);
  const archived = analyzer.classifyRepositoryContext(
    new Set(['README.md']),
    { description: 'A library', fork: true, archived: true },
    'library'
  );
  assert.equal(archived.intent, 'archived_repository');
  assert.equal(archived.is_fork, true);
  assert.equal(archived.is_archived, true);
  const library = analyzer.classifyRepositoryContext(
    new Set(['package.json']),
    { description: 'A library', fork: false, archived: false },
    'library'
  );
  assert.equal(library.intent, 'library');
  assert.match(library.evidence.join(' '), /maturity is not inferred/);
});

test('analyzer evidence: a documentation repository is not asked to add a generic CI workflow', () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult('example/docs');
  result.repository_context = analyzer.classifyRepositoryContext(
    new Set(['README.md']), { description: 'Documentation', fork: false, archived: false }, 'docs'
  );
  analyzer.checkCIWorkflows(new Set(['README.md']), result);
  assert.equal(result.findings.some((finding) => finding.rule_id === 'testing.workflow-missing'), false);
  assert.ok(result.limitations.some((line) => /not applied/.test(line)));
  const observation = result.evidence.observations.find((item) => item.metric === 'workflows.presence');
  assert.equal(observation.value.has_workflows, false);
});

test('analyzer evidence: an external policy redirect to loopback is rejected before the second request', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url) => {
    calls.push(String(url));
    return {
      status: 302,
      ok: false,
      headers: { get: (name) => name.toLowerCase() === 'location' ? 'http://127.0.0.1/secret' : null }
    };
  };
  try {
    const result = await analyzer.fetchExternalPolicyText('https://example.org/policy');
    assert.equal(result.state, 'invalid-url');
    assert.deepEqual(calls, ['https://example.org/policy']);
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer evidence: an internal custom homepage is not fetched or put in published page evidence', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls += 1; throw new Error('must not fetch an internal homepage'); };
  const result = baseResult();
  try {
    await analyzer.checkPageDiscoverability('example', 'project', {
      has_pages: true,
      homepage: 'http://127.0.0.1:8765/private-dashboard/'
    }, result);
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(calls, 0);
  assert.ok(result.limitations.some((line) => /SEO\/AEO checks skipped/.test(line)));
  assert.equal(result.evidence, undefined);
});

test('analyzer evidence: an unread README stays in contribution-policy coverage as unavailable', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url) === 'https://raw.githubusercontent.com/example/project/main/CONTRIBUTING.md') {
      return response('Contributions are welcome. Please follow the issue template.', { contentType: 'text/plain' });
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  try {
    const result = baseResult();
    await analyzer.checkContributionPolicyEvidence(
      new Set(['README.md', 'CONTRIBUTING.md']),
      result,
      'example',
      false,
      repoData(),
      {
        profile: 'detailed',
        branch: 'main',
        readmePath: 'README.md',
        readmeUrl: 'https://github.com/example/project/blob/main/README.md',
        readmeText: null
      }
    );
    const cla = result.evidence.observations.find((item) => item.metric === 'contribution.cla_requirement');
    const sources = result.evidence.observations.find((item) => item.metric === 'contribution.policy_sources');
    assert.equal(cla.value, 'unknown');
    assert.equal(cla.state, 'partial');
    assert.ok(sources.value.some((source) => source.path === 'README.md' && source.state === 'collection-error'));
    assert.ok(result.findings.some((finding) => finding.rule_id === 'governance.contribution-evidence-incomplete'));
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer evidence: an organization .github lookup failure is not cached for every later repository', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  let metadataCalls = 0;
  global.fetch = async (url) => {
    if (String(url) === 'https://api.github.com/repos/example/.github') {
      metadataCalls += 1;
      if (metadataCalls === 1) return response({ message: 'Temporary failure' }, { status: 500 });
      return response({
        id: 9, full_name: 'example/.github', html_url: 'https://github.com/example/.github',
        private: false, default_branch: 'main'
      });
    }
    if (String(url).includes('/repos/example/.github/git/trees/main?recursive=1')) {
      return response({ truncated: false, tree: [{ path: 'SECURITY.md', type: 'blob' }] });
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  try {
    const first = await analyzer.getOrgGithubContext('example');
    assert.equal(first.status, 'lookup-failed');
    const second = await analyzer.getOrgGithubContext('example');
    assert.equal(second.status, 'available');
    assert.equal(second.files.includes('SECURITY.md'), true);
    assert.equal(metadataCalls, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer evidence: README.markdown is recognized consistently by the readme check', () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  analyzer.checkReadme(new Set(['README.markdown']), result);
  assert.equal(result.findings.some((finding) => finding.title === 'Missing README'), false);
  const readme = result.evidence.observations.find((item) => item.metric === 'documentation.readme');
  assert.equal(readme.value.present, true);
  assert.equal(readme.value.path, 'README.markdown');
});
