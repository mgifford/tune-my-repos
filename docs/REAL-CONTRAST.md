# Test with real contrast settings

The [site check](SITE-CHECK.md) asks Chrome to pretend that a visitor wants more or less contrast. This job uses the real system settings instead, in the browsers that GitHub installs on its Windows and macOS machines.

| System | Settings | Browsers |
| --- | --- | --- |
| Windows | Contrast themes High Contrast Black and High Contrast White | Chrome, Edge, Firefox |
| macOS | Increase contrast, in light and dark mode | Safari, Chrome, Firefox |

## Run it

1. Open [Real contrast settings](https://github.com/mgifford/tune-my-repos/actions/workflows/real-contrast.yml) in the Actions tab.
2. Select **Run workflow**. Leave the pages empty for the home pages of tune-my-repos, open-scans, ACCESSIBILITY.md and top-task-finder, or enter full addresses separated by spaces.
3. Read the job summary, then open the `real-contrast` downloads and look at the screenshots.

It tests published pages, so run it after a deployment. It is not scheduled. It also runs on pull requests that change the script.

## Read the results

- **The page sees** is what the browser tells the page. macOS gives `prefers-contrast: more`. A Windows contrast theme also replaces the page's colours, which is called forced colours.
- **Target** is AAA when the page controls its colours. With forced colours, the job looks for text below 4.5:1, which usually means that the system colours did not reach it.
- **Not tested** lists settings that did not turn on, browsers that failed, and pages where no text was measured. These fail the job. Low contrast does not.

## What it cannot tell you

- Only the top of each page is in the screenshot, and only text is measured. Check borders, icons and focus by eye.
- It does not press buttons, use the keyboard or run a screen reader.
- Neither system has a setting that browsers report as `prefers-contrast: less` on these machines, so less contrast is still tested only by emulation.
- A clean result does not show WCAG conformance.

## Do not run it on your own computer

The script changes system settings and does not change them back.
