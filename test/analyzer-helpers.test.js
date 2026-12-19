const test = require('node:test');
const assert = require('node:assert/strict');

const {
  GITHUB_MARKDOWN_INSTRUCTION,
  detectAccessibilityContext,
  suggestTopicsFromReadme,
  sortResults,
  formatCommunity,
  analyzePageMetadata,
  seoAeoFindings,
  analyzeRobotsTxt,
  analyzeSitemapXml,
  siteFileFindings
} = require('../analyzer-helpers.js');

// --- Accessibility context ------------------------------------------------

test('accessibility context: static HTML site detects web UI, stack, and host', () => {
  const context = detectAccessibilityContext(
    ['index.html', 'styles.css', 'app.js', 'package.json', '.github/workflows/ci.yml', 'README.md'],
    { homepage: 'https://example.github.io/project/', language: 'JavaScript' }
  );
  assert.equal(context.applicability, 'web-ui');
  assert.ok(context.stack.includes('JavaScript/Node.js'));
  assert.ok(context.infrastructure.includes('GitHub Actions'));
  assert.ok(context.infrastructure.includes('GitHub Pages'));
  assert.ok(context.guidance.some((item) => /WCAG 2\.2 AA/.test(item)));
});

test('accessibility context: Drupal repository is treated as a web UI', () => {
  const context = detectAccessibilityContext(
    ['composer.json', 'web/modules/custom/example/example.info.yml', 'README.md'],
    { language: 'PHP' }
  );
  assert.equal(context.applicability, 'web-ui');
  assert.ok(context.stack.includes('Drupal'));
  assert.ok(context.stack.includes('PHP/Composer'));
});

test('accessibility context: documentation site without an app is docs-site', () => {
  const context = detectAccessibilityContext(
    ['docs/index.md', 'docs/guide.md', 'mkdocs.yml', 'README.md'],
    {}
  );
  assert.equal(context.applicability, 'docs-site');
  assert.ok(context.stack.includes('MkDocs'));
  assert.ok(context.guidance.some((item) => /rendered documentation/.test(item)));
});

test('accessibility context: CLI is not mistaken for a web UI', () => {
  const context = detectAccessibilityContext(
    ['cli/index.js', 'bin/run.js', 'package.json', 'README.md'],
    {}
  );
  assert.equal(context.applicability, 'cli');
  assert.ok(context.guidance.some((item) => /plain-text output/.test(item)));
});

test('accessibility context: library with README stays a library, not a docs site', () => {
  const context = detectAccessibilityContext(
    ['package.json', 'src/index.js', 'README.md'],
    {}
  );
  assert.equal(context.applicability, 'library');
});

test('accessibility context: unknown repository gets honest guidance', () => {
  const context = detectAccessibilityContext(['.gitignore'], {});
  assert.equal(context.applicability, 'unknown');
  assert.ok(context.guidance.some((item) => /State whether this repository has any user-facing UI/.test(item)));
});

// --- README topic suggestions --------------------------------------------

test('topics: suggests canonical topics from README keywords', () => {
  const readme = [
    '# Example',
    'This project improves accessibility and tracks WCAG 2.2 conformance.',
    'It runs in GitHub Actions and is published with GitHub Pages.',
    'Written in JavaScript, with examples in Markdown.'
  ].join('\n');
  const topics = suggestTopicsFromReadme(readme, []);
  assert.ok(topics.includes('accessibility'));
  assert.ok(topics.includes('wcag'));
  assert.ok(topics.includes('github-actions'));
  assert.ok(topics.includes('github-pages'));
  assert.ok(topics.includes('javascript'));
  assert.ok(topics.length <= 5);
});

test('topics: existing topics are not suggested again, case-insensitively', () => {
  const readme = 'Accessibility and JavaScript and Python.';
  const topics = suggestTopicsFromReadme(readme, ['Accessibility', '#javascript']);
  assert.deepEqual(topics, ['python']);
});

