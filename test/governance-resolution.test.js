const test = require('node:test');
const assert = require('node:assert/strict');

const governance = require('../governance-resolution.js');
const { GOVERNANCE_SPECS: specs } = governance;

function org(files = [], overrides = {}) {
  return {
    status: 'available',
    public: true,
    default_branch: 'main',
    repository_url: 'https://github.com/example/.github',
    files,
    ...overrides
  };
}

test('governance: the canonical root file is present and recognized alternates are distinct', () => {
  const present = governance.resolveGovernanceFile({
    spec: specs.contributing,
    files: ['CONTRIBUTING.md'],
    orgContext: false
  });
  assert.equal(present.status, 'present');
  assert.equal(present.source_kind, 'repository');

  for (const path of ['.github/CONTRIBUTING.md', 'docs/CONTRIBUTING.md', 'CONTRIBUTING.rst']) {
    const alternate = governance.resolveGovernanceFile({
      spec: specs.contributing,
      files: [path],
      orgContext: false
    });
    assert.equal(alternate.status, 'alternate-location', path);
    assert.equal(alternate.path, path);
  }
});

test('governance: organization license is never inherited and does not satisfy the repository check', () => {
  const license = governance.resolveGovernanceFile({
    spec: specs.license,
    files: ['README.md'],
    orgContext: org(['LICENSE'])
  });
  assert.equal(license.status, 'not-found');
  assert.notEqual(license.status, 'inherited');
  assert.ok(license.limitations.some((line) => /does not inherit/.test(line)));
  assert.equal(governance.findInheritedFile(specs.license, org(['LICENSE'])).status, 'not-eligible');
});

test('governance: SUSTAINABILITY.md, CHANGELOG.md and arbitrary files are not inherited', () => {
  for (const [spec, orgFile] of [
    [specs.sustainability, 'SUSTAINABILITY.md'],
    [specs.changelog, 'CHANGELOG.md'],
    [specs.contributing, 'RANDOM_POLICY.md']
  ]) {
    const result = governance.resolveGovernanceFile({
      spec,
      files: ['README.md'],
      orgContext: org([orgFile])
    });
    assert.equal(result.status, 'not-found', spec.id);
    assert.notEqual(result.status, 'inherited');
  }
});

test('governance: supported organization defaults are inherited from the allowlisted public .github repository', () => {
  for (const [spec, file] of [
    [specs.contributing, 'CONTRIBUTING.md'],
    [specs.code_of_conduct, '.github/CODE_OF_CONDUCT.md'],
    [specs.security, 'docs/SECURITY.md'],
    [specs.accessibility, 'ACCESSIBILITY.md']
  ]) {
    const result = governance.resolveGovernanceFile({
      spec,
      files: ['README.md'],
      orgContext: org([file])
    });
    assert.equal(result.status, 'inherited', spec.id);
    assert.equal(result.source_kind, 'organization');
    assert.equal(result.verified_on, '2026-12-19');
    assert.match(result.source_url, /example\/\.github\/blob\/main/);
    assert.ok(result.limitations.some((line) => /not present in this repository clone/.test(line)));
  }
});

test('governance: a private organization .github repository cannot supply inherited defaults', () => {
  const result = governance.resolveGovernanceFile({
    spec: specs.security,
    files: ['README.md'],
    orgContext: org(['SECURITY.md'], { public: false })
  });
  assert.equal(result.status, 'not-found');
  assert.ok(result.limitations.some((line) => /not public/.test(line)));
});

test('governance: linked external guidance is neither a repository file nor inherited', () => {
  const readme = [
    '# Project',
    '',
    'See the [contributing guide](https://example.org/community/contributing) before opening a PR.'
  ].join('\n');
  const result = governance.resolveGovernanceFile({
    spec: specs.contributing,
    files: ['README.md'],
    orgContext: false,
    readmeText: readme
  });
  assert.equal(result.status, 'linked-external');
  assert.equal(result.source_kind, 'documentation-link');
  assert.equal(result.links[0].url, 'https://example.org/community/contributing');
});

