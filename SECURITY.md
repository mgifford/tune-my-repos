# Security Policy

## Supported versions

This project is a static website deployed from the `main` branch. It does not
publish versioned releases or a package. Security fixes land on `main` and are
deployed by GitHub Pages; there is no long-term support branch.

## Reporting a vulnerability

**Use GitHub private vulnerability reporting.** Open the repository's
**Security** tab and choose **Report a vulnerability**. That channel is private
between the reporter and the maintainer.

No public security email address is published for this repository. Do not open
a public issue containing exploit details, credentials, or private repository
names. If private reporting is not visible, open a minimal issue asking the
maintainer to enable a private channel, without including the vulnerability
details.

## What to include

- The affected page, script, workflow, or file
- The commit SHA or date you tested
- Browser and operating system, when relevant
- Clear reproduction steps and the observed impact
- Whether the issue requires a GitHub token or a specific permission

Never include a live access token, a private repository name, or personal data
in a report. If you believe a token was exposed, revoke it first and then report
the exposure.

## Scope

In scope:

- The published pages (`index.html`, `maintenance.html`, `resources.html`) and
  the client-side JavaScript they load
- `analyzer.js`, `analyzer-helpers.js`, `app.js`, `cache.js`,
  `repo-cache.cjs`, and `env-loader.js`
- The deterministic scripts under `policy/` and `scripts/`
- GitHub Actions workflows and the `site-check` composite action
- Token handling in local development

Out of scope:

- Vulnerabilities in GitHub itself, GitHub Pages, or third-party actions.
  Report those to the upstream project.
- Testing against accounts, repositories, or data you do not own or have
  permission to test.
- Volumetric denial-of-service testing against GitHub Pages or the GitHub API.

## Safe research expectations

Good-faith research is welcome. Do not access other people's data, do not
persist beyond what is needed to demonstrate the issue, and do not publicly
disclose an unresolved vulnerability before the maintainer has had a reasonable
chance to respond.

## Local token handling

- `.env` and `config.js` are local-development files and must never be
  committed. The published site has no sign-in.
- Use a fine-grained, read-only token where possible.
- When serving the site locally, bind the static server to loopback
  (`python3 -m http.server 8000 --bind 127.0.0.1`) so `.env` is not exposed to
  the local network.
- If a token is committed or published, revoke it immediately.

## Response

Reports are reviewed on a best-effort basis. There is no guaranteed response
time or remediation deadline. The maintainer will confirm receipt through the
private report and explain the next step when possible.

## Related documents

- [AGENTS.md](AGENTS.md) — governance and review rules
- [README.md](README.md) — setup, scope, and AI disclosure
- [SUSTAINABILITY.md](SUSTAINABILITY.md) — resource-use policy

Last reviewed: 2026-12-11.