test('topics: code blocks, URLs, and HTML do not create suggestions', () => {
  const readme = [
    '# Example',
    '```',
    'docker run --rm image',
    '```',
    'See https://example.com/react for a link.',
    '<div data-framework="angular"></div>',
    'This is a plain project.'
  ].join('\n');
  assert.deepEqual(suggestTopicsFromReadme(readme, []), []);
});

test('topics: empty or invalid README returns an empty list', () => {
  assert.deepEqual(suggestTopicsFromReadme('', []), []);
  assert.deepEqual(suggestTopicsFromReadme(null, []), []);
});

test('topics: repository language is a low-priority fallback only', () => {
  const topics = suggestTopicsFromReadme('A tiny project.', [], { language: 'Python' });
  assert.deepEqual(topics, ['python']);
});

test('markdown instruction: explicitly requests GitHub Flavored Markdown', () => {
  assert.match(GITHUB_MARKDOWN_INSTRUCTION, /GitHub Flavored Markdown/);
  assert.match(GITHUB_MARKDOWN_INSTRUCTION, /level-1 heading/);
});

// --- Result sorting ------------------------------------------------------

function result(repository, pushedAt, maturity = 'high', findings = []) {
  return { repository, pushed_at: pushedAt, maturity_level: maturity, findings };
}

test('sort: updated mode orders newest first and falls back to name', () => {
  const results = [
    result('b/repo', '2026-01-01T00:00:00Z'),
    result('a/repo', '2026-03-01T00:00:00Z'),
    result('c/repo', null)
  ];
  const sorted = sortResults(results, 'updated');
  assert.deepEqual(sorted.map((item) => item.repository), ['a/repo', 'b/repo', 'c/repo']);
  assert.deepEqual(results.map((item) => item.repository), ['b/repo', 'a/repo', 'c/repo'], 'input is not mutated');
});

test('sort: name mode is case-insensitive alphabetical', () => {
  const sorted = sortResults([
    result('Zeta/repo', null),
    result('alpha/repo', null),
    result('Beta/repo', null)
  ], 'name');
  assert.deepEqual(sorted.map((item) => item.repository), ['alpha/repo', 'Beta/repo', 'Zeta/repo']);
});

test('sort: maturity mode puts low maturity first', () => {
  const sorted = sortResults([
    result('a/repo', null, 'high'),
    result('b/repo', null, 'low'),
    result('c/repo', null, 'medium')
  ], 'maturity');
  assert.deepEqual(sorted.map((item) => item.maturity_level), ['low', 'medium', 'high']);
});

test('sort: findings mode puts the most findings first', () => {
  const sorted = sortResults([
    result('a/repo', null, 'high', [1]),
    result('b/repo', null, 'high', [1, 2, 3]),
    result('c/repo', null, 'high', [1, 2])
  ], 'findings');
  assert.deepEqual(sorted.map((item) => item.repository), ['b/repo', 'c/repo', 'a/repo']);
});

test('sort: community mode uses contributors, then stars/forks, and missing values last', () => {
  const results = [
    { repository: 'a/repo', community: { stars: 100, forks: 10, watchers: 5, contributors: null } },
    { repository: 'b/repo', community: { stars: 10, forks: 100, watchers: 50, contributors: 3 } },
    { repository: 'c/repo', community: { stars: 1000, forks: 1, watchers: 1, contributors: null } },
    { repository: 'd/repo', community: { stars: 50, forks: 5, watchers: 5, contributors: 3 } }
  ];
  const sorted = sortResults(results, 'community');
  assert.deepEqual(sorted.map((item) => item.repository), ['d/repo', 'b/repo', 'c/repo', 'a/repo']);
});

test('sort: community mode is stable when community data is missing', () => {
  const sorted = sortResults([
    { repository: 'b/repo' },
    { repository: 'a/repo' }
  ], 'community');
  assert.deepEqual(sorted.map((item) => item.repository), ['a/repo', 'b/repo']);
});


