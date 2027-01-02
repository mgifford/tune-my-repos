# Shared site check

The shared site check opens the pages of a static website in Chrome and fails a
pull request that adds new accessibility failures, JavaScript errors, missing
files or broken links. It is a GitHub Action, and any repository can use it.

It finds only some barriers. **A pass does not show WCAG conformance.** See
[What it cannot catch](#what-it-cannot-catch).

- Code: [`.github/actions/site-check`](../.github/actions/site-check/)
- Who uses it: [the table in ACCESSIBILITY.md](../ACCESSIBILITY.md#where-the-shared-site-check-lives)

## Add it to a repository

You need a folder of static files that contains the site's `index.html`. The
check does not build the site for you.

In the examples, replace `COMMIT_SHA` with the full ID of the newest commit in
[the action's history](https://github.com/mgifford/tune-my-repos/commits/main/.github/actions/site-check).

### Site with no build step

Save this as `.github/workflows/site-check.yml`:

```yaml
name: Site check

on:
  pull_request:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  site-check:
    name: Site check
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false

      - name: Check the site
        uses: mgifford/tune-my-repos/.github/actions/site-check@COMMIT_SHA
        with:
          pages: |
            /
            /about.html
          more-contrast: true
```

### Site with a build step

Build first, then point `site-dir` at the output. For a Jekyll site that GitHub
Pages builds, replace the last step above with:

```yaml
      - name: Build with Jekyll
        uses: actions/jekyll-build-pages@44a6e6beabd48582f863aeeb6cb2151cc1716697 # v1.0.13

      - name: Check the built site
        uses: mgifford/tune-my-repos/.github/actions/site-check@COMMIT_SHA
        with:
          site-dir: ./_site
          pages: |
            /
            /about/
          more-contrast: true
```

If the repository already has its own build, use that so the check sees what you
publish.

Both examples turn on `more-contrast`. If the site has styles for
`prefers-contrast: less`, add `less-contrast: true` too. Each setting adds two
page loads for each page, so leave out any the site has no styles for.

### Before you rely on it

1. **Prove it can fail.** On a test branch, add an image that does not exist and
   some very pale text to a checked page. The check should fail. Do not merge it.
2. **Choose pages by template.** One page for each layout finds more than ten
   pages that share one.
3. **Make it required only after it has passed on the default branch.** A
   required check that never runs blocks every merge. If the workflow uses
   `paths` filters, it does not run on every pull request, so do not require it.
4. **Record it.** Add the repository to
   [the table](../ACCESSIBILITY.md#where-the-shared-site-check-lives), and say in
   its own `ACCESSIBILITY.md` where the check runs.

## Settings

All are optional. Set them under `with:`.

| Setting | Default | What it does |
| --- | --- | --- |
| `site-dir` | `.` | Folder that holds the site, such as `_site` or `dist`. |
| `pages` | empty | Pages to check, as paths from the site root, separated by spaces or new lines. Empty means the home page plus pages it links to. |
| `max-pages` | `10` | Most pages to check when `pages` is empty. A `pages` list is always checked in full. |
| `base-path` | from the repository name | Path the site is served under, such as `/my-repo/`. It is `/` for an `owner.github.io` repository, or when `site-dir` has a `CNAME` file. |
| `live-url` | derived the same way | Live site to compare with. `none` turns the comparison off. |
| `axe-tags` | `wcag2a,wcag2aa,wcag21a,wcag21aa,wcag22aa` | axe rule tags that count as problems. Add `best-practice` to block on those rules too, keeping the others in the list. |
| `more-contrast` | `false` | `true` also runs axe in light and dark mode for people who ask their system for more contrast (`prefers-contrast: more`), and fails on new text below AAA contrast there. |
| `less-contrast` | `false` | `true` also runs axe in light and dark mode for people who ask for less contrast (`prefers-contrast: less`). AA contrast still applies. |
| `ignore-paths` | empty | Path prefixes to leave out of the automatic page list, link checks and missing-file checks, such as `/reports/`. |

## What it checks

It checks each page twice, in light mode and then in dark mode. With
`more-contrast: true` it checks both modes again with `prefers-contrast: more`,
and with `less-contrast: true` again with `prefers-contrast: less`. Use them when
the site has styles for those preferences, because such styles can break contrast
that is fine without them.

| Contrast preference | AA contrast (1.4.3) | AAA contrast (1.4.6) |
| --- | --- | --- |
| None | New failures block | Not checked |
| More | New failures block | New failures block |
| Less | New failures block | Not checked |

The summary also has a **Measured text contrast** table. For each mode it gives the
target, the lowest and highest ratio axe measured, how many text elements miss the
target, and how many axe could not measure. Use it to see whether AAA is reached
with more contrast, and whether contrast really drops with less. axe cannot
measure text over gradients or images, so check that text by hand.

Each mode starts as a first visit, with cookies and saved settings cleared, so a
site that saves its theme is still checked in every mode. If no text changes colour
in a mode, the summary says so. That is fine when the site has no styles for that
preference. If it does have them, the site is not following the system setting, and
the mode was not really tested.

Softer colours for `prefers-contrast: less` therefore have room down to 4.5:1, or
3:1 for large text, and no further.

**These fail the check when they are new:**

- axe failures for WCAG 2.0, 2.1 and 2.2 rules at levels A and AA
- axe best-practice failures, if `axe-tags` includes `best-practice`. They have
  their own heading, because they are not WCAG failures
- with `more-contrast: true`, text in those modes that meets AA contrast but not
  AAA, under
  [WCAG 1.4.6 Contrast (Enhanced)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-enhanced).
  Do not add `wcag2aaa` to `axe-tags` for this. It makes AAA contrast block in
  every mode and can turn on other AAA rules
- JavaScript errors, including errors a script writes to the console
- the site's own files that do not load
- broken links to pages on the same site

**These are listed but never fail the check:**

- results axe could not decide, which need a person to look
- a recommendation to support `prefers-contrast: more`, when no styles on a page
  respond to it. It says how much text meets AA but not AAA contrast by default, and
  which colours to start with. If only a script asks about it, or a stylesheet
  cannot be read, it asks a person to look. WCAG 2.2 A and AA do not
  require this support, but without it people who ask their system for more
  contrast get no help from the site. The check always looks for this, whatever
  the settings
- pages that scroll sideways at 320 CSS pixels, a possible barrier under
  [WCAG 1.4.10 Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow)
- files from other sites that do not load

## What counts as new

The check opens the same pages on the live site and compares. A problem that is
already live is listed as **Already on the live site** and does not fail. This
lets a repository start using the check before every old problem is fixed.

- For axe, it compares the number of elements that fail each rule, on each page,
  in each mode. More failures than the live site is new. If you fix one and add
  another for the same rule on the same page, the count is the same, so **the
  check does not notice**.
- If the live site cannot be reached, every problem counts as new.
- With `live-url: none`, every problem counts as new. Use this once a site is
  clean, or to see everything at once.

Old problems are still barriers. Fix the ones it lists.

## Read the results

Open the job from the pull request and read its summary. The first ten new
problems also appear as error messages on the run.

| Message | What to do |
| --- | --- |
| `Accessibility (axe) on /: color-contrast, dark mode, 3 element(s)` | Fix the elements. Look up the rule in the [axe rule list](https://dequeuniversity.com/rules/axe/). The example is one element only: for contrast, the lowest ratio found. |
| `light and dark mode` | The rule fails on the same number of elements in both modes. |
| `dark mode with more contrast` | The rule fails for people who use dark mode and ask for more contrast. Look for colours set under `prefers-contrast: more`. |
| `light mode with less contrast` | Colours set under `prefers-contrast: less` are too soft. Keep them at AA. |
| `Add support for prefers-contrast: more` | Add styles that raise text to AAA contrast and strengthen borders and focus outlines. Then set `more-contrast: true`, so the check tests them. |
| `Best practice (axe)` | Not a WCAG failure, but worth fixing. |
| `Text contrast below AAA` | Raise it to 7:1, or 4.5:1 for large text, under `prefers-contrast: more`. Record the exceptions you keep in `ACCESSIBILITY.md`. |
| `Accessibility (axe could not decide)` | Check by hand. Text over a gradient or image is a common cause. |
| `File failed to load` | Fix the path, or add the missing file. |
| `Broken internal link` | Fix the link. If you left a folder out of the checkout, use `ignore-paths`. |
| `The check could not run` | A setup problem. Check that Chrome is installed and the settings are right. |
| Every page and file returns 404 | `site-dir` or `base-path` is probably wrong. |

## Run it on your computer

You need Node.js and Google Chrome. Build your site first if it has a build step.

Get the tool and install its two packages:

```bash
git clone https://github.com/mgifford/tune-my-repos.git
```

```bash
npm ci --ignore-scripts --prefix tune-my-repos/.github/actions/site-check
```

Then run it, changing the first three values:

```bash
SITE_DIR=path/to/_site \
GITHUB_REPOSITORY=owner/repo \
PAGES="/ /about/" \
LIVE_URL=none \
node tune-my-repos/.github/actions/site-check/site-check.cjs
```

- The settings are the same as above, in capitals with underscores: `MAX_PAGES`,
  `BASE_PATH`, `AXE_TAGS`, `MORE_CONTRAST`,
  `LESS_CONTRAST`, `IGNORE_PATHS`.
- Leave out `LIVE_URL` to compare with the live site.
- If Chrome is not found, set `CHROME_PATH` to its full path.

## What it cannot catch

- **Anything after the page loads:** open menus, dialogs, form errors, search
  results.
- **Keyboard use and focus:** whether you can reach and use everything, in a
  sensible order, and see where you are.
- **Assistive technology:** how a screen reader, voice control or magnifier
  behaves.
- **Forced colours, text spacing and zoom.** The 320 pixel test finds sideways
  scrolling only, not clipped or overlapping content.
- **Meaning:** whether alt text, headings, link text and labels make sense.
- **Pages you did not list.** It also checks at most 100 links in a run.
- **Links to other sites.** Use a link checker for those.
- **A site's own dark mode button.** It uses the system colour preference only.
  A dark theme that people can reach only through a button is not checked.

These need testing by people, including disabled people.

## Cost and safety

- It uses the Chrome already on GitHub's Ubuntu runners, so it downloads no
  browser. It installs two packages, `axe-core` and `playwright-core`.
- To save runs, use `paths` filters so it runs only when the site changes, unless
  it is a required check.
- It needs no token and only `contents: read`. It posts no comments and opens no
  issues.
- It runs the site's own scripts, including those from a pull request. Use
  `pull_request`, not `pull_request_target`, and do not give the job secrets.

## Update or remove it

Each repository calls the check at a fixed commit, so changes here do not reach
it until someone updates that commit. To update, replace the commit in `uses:`
with a newer one from
[the action's history](https://github.com/mgifford/tune-my-repos/commits/main/.github/actions/site-check)
and check that the job still passes.

To remove it, delete the step or workflow, stop requiring the check in the
repository's settings, and update the table.

To change the check itself, edit `site-check.cjs` and add a test to
[`test/site-check.test.js`](../test/site-check.test.js). Install the packages
as in [Run it on your computer](#run-it-on-your-computer) first, or the browser
tests are skipped.
