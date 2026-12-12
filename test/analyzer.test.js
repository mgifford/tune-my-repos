const test = require('node:test');
const assert = require('node:assert/strict');

const helpers = require('../analyzer-helpers.js');

// The analyzer is a browser script; provide the small browser surface it
// touches during construction and pure checks.
global.window = { AnalyzerHelpers: helpers, debugMode: false };
global.localStorage = { getItem: () => null };

const { GitHubAnalyzer } = require('../analyzer.js');

function baseResult() {
  return { findings: [], limitations: [] };
}

test('analyzer: CHANGELOG.md and SUSTAINABILITY.md satisfy the governance check', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  await analyzer.checkGovernanceFiles(
    new Set([
      'LICENSE', 'README.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md',
      'SECURITY.md', 'CHANGELOG.md', 'SUSTAINABILITY.md', 'index.html',
      'package.json', '.github/workflows/ci.yml'
    ]),
    result,
    'example',
    false,
    { homepage: 'https://example.github.io/project/' }
  );

  assert.deepEqual(result.findings.map(f => f.title), ['Missing ACCESSIBILITY.md']);
  const accessibility = result.findings[0];
  assert.equal(accessibility.severity, 'recommended');
  assert.ok(accessibility.recommendation.includes('web-ui'));
  assert.ok(accessibility.recommendation.includes('JavaScript/Node.js'));
  assert.ok(accessibility.recommendation.includes('GitHub Pages'));
  assert.ok(accessibility.why_it_matters);
  assert.ok(accessibility.accessibility_context);
});

test('analyzer: missing changelog is reported as CHANGELOG.txt', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  await analyzer.checkGovernanceFiles(
    new Set(['LICENSE', 'README.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md', 'SUSTAINABILITY.md']),
    result,
    'example',
    false,
    {}
  );

  const changelog = result.findings.find(f => f.title === 'Missing CHANGELOG.txt');
  assert.ok(changelog, 'expected Missing CHANGELOG.txt');
  assert.equal(changelog.title, 'Missing CHANGELOG.txt');
  assert.match(changelog.recommendation, /CHANGELOG\.txt/);
  assert.ok(changelog.why_it_matters);
  assert.equal(result.findings.some(f => f.title === 'Missing CHANGELOG.md'), false);
});

test('analyzer: CLI repositories get CLI-specific accessibility guidance', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  await analyzer.checkGovernanceFiles(
    new Set(['LICENSE', 'README.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'SECURITY.md', 'CHANGELOG.txt', 'SUSTAINABILITY.md', 'cli/index.js', 'package.json']),
    result,
    'example',
    false,
    {}
  );

  const accessibility = result.findings.find(f => f.title === 'Missing ACCESSIBILITY.md');
  assert.ok(accessibility);
  assert.equal(accessibility.severity, 'optional');
  assert.match(accessibility.recommendation, /cli/i);
  assert.match(accessibility.recommendation, /plain-text output/i);
});

test('analyzer: README keywords produce topic suggestions when topics are missing', () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  analyzer.checkAboutMetadata(
    { description: 'A tool', homepage: 'https://example.test', topics: [] },
    result,
    'Accessibility and GitHub Actions, written in JavaScript.'
  );

  const topics = result.findings.find(f => f.title === 'Missing repository topics');
  assert.ok(topics);
  assert.ok(topics.recommendation.includes('accessibility'));
  assert.ok(topics.recommendation.includes('github-actions'));
  assert.ok(topics.recommendation.includes('javascript'));
  assert.ok(topics.suggested_topics.length > 0);
  assert.ok(topics.why_it_matters);
});

test('analyzer: existing topics suppress the topic finding', () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  analyzer.checkAboutMetadata(
    { description: 'A tool', homepage: 'https://example.test', topics: ['accessibility'] },
    result,
    'Accessibility and GitHub Actions.'
  );
  assert.equal(result.findings.some(f => f.title === 'Missing repository topics'), false);
});