test('governance: links inside code blocks and unsafe URLs are not external guidance', () => {
  const readme = [
    '```md',
    'See the [contributing guide](https://example.org/contributing).',
    '```',
    '',
    'See the [contributing guide](http://127.0.0.1/contributing).'
  ].join('\n');
  assert.equal(
    governance.resolveGovernanceFile({
      spec: specs.contributing,
      files: ['README.md'],
      orgContext: false,
      readmeText: readme
    }).status,
    'not-found'
  );
  assert.equal(governance.safeExternalUrl('http://localhost/contributing'), false);
  assert.equal(governance.safeExternalUrl('https://user:secret@example.org/contributing'), false);
});

test('governance: a general security mention next to a project link is not a security policy', () => {
  const readme = [
    '## Similar approaches',
    '',
    'We used the [OpenSSF](https://openssf.org/) with a focus on security and their scorecards.'
  ].join('\n');
  assert.equal(
    governance.resolveGovernanceFile({
      spec: specs.security,
      files: ['README.md'],
      orgContext: false,
      readmeText: readme
    }).status,
    'not-found'
  );
});

test('governance: public URL validation rejects loopback, private, mapped and internal IPv6/IPv4 hosts', () => {
  const rejected = [
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fd00::1]/',
    'http://[fe80::1]/',
    'http://0.0.0.0/',
    'http://100.64.0.1/',
    'http://172.31.1.1/',
    'http://169.254.169.254/',
    'http://localhost./',
    'http://metadata.google.internal/',
    'http://intranet/'
  ];
  for (const url of rejected) {
    assert.equal(governance.safeExternalUrl(url), false, url);
  }
  assert.equal(governance.safeExternalUrl('https://example.org/policy'), true);
  assert.equal(governance.safeExternalUrl('http://[2606:4700:4700::1111]/'), true);
});

test('governance: verified absence, not checked and lookup failure are different outcomes', () => {
  const absent = governance.resolveGovernanceFile({
    spec: specs.security, files: ['README.md'], orgContext: org([])
  });
  assert.equal(absent.status, 'not-found');

  const notChecked = governance.resolveGovernanceFile({
    spec: specs.security, files: ['README.md'], orgContext: { status: 'not-checked' }
  });
  assert.equal(notChecked.status, 'not-checked');

  const failed = governance.resolveGovernanceFile({
    spec: specs.security, files: ['README.md'], orgContext: { status: 'lookup-failed' }
  });
  assert.equal(failed.status, 'lookup-failed');

  assert.equal(governance.stateForObservation(absent), 'measured');
  assert.equal(governance.stateForObservation(notChecked), 'not-measured');
  assert.equal(governance.stateForObservation(failed), 'collection-error');
});

test('governance: a truncated organization tree cannot establish absence', () => {
  const result = governance.resolveGovernanceFile({
    spec: specs.security,
    files: ['README.md'],
    orgContext: org([], { truncated: true })
  });
  assert.equal(result.status, 'not-checked');
  assert.match(result.explanation, /truncated/);
});

test('governance: the allowlist includes the checked GitHub documentation source and excludes licenses', () => {
  assert.ok(governance.INHERITABLE_FILE_TYPES.includes('ACCESSIBILITY.md'));
  assert.ok(governance.INHERITABLE_FILE_TYPES.includes('CONTRIBUTING.md'));
  assert.equal(governance.INHERITABLE_FILE_TYPES.includes('LICENSE'), false);
  assert.equal(governance.INHERITABLE_FILE_TYPES.includes('SUSTAINABILITY.md'), false);
  assert.equal(governance.INHERITABLE_FILE_TYPES.includes('CHANGELOG.md'), false);
  assert.match(governance.GITHUB_DOCS_URL, /creating-a-default-community-health-file/);
});
