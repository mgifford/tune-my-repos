'use strict';
// Open live pages in the browsers installed on a Windows or macOS machine, before and after
// turning on the system's own contrast setting, and report what each browser tells the page.
// The site check emulates these settings in Chrome; this uses the real ones. It talks to
// each browser's WebDriver program directly, so it needs no package except axe-core, which
// the site check already installs. It changes system settings: run it on a throwaway machine.
//
// Contrast results are for a person to read and never fail the run. The run fails only when
// the setting could not be turned on or a browser could not be tested.

const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const AXE = path.join(__dirname, '..', '.github', 'actions', 'site-check', 'node_modules', 'axe-core', 'axe.min.js');
const DEFAULT_PAGES = [
  'https://mgifford.github.io/tune-my-repos/',
  'https://mgifford.github.io/open-scans/',
  'https://mgifford.github.io/ACCESSIBILITY.md/',
  'https://mgifford.github.io/top-task-finder/',
];

// What changed for the page when the system setting was turned on.
function describeChange(before, after) {
  if (!before || !after) return 'could not be determined';
  if (after.forced && !before.forced) return `forced colours, prefers-contrast: ${after.contrast}`;
  if (after.contrast !== before.contrast) return `prefers-contrast: ${after.contrast}`;
  return 'could not be determined (the browser reported no change)';
}

// A page with no measured text was not tested, whatever axe reports.
function isMeasured(result) {
  return Boolean(result) && result.passed + result.below.length > 0;
}

// AAA applies only when the page sees more contrast and the browser keeps the page's colours.
function targetFor(media) {
  if (media.forced) return 'system colours, 4.5:1';
  return media.contrast === 'more' ? 'AAA' : 'AA';
}

function renderReport({ system, rows, problems }) {
  const cell = (text) => String(text).replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  return [
    `## Real contrast settings: ${system}`, '',
    '| Setting | Browser | Page | The page sees | Target | Text measured | Below target | Could not measure |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${[r.setting, r.browser, r.page, r.change, r.target, r.measured, r.below.length, r.unmeasured].map(cell).join(' | ')} |`), '',
    ...(rows.some((r) => r.below.length) ? ['### Text below target', '', ...rows.filter((r) => r.below.length)
      .map((r) => `- ${cell(`${r.setting}, ${r.browser}, ${r.page}: ${r.below.map((b) => `\`${b}\``).join('; ')}`)}`), ''] : []),
    ...(problems.length ? ['### Not tested', '', ...problems.map((p) => `- ${cell(p)}`), ''] : []),
    'Real system settings, not emulation. Look at the screenshots too: they show borders, icons and focus that axe does not measure. A clean result does not show WCAG conformance.', '',
  ].join('\n');
}

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const SYSTEMS = {
  win32: {
    name: 'Windows contrast theme',
    drivers: () => [
      { name: 'Chrome', command: path.join(process.env.CHROMEWEBDRIVER || '', 'chromedriver.exe'), args: (p) => [`--port=${p}`], caps: { browserName: 'chrome' } },
      { name: 'Edge', command: path.join(process.env.EDGEWEBDRIVER || '', 'msedgedriver.exe'), args: (p) => [`--port=${p}`], caps: { browserName: 'MicrosoftEdge' } },
      { name: 'Firefox', command: path.join(process.env.GECKOWEBDRIVER || '', 'geckodriver.exe'), args: (p) => ['--port', String(p)], caps: { browserName: 'firefox' } },
    ],
    // The script prints True when the contrast theme is on.
    settings: ['High Contrast Black', 'High Contrast White'].map((theme) => ({
      name: theme,
      turnOn: () => run('powershell', ['-NoProfile', '-File', path.join(__dirname, 'windows-contrast-theme.ps1'), theme]).split(/\r?\n/).pop() === 'True',
    })),
  },
  darwin: {
    name: 'macOS Increase contrast',
    drivers: () => [
      { name: 'Safari', command: 'safaridriver', args: (p) => ['-p', String(p)], caps: { browserName: 'safari' } },
      { name: 'Chrome', command: path.join(process.env.CHROMEWEBDRIVER || '', 'chromedriver'), args: (p) => [`--port=${p}`], caps: { browserName: 'chrome' } },
      { name: 'Firefox', command: path.join(process.env.GECKOWEBDRIVER || '', 'geckodriver'), args: (p) => ['--port', String(p)], caps: { browserName: 'firefox' } },
    ],
    settings: ['light', 'dark'].map((mode) => ({
      name: `Increase contrast, ${mode}`,
      dark: mode === 'dark',
      turnOn: () => {
        if (mode === 'dark') run('osascript', ['-e', 'tell application "System Events" to tell appearance preferences to set dark mode to true']);
        run('defaults', ['write', 'com.apple.universalaccess', 'increaseContrast', '-bool', 'true']);
        const ask = "ObjC.import('AppKit'); $.NSWorkspace.sharedWorkspace.accessibilityDisplayShouldIncreaseContrast";
        return /^(true|1)$/.test(run('osascript', ['-l', 'JavaScript', '-e', ask]));
      },
    })),
  },
};

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function webdriver(port, method, route, body) {
  const response = await fetch(`http://127.0.0.1:${port}${route}`, {
    method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(90000),
  });
  const { value } = await response.json();
  if (!response.ok) throw new Error(`${value.error}: ${value.message}`.split('\n')[0]);
  return value;
}

