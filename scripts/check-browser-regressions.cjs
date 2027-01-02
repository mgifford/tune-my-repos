'use strict';

/**
 * Browser regressions that the static site check cannot see.
 *
 * 1. The loading state exists only after analysis starts; show it and run axe
 *    in light and dark, with no contrast preference, more and less. Text must
 *    reach AAA contrast with more, and AA otherwise.
 * 2. The local token loader must accept config.js and .env. These checks route
 *    the two files in the browser so no real token or local file is needed.
 *
 * Uses the site-check action's installed playwright-core and axe-core. The
 * site-check workflow runs this after the action has installed them.
 */

const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.join(__dirname, '..');
const siteCheckDir = path.join(repoRoot, '.github', 'actions', 'site-check');
const { chromium } = require(path.join(siteCheckDir, 'node_modules', 'playwright-core'));
const { startStaticServer, ALL_MODES, emulateMode } = require(path.join(siteCheckDir, 'site-check.cjs'));
const axeSource = fs.readFileSync(path.join(siteCheckDir, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');

async function checkLoadingState(browser, origin) {
    const failures = [];
    for (const mode of ALL_MODES) {
        const context = await browser.newContext({ bypassCSP: true, serviceWorkers: 'block' });
        const page = await context.newPage();
        await emulateMode(page, mode);
        await page.goto(`${origin}/`, { waitUntil: 'load', timeout: 30000 });
        await page.evaluate(() => {
            document.getElementById('loadingSection').classList.remove('hidden');
            document.getElementById('progressText').textContent = 'Fetching repositories for gsa (page 9)...';
            document.getElementById('batchProgress').classList.remove('hidden');
            document.getElementById('progressStats').textContent = '9 / 20';
            document.getElementById('progressFill').style.width = '45%';
        });
        await page.addScriptTag({ content: axeSource });
        const violations = await page.evaluate(async (aaa) => {
            const result = await window.axe.run(document, {
                runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
                rules: aaa ? { 'color-contrast-enhanced': { enabled: true } } : {}
            });
            return result.violations.map((violation) => ({
                id: violation.id,
                impact: violation.impact,
                targets: violation.nodes.slice(0, 5).map((node) => node.target.join(' '))
            }));
        }, mode.contrast === 'more');
        for (const violation of violations) {
            failures.push(`${mode.name}: ${violation.id} (${violation.impact}) at ${violation.targets.join(', ')}`);
        }
        await context.close();
    }
    return failures;
}

async function checkTokenConfig(browser, origin) {
    const failures = [];
    for (const scenario of [
        { name: 'config.js', hasConfig: true, envToken: null, expected: 'config-token' },
        { name: '.env', hasConfig: false, envToken: 'env-token', expected: 'env-token' }
    ]) {
        const context = await browser.newContext({ bypassCSP: true, serviceWorkers: 'block' });
        const page = await context.newPage();
        await page.route('**/config.js', (route) => {
            if (!scenario.hasConfig) return route.fulfill({ status: 404, body: '' });
            if (route.request().method() === 'HEAD') {
                return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
            }
            return route.fulfill({
                status: 200,
                contentType: 'application/javascript',
                body: 'window.CONFIG = { GITHUB_TOKEN: "config-token" };'
            });
        });
        await page.route('**/.env', (route) => {
            if (!scenario.envToken) return route.fulfill({ status: 404, body: '' });
            return route.fulfill({
                status: 200,
                contentType: 'text/plain',
                body: `GITHUB_TOKEN=${scenario.envToken}\n`
            });
        });
        try {
            await page.goto(`${origin}/`, { waitUntil: 'load', timeout: 30000 });
            await page.waitForFunction(
                (expected) => typeof getGitHubToken === 'function' && getGitHubToken() === expected,
                scenario.expected,
                { timeout: 10000 }
            );
        } catch (error) {
            failures.push(`${scenario.name}: token was not loaded (${error.message.split('\n')[0]})`);
        }
        await context.close();
    }
    return failures;
}

async function main() {
    const server = await startStaticServer(repoRoot, '/');
    const origin = server.origin;
    const browser = await chromium.launch(process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chrome' });
    try {
        const failures = [
            ...await checkLoadingState(browser, origin),
            ...await checkTokenConfig(browser, origin)
        ];
        if (failures.length > 0) {
            for (const failure of failures) console.error(`::error title=Browser regression::${failure}`);
            process.exitCode = 1;
            return;
        }
        console.log('Browser regressions passed: loading-state contrast (all six modes) and token loading (config.js/.env).');
    } finally {
        await browser.close();
        server.close();
    }
}

if (require.main === module) {
    main().catch((error) => {
        console.error(`::error title=Browser regression::${error.message.split('\n')[0]}`);
        process.exitCode = 1;
    });
}
