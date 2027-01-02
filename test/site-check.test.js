const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const actionDir = path.join(__dirname, '..', '.github', 'actions', 'site-check');
const {
  deriveSite,
  resolveStaticPath,
  pickPages,
  isIgnored,
  compareProblems,
  renderSummary,
  axeProblems,
  summariseContrast,
  unchangedModes,
  recommendMoreContrast,
  parseSwitch,
  runCheck,
  startStaticServer,
} = require(path.join(actionDir, 'site-check.cjs'));

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-check-'));
test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));
function writeSite(name, files) {
  const dir = path.join(tempDir, name);
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

// --- Where the site lives ---

test('deriveSite: a project site is served under /<repo>/ on github.io', () => {
  assert.deepEqual(deriveSite({ repository: 'mgifford/a11y-svg' }), {
    basePath: '/a11y-svg/',
    liveUrl: 'https://mgifford.github.io/a11y-svg/',
  });
});

test('deriveSite: the user site and a CNAME file are served at the root', () => {
  assert.deepEqual(deriveSite({ repository: 'mgifford/mgifford.github.io' }), {
    basePath: '/',
    liveUrl: 'https://mgifford.github.io/',
  });
  assert.deepEqual(deriveSite({ repository: 'mgifford/ox.ca', cname: 'ox.ca\n' }), {
    basePath: '/',
    liveUrl: 'https://ox.ca/',
  });
});

test('deriveSite: inputs override the derived values, and "none" turns off the comparison', () => {
  assert.deepEqual(deriveSite({ repository: 'mgifford/x', basePath: 'docs', liveUrl: 'none' }), {
    basePath: '/docs/',
    liveUrl: null,
  });
  assert.equal(deriveSite({ repository: 'mgifford/x', liveUrl: 'https://example.test/x' }).liveUrl, 'https://example.test/x/');
});

// --- The local copy is served the way GitHub Pages serves it ---

test('resolveStaticPath: index files, extensionless pages, and nothing outside the site', () => {
  const dir = writeSite('static', { 'index.html': 'home', 'about.html': 'about', 'docs/index.html': 'docs' });
  const outside = writeSite('static-secret', { 'secret.txt': 'no' });
  assert.equal(resolveStaticPath(dir, '/x/', '/x/'), path.join(dir, 'index.html'));
  assert.equal(resolveStaticPath(dir, '/x/', '/x/about'), path.join(dir, 'about.html'));
  assert.equal(resolveStaticPath(dir, '/x/', '/x/docs/'), path.join(dir, 'docs', 'index.html'));
  assert.equal(resolveStaticPath(dir, '/x/', '/x/missing.html'), null);
  assert.equal(resolveStaticPath(dir, '/x/', '/other/index.html'), null);
  assert.equal(resolveStaticPath(dir, '/x/', `/x/../${path.basename(outside)}/secret.txt`), null);
  assert.equal(resolveStaticPath(dir, '/x/', '/x/%2e%2e/static-secret/secret.txt'), null);
});

// --- Which pages to check ---

test('pickPages: the home page plus same-site pages, without fragments, files or duplicates', () => {
  const site = 'http://127.0.0.1:9/x/';
  const links = [
    'http://127.0.0.1:9/x/about.html#team',
    'http://127.0.0.1:9/x/about.html',
    'http://127.0.0.1:9/x/docs/',
    'http://127.0.0.1:9/x/report.pdf',
    'http://127.0.0.1:9/other/',
    'https://example.com/',
    'mailto:someone@example.com',
  ];
  assert.deepEqual(pickPages(links, site, 10), ['/', '/about.html', '/docs/']);
  assert.deepEqual(pickPages(links, site, 2), ['/', '/about.html']);
});

// --- Only problems the live site does not already have block the PR ---

test('compareProblems: new problems block, existing ones and third-party failures do not', () => {
  const pr = [
    { kind: 'js-error', page: '/', detail: 'x is not defined' },
    { kind: 'missing-file', page: '/', detail: '/app.js (404)' },
    { kind: 'axe', page: '/', detail: 'image-alt', count: 3 },
    { kind: 'axe', page: '/', detail: 'color-contrast', count: 2 },
    { kind: 'third-party', page: '/', detail: 'cdn.example.com (net::ERR_FAILED)' },
  ];
  const live = [
    { kind: 'missing-file', page: '/', detail: '/app.js (404)' },
    { kind: 'axe', page: '/', detail: 'image-alt', count: 1 },
    { kind: 'axe', page: '/', detail: 'color-contrast', count: 2 },
  ];
  const result = compareProblems(pr, live);
  assert.deepEqual(result.newProblems.map((p) => `${p.kind}:${p.detail}`), ['js-error:x is not defined', 'axe:image-alt']);
  assert.equal(result.newProblems[1].liveCount, 1);
  assert.deepEqual(result.existingProblems.map((p) => p.kind), ['missing-file', 'axe']);
  assert.deepEqual(result.nonBlocking.map((p) => p.kind), ['third-party']);
});

test('compareProblems: without a live comparison, every blocking problem is new', () => {
  const pr = [
    { kind: 'broken-link', page: '/', detail: '/gone.html (404)' },
    { kind: 'third-party', page: '/', detail: 'cdn.example.com (500)' },
  ];
  const result = compareProblems(pr, null);
  assert.deepEqual(result.newProblems.map((p) => p.kind), ['broken-link']);
  assert.deepEqual(result.nonBlocking.map((p) => p.kind), ['third-party']);
});

test('renderSummary: states the result in words and says when there was no comparison', () => {
  const result = compareProblems([{ kind: 'js-error', page: '/', detail: 'boom `x`' }], null);
  const md = renderSummary({ result, pages: ['/'], liveUrl: null, comparisonNote: 'live site returned 503' });
  assert.match(md, /^## Site check/m);
  assert.match(md, /\*\*Result: failed\.\*\*/);
  assert.match(md, /live site returned 503/);
  assert.match(md, /### New problems/);
  assert.match(md, /JavaScript error on `\/`/);
  assert.doesNotMatch(md, /`x`/, 'backticks in details are escaped so they cannot break the markdown');
  const passed = renderSummary({ result: compareProblems([], []), pages: ['/'], liveUrl: 'https://e.test/' });
  assert.match(passed, /\*\*Result: passed\.\*\*/);
});

test('compareProblems: axe results are compared per colour mode', () => {
  const pr = [
    { kind: 'axe', page: '/', detail: 'color-contrast', scheme: 'light', count: 1 },
    { kind: 'axe', page: '/', detail: 'color-contrast', scheme: 'dark', count: 1 },
  ];
  const live = [{ kind: 'axe', page: '/', detail: 'color-contrast', scheme: 'light', count: 1 }];
  const result = compareProblems(pr, live);
  assert.deepEqual(result.newProblems.map((p) => p.scheme), ['dark']);
  assert.deepEqual(result.existingProblems.map((p) => p.scheme), ['light']);
});

test('compareProblems: incomplete axe results and reflow go to human review, with or without a live site', () => {
  const pr = [
    { kind: 'axe-incomplete', page: '/', detail: 'color-contrast', scheme: 'light', count: 2 },
    { kind: 'reflow', page: '/', detail: 'the page scrolls sideways at 320 CSS pixels', count: 80 },
  ];
  assert.deepEqual(compareProblems(pr, null).newProblems, []);
  assert.equal(compareProblems(pr, null).review.length, 2);
  const compared = compareProblems(pr, [pr[1]]);
  assert.deepEqual(compared.newProblems, []);
  assert.deepEqual(compared.review.map((p) => [p.kind, p.onLive]), [['axe-incomplete', false], ['reflow', true]]);
});

test('renderSummary: names the colour mode, merges both modes, and lists what needs a person', () => {
  const both = ['light', 'dark'].map((scheme) => ({ kind: 'axe', page: '/', detail: 'image-alt', scheme, count: 1 }));
  const result = compareProblems([
    ...both,
    { kind: 'axe', page: '/', detail: 'color-contrast', scheme: 'dark', count: 2 },
    { kind: 'reflow', page: '/', detail: 'the page scrolls sideways at 320 CSS pixels', count: 80 },
  ], null);
  const md = renderSummary({ result, pages: ['/'], liveUrl: null, comparisonNote: 'turned off' });
  assert.match(md, /2 new problem\(s\)/);
  assert.match(md, /image-alt, light and dark mode, 1 element/);
  assert.match(md, /color-contrast, dark mode, 2 element/);
  assert.match(md, /### Needs human review \(not blocking\)[\s\S]*320 CSS pixels/);
  assert.match(md, /does not show WCAG conformance/);
});

test('compareProblems: more-contrast modes are compared with the live site in the same mode', () => {
  const contrast = (scheme, count) => ({ kind: 'axe', page: '/', detail: 'color-contrast', scheme, count });
  const result = compareProblems(
    [contrast('dark', 1), contrast('dark, more contrast', 231)],
    [contrast('dark', 1), contrast('light, more contrast', 231)],
  );
  assert.deepEqual(result.newProblems.map((p) => p.scheme), ['dark, more contrast']);
  assert.deepEqual(result.existingProblems.map((p) => p.scheme), ['dark']);
});

test('axeProblems: AAA contrast is for review unless its tag is asked for, and undecided text is listed once', () => {
  const aaa = { id: 'color-contrast-enhanced', count: 4, example: 'p', tags: ['cat.color', 'wcag2aaa', 'wcag146'] };
  const aa = { id: 'color-contrast', count: 4, example: 'p', tags: ['cat.color', 'wcag2aa', 'wcag143'] };
  const kinds = (run, tags) => axeProblems(run, tags).map((p) => `${p.kind}:${p.detail}`);
  assert.deepEqual(kinds({ violations: [aaa], incomplete: [] }, ['wcag2aa']), ['contrast-aaa:color-contrast-enhanced']);
  assert.deepEqual(kinds({ violations: [aaa], incomplete: [] }, ['wcag2aa', 'wcag2aaa']), ['axe:color-contrast-enhanced']);
  assert.deepEqual(kinds({ violations: [], incomplete: [aa, aaa] }, ['wcag2aa']), ['axe-incomplete:color-contrast']);
  assert.deepEqual(kinds({ violations: [], incomplete: [aaa] }, ['wcag2a']), ['axe-incomplete:color-contrast-enhanced']);
});

test('compareProblems: new AAA contrast failures block, existing ones and improvements do not', () => {
  const aaa = (count) => ({ kind: 'contrast-aaa', page: '/', detail: 'color-contrast-enhanced', scheme: 'light, more contrast', count });
  const aa = (count) => ({ kind: 'axe', page: '/', detail: 'color-contrast', scheme: 'light, more contrast', count });
  const found = (pr, live) => compareProblems(pr, live).newProblems.map((p) => p.kind);
  assert.deepEqual(found([aaa(2)], null), ['contrast-aaa']);
  assert.deepEqual(found([aaa(2)], [aaa(1)]), ['contrast-aaa']);
  assert.deepEqual(found([aaa(2)], [aaa(2)]), []);
  assert.deepEqual(found([aaa(3)], [aaa(1), aa(2)]), [], 'two texts rose from below AA to AA');
  assert.deepEqual(found([aaa(4)], [aaa(1), aa(2)]), ['contrast-aaa']);
  const md = renderSummary({ result: compareProblems([aaa(2)], [aaa(1)]), pages: ['/'], liveUrl: 'https://e.test/' });
  assert.match(md, /### New problems\n\n- Text contrast below AAA[^\n]*light mode with more contrast, 2 element\(s\), live site: 1/);
});

test('renderSummary: best-practice failures block under their own heading', () => {
  const bp = (page) => ({ kind: 'axe', page, detail: 'region', scheme: 'light', count: 1, bestPractice: true });
  const pr = [{ kind: 'axe', page: '/', detail: 'image-alt', scheme: 'light', count: 1 }, bp('/'), bp('/old.html')];
  const result = compareProblems(pr, [bp('/old.html')]);
  assert.equal(result.newProblems.length, 2);
  const md = renderSummary({ result, pages: ['/'], liveUrl: 'https://e.test/' });
  assert.match(md, /2 new problem\(s\)/);
  assert.match(md, /### New problems\n\n- Accessibility \(axe\) on `\/`: image-alt[^\n]*\n\n### New best-practice failures\n\n- Best practice \(axe\) on `\/`: region/);
  assert.match(md, /### Best-practice failures already on the live site \(not blocking\)\n\n- [^\n]*old\.html/);
  assert.doesNotMatch(md, /### Already on the live site/);
});

test('renderSummary: names more-contrast modes in words', () => {
  const summary = (schemes) => renderSummary({
    result: compareProblems(schemes.map((scheme) => ({ kind: 'axe', page: '/', detail: 'color-contrast', scheme, count: 1 })), null),
    pages: ['/'],
    liveUrl: null,
  });
  assert.match(summary(['dark, more contrast']), /color-contrast, dark mode with more contrast, 1 element/);
  assert.match(summary(['light', 'dark', 'light, more contrast', 'dark, more contrast']),
    /color-contrast, light and dark mode, and light and dark mode with more contrast, 1 element/);
  assert.match(summary(['light, less contrast']), /color-contrast, light mode with less contrast, 1 element/);
});

test('summariseContrast: counts text below AAA with more contrast and below AA otherwise, allowing for large text', () => {
  const texts = [{ ratio: 21, aa: 4.5 }, { ratio: 5, aa: 4.5 }, { ratio: 5, aa: 3 }, { ratio: 4, aa: 3 }, { ratio: 2, aa: 3 }];
  const rows = summariseContrast([
    { mode: { name: 'dark', contrast: 'no-preference' }, texts, unmeasured: 1 },
    { mode: { name: 'dark, more contrast', contrast: 'more' }, texts, unmeasured: 0 },
    { mode: { name: 'dark', contrast: 'no-preference' }, texts: [{ ratio: 1.5, aa: 4.5 }], unmeasured: 2 },
  ]);
  assert.deepEqual(rows.map((r) => [r.name, r.target, r.measured, r.below, r.low, r.high, r.unmeasured]), [
    ['dark', 'AA', 6, 2, 1.5, 21, 3],
    ['dark, more contrast', 'AAA', 5, 3, 2, 21, 0],
  ]);
});

test('unchangedModes: names modes whose text colours match the mode they should differ from', () => {
  const at = (name, ...colors) => ({ mode: { name, contrast: 'no-preference' }, unmeasured: 0, texts: colors.map((c) => ({ ratio: 9, aa: 4.5, colors: c })) });
  const measurements = [at('light', 'a', 'b'), at('dark', 'b', 'a'), at('light, more contrast', 'a', 'c'), at('dark, more contrast', 'a', 'b')];
  assert.deepEqual(unchangedModes(measurements), ['dark', 'dark, more contrast']);
  assert.deepEqual(unchangedModes([at('light', 'a'), at('dark', 'c')]), []);
  assert.deepEqual(unchangedModes([at('light'), at('dark')]), [], 'no measured text says nothing about the mode');
  const md = renderSummary({ result: compareProblems([], []), pages: ['/'], liveUrl: 'https://e.test/', measurements });
  assert.match(md, /No text changed colour in dark mode\*\*, compared with light mode\./);
  assert.match(md, /No text changed colour in dark mode with more contrast\*\*, compared with dark mode without/);
  assert.match(md, /\*\*Result: passed\.\*\*/);
});

test('recommendMoreContrast: recommends support where it is missing, without failing the check', () => {
  const texts = [
    { ratio: 5, aa: 4.5, colors: 'grey on white', example: 'a' }, { ratio: 5, aa: 3 }, { ratio: 9, aa: 4.5 }, { ratio: 2, aa: 4.5 },
  ];
  const measurements = [{ page: '/0', mode: { name: 'light' }, texts, unmeasured: 0 }];
  const support = (...states) => states.map((state, i) => ({ page: `/${i}`, state }));
  const [all] = recommendMoreContrast(support('missing', 'missing'), measurements);
  assert.match(all, /This site does not respond .* 1 of 4 text elements in light mode meet AA but are below AAA.*grey on white \(5:1, for example `a`\)/);
  assert.match(recommendMoreContrast(support('missing', 'supported'), measurements)[0], /`\/0` does not respond/);
  assert.match(recommendMoreContrast(support('missing'), [{ ...measurements[0], texts: [texts[2]] }])[0], /so the need is lower/);
  assert.match(recommendMoreContrast(support('unknown'), measurements)[0], /by hand\. This site: none was found/);
  assert.match(recommendMoreContrast(support('script'), measurements)[0], /by hand\. This site: a script asks/);
  assert.match(recommendMoreContrast(support('missing', 'missing', 'supported'), measurements)[0], /`\/0`, `\/1` do not respond/);
  assert.deepEqual(recommendMoreContrast(support('supported'), measurements), []);
  const md = renderSummary({ result: compareProblems([], []), pages: ['/0'], liveUrl: 'https://e.test/', measurements, moreContrastSupport: support('missing') });
  assert.match(md, /\*\*Result: passed\.\*\*/);
  assert.match(md, /### Recommendations \(not blocking\)/);
});

test('recommendMoreContrast: counts text only on the pages that lack support', () => {
  const mode = { name: 'light' };
  const low = { ratio: 5, aa: 4.5, colors: 'grey on white', example: 'a' };
  const measurements = [
    { page: '/plain', mode, texts: [{ ratio: 21, aa: 4.5 }], unmeasured: 0 },
    { page: '/supported', mode, texts: [low, low], unmeasured: 0 },
  ];
  const support = [{ page: '/plain', state: 'missing' }, { page: '/supported', state: 'supported' }];
  const [text] = recommendMoreContrast(support, measurements);
  assert.match(text, /`\/plain` does not respond .*so the need is lower/);
  assert.doesNotMatch(text, /grey on white/);
});

test('parseSwitch: off by default, and a typo stops the check', () => {
  assert.equal(parseSwitch('more-contrast', undefined), false);
  assert.equal(parseSwitch('more-contrast', ''), false);
  assert.equal(parseSwitch('more-contrast', 'true'), true);
  assert.throws(() => parseSwitch('more-contrast', 'yes'), /more-contrast must be true or false/);
});

test('isIgnored: matches whole path prefixes only', () => {
  assert.equal(isIgnored('/reports/a.html', ['/reports/']), true);
  assert.equal(isIgnored('/reports.html', ['/reports/']), false);
  assert.equal(isIgnored('/reports/a.html', []), false);
});

// --- End to end in a real browser (skipped when Chrome or the action's packages are missing) ---

function browserAvailable() {
  try {
    require.resolve('playwright-core', { paths: [actionDir] });
    require.resolve('axe-core', { paths: [actionDir] });
  } catch {
    return 'run npm ci in .github/actions/site-check to enable';
  }
  const chrome = process.env.CHROME_PATH
    || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/opt/google/chrome/chrome');
  return fs.existsSync(chrome) ? false : 'Google Chrome not found';
}

test('runCheck: finds only what the PR breaks, compared with a live copy', { skip: browserAvailable() }, async () => {
  const shared = {
    'about.html': '<!doctype html><html lang="en"><title>About</title><main><h1>About</h1></main></html>',
  };
  // The live copy already has an image without alt text.
  const liveDir = writeSite('live', {
    ...shared,
    'index.html': '<!doctype html><html lang="en"><title>Home</title><main><h1>Home</h1><img src="logo.svg"><a href="about.html">About</a></main></html>',
    'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
  });
  // The PR adds a script error, a missing script file and a broken link.
  const prDir = writeSite('pr', {
    ...shared,
    'index.html': '<!doctype html><html lang="en"><title>Home</title><main><h1>Home</h1><img src="logo.svg"><a href="about.html">About</a> <a href="gone.html">Gone</a></main>'
      + '<script src="missing.js"></script><script>notDefinedAnywhere();</script></html>',
    'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
  });
  const live = await startStaticServer(liveDir, '/x/');
  let result;
  try {
    ({ result } = await runCheck({ siteDir: prDir, repository: 'mgifford/x', liveUrl: `${live.origin}/x/` }));
  } finally {
    live.close();
  }
  const found = result.newProblems.map((p) => p.kind).sort();
  assert.deepEqual(found, ['broken-link', 'js-error', 'missing-file']);
  assert.ok(result.existingProblems.some((p) => p.kind === 'axe' && p.detail === 'image-alt'));
});

test('runCheck: tests dark mode, WCAG 2.2 A and AA rules, reflow and ignored paths', { skip: browserAvailable() }, async () => {
  const dir = writeSite('modes', {
    'index.html': `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Home</title>
      <style>
        body { background: #fff; color: #000 }
        @media (prefers-color-scheme: dark) { body { background: #111 } p { color: #333 } }
        .wide { width: 600px }
        .small { display: inline-block; width: 10px; height: 10px; padding: 0; border: 0 }
      </style>
      <main><h1>Home</h1><p>Unreadable only in dark mode</p><div class="wide">Wide</div>
      <button class="small" aria-label="One"></button><button class="small" aria-label="Two"></button>
      <a href="big/missing.html">Not checked out</a></main></html>`,
  });
  const { result, pages } = await runCheck({ siteDir: dir, repository: 'mgifford/x', liveUrl: 'none', ignorePaths: ['/big/'] });
  const axe = result.newProblems.filter((p) => p.kind === 'axe').map((p) => `${p.detail}:${p.scheme}`);
  assert.ok(axe.includes('color-contrast:dark'), axe.join());
  assert.ok(!axe.includes('color-contrast:light'), axe.join());
  assert.ok(axe.includes('target-size:light'), 'WCAG 2.2 AA target size is tested');
  assert.ok(result.review.some((p) => p.kind === 'reflow'));
  assert.ok(!result.newProblems.some((p) => p.kind === 'broken-link'));
  assert.deepEqual(pages, ['/']);
});

test('runCheck: more contrast, AAA contrast and best practices', { skip: browserAvailable() }, async () => {
  const page = (moreContrastDark) => `<!doctype html><html lang="en"><title>Home</title>
    <style>
      body { background: #fff; color: #000 }
      .soft { color: #666 }
      @media (prefers-color-scheme: dark) { body { background: #111; color: #fff } .soft { color: #aaa } }
      @media (prefers-color-scheme: dark) and (prefers-contrast: more) { ${moreContrastDark} }
    </style>
    <main><h1>Home</h1><p>Text</p><p class="soft">Meets AA, not AAA, in light mode</p></main><p>Outside</p></html>`;
  const live = await startStaticServer(writeSite('contrast-live', { 'index.html': page('') }), '/x/');
  const opts = {
    siteDir: writeSite('contrast-pr', { 'index.html': page('p { color: #333 }') }),
    repository: 'mgifford/x',
    liveUrl: `${live.origin}/x/`,
  };
  try {
    const before = (await runCheck(opts)).result;
    assert.deepEqual(before.newProblems, [], 'without the setting, existing callers see no new failure');
    const { result } = await runCheck({ ...opts, moreContrast: true });
    assert.deepEqual(result.newProblems.map((p) => `${p.detail}:${p.scheme}`), ['color-contrast:dark, more contrast']);
    const aaa = result.existingProblems.filter((p) => p.kind === 'contrast-aaa');
    assert.deepEqual(aaa.map((p) => `${p.scheme}:${p.count}`), ['light, more contrast:1'], 'AAA applies only with more contrast');
    assert.ok(!before.existingProblems.some((p) => p.kind === 'contrast-aaa'));
    const tagged = (await runCheck({ ...opts, liveUrl: 'none', axeTags: ['wcag2aa', 'best-practice'] })).result;
    assert.ok(tagged.newProblems.some((p) => p.detail === 'region' && p.bestPractice));
  } finally {
    live.close();
  }
});

test('runCheck: less contrast is held to AA, in light and dark mode', { skip: browserAvailable() }, async () => {
  const dir = writeSite('less', {
    'index.html': `<!doctype html><html lang="en"><title>Home</title>
      <style>
        body { background: #fff; color: #000 }
        @media (prefers-color-scheme: dark) { body { background: #111; color: #fff } }
        @media (prefers-contrast: less) { .soft { color: #666 } .faint { color: #aaa } }
        @media (prefers-contrast: less) and (prefers-color-scheme: dark) { .soft { color: #aaa } .faint { color: #444 } }
      </style>
      <main><h1>Home</h1><p class="soft">Soft but readable</p><p class="faint">Too faint</p>
      <p>Plain</p><p style="background: linear-gradient(#fff, #eee); color: #000">Over a gradient</p></main></html>`,
  });
  const opts = { siteDir: dir, repository: 'mgifford/x', liveUrl: 'none', moreContrast: true };
  assert.deepEqual((await runCheck(opts)).result.newProblems, []);
  const report = await runCheck({ ...opts, lessContrast: true });
  const { result } = report;
  const md = renderSummary(report);
  assert.match(md, /light mode with less contrast, 1 element\(s\), lowest 2\.32:1 \(#aaaaaa on #ffffff\)/);
  assert.match(md, /\| light mode with more contrast \| AAA \| 4 \| 21:1 to 21:1 \| 0 \| 1 \|/);
  assert.match(md, /\| light mode with less contrast \| AA \| 4 \| 2\.32:1 to 21:1 \| 1 \| 1 \|/);
  assert.deepEqual(result.newProblems.map((p) => `${p.detail}:${p.scheme}:${p.count}:${p.example}`),
    ['color-contrast:light, less contrast:1:.faint', 'color-contrast:dark, less contrast:1:.faint']);
  assert.ok(!result.newProblems.some((p) => p.kind === 'contrast-aaa'));
});

test('runCheck: a theme saved on the first visit does not hide another mode', { skip: browserAvailable() }, async () => {
  // Each page saves the system colour mode once and keeps using it, as some theme switches do.
  const page = (store) => `<!doctype html><html lang="en"><title>Page</title>
    <style>
      body { background: #fff; color: #000 }
      .dark { background: #111; color: #fff }
      .dark p { color: #333 }
      @media (prefers-contrast: less) { .dark p { color: #222 } }
    </style>
    <body><main><h1>Page</h1><p>Unreadable only in dark mode</p><a href="/x/two.html">Two</a></main>
    <script>
      const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      ${store}
      document.body.className = saved;
      addEventListener('pagehide', () => localStorage.setItem('theme', saved));
    </script></body></html>`;
  const inStorage = (name) => `const saved = ${name}.getItem('theme') || system; ${name}.setItem('theme', saved);`;
  const dir = writeSite('saved-theme', {
    'index.html': page(inStorage('localStorage')),
    'two.html': page(inStorage('localStorage')),
    'session.html': page(inStorage('sessionStorage')),
    'cookie.html': page("const saved = (document.cookie.match(/theme=(\\w+)/) || [])[1] || system; document.cookie = 'theme=' + saved;"),
  });
  const pages = ['/', '/two.html', '/session.html', '/cookie.html'];
  const { result } = await runCheck({ siteDir: dir, repository: 'mgifford/x', liveUrl: 'none', lessContrast: true, pages });
  const found = result.newProblems.filter((p) => p.detail === 'color-contrast').map((p) => `${p.page} ${p.scheme}`);
  assert.deepEqual(found, pages.flatMap((p) => [`${p} dark`, `${p} dark, less contrast`]));
});

test('runCheck: finds prefers-contrast: more in styles and scripts', { skip: browserAvailable() }, async () => {
  const page = (head, script = '') => `<!doctype html><html lang="en"><title>Page</title>${head}<main><h1>Page</h1></main><script>${script}</script></html>`;
  // A second server stands in for a stylesheet on another site, which scripts cannot read.
  const other = await startStaticServer(writeSite('other-site', {
    'more.css': '@media (prefers-contrast:more){p{color:#000}}',
    'plain.css': '/* (prefers-contrast: more) */ p{color:#333}',
    'import.css': '@import "plain.css";',
  }), '/');
  const link = (file) => `<link rel="stylesheet" href="${other.origin}/${file}">`;
  const expected = {
    '/nested.html': ['supported', page('<style>@layer a { @supports (color: red) { @media (prefers-contrast: more) { p { color: #000 } } } }</style>')],
    '/attribute.html': ['supported', page('<style media="(prefers-contrast)">p { color: #000 }</style>')],
    '/script.html': ['script', page('', "matchMedia('(prefers-contrast: more)')")],
    '/other.html': ['supported', page(link('more.css'))],
    '/less.html': ['missing', page('<style>@media (prefers-contrast: less) { p { color: #555 } }</style>')],
    '/comment.html': ['missing', page(link('plain.css'))],
    '/import.html': ['unknown', page(link('import.css'))],
  };
  const dir = writeSite('more-support', Object.fromEntries(Object.entries(expected).map(([p, [, html]]) => [p.slice(1), html])));
  try {
    const report = await runCheck({ siteDir: dir, repository: 'mgifford/x', liveUrl: 'none', pages: Object.keys(expected) });
    assert.deepEqual(report.moreContrastSupport.map((s) => [s.page, s.state]), Object.entries(expected).map(([p, [state]]) => [p, state]));
    assert.deepEqual(report.result.newProblems, []);
  } finally {
    other.close();
  }
});
