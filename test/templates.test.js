const test = require('node:test');
const assert = require('node:assert/strict');

const { buildTemplate } = require('../templates.js');

const result = {
  repository: 'example/project',
  default_branch: 'main',
  repository_meta: {
    description: 'A small example project.',
    license: 'MIT',
    language: 'JavaScript',
    topics: ['example']
  }
};

const accessibilityContext = {
  applicability: 'web-ui',
  stack: ['Static HTML', 'JavaScript/Node.js'],
  infrastructure: ['GitHub Pages', 'GitHub Actions'],
  guidance: ['Test keyboard operation.']
};

test('templates: CONTRIBUTING uses the repository name, branch, and TODOs', () => {
  const template = buildTemplate({ title: 'Missing CONTRIBUTING.md' }, result);
  assert.equal(template.filename, 'CONTRIBUTING.md');
  assert.match(template.content, /^# Contributing to project/m);
  assert.match(template.content, /`main`/);
  assert.match(template.content, /TODO:/);
  assert.match(template.content, /CODE_OF_CONDUCT\.md/);
});

test('templates: SECURITY uses private reporting and invents no email address', () => {
  const template = buildTemplate({ title: 'Missing SECURITY.md' }, result);
  assert.equal(template.filename, 'SECURITY.md');
  assert.match(template.content, /GitHub private vulnerability reporting/);
  assert.doesNotMatch(template.content, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  assert.match(template.content, /TODO:/);
});

test('templates: CODE_OF_CONDUCT adopts Contributor Covenant with a contact TODO', () => {
  const template = buildTemplate({ title: 'Missing CODE_OF_CONDUCT.md' }, result);
  assert.equal(template.filename, 'CODE_OF_CONDUCT.md');
  assert.match(template.content, /Contributor Covenant, version 2\.1/);
  assert.match(template.content, /private reporting channel/);
  assert.doesNotMatch(template.content, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
});

test('templates: README uses the description, license, and AI disclosure prompt', () => {
  const template = buildTemplate({ title: 'Missing README' }, result);
  assert.equal(template.filename, 'README.md');
  assert.match(template.content, /A small example project\./);
  assert.match(template.content, /MIT/);
  assert.match(template.content, /## AI Disclosure/);
  assert.match(template.content, /TODO:/);
});

test('templates: CHANGELOG is safe to use before any release exists', () => {
  const template = buildTemplate({ title: 'Missing CHANGELOG.txt' }, result);
  assert.equal(template.filename, 'CHANGELOG.txt');
  assert.match(template.content, /## Unreleased/);
  assert.match(template.content, /TODO:/);
  assert.doesNotMatch(template.content, /\b\d+\.\d+\.\d+\b/);
});

test('templates: SUSTAINABILITY keeps boundaries separate and invents no totals', () => {
  const template = buildTemplate({ title: 'Missing SUSTAINABILITY.md' }, result);
  assert.equal(template.filename, 'SUSTAINABILITY.md');
  assert.match(template.content, /Measurement boundaries/);
  assert.match(template.content, /do not add or average/);
  assert.doesNotMatch(template.content, /\bkg\s*CO2|\btonnes\b|\b\d+%/i);
});

test('templates: ACCESSIBILITY uses the detected context and avoids a conformance claim', () => {
  const template = buildTemplate({ title: 'Missing ACCESSIBILITY.md', accessibility_context: accessibilityContext }, result);
  assert.equal(template.filename, 'ACCESSIBILITY.md');
  assert.match(template.content, /web-ui/);
  assert.match(template.content, /Static HTML/);
  assert.match(template.content, /not a claim of conformance/i);
  assert.match(template.content, /TODO:/);
});

test('templates: pull request and issue templates are provided', () => {
  const pr = buildTemplate({ title: 'Missing pull request template' }, result);
  assert.equal(pr.filename, '.github/PULL_REQUEST_TEMPLATE.md');
  assert.match(pr.content, /## Testing/);
  const issue = buildTemplate({ title: 'Missing issue templates' }, result);
  assert.equal(issue.filename, '.github/ISSUE_TEMPLATE/bug_report.md');
  assert.match(issue.content, /name: Bug report/);
});

test('templates: legal or non-templatable findings return null', () => {
  assert.equal(buildTemplate({ title: 'Missing LICENSE' }, result), null);
  assert.equal(buildTemplate({ title: 'Missing repository topics' }, result), null);
  assert.equal(buildTemplate(null, result), null);
});