test('analyzer: community context is adoption metadata, not a maturity value', () => {
  const analyzer = new GitHubAnalyzer();
  const community = analyzer.buildCommunityContext({
    stargazers_count: 2715,
    forks_count: 3070,
    subscribers_count: 120
  });
  assert.equal(community.stars, 2715);
  assert.equal(community.forks, 3070);
  assert.equal(community.watchers, 120);
  assert.equal(community.contributors, null);
  assert.equal(community.contributors_state, 'not-fetched');
  assert.match(community.note, /not a maturity/i);
});

test('analyzer: contributor count uses the last-page Link header', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    status: 200,
    ok: true,
    headers: { get: () => '<https://api.github.com/repositories/1/contributors?per_page=1&anon=1&page=174>; rel="last"' },
    json: async () => [{ login: 'someone' }]
  });
  try {
    assert.equal(await analyzer.fetchContributorCount('apache', 'fineract'), 174);
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer: contributor count falls back to the list length without a Link header', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    status: 200,
    ok: true,
    headers: { get: () => null },
    json: async () => [{ login: 'one' }]
  });
  try {
    assert.equal(await analyzer.fetchContributorCount('example', 'repo'), 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer: contributor count is unknown, not zero, on a failed request', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  global.fetch = async () => ({ status: 403, ok: false, headers: { get: () => null } });
  try {
    assert.equal(await analyzer.fetchContributorCount('example', 'repo'), null);
  } finally {
    global.fetch = originalFetch;
  }
});


test('analyzer: maturity follows the AGENTS.md rubric', () => {
  const analyzer = new GitHubAnalyzer();
  const finding = (severity) => ({ severity });
  assert.equal(analyzer.calculateMaturity({ findings: [finding('critical')] }), 'low');
  assert.equal(analyzer.calculateMaturity({ findings: [finding('important')] }), 'medium');
  assert.equal(analyzer.calculateMaturity({ findings: [finding('recommended'), finding('recommended'), finding('recommended')] }), 'medium');
  assert.equal(analyzer.calculateMaturity({ findings: [finding('recommended')] }), 'high');
  assert.equal(analyzer.calculateMaturity({ findings: [] }), 'high');
});

test('analyzer: org .github 404 is absent; 403 is unknown', async () => {
  const analyzer = new GitHubAnalyzer();
  const originalFetch = global.fetch;
  const response = (status, ok) => ({
    status, ok,
    statusText: '',
    text: async () => JSON.stringify({ message: status === 404 ? 'Not Found' : 'Forbidden' }),
    json: async () => ({})
  });
  try {
    global.fetch = async () => response(404, false);
    assert.equal(await analyzer.checkOrgGithubFile('example', 'SECURITY.md'), false);
    global.fetch = async () => response(403, false);
    assert.equal(await analyzer.checkOrgGithubFile('example', 'LICENSE'), null);
  } finally {
    global.fetch = originalFetch;
  }
});

test('analyzer: an unknown org .github check does not create missing-file findings', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  await analyzer.checkGovernanceFiles(new Set(['README.md']), result, 'example', null, {});
  assert.equal(result.findings.some(f => f.title.startsWith('Missing ')), false);
  assert.ok(result.limitations.some(item => /could not be checked/.test(item)));
});

test('analyzer: Pages URL uses the homepage, then the derived github.io URL', () => {
  const analyzer = new GitHubAnalyzer();
  assert.equal(
    analyzer.getPagesUrl('owner', 'repo', { homepage: 'https://example.test/project', has_pages: true }),
    'https://example.test/project/'
  );
  assert.equal(
    analyzer.getPagesUrl('owner', 'repo', { has_pages: true }),
    'https://owner.github.io/repo/'
  );
  assert.equal(
    analyzer.getPagesUrl('owner', 'owner.github.io', { has_pages: true }),
    'https://owner.github.io/'
  );
  assert.equal(
    analyzer.getPagesUrl('owner', 'repo', { homepage: 'https://github.com/owner/repo', has_pages: true }),
    'https://owner.github.io/repo/'
  );
  assert.equal(analyzer.getPagesUrl('owner', 'repo', { has_pages: false }), null);
});

test('analyzer: Pages metadata checks are skipped when the page is unavailable', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 404 });
  try {
    await analyzer.checkPageDiscoverability('owner', 'repo', { has_pages: true }, result);
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(result.findings.some(f => f.title === 'Missing page title'), false);
  assert.ok(result.findings.some(f => f.title === 'Missing robots.txt'));
  assert.ok(result.limitations.some(item => /SEO\/AEO checks skipped/.test(item)));
});