const MEDIA = `const on = (q) => matchMedia(q).matches;
  return { contrast: ['more', 'less', 'custom', 'no-preference'].find((v) => on('(prefers-contrast: ' + v + ')')) || 'not supported',
    forced: on('(forced-colors: active)'), dark: on('(prefers-color-scheme: dark)') };`;

const MEASURE = `const [aaa, done] = arguments;
  const rule = aaa ? 'color-contrast-enhanced' : 'color-contrast';
  axe.run(document, { runOnly: { type: 'rule', values: [rule] }, rules: { [rule]: { enabled: true } } }).then((r) => {
    const nodes = (list) => list.flatMap((v) => v.nodes);
    done({ below: nodes(r.violations).map((n) => n.target.join(' ') + ' ' + n.any[0].data.contrastRatio + ':1 (' + n.any[0].data.fgColor + ' on ' + n.any[0].data.bgColor + ')'), unmeasured: nodes(r.incomplete).length, passed: nodes(r.passes).length });
  }, (e) => done({ error: String(e) }));`;

// With system colours, axe-core 4.14.1 reads the site's own text colour in Chrome and Edge, not the
// one that is painted, and reports failures that are not there. The computed colours do match
// what is painted, so compare those. 4.5:1 finds text that the system colours did not reach.
const MEASURE_SYSTEM_COLOURS = `const rgb = (c) => (c.match(/^rgba?\\(([^)]+)\\)$/) || [, ''])[1].split(/[ ,/]+/).map(Number);
  const light = (c) => c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const out = { below: [], unmeasured: 0, passed: 0 };
  for (const el of document.body.querySelectorAll('*')) {
    const box = el.getBoundingClientRect();
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || box.width < 2 || box.height < 2) continue;
    if (el.closest('script, style, noscript, svg, :disabled, [aria-disabled="true"]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const text = rgb(getComputedStyle(el).color);
    let at = el;
    let back = [];
    let image = false;
    while (at) {
      const style = getComputedStyle(at);
      image = image || style.backgroundImage !== 'none';
      back = rgb(style.backgroundColor);
      if (back[3] !== 0) break;
      at = at.parentElement;
    }
    if (!at || image || text.length !== 3 || back.length !== 3) { out.unmeasured += 1; continue; }
    const [a, b] = [light(text), light(back)].sort((x, y) => x - y);
    const ratio = (b + 0.05) / (a + 0.05);
    if (ratio >= 4.5) out.passed += 1;
    else out.below.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ' ' + ratio.toFixed(2) + ':1 (' + text + ' on ' + back + ')');
  }
  return out;`;