test('community label: shows measured adoption context and labels it clearly', () => {
  const label = formatCommunity({ contributors: 174, stars: 2715, forks: 3070, watchers: 120 });
  assert.match(label, /174 contributors/);
  assert.match(label, /2,715 stars/);
  assert.match(label, /Not a maturity score/);
});

test('community label: omits missing values and returns empty when nothing is measured', () => {
  assert.equal(formatCommunity({ stars: 10, contributors: null }), 'Adoption context: 10 stars. Not a maturity score.');
  assert.equal(formatCommunity({}), '');
  assert.equal(formatCommunity(null), '');
});

test('community label: singular units read naturally', () => {
  assert.equal(formatCommunity({ stars: 1, forks: 1, watchers: 1, contributors: 1 }),
    'Adoption context: 1 contributor · 1 star · 1 fork · 1 watcher. Not a maturity score.');
});


// --- Deployed-page metadata and discoverability ---------------------------

const GOOD_PAGE = `<!doctype html>
<html lang="en">
<head>
  <title>Tune My Repos — repository governance</title>
  <meta name="description" content="Deterministic repository analysis.">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0969da">
  <link rel="canonical" href="https://example.test/">
  <meta property="og:title" content="Tune My Repos">
  <meta property="og:description" content="Repository governance">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <script type="application/ld+json">{"@type":"WebSite","name":"Tune My Repos"}</script>
</head>
<body><h1>Tune My Repos</h1><h2>Features</h2></body>
</html>`;

test('page metadata: reads titles, meta, icons, headings, and JSON-LD', () => {
  const metadata = analyzePageMetadata(GOOD_PAGE, 'https://example.test/');
  assert.equal(metadata.title, 'Tune My Repos — repository governance');
  assert.equal(metadata.description, 'Deterministic repository analysis.');
  assert.equal(metadata.canonical, 'https://example.test/');
  assert.equal(metadata.lang, 'en');
  assert.equal(metadata.viewport, 'width=device-width, initial-scale=1');
  assert.equal(metadata.hasIcon, true);
  assert.equal(metadata.hasSvgIcon, true);
  assert.equal(metadata.hasAppleTouchIcon, true);
  assert.equal(metadata.h1Count, 1);
  assert.equal(metadata.h2Count, 1);
  assert.equal(metadata.jsonLdCount, 1);
  assert.deepEqual(metadata.structuredDataTypes, ['WebSite']);
  assert.equal(seoAeoFindings(metadata, 'https://example.test/').length, 0);
});

test('page metadata: decodes entities in the title and content attributes', () => {
  const metadata = analyzePageMetadata(
    '<html lang="en"><head><title>A &amp; B</title><meta name="description" content="One &amp; two"></head><body><h1>A</h1></body></html>'
  );
  assert.equal(metadata.title, 'A & B');
  assert.equal(metadata.description, 'One & two');
});

test('page metadata: missing basics produce actionable findings', () => {
  const metadata = analyzePageMetadata(
    '<html><head><title></title></head><body><h1>One</h1><h1>Two</h1></body></html>',
    'https://example.test/'
  );
  const titles = seoAeoFindings(metadata, 'https://example.test/').map((finding) => finding.title);
  for (const title of [
    'Missing page title',
    'Missing meta description',
    'Missing canonical URL',
    'Missing html lang attribute',
    'Missing mobile viewport meta tag',
    'Missing favicon',
    'Missing Open Graph metadata',
    'Missing structured data (JSON-LD)',
    'Multiple H1 headings'
  ]) {
    assert.ok(titles.includes(title), `expected ${title} in ${titles.join(', ')}`);
  }
});