test('analyzer: Pages metadata findings are added for a thin page', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => '<html><head><title></title></head><body><h1>One</h1></body></html>'
  });
  try {
    await analyzer.checkPageDiscoverability('owner', 'repo', { has_pages: true }, result);
  } finally {
    global.fetch = originalFetch;
  }
  assert.ok(result.findings.some(f => f.title === 'Missing page title'));
  assert.ok(result.findings.some(f => f.title === 'Missing favicon'));
  assert.ok(result.page_checks);
  assert.equal(result.page_checks.url, 'https://owner.github.io/repo/');
});

test('analyzer: site-file checks accept a valid robots.txt and sitemap.xml', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/robots.txt')) {
      return { status: 200, ok: true, text: async () => 'User-agent: *\nAllow: /\nSitemap: https://owner.github.io/repo/sitemap.xml\n' };
    }
    if (path.endsWith('/sitemap.xml')) {
      return { status: 200, ok: true, text: async () => '<urlset><url><loc>https://owner.github.io/repo/</loc></url></urlset>' };
    }
    return { status: 404, ok: false, text: async () => '' };
  };
  try {
    await analyzer.checkSiteFiles('https://owner.github.io/repo/', result);
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(result.findings.length, 0);
  assert.equal(result.site_files.robots.state, 'present');
  assert.equal(result.site_files.sitemap.state, 'present');
  assert.equal(result.site_files.sitemap.url_count, 1);
});

test('analyzer: absent robots.txt and sitemap.xml produce findings', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const originalFetch = global.fetch;
  global.fetch = async () => ({ status: 404, ok: false, text: async () => '' });
  try {
    await analyzer.checkSiteFiles('https://owner.github.io/repo/', result);
  } finally {
    global.fetch = originalFetch;
  }
  const titles = result.findings.map(f => f.title);
  assert.ok(titles.includes('Missing robots.txt'));
  assert.ok(titles.includes('Missing sitemap.xml'));
});

test('analyzer: an unreadable robots.txt is unknown, not missing', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (new URL(url).pathname.endsWith('/robots.txt')) {
      return { status: 403, ok: false, text: async () => '' };
    }
    return { status: 404, ok: false, text: async () => '' };
  };
  try {
    await analyzer.checkSiteFiles('https://owner.github.io/repo/', result);
  } finally {
    global.fetch = originalFetch;
  }
  assert.equal(result.findings.some(f => f.title === 'Missing robots.txt'), false);
  assert.ok(result.limitations.some(item => /robots\.txt check unavailable/.test(item)));
});

test('analyzer: wildcard Disallow is reported as a crawling block', async () => {
  const analyzer = new GitHubAnalyzer();
  const result = baseResult();
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/robots.txt')) {
      return { status: 200, ok: true, text: async () => 'User-agent: *\nDisallow: /\n' };
    }
    if (path.endsWith('/sitemap.xml')) {
      return { status: 200, ok: true, text: async () => '<urlset><url><loc>https://owner.github.io/repo/</loc></url></urlset>' };
    }
    return { status: 404, ok: false, text: async () => '' };
  };
  try {
    await analyzer.checkSiteFiles('https://owner.github.io/repo/', result);
  } finally {
    global.fetch = originalFetch;
  }
  assert.ok(result.findings.some(f => f.title === 'robots.txt blocks all crawling'));
});

test('analyzer: repository metadata is copied for starter templates', () => {
  const analyzer = new GitHubAnalyzer();
  const meta = analyzer.buildRepositoryMeta({
    description: 'A project',
    homepage: 'https://example.test',
    license: { spdx_id: 'MIT' },
    language: 'JavaScript',
    topics: ['one'],
    default_branch: 'main',
    has_pages: true
  });
  assert.deepEqual(meta, {
    description: 'A project',
    homepage: 'https://example.test',
    license: 'MIT',
    language: 'JavaScript',
    topics: ['one'],
    default_branch: 'main',
    has_pages: true
  });
});
