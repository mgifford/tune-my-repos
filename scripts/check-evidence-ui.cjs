#!/usr/bin/env node
/**
 * Deterministic browser check for the evidence UI. It serves the static site,
 * mocks GitHub responses, runs the detailed profile, exercises keyboard and
 * export paths, and runs axe in light and dark, with no contrast preference,
 * more and less, and in forced colours. Text must reach AAA contrast with more.
 * Any axe violation fails the check.
 *
 * Prerequisite: install the existing site-check browser dependencies once:
 *   (cd .github/actions/site-check && npm ci --ignore-scripts)
 * Then: npm run evidence:ui-check
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const actionDir = path.join(root, '.github', 'actions', 'site-check');
const { validateEvidenceValue } = require('./validate-evidence.cjs');

let chromium;
let startStaticServer;
let ALL_MODES;
let emulateMode;
let axeSource;
try {
  ({ chromium } = require(path.join(actionDir, 'node_modules', 'playwright-core')));
  ({ startStaticServer, ALL_MODES, emulateMode } = require(path.join(actionDir, 'site-check.cjs')));
  axeSource = fs.readFileSync(path.join(actionDir, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
} catch (error) {
  console.error('The existing site-check browser dependencies are not installed.');
  console.error('Run: (cd .github/actions/site-check && npm ci --ignore-scripts)');
  console.error(error.message);
  process.exit(2);
}

const treePaths = [
  'README.md', 'CONTRIBUTING.md', 'LICENSE', 'CODE_OF_CONDUCT.md', 'CHANGELOG.md',
  'ACCESSIBILITY.md', 'SUSTAINABILITY.md', 'index.html', 'package.json', '.github/workflows/ci.yml'
];
const commits = [
  { sha: 'a1', commit: { author: { name: 'Alice', date: '2026-12-12T12:00:00Z' } }, author: { login: 'alice', type: 'User' }, parents: [{ sha: 'p' }] },
  { sha: 'a2', commit: { author: { name: 'Alice', date: '2026-12-05T12:00:00Z' } }, author: { login: 'alice', type: 'User' }, parents: [{ sha: 'p' }] },
  { sha: 'a3', commit: { author: { name: 'Bob', date: '2026-11-20T12:00:00Z' } }, author: { login: 'bob', type: 'User' }, parents: [{ sha: 'p' }] },
  { sha: 'a4', commit: { author: { name: 'dependabot[bot]', date: '2026-12-18T12:00:00Z' } }, author: { login: 'dependabot[bot]', type: 'Bot' }, parents: [{ sha: 'p' }] },
  { sha: 'a5', commit: { author: { name: 'dependabot[bot]', date: '2026-11-01T12:00:00Z' } }, author: { login: 'dependabot[bot]', type: 'Bot' }, parents: [{ sha: 'p' }] }
];
const releases = [
  { tag_name: 'v4', published_at: '2026-10-01T00:00:00Z', draft: false, prerelease: false },
  { tag_name: 'v3', published_at: '2026-07-01T00:00:00Z', draft: false, prerelease: false },
  { tag_name: 'v2', published_at: '2026-04-01T00:00:00Z', draft: false, prerelease: false },
  { tag_name: 'v1', published_at: '2026-01-01T00:00:00Z', draft: false, prerelease: false }
];

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return '/opt/google/chrome/chrome';
}

function scanTags(result) {
  return result.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.length,
    help: violation.help
  }));
}

async function main() {
  const outDir = process.argv[2]
    ? path.resolve(process.cwd(), process.argv[2])
    : fs.mkdtempSync(path.join(os.tmpdir(), 'tmr-evidence-ui-'));
  fs.mkdirSync(outDir, { recursive: true });

  const server = await startStaticServer(root, '/');
  const browser = await chromium.launch({ executablePath: chromePath(), headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    let simulateFailure = false;
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (!url.startsWith('https://api.github.com/') && !url.startsWith('https://raw.githubusercontent.com/')) {
        return route.continue();
      }
      const json = (body, status = 200, headers = {}) => route.fulfill({
        status,
        contentType: 'application/json',
        headers,
        body: JSON.stringify(body)
      });
      if (url === 'https://api.github.com/repos/example/community-project') {
        if (simulateFailure) return json({ message: 'Simulated upstream failure' }, 500);
        return json({
          id: 123456789, full_name: 'example/community-project', html_url: 'https://github.com/example/community-project',
          private: false, default_branch: 'main', fork: false, archived: false, has_pages: false,
          description: 'A library for community examples', homepage: '', topics: ['library'],
          license: { spdx_id: 'Apache-2.0', name: 'Apache License 2.0', key: 'apache-2.0', url: 'https://api.github.com/licenses/apache-2.0' },
          pushed_at: '2026-12-18T12:00:00Z', updated_at: '2026-12-18T12:00:00Z'
        });
      }
      if (url === 'https://api.github.com/repos/example/.github') {
        return json({
          id: 999, full_name: 'example/.github', html_url: 'https://github.com/example/.github',
          private: false, default_branch: 'main', fork: false, archived: false
        });
      }
      if (url.includes('/repos/example/.github/git/trees/')) {
        return json({ sha: 'org-tree', truncated: false, tree: [{ path: 'SECURITY.md', type: 'blob' }] });
      }
      if (url.includes('/repos/example/community-project/git/trees/')) {
        return json({ sha: 'tree', truncated: false, tree: treePaths.map((item) => ({ path: item, type: 'blob' })) });
      }
      if (url.includes('/repos/example/community-project/contributors')) {
        return json([{ login: 'alice' }], 200, { Link: '<https://api.github.com/repositories/1/contributors?per_page=1&anon=1&page=3>; rel="last"' });
      }
      if (url.includes('/repos/example/community-project/commits')) return json(commits);
      if (url.includes('/repos/example/community-project/releases')) return json(releases);
      if (url === 'https://raw.githubusercontent.com/example/community-project/main/README.md') {
        return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: '# Community project\n\nA project for examples. See the contributor guidance for how to participate.' });
      }
      if (url === 'https://raw.githubusercontent.com/example/community-project/main/CONTRIBUTING.md') {
        return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: '# Contributing\n\nAll contributors must sign a Contributor License Agreement before a pull request can be merged.' });
      }
      if (url === 'https://raw.githubusercontent.com/example/community-project/main/LICENSE') {
        return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.' });
      }
      if (url === 'https://raw.githubusercontent.com/example/community-project/main/CODE_OF_CONDUCT.md') {
        return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'Be kind and respectful.' });
      }
      return json({ message: 'Not Found' }, 404);
    });

    await page.goto(`${server.origin}/`, { waitUntil: 'load' });
    await page.keyboard.press('Tab');
    const firstFocus = await page.evaluate(() => ({
      tag: document.activeElement?.tagName,
      cls: document.activeElement?.className,
      text: document.activeElement?.textContent?.trim()
    }));
    if (firstFocus.cls !== 'skip-link') throw new Error(`First Tab stop was not the skip link: ${JSON.stringify(firstFocus)}`);

    await page.selectOption('#collectionProfile', 'detailed');
    await page.fill('#targetInput', 'example/community-project');
    await page.click('#analyzeBtn');
    await page.waitForSelector('#resultsSection:not(.hidden)', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('.repo-result-card h3')?.textContent.includes('example/community-project'));

    const visibleText = await page.locator('#resultsSection').innerText();
    const expected = [
      'Repository evidence',
      'Metadata and license text candidates disagree; review needed',
      'Required; terms not assessed',
      'Inherited from the organization',
      'Latest identified human commit: 2026-12-12',
      'Contributor concentration',
      'Organizational diversity'
    ];
    for (const text of expected) {
      if (!visibleText.includes(text)) throw new Error(`Missing expected evidence text: ${text}`);
    }

    const stateCount = await page.locator('.evidence-state').count();
    const emptyStates = await page.locator('.evidence-state').evaluateAll((items) => items.filter((item) => !item.textContent.trim()).length);
    if (stateCount === 0 || emptyStates > 0) throw new Error('Evidence states must have visible text');

    const details = page.locator('details.evidence-disclosure').first();
    const before = await details.evaluate((element) => element.open);
    await details.locator('summary').first().focus();
    await page.keyboard.press('Enter');
    const afterEnter = await details.evaluate((element) => element.open);
    await page.keyboard.press('Space');
    const afterSpace = await details.evaluate((element) => element.open);
    if (before !== false || afterEnter !== true || afterSpace !== false) {
      throw new Error(`Keyboard disclosure test failed: ${before}/${afterEnter}/${afterSpace}`);
    }

    async function scan(label, aaa = false) {
      await page.evaluate(axeSource);
      const result = await page.evaluate(async (checkAaa) => window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
        rules: checkAaa ? { 'color-contrast-enhanced': { enabled: true } } : {}
      }), aaa);
      fs.writeFileSync(path.join(outDir, `axe-${label}.json`), JSON.stringify(result, null, 2));
      const violations = scanTags(result);
      console.log(JSON.stringify({ scan: label, violations, incomplete: result.incomplete.length }));
      return violations;
    }

    const scans = {};
    for (const mode of ALL_MODES) {
      const label = mode.name.replace(/, | /g, '-');
      const session = await emulateMode(page, mode);
      await page.waitForTimeout(350);
      scans[label] = await scan(label, mode.contrast === 'more');
      await page.screenshot({ path: path.join(outDir, `evidence-${label}.png`), fullPage: true });
      if (session) await session.detach();
    }

    await page.emulateMedia({ colorScheme: 'light', contrast: 'no-preference', forcedColors: 'active' });
    await page.waitForTimeout(350);
    scans['forced-colors'] = await scan('forced-colors');
    await page.screenshot({ path: path.join(outDir, 'evidence-forced-colors.png'), fullPage: true });

    await page.emulateMedia({ colorScheme: 'light', contrast: 'no-preference', forcedColors: 'none' });
    await page.waitForTimeout(350);

    const failed = Object.entries(scans).filter(([, violations]) => violations.length > 0);
    if (failed.length > 0) throw new Error(`axe violations: ${JSON.stringify(Object.fromEntries(failed))}`);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#exportEvidenceJson')
    ]);
    const exportPath = path.join(outDir, 'exported-evidence.json');
    fs.copyFileSync(await download.path(), exportPath);
    const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
    if (exported.source !== 'tune-my-repos' || exported.schema_version !== '1.0') throw new Error('Bad export header');
    if (!exported.repositories || exported.repositories[0].repository_id !== 'github:example/community-project') throw new Error('Bad export identity');
    if (JSON.stringify(exported).includes('password') || JSON.stringify(exported).includes('GITHUB_TOKEN')) throw new Error('Possible credential disclosure');
    if (exported.observations.some((item) => item.excerpt && item.excerpt.length > 320)) throw new Error('An excerpt was not bounded');
    const exportProblems = validateEvidenceValue(exported);
    if (exportProblems.length > 0) throw new Error(`Exported evidence is invalid: ${exportProblems.join('; ')}`);
    const exportStatus = await page.locator('#evidenceExportStatus').innerText();
    if (!exportStatus.includes('Exported shared evidence for 1 public repository')) throw new Error(`Export status missing: ${exportStatus}`);

    // A failed refresh must keep the saved measurement as stale evidence and
    // must not overwrite the cache with the failure.
    simulateFailure = true;
    await page.check('#forceRefresh');
    await page.click('#analyzeBtn');
    await page.waitForSelector('#infoSection:not(.hidden)', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('#infoMessage')?.textContent.includes('refresh failed'));
    await page.waitForSelector('#resultsSection:not(.hidden)', { timeout: 15000 });
    const retained = await page.evaluate(() => ({
      flag: Boolean(allResults[0]?.retained_after_failed_refresh),
      states: [...new Set(allResults[0]?.evidence?.observations?.map((item) => item.state) || [])],
      stateTexts: [...document.querySelectorAll('.evidence-state')].map((item) => item.textContent.trim()),
      info: document.querySelector('#infoMessage')?.textContent || '',
      cached: Boolean(window.analysisCache.getPrevious('example/community-project', true, 'detailed'))
    }));
    if (!retained.flag) throw new Error('Failed refresh did not mark the result as retained');
    if (!retained.states.includes('stale')) throw new Error(`Failed refresh did not mark observations stale: ${retained.states.join(', ')}`);
    if (retained.states.some((state) => ['measured', 'partial'].includes(state))) {
      throw new Error(`Retained evidence still looks fresh: ${retained.states.join(', ')}`);
    }
    if (!retained.stateTexts.includes('Stale')) throw new Error('The UI did not show the text state Stale');
    if (!retained.info.includes('refresh failed') || !retained.cached) throw new Error('Refresh failure was not disclosed or previous evidence was lost');

    // The mock deliberately produces one 404 for the absent organization
    // .github repository and one 500 for the failed-refresh test. The analyzer
    // also logs those expected error paths to the console.
    const expectedConsoleError = /Failed to load resource: the server responded with a status of (?:404|500)|Simulated upstream failure|\[ANALYZER\]|Analysis failed|Analysis error/;
    const unexpectedConsoleErrors = consoleErrors.filter((line) => !expectedConsoleError.test(line));
    if (pageErrors.length > 0 || unexpectedConsoleErrors.length > 0) {
      throw new Error(`Browser errors: ${JSON.stringify({ pageErrors, unexpectedConsoleErrors })}`);
    }

    const summary = {
      out_dir: outDir,
      first_focus: firstFocus,
      evidence_state_count: stateCount,
      keyboard_disclosure: { before, afterEnter, afterSpace },
      retained_after_failed_refresh: retained,
      axe_violations: scans,
      page_errors: pageErrors,
      console_errors: consoleErrors,
      exported_evidence: exportPath,
      export_status: exportStatus
    };
    fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