test('page metadata: noindex, raster-only icon, and invalid JSON-LD are reported', () => {
  const metadata = analyzePageMetadata(
    '<html lang="en"><head><title>T</title><meta name="description" content="D"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><link rel="canonical" href="https://example.test/"><link rel="icon" href="/favicon.png"><meta property="og:title" content="T"><script type="application/ld+json">{bad}</script></head><body><h1>H</h1></body></html>',
    'https://example.test/'
  );
  const titles = seoAeoFindings(metadata, 'https://example.test/').map((finding) => finding.title);
  assert.ok(titles.includes('Page is marked noindex'));
  assert.ok(titles.includes('Missing SVG favicon'));
  assert.ok(titles.includes('Invalid JSON-LD'));
});

test('page metadata: an empty page is unknown rather than a false pass', () => {
  const metadata = analyzePageMetadata('', 'https://example.test/');
  assert.equal(metadata.title, '');
  assert.equal(metadata.hasIcon, false);
  assert.equal(metadata.h1Count, 0);
});


test('robots.txt: reads a sitemap reference and detects wildcard disallow', () => {
  const robots = analyzeRobotsTxt('User-agent: *\nAllow: /\nSitemap: https://example.test/sitemap.xml\n', 'https://example.test/robots.txt');
  assert.equal(robots.hasSitemap, true);
  assert.deepEqual(robots.sitemapUrls, ['https://example.test/sitemap.xml']);
  assert.equal(robots.disallowAll, false);

  const blocked = analyzeRobotsTxt('User-agent: *\nDisallow: /\n', 'https://example.test/robots.txt');
  assert.equal(blocked.disallowAll, true);
});

test('sitemap.xml: counts URL entries and rejects an invalid root', () => {
  const sitemap = analyzeSitemapXml('<urlset><url><loc>https://example.test/</loc></url></urlset>', 'https://example.test/sitemap.xml');
  assert.equal(sitemap.valid, true);
  assert.equal(sitemap.urlCount, 1);
  const invalid = analyzeSitemapXml('<html></html>', 'https://example.test/sitemap.xml');
  assert.equal(invalid.valid, false);
});

test('site-file findings: missing robots.txt and sitemap.xml are reported', () => {
  const findings = siteFileFindings({ robots: null, sitemap: null }, 'https://example.test/', {
    robotsUrl: 'https://example.test/robots.txt',
    sitemapUrl: 'https://example.test/sitemap.xml'
  });
  const titles = findings.map((finding) => finding.title);
  assert.ok(titles.includes('Missing robots.txt'));
  assert.ok(titles.includes('Missing sitemap.xml'));
});

test('site-file findings: a wildcard disallow is important, not merely missing', () => {
  const robots = analyzeRobotsTxt('User-agent: *\nDisallow: /\n', 'https://example.test/robots.txt');
  const findings = siteFileFindings({ robots, sitemap: analyzeSitemapXml('<urlset><url><loc>https://example.test/</loc></url></urlset>') }, 'https://example.test/', {
    robotsUrl: 'https://example.test/robots.txt',
    sitemapUrl: 'https://example.test/sitemap.xml'
  });
  assert.ok(findings.some((finding) => finding.title === 'robots.txt blocks all crawling'));
});

test('site-file findings: a present sitemap with no URLs is reported', () => {
  const robots = analyzeRobotsTxt('User-agent: *\nSitemap: https://example.test/sitemap.xml\n');
  const sitemap = analyzeSitemapXml('<urlset></urlset>', 'https://example.test/sitemap.xml');
  const findings = siteFileFindings({ robots, sitemap }, 'https://example.test/', {
    robotsUrl: 'https://example.test/robots.txt',
    sitemapUrl: 'https://example.test/sitemap.xml'
  });
  assert.ok(findings.some((finding) => finding.title === 'Sitemap has no URLs'));
});

test('site-file findings: an unavailable sitemap check is unknown, not missing or a crash', () => {
  const findings = siteFileFindings({ robots: undefined, sitemap: undefined }, 'https://example.test/', {
    robotsUrl: 'https://example.test/robots.txt',
    sitemapUrl: 'https://example.test/sitemap.xml'
  });
  assert.deepEqual(findings, []);
});
