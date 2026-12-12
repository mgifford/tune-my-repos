/**
 * Deterministic starter-file templates.
 *
 * These are intentionally plain-text/Markdown building blocks, not an AI
 * feature. They use only repository facts already in the analysis result and
 * keep TODO markers where a human must verify a command, contact, or claim.
 * The same content is used by the "Copy starter file" button and as the base
 * for the optional AI prompt.
 */

(function (root, factory) {
  const templates = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = templates;
  } else {
    root.Templates = templates;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function context(result, finding) {
    const repository = result?.repository || 'this repository';
    const meta = result?.repository_meta || {};
    const accessibility = finding?.accessibility_context || {};
    return {
      repository,
      name: repository.split('/').filter(Boolean).pop() || repository,
      branch: result?.default_branch || meta.default_branch || 'main',
      description: (meta.description || '').trim(),
      homepage: (meta.homepage || '').trim(),
      license: (meta.license || '').trim(),
      language: (meta.language || '').trim(),
      topics: Array.isArray(meta.topics) ? meta.topics : [],
      applicability: accessibility.applicability || 'unknown',
      stack: (accessibility.stack || []).join(', ') || (meta.language || 'the project stack'),
      infrastructure: (accessibility.infrastructure || []).join(', ') || 'not detected'
    };
  }

  function todo(label) {
    return `TODO: ${label}`;
  }

  function contributing(c) {
    return `# Contributing to ${c.name}

Thanks for taking the time to contribute. This file is a starter: replace every
TODO with the command or channel this project actually uses.

## Before you start

- Read the [README](README.md) and the code of conduct.
- Search existing issues and pull requests before opening a new one.
- Keep each pull request focused on one change.

## Development setup

${todo('add the exact setup commands for this project (runtime, package manager, environment variables).')}

This repository is detected as **${c.applicability}** with this stack:
**${c.stack}**. Update this sentence if that is not accurate.

## Tests

${todo('add the exact test command, and say whether a single test can be run.')}

Before opening a pull request, run the tests and any lint or type checks that
apply to the project. A pull request should not be merged with a failing test.

## Pull requests

- Target the \`${c.branch}\` branch.
- Explain what changed, why it changed, and how it was tested.
- Add or update tests for behavior changes.
- Update the README or CHANGELOG when behaviour, setup, or public usage changes.
- Keep unrelated formatting changes out of a functional pull request.

## Reporting issues

${todo('describe the bug-report and feature-request channels, and what information to include.')}

## Accessibility

Contributions from people with disabilities are welcome. If a change affects
the user interface or documentation, note the accessibility checks you ran in
the pull request.

## Code of conduct

Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
`;
  }

  function codeOfConduct(c) {
    return `# Code of Conduct

## Our commitment

${c.name} is committed to a welcoming, harassment-free experience for everyone,
regardless of age, body size, visible or invisible disability, ethnicity, sex
characteristics, gender identity and expression, level of experience,
education, socio-economic status, nationality, personal appearance, race,
religion, or sexual identity and orientation.

## Our standard

This project adopts the **Contributor Covenant, version 2.1** as its code of
conduct. The full text, including expected and unacceptable behavior, is
available at:

https://www.contributor-covenant.org/version/2/1/code_of_conduct/

## Scope

This code applies in project spaces and when an individual is officially
representing the project in public spaces.

## Enforcement

${todo('add a private reporting channel. Do not publish an email address unless the maintainer agrees to it.')}

Reports will be reviewed promptly and fairly. Maintainers will respect the
privacy and safety of the reporter.

## Attribution

This code of conduct adopts the Contributor Covenant, version 2.1, available at
https://www.contributor-covenant.org/version/2/1/code_of_conduct/.
`;
  }

  function security(c) {
    return `# Security Policy

## Supported versions

${todo('state which versions receive security fixes. If the project has no versioned releases, say so explicitly.')}

## Reporting a vulnerability

Use **GitHub private vulnerability reporting** on the repository's Security tab.
Do not open a public issue containing exploit details, credentials, or private
data.

${todo('add a security email only if the maintainer has agreed to publish one. Otherwise state that GitHub private reporting is the supported channel.')}

## What to include

- The affected page, script, workflow, or file
- The commit SHA or date tested
- Clear reproduction steps and the observed impact
- Browser and operating system, when relevant
- Whether a token or a specific permission is required

Never include a live token, a private repository name, or personal data. If a
token was exposed, revoke it first and then report the exposure.

## Scope

${todo('list the code, workflows, and deployment surfaces that are in scope, and what is out of scope.')}

## Response

Reports are reviewed on a best-effort basis. ${todo('state the response expectations, or say that no response-time guarantee is made.')}

## Related documents

- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- [CONTRIBUTING.md](CONTRIBUTING.md)
- [SUSTAINABILITY.md](SUSTAINABILITY.md)
`;
  }

  function readme(c) {
    return `# ${c.name}

${c.description || todo('write one sentence that says what this project does.')}

## Purpose

${todo('explain why this project exists and the problem it solves.')}

## Intended audience

${todo('say who this is for (for example maintainers, contributors, or users of a specific platform).')}

## Scope

${todo('state whether this is internal, inner source, or redistributed open source, and what is out of scope.')}

## Getting started

${todo('add install, configuration, and first-run commands that have been checked against this repository.')}

## Usage

${todo('add the shortest useful usage example. Do not invent commands or features.')}

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Testing

${todo('add the exact test command and any manual checks.')}

## License

${c.license ? c.license : todo('state the license and link to the LICENSE file.')}

## AI Disclosure

${todo('list the AI tools used to build this project and what each was used for. State whether any AI runs at runtime or in the browser. If none is used, say so explicitly.')}
`;
  }

  function changelog(c) {
    return `# Changelog for ${c.name}

## Unreleased

### Added

- TODO: describe the first user-visible addition. Do not invent a version or date.

### Changed

- TODO: describe a behavior or dependency change.

### Fixed

- TODO: describe a bug fix and how it was tested.

### Security

- TODO: describe a security-relevant change without disclosing an unpatched vulnerability.
`;
  }

  function sustainability(c) {
    return `# SUSTAINABILITY.md

> Resource-use policy for ${c.name}. This is a starting point, not a measured
> sustainability score.

## Scope

Applies to the code, documentation, workflows, dependencies, and deployment of
this repository.

## Ownership

${todo('name the owner and the review cadence.')}

## Measurement boundaries

Keep these separate and do not add or average them:

- local process energy (optional measurement);
- CI/CD runtime;
- API or network request counts;
- remote AI inference, only when a model is actually called.

## Change checklist

- Is this change needed at all? What is the simplest implementation?
- Does it add a dependency, external script, font, or service? Why?
- Does it increase page weight, request count, or CI runtime?
- Does it add AI inference at runtime? If so, disclose and review it.
- Are cached data and conditional requests used correctly?

## Known limitations

${todo('list what is not measured and what remains uncertain. Do not fill gaps with zero.')}

## AI disclosure

${todo('state whether AI runs at runtime, and list AI-assisted development tools.')}
`;
  }

  function accessibility(c) {
    return `# Accessibility

## Target

WCAG 2.2 Level AA is the target. This is a target, not a claim of conformance.

## Scope

Detected context: **${c.applicability}**; stack: **${c.stack}**; infrastructure:
**${c.infrastructure}**. ${todo('confirm the scope and list any pages, generated content, or third-party content that are out of scope.')}

## Conformance status

${todo('record target, partial, or unknown. Do not claim conformance that was not tested.')}

## Testing

- Keyboard-only operation and visible focus.
- Zoom/reflow at 200% and a 320 CSS-pixel viewport.
- At least one screen reader (NVDA, JAWS, VoiceOver, or Orca).
- Light, dark, and forced-colors modes.
- Automated checks (for example axe), including any incomplete results.

${todo('record who tested, on which commit, and what remains untested.')}

## Known limitations

${todo('list the barriers that are known and not yet fixed.')}

## Reporting a barrier

${todo('add the reporting channel and what information helps reproduce the barrier.')}
`;
  }

  function pullRequest(c) {
    return `## What changed

${todo('summarize the change in one or two sentences.')}

## Why

${todo('explain the user or maintenance problem this solves.')}

## Testing

- [ ] ${todo('list the exact test command and result.')}
- [ ] Manual checks: ${todo('list them, or say none.')}

## Accessibility

- [ ] Keyboard and focus checked (if the UI changed)
- [ ] Zoom/reflow checked (if the UI changed)
- [ ] No new accessibility barrier knowingly introduced

## Checklist

- [ ] Tests added or updated for behaviour changes
- [ ] Documentation updated
- [ ] No secrets, tokens, or private data included
`;
  }

  function issueTemplate(c) {
    return `---
name: Bug report
about: Report a reproducible problem
title: ""
labels: bug
assignees: ""
---

## What happened

${todo('describe the observed behavior.')}

## What you expected

${todo('describe the expected behavior.')}

## Steps to reproduce

1. ${todo('add the first step.')}

## Environment

- Version or commit:
- Browser, OS, or runtime:
- Relevant configuration (do not include secrets):

## Additional context

${todo('add logs, screenshots, or related issues, with private data removed.')}
`;
  }

  function buildTemplate(finding, result) {
    if (!finding || !finding.title) return null;
    const c = context(result, finding);
    const map = {
      'Missing CONTRIBUTING.md': { filename: 'CONTRIBUTING.md', content: contributing(c) },
      'Missing CODE_OF_CONDUCT.md': { filename: 'CODE_OF_CONDUCT.md', content: codeOfConduct(c) },
      'Missing SECURITY.md': { filename: 'SECURITY.md', content: security(c) },
      'Missing README': { filename: 'README.md', content: readme(c) },
      'Missing CHANGELOG.txt': { filename: 'CHANGELOG.txt', content: changelog(c) },
      'Missing CHANGELOG.md': { filename: 'CHANGELOG.txt', content: changelog(c) },
      'Missing SUSTAINABILITY.md': { filename: 'SUSTAINABILITY.md', content: sustainability(c) },
      'Missing ACCESSIBILITY.md': { filename: 'ACCESSIBILITY.md', content: accessibility(c) },
      'Missing pull request template': {
        filename: '.github/PULL_REQUEST_TEMPLATE.md',
        content: pullRequest(c)
      },
      'Missing issue templates': {
        filename: '.github/ISSUE_TEMPLATE/bug_report.md',
        content: issueTemplate(c)
      }
    };
    return map[finding.title] || null;
  }

  return { buildTemplate };
});