// Open every page in one fresh browser. Each site starts with nothing saved.
async function testBrowser(driver, port, pages, label, outDir) {
  const child = spawn(driver.command, driver.args(port), { stdio: 'ignore' });
  let failed;
  child.on('error', (e) => { failed = e; });
  const results = {};
  let session;
  try {
    for (let i = 0; ; i += 1) {
      if (failed) throw failed;
      try { await webdriver(port, 'GET', '/status'); break; } catch (e) { if (i > 30) throw e; await wait(500); }
    }
    const created = await webdriver(port, 'POST', '/session', { capabilities: { alwaysMatch: driver.caps } });
    session = `/session/${created.sessionId}`;
    results.version = created.capabilities.browserVersion;
    await webdriver(port, 'POST', `${session}/timeouts`, { script: 60000, pageLoad: 60000 });
    const script = (code, args = [], kind = 'sync') => webdriver(port, 'POST', `${session}/execute/${kind}`, { script: code, args });
    for (const page of pages) {
      await webdriver(port, 'POST', `${session}/url`, { url: page });
      await wait(1500); // Let colour transitions finish.
      const media = await script(MEDIA);
      let contrast;
      if (media.forced) {
        contrast = await script(MEASURE_SYSTEM_COLOURS);
      } else {
        await script(`${fs.readFileSync(AXE, 'utf8')}; window.axe = axe;`);
        contrast = await script(MEASURE, [targetFor(media) === 'AAA'], 'async');
        if (contrast.error) throw new Error(contrast.error);
      }
      results[page] = { media, ...contrast };
      const file = `${label}-${driver.name}-${new URL(page).pathname.replace(/\W+/g, '') || 'home'}.png`.toLowerCase().replace(/\s+/g, '-');
      fs.writeFileSync(path.join(outDir, file), Buffer.from(await webdriver(port, 'GET', `${session}/screenshot`), 'base64'));
      await script('localStorage.clear(); sessionStorage.clear();');
    }
  } finally {
    if (session) await webdriver(port, 'DELETE', session).catch(() => {});
    child.kill();
  }
  return results;
}

async function main() {
  const system = SYSTEMS[process.platform];
  if (!system) throw new Error('Run this on Windows or macOS.');
  const outDir = process.env.OUT_DIR || 'real-contrast';
  const pages = (process.env.PAGES || '').split(/\s+/).filter(Boolean);
  if (!pages.length) pages.push(...DEFAULT_PAGES);
  fs.mkdirSync(outDir, { recursive: true });
  const problems = [];
  const results = { off: {} };
  let port = 9515;
  const testAll = async (state) => {
    results[state] = {};
    for (const driver of system.drivers()) {
      port += 1;
      try {
        results[state][driver.name] = await testBrowser(driver, port, pages, state, outDir);
      } catch (e) {
        problems.push(`${driver.name}, ${state}: ${e.message}`);
      }
    }
  };
  await testAll('off');
  const rows = [];
  for (const setting of system.settings) {
    let on = false;
    try { on = setting.turnOn(); } catch (e) { problems.push(`${setting.name}: the system refused it. ${String(e.stderr || e.message).trim()}`); }
    if (!on) {
      problems.push(`${setting.name}: not turned on, so nothing was tested with it.`);
      continue;
    }
    await testAll(setting.name);
    for (const { name } of system.drivers()) {
      for (const page of pages) {
        const before = results.off[name]?.[page];
        const after = results[setting.name][name]?.[page];
        if (!after) continue;
        const where = `${setting.name}, ${name}, ${new URL(page).pathname}`;
        if (!isMeasured(after)) problems.push(`${where}: no text was measured.`);
        if (setting.dark && !after.media.dark) problems.push(`${where}: the page did not see dark mode.`);
        rows.push({
          setting: setting.name, browser: `${name} ${results[setting.name][name].version}`, page: new URL(page).pathname,
          change: describeChange(before?.media, after.media), target: targetFor(after.media),
          measured: after.passed + after.below.length, below: after.below, unmeasured: after.unmeasured,
        });
      }
    }
  }
  const report = renderReport({ system: system.name, rows, problems });
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ system: system.name, results, problems }, null, 2));
  return problems.length ? 1 : 0;
}

if (require.main === module) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 2; });
}

module.exports = { describeChange, isMeasured, targetFor, renderReport };
