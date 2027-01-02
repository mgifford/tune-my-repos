# Accessibility

This project targets WCAG 2.2 AA for its own pages. This file says where accessibility is checked. It does not claim conformance.

## Where the shared site check lives

The code is in this repository, in [`.github/actions/site-check`](.github/actions/site-check/). Other repositories do not copy it. Each has a small workflow that calls it at a fixed commit, so a change here reaches them only when they update that commit.

| Repository | Workflow | Job to look for |
| --- | --- | --- |
| tune-my-repos | [`site-check.yml`](.github/workflows/site-check.yml) | Site check |
| [open-scans](https://github.com/mgifford/open-scans) | [`site-check.yml`](https://github.com/mgifford/open-scans/blob/main/.github/workflows/site-check.yml) | Site check |
| [ACCESSIBILITY.md](https://github.com/mgifford/ACCESSIBILITY.md) | [`site-check.yml`](https://github.com/mgifford/ACCESSIBILITY.md/blob/main/.github/workflows/site-check.yml) | Site check |
| [ox.ca](https://github.com/mgifford/ox.ca) | [`quality.yml`](https://github.com/mgifford/ox.ca/blob/main/.github/workflows/quality.yml) | quality |
| [STYLES.md](https://github.com/mgifford/STYLES.md) | [`accessibility-scan.yml`](https://github.com/mgifford/STYLES.md/blob/main/.github/workflows/accessibility-scan.yml) | Site check |
| [SUSTAINABILITY.md](https://github.com/mgifford/SUSTAINABILITY.md) | [`ci.yml`](https://github.com/mgifford/SUSTAINABILITY.md/blob/main/.github/workflows/ci.yml) | jekyll-build-check |
| [accessible-buildings](https://github.com/mgifford/accessible-buildings) | [`accessibility.yml`](https://github.com/mgifford/accessible-buildings/blob/main/.github/workflows/accessibility.yml) | Site check |
| [OpenWealth](https://github.com/mgifford/OpenWealth) | [`accessibility-scan.yml`](https://github.com/mgifford/OpenWealth/blob/main/.github/workflows/accessibility-scan.yml) | Site check |
| [We4Authors](https://github.com/mgifford/We4Authors) | [`quality-checks.yml`](https://github.com/mgifford/We4Authors/blob/main/.github/workflows/quality-checks.yml) | build-and-test |
| [a11y-svg](https://github.com/mgifford/a11y-svg) | [`quality.yml`](https://github.com/mgifford/a11y-svg/blob/main/.github/workflows/quality.yml) | Site check |
| [inclusive-emergency-readiness](https://github.com/mgifford/inclusive-emergency-readiness) | [`accessibility-test.yml`](https://github.com/mgifford/inclusive-emergency-readiness/blob/main/.github/workflows/accessibility-test.yml) | Site check |
| [top-task-finder](https://github.com/mgifford/top-task-finder) | [`site-check.yml`](https://github.com/mgifford/top-task-finder/blob/main/.github/workflows/site-check.yml) | Site check |
| [pdf-crawler](https://github.com/mgifford/pdf-crawler) | [`site-check.yml`](https://github.com/mgifford/pdf-crawler/blob/main/.github/workflows/site-check.yml) | Site check |

[contrast-plus](https://github.com/mgifford/contrast-plus/blob/main/ACCESSIBILITY.md) does not use the shared check. It has its own Playwright and axe-core tests, which also cover interactive states.

When a repository starts or stops using the check, update this table.

## Where to find the results

1. Open a pull request and go to its **Checks** tab.
2. Select the job named in the table.
3. Read the job summary. It lists new problems, problems already on the live site, and results that need a person.

The [Tune My Repos dashboard](https://mgifford.github.io/tune-my-repos/) does not show these results.

## What the check does

It loads pages of the built site in Chrome, in light and dark mode, and compares them with the live site. A repository can also turn on checks with `prefers-contrast: more` or `less`, and make axe-core best-practice rules block. This repository uses all three.

- **Fails on new problems:** axe-core failures for WCAG 2.2 A and AA rules, text below AAA contrast when a visitor asks for more contrast, JavaScript errors, missing files, and broken internal links.
- **Recommends:** adding `prefers-contrast: more` where a site does not support it.
- **Lists for a person to review:** results axe-core could not decide, and pages that scroll sideways at 320 CSS pixels.
- **Does not test:** keyboard use, focus, open menus, form errors, forced colours, or assistive technology. The [guide](docs/SITE-CHECK.md#what-it-cannot-catch) has the full list.

A failed check stops a merge only if the repository makes it a required check. A pass does not show WCAG conformance.

## Other checks in this repository

- [`accessibility.yml`](.github/workflows/accessibility.yml) scans the published home page after each push to `main` and once a month, and files issues for what it finds.
- [`real-contrast.yml`](.github/workflows/real-contrast.yml) opens the live sites with the real Windows and macOS contrast settings, in Chrome, Edge, Firefox and Safari. Start it by hand. See the [guide](docs/REAL-CONTRAST.md).
- `npm run browser:regressions` checks the loading state with axe-core in light and dark mode, with no contrast preference, more and less. It also runs in the site check workflow.

## Contrast

The pages follow the visitor's contrast setting, in light and dark mode:

| Setting | Text contrast |
| --- | --- |
| No preference | WCAG 2.2 AA |
| `prefers-contrast: more` | WCAG 2.2 AAA |
| `prefers-contrast: less` | Softer colours, never below AA |

The colours are custom properties at the top of `styles.css`, changed for each setting near the end. `test/contrast-tokens.test.js` checks every text and background pair in all six modes. Add new pairs there.

## Add the check to another repository

Follow the [site check guide](docs/SITE-CHECK.md), then add the repository to the table above.

## Report a barrier

[Open an issue](https://github.com/mgifford/tune-my-repos/issues). Say which page, what you expected, what happened, and which browser and assistive technology you used.
