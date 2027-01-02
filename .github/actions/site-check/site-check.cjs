'use strict';
// Site check: serve a static site the way GitHub Pages does, open its pages in
// Chrome, and report JavaScript errors, files that fail to load, broken
// internal links and axe failures for WCAG A and AA rules in light and dark mode,
// and, when asked, in both modes again for people who prefer more or less contrast.
// Problems the live site already has are listed but do not fail the check, so
// existing issues do not block every update. Results that a tool cannot settle
// (incomplete axe checks, sideways scrolling at 320 CSS pixels) are listed for a
// person to review and never fail the check. See action.yml for inputs.

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const BLOCKING = ['js-error', 'console-error', 'missing-file', 'broken-link', 'axe', 'contrast-aaa'];
// Signals, not verdicts: axe could not decide, or an SC 1.4.10 exception may apply.
const REVIEW = ['axe-incomplete', 'reflow'];
// AAA contrast is held to only for people who ask for more contrast. Everyone else gets AA.
const AAA_CONTRAST_RULE = 'color-contrast-enhanced';
// Naming the WCAG 2.2 tag also turns on target-size, which axe leaves off by default.
const WCAG_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MODES = [
  { name: 'light', colorScheme: 'light', contrast: 'no-preference' },
  { name: 'dark', colorScheme: 'dark', contrast: 'no-preference' },
];
// The same two modes with prefers-contrast: more.
const MORE_CONTRAST_MODES = MODES.map((m) => ({ ...m, name: `${m.name}, more contrast`, contrast: 'more' }));
const LESS_CONTRAST_MODES = MODES.map((m) => ({ ...m, name: `${m.name}, less contrast`, contrast: 'less' }));
const LABELS = {
  'js-error': 'JavaScript error',
  'console-error': 'Console error',
  'missing-file': 'File failed to load',
  'broken-link': 'Broken internal link',
  axe: 'Accessibility (axe)',
  'axe-incomplete': 'Accessibility (axe could not decide)',
  'contrast-aaa': 'Text contrast below AAA (WCAG 1.4.6)',
  reflow: 'Possible reflow barrier (WCAG 1.4.10)',
  'third-party': 'Third-party request failed',
};
const MAX_LINKS = 100;
const LOCAL_HOST = 'site-check.test';
const TYPES = {
  '.html': 'text/html', '.htm': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.txt': 'text/plain', '.xml': 'application/xml', '.pdf': 'application/pdf', '.webmanifest': 'application/manifest+json',
};

const slashes = (p) => `/${p}/`.replace(/\/{2,}/g, '/');

function deriveSite({ repository, cname, basePath, liveUrl }) {
  const [owner, name] = repository.split('/');
  const domain = (cname || '').split('\n')[0].trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  let site;
  if (domain) site = { basePath: '/', liveUrl: `https://${domain}/` };
  else if (name.toLowerCase() === `${owner.toLowerCase()}.github.io`) site = { basePath: '/', liveUrl: `https://${name.toLowerCase()}/` };
  else site = { basePath: `/${name}/`, liveUrl: `https://${owner.toLowerCase()}.github.io/${name}/` };
  if (basePath) site.basePath = slashes(basePath);
  if (liveUrl === 'none') site.liveUrl = null;
  else if (liveUrl) site.liveUrl = liveUrl.replace(/\/*$/, '/');
  return site;
}

function resolveStaticPath(siteDir, basePath, urlPath) {
  let pathname;
  try { pathname = decodeURIComponent(urlPath); } catch { return null; }
  if (!pathname.startsWith(basePath)) return null;
  const root = path.resolve(siteDir);
  const full = path.resolve(root, `./${pathname.slice(basePath.length)}`);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  const isFile = (f) => fs.existsSync(f) && fs.statSync(f).isFile();
  for (const candidate of [full, path.join(full, 'index.html'), `${full}.html`]) {
    if (isFile(candidate)) return candidate;
  }
  return null;
}

function startStaticServer(siteDir, basePath) {
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://local');
    if (`${pathname}/` === basePath) {
      res.writeHead(301, { location: basePath });
      return res.end();
    }
    const file = resolveStaticPath(siteDir, basePath, pathname);
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/html' });
      return res.end('<!doctype html><title>Not found</title>');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      origin: `http://127.0.0.1:${server.address().port}`,
      close: () => { server.closeAllConnections(); server.close(); },
    }));
  });
}

function toSitePath(url, siteUrl) {
  if (!url.startsWith(siteUrl)) return null;
  return `/${url.slice(siteUrl.length)}`.replace(/[?#].*$/, '');
}

const isIgnored = (sitePath, prefixes) => prefixes.some((prefix) => sitePath.startsWith(prefix));

function pickPages(links, siteUrl, max) {
  const pages = ['/'];
  for (const link of links) {
    const p = toSitePath(link, siteUrl);
    if (p === null || pages.includes(p) || !/(\/|\.html?|\/[^./]+)$/.test(p)) continue;
    pages.push(p);
  }
  return pages.slice(0, max);
}

function compareProblems(prProblems, liveProblems) {
  const key = (p) => `${p.kind}|${p.page}|${p.scheme || ''}|${p.detail}`;
  const live = new Map();
  for (const p of liveProblems || []) {
    if (!live.has(key(p)) || (p.count || 0) > (live.get(key(p)).count || 0)) live.set(key(p), p);
  }
  const pr = new Map(prProblems.map((p) => [key(p), p]));
  // All text below AAA, including text below AA, which axe reports under its own rule.
  const belowAaa = (found, p) => [p, { ...p, kind: 'axe', detail: 'color-contrast' }]
    .reduce((sum, item) => sum + ((found.get(key(item)) || {}).count || 0), 0);
  const result = { newProblems: [], existingProblems: [], review: [], nonBlocking: [] };
  for (const p of prProblems) {
    if (REVIEW.includes(p.kind)) {
      result.review.push({ ...p, onLive: live.has(key(p)) && p.count <= live.get(key(p)).count });
    } else if (!BLOCKING.includes(p.kind)) result.nonBlocking.push(p);
    else if (!liveProblems) result.newProblems.push(p);
    else if (p.kind === 'axe' || p.kind === 'contrast-aaa') {
      const liveCount = live.has(key(p)) ? live.get(key(p)).count : 0;
      // Raising text from below AA to between AA and AAA is an improvement, not a new AAA failure.
      const improved = p.kind === 'contrast-aaa' && belowAaa(pr, p) <= belowAaa(live, p);
      (p.count > liveCount && !improved ? result.newProblems : result.existingProblems).push({ ...p, liveCount });
    } else (live.has(key(p)) ? result.existingProblems : result.newProblems).push(p);
  }
  return result;
}

// 'light and dark mode', 'dark mode with more contrast', or such parts joined.
function describeModes(names) {
  const group = (modes, suffix) => {
    const found = modes.filter((m) => names.includes(m.name)).map((m) => m.colorScheme);
    return found.length ? [`${found.join(' and ')} mode${suffix}`] : [];
  };
  return [
    ...group(MODES, ''),
    ...group(MORE_CONTRAST_MODES, ' with more contrast'),
    ...group(LESS_CONTRAST_MODES, ' with less contrast'),
  ].join(', and ');
}

function describe(p) {
  const detail = String(p.detail).replace(/`/g, "'").replace(/\s+/g, ' ').slice(0, 300);
  const mode = p.scheme ? `, ${describeModes(p.schemes || [p.scheme])}` : '';
  const isAxe = ['axe', 'axe-incomplete', 'contrast-aaa'].includes(p.kind);
  const label = p.kind === 'axe' && p.bestPractice ? 'Best practice (axe)' : LABELS[p.kind];
  const count = isAxe ? `, ${p.count} element(s)${p.liveCount !== undefined ? `, live site: ${p.liveCount}` : ''}` : '';
  const example = p.example ? `, for example \`${String(p.example).replace(/`/g, "'").replace(/\s+/g, ' ').slice(0, 150)}\`` : '';
  const lowest = p.lowest ? `, lowest ${p.lowest.ratio}:1 (${p.lowest.colors})` : '';
  return `${label} on \`${p.page}\`: ${detail}${mode}${count}${lowest}${example}${p.onLive ? ' (also on the live site)' : ''}`;
}

// Report a rule once when it has the same result in several modes.
function mergeSchemes(list) {
  const merged = new Map();
  for (const p of list) {
    const k = [p.kind, p.page, p.detail, p.count, p.liveCount, p.onLive, p.lowest && p.lowest.ratio].join('|');
    if (merged.has(k)) merged.get(k).schemes.push(p.scheme);
    else merged.set(k, { ...p, schemes: [p.scheme] });
  }
  return [...merged.values()];
}

// Add up axe's measurements per mode. The target is AAA with more contrast, and AA otherwise.
// AAA asks for 7:1 where AA asks for 4.5:1, and 4.5:1 where AA asks for 3:1 (large text).
const aaaRatio = (aa) => (aa === 3 ? 4.5 : 7);

function summariseContrast(measurements) {
  const rows = new Map();
  for (const { mode, texts, unmeasured } of measurements) {
    const row = rows.get(mode.name)
      || { name: mode.name, target: mode.contrast === 'more' ? 'AAA' : 'AA', measured: 0, below: 0, unmeasured: 0, low: Infinity, high: 0 };
    rows.set(mode.name, row);
    row.unmeasured += unmeasured;
    for (const { ratio, aa } of texts) {
      const needed = row.target === 'AA' ? aa : aaaRatio(aa);
      row.measured += 1;
      if (ratio < needed) row.below += 1;
      row.low = Math.min(row.low, ratio);
      row.high = Math.max(row.high, ratio);
    }
  }
  return [...rows.values()];
}

// Modes where no measured text changed colour. Either the site has no styles for that
// preference or it ignores it, and the check cannot tell which.
function unchangedModes(measurements) {
  const colors = (mode) => JSON.stringify(measurements.filter((m) => m.mode.name === mode.name)
    .map((m) => [m.unmeasured, m.texts.map((t) => t.colors).sort()]));
  const compare = (modes, bases) => modes.filter((mode, i) => measurements.some((m) => m.mode.name === mode.name && m.texts.length)
    && colors(mode) === colors(bases[i])).map((mode) => mode.name);
  return [...compare([MODES[1]], [MODES[0]]), ...compare(MORE_CONTRAST_MODES, MODES), ...compare(LESS_CONTRAST_MODES, MODES)];
}

// Recommend prefers-contrast: more where pages do not respond to it. It is not a WCAG A
// or AA requirement, so this never fails the check.
function recommendMoreContrast(support, measurements) {
  const names = (state) => {
    const pages = support.filter((s) => s.state === state).map((s) => `\`${s.page}\``);
    return pages.length && pages.length === support.length ? 'This site' : pages.join(', ');
  };
  const messages = [];
  if (names('missing')) {
    const missing = new Set(support.filter((s) => s.state === 'missing').map((s) => s.page));
    const counts = MODES.map((mode) => {
      const texts = measurements.filter((m) => missing.has(m.page) && m.mode.name === mode.name).flatMap((m) => m.texts);
      // Text below AA is left out, as it is already reported as a failure.
      return { mode, total: texts.length, below: texts.filter((t) => t.ratio >= t.aa && t.ratio < aaaRatio(t.aa)) };
    }).filter((c) => c.total);
    const pairs = new Map();
    for (const text of counts.flatMap((c) => c.below)) {
      const pair = pairs.get(text.colors) || { ...text, count: 0 };
      pair.count += 1;
      pairs.set(text.colors, pair);
    }
    const common = [...pairs.values()].sort((a, b) => b.count - a.count).slice(0, 3)
      .map((p) => `${p.colors} (${p.ratio}:1, for example \`${String(p.example).replace(/`/g, "'").slice(0, 100)}\`)`);
    let need = '';
    if (common.length) {
      need = ` By default, ${counts.map((c) => `${c.below.length} of ${c.total} text elements in ${c.mode.name} mode`).join(' and ')}`
        + ` meet AA but are below AAA contrast (7:1, or 4.5:1 for large text). Start with the most common colours: ${common.join('; ')}.`;
    } else if (counts.length) {
      need = ' No text that meets AA is below AAA contrast, so the need is lower, but borders, icons and focus outlines may still gain.';
    }
    messages.push(`**Add support for \`prefers-contrast: more\`.** ${names('missing')} ${/, /.test(names('missing')) ? 'do' : 'does'} not respond when a visitor asks their system for more contrast.${need}`
      + ' WCAG 2.2 A and AA do not require this.');
  }
  if (names('script')) {
    messages.push(`Check \`prefers-contrast: more\` support by hand. ${names('script')}: a script asks about more contrast, but no styles respond.`);
  }
  if (names('unknown')) {
    messages.push(`Check \`prefers-contrast: more\` support by hand. ${names('unknown')}: none was found, but a stylesheet could not be read.`);
  }
  return messages;
}

function renderContrast(measurements, noMoreContrast) {
  const rows = summariseContrast(measurements).filter((r) => r.measured || r.unmeasured);
  if (!rows.length) return [];
  const unchanged = unchangedModes(measurements).filter((name) => !(noMoreContrast && name.endsWith('more contrast'))).map((name) => {
    const [mode, contrast] = name.split(', ');
    const other = contrast ? `${mode} mode without that preference` : 'light mode';
    return `- **No text changed colour in ${describeModes([name])}**, compared with ${other}. `
      + 'Either the site has no text colours for it, or the site does not follow the system setting and this mode was not really tested.';
  });
  return [
    '', '### Measured text contrast', '',
    '| Mode | Target | Text elements measured | Lowest to highest | Below target | Could not measure |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${describeModes([r.name])} | ${r.target} | ${r.measured} | ${r.measured ? `${r.low}:1 to ${r.high}:1` : 'none'} | ${r.below} | ${r.unmeasured} |`),
    '', 'Totals for all pages checked. axe cannot measure text over gradients or images, so check that text by hand.',
    ...(unchanged.length ? ['', ...unchanged] : []),
  ];
}

function renderSummary({ result, pages, liveUrl, comparisonNote, measurements = [], moreContrastSupport = [] }) {
  const n = mergeSchemes(result.newProblems).length;
  const lines = ['## Site check', ''];
  lines.push(n ? `**Result: failed.** ${n} new problem(s).` : '**Result: passed.** No new problems.');
  lines.push('', `Checked ${pages.length} page(s): ${pages.map((p) => `\`${p}\``).join(', ')}.`);
  lines.push(liveUrl
    ? `Compared with the live site: ${liveUrl}`
    : `No live comparison${comparisonNote ? ` (${comparisonNote})` : ''}, so every problem counts as new.`);
  const section = (title, list) => {
    if (list.length) lines.push('', `### ${title}`, '', ...mergeSchemes(list).map((p) => `- ${describe(p)}`));
  };
  const bestPractice = (p) => Boolean(p.bestPractice);
  const other = (p) => !p.bestPractice;
  section('New problems', result.newProblems.filter(other));
  section('New best-practice failures', result.newProblems.filter(bestPractice));
  section('Already on the live site (not blocking)', result.existingProblems.filter(other));
  section('Best-practice failures already on the live site (not blocking)', result.existingProblems.filter(bestPractice));
  section('Needs human review (not blocking)', result.review);
  section('Third-party requests that failed (not blocking)', result.nonBlocking);
  const recommendations = recommendMoreContrast(moreContrastSupport, measurements);
  if (recommendations.length) lines.push('', '### Recommendations (not blocking)', '', ...recommendations.map((text) => `- ${text}`));
  // The recommendation already explains why nothing changes with more contrast.
  lines.push(...renderContrast(measurements, moreContrastSupport.length > 0 && moreContrastSupport.every((s) => ['missing', 'script'].includes(s.state))));
  lines.push('', 'Automated checks find only some barriers. A pass does not show WCAG conformance.');
  return `${lines.join('\n')}\n`;
}

async function runAxe(page, axeSource, axeTags, { checkAaaContrast, measureContrast }) {
  await page.addScriptTag({ content: axeSource });
  return page.evaluate(async ({ tags, rules, measure }) => {
    const { violations, incomplete, passes } = await window.axe.run(document, {
      runOnly: { type: 'tag', values: tags },
      rules,
      // Without this, axe also requests stylesheets from other sites, and their refusals
      // look like errors on the page. No rule used here needs them.
      preload: { assets: ['media'] },
      resultTypes: ['violations', 'incomplete', ...(measure ? ['passes'] : [])],
    });
    const contrastOf = (node) => {
      const check = node.any.find((c) => c.id.startsWith('color-contrast') && c.data && c.data.contrastRatio);
      return check ? check.data : null;
    };
    const brief = (list) => list.map((v) => ({
      id: v.id,
      count: v.nodes.length,
      example: v.nodes[0].target.flat().join(' '),
      tags: v.tags,
    }));
    // For contrast failures, show the worst element and its measured ratio.
    const withLowest = (list) => brief(list).map((item, i) => {
      const worst = list[i].nodes.filter(contrastOf).sort((a, b) => contrastOf(a).contrastRatio - contrastOf(b).contrastRatio)[0];
      if (!worst) return item;
      const { contrastRatio, fgColor, bgColor } = contrastOf(worst);
      return { ...item, example: worst.target.flat().join(' '), lowest: { ratio: contrastRatio, colors: `${fgColor} on ${bgColor}` } };
    });
    const nodes = (list) => list.filter((r) => r.id === 'color-contrast').flatMap((r) => r.nodes);
    const contrast = measure ? {
      texts: nodes([...violations, ...passes]).filter(contrastOf).map((node) => [contrastOf(node), node])
        .map(([d, node]) => ({ ratio: d.contrastRatio, aa: parseFloat(d.expectedContrastRatio), colors: `${d.fgColor} on ${d.bgColor}`, example: node.target.flat().join(' ') })),
      unmeasured: nodes(incomplete).length,
    } : null;
    return { violations: withLowest(violations), incomplete: brief(incomplete), contrast };
  }, {
    tags: axeTags,
    rules: checkAaaContrast ? { [AAA_CONTRAST_RULE]: { enabled: true } } : {},
    measure: measureContrast,
  });
}

const MORE_CONTRAST_QUERY = /\(\s*prefers-contrast\s*(:\s*more\s*)?\)/i;

// Record the media queries that scripts ask about, before any of them run.
function recordMediaQueries() {
  const original = window.matchMedia;
  window.siteCheckQueries = [];
  window.matchMedia = function matchMedia(query) {
    window.siteCheckQueries.push(String(query));
    return original.call(window, query);
  };
}

// Whether a page's styles respond to prefers-contrast: more. 'script' means only a script
// asks, which may be a fingerprinting library rather than support.
// 'unknown' means nothing was found but a stylesheet could not be read.
async function findMoreContrastSupport(page, stylesheets) {
  const { queries, unread, scripts } = await page.evaluate(() => {
    const found = { queries: [], unread: [], scripts: window.siteCheckQueries || [] };
    const visit = (owner) => {
      if (owner.media) found.queries.push(owner.media.mediaText);
      let rules;
      // Chrome refuses to show the rules of a stylesheet from another site.
      try { rules = owner.cssRules; } catch { found.unread.push(owner.href); }
      for (const rule of rules || []) {
        if (rule.styleSheet) visit(rule.styleSheet);
        if (rule.media || rule.cssRules) visit(rule);
      }
    };
    [...document.styleSheets, ...document.adoptedStyleSheets].forEach(visit);
    return found;
  });
  const texts = await Promise.all(unread.map((href) => (stylesheets.has(href) ? stylesheets.get(href)().catch(() => null) : null)));
  const css = texts.map((text) => (text || '').replace(/\/\*[\s\S]*?\*\//g, ''));
  if ([...queries, ...css].some((text) => MORE_CONTRAST_QUERY.test(text))) return 'supported';
  // An imported stylesheet inside one from another site is not followed.
  if (scripts.some((query) => MORE_CONTRAST_QUERY.test(query))) return 'script';
  return texts.includes(null) || css.some((text) => /@import/i.test(text)) ? 'unknown' : 'missing';
}

// How far the page itself scrolls sideways at 320 CSS pixels. Regions that scroll
// on their own, such as a wide table in a scrolling box, do not count.
async function sidewaysScroll(page) {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(300);
  const distance = await page.evaluate(() => {
    const reach = (left) => { window.scrollTo({ left, behavior: 'instant' }); return Math.abs(window.scrollX); };
    const furthest = Math.max(reach(100000), reach(-100000));
    window.scrollTo({ left: 0, behavior: 'instant' });
    return Math.round(furthest);
  });
  await page.setViewportSize(original);
  return distance;
}

// Open a page as a first visit. Some sites save the light or dark setting they find
// first and keep using it, which would hide every other mode. The HTTP cache stays.
async function firstVisit(page, url) {
  // Session storage belongs to the tab, so clear it while the site is still open.
  if (page.url() !== 'about:blank') await page.evaluate(() => sessionStorage.clear());
  // Leave before clearing the rest, as a page can save its theme again on the way out.
  await page.goto('about:blank');
  const chrome = await page.context().newCDPSession(page);
  await chrome.send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'cookies,local_storage,indexeddb' });
  await chrome.detach();
  await page.context().clearCookies();
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
}

// Playwright cannot emulate prefers-contrast: less, so ask Chrome for it directly.
// Detach the session it returns to turn that off again.
async function emulateMode(page, { colorScheme, contrast }) {
  await page.emulateMedia({ colorScheme, contrast: contrast === 'less' ? 'no-preference' : contrast });
  if (contrast !== 'less') return null;
  const chrome = await page.context().newCDPSession(page);
  await chrome.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: colorScheme }, { name: 'prefers-contrast', value: 'less' }],
  });
  return chrome;
}

// Turn one axe run into problems. AAA contrast is its own kind unless axe-tags asks for its tag.
function axeProblems({ violations, incomplete }, axeTags) {
  const aaaOnly = (v) => v.id === AAA_CONTRAST_RULE && !v.tags.some((t) => axeTags.includes(t));
  const undecided = new Set(incomplete.map((v) => v.id));
  const item = (kind, v) => ({
    kind, detail: v.id, count: v.count, example: v.example,
    ...(v.lowest ? { lowest: v.lowest } : {}), ...(v.tags.includes('best-practice') ? { bestPractice: true } : {}),
  });
  return [
    ...violations.map((v) => item(aaaOnly(v) ? 'contrast-aaa' : 'axe', v)),
    // Text that axe cannot measure is undecided for AA and AAA alike, so list it once.
    ...incomplete.filter((v) => !(aaaOnly(v) && undecided.has('color-contrast'))).map((v) => item('axe-incomplete', v)),
  ];
}

async function inspectSite(context, siteUrl, pages, { axeSource, axeTags, ignorePaths, modes, measurements, moreContrastSupport }) {
  const problems = [];
  const seen = new Set();
  const add = (kind, page, detail, extra) => {
    const k = `${kind}|${page}|${(extra && extra.scheme) || ''}|${detail}`;
    if (!seen.has(k)) { seen.add(k); problems.push({ kind, page, detail, ...extra }); }
  };
  const clean = (text) => String(text).split(siteUrl).join('/');
  const checkedLinks = new Set();
  for (const pagePath of pages) {
    const page = await context.newPage();
    let linkPhase = false;
    const failed = (url, why) => {
      if (linkPhase) return;
      const sp = toSitePath(url, siteUrl);
      if (sp !== null && isIgnored(sp, ignorePaths)) return;
      if (sp !== null) add('missing-file', pagePath, `${sp} (${why})`);
      else if (/^https?:/.test(url)) add('third-party', pagePath, `${url.replace(/[?#].*$/, '')} (${why})`);
    };
    page.on('pageerror', (e) => add('js-error', pagePath, clean(e.message)));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) add('console-error', pagePath, clean(m.text()));
    });
    const stylesheets = new Map();
    page.on('response', (r) => {
      if (r.status() >= 400) failed(r.url(), r.status());
      else if (r.request().resourceType() === 'stylesheet') stylesheets.set(r.url(), () => r.text());
    });
    if (moreContrastSupport) await page.addInitScript(recordMediaQueries);
    page.on('requestfailed', (r) => {
      const why = r.failure() ? r.failure().errorText : 'failed';
      if (why !== 'net::ERR_ABORTED') failed(r.url(), why);
    });
    try {
      await emulateMode(page, modes[0]);
      await firstVisit(page, siteUrl + pagePath.slice(1));
      // Fetch links from inside the page, so they resolve the same way the page did.
      const links = [];
      for (const href of await page.$$eval('a[href]', (as) => as.map((a) => a.href.replace(/#.*$/, '')))) {
        const sp = toSitePath(href, siteUrl);
        if (sp === null || isIgnored(sp, ignorePaths) || checkedLinks.has(sp) || checkedLinks.size >= MAX_LINKS) continue;
        checkedLinks.add(sp);
        links.push([href, sp]);
      }
      if (moreContrastSupport) moreContrastSupport.push({ page: pagePath, state: await findMoreContrastSupport(page, stylesheets) });
      linkPhase = true;
      const statuses = await page.evaluate((urls) => Promise.all(urls.map((u) => fetch(u).then((r) => r.status, () => 'no response'))),
        links.map(([href]) => href));
      linkPhase = false;
      statuses.forEach((s, i) => { if (s === 'no response' || s >= 400) add('broken-link', pagePath, `${links[i][1]} (${s})`); });
      for (const mode of modes) {
        if (mode !== modes[0]) {
          // Load again, as scripts may read the preference only once.
          await emulateMode(page, mode);
          await firstVisit(page, siteUrl + pagePath.slice(1));
        }
        const run = await runAxe(page, axeSource, axeTags, { checkAaaContrast: mode.contrast === 'more', measureContrast: Boolean(measurements) });
        if (measurements && run.contrast) measurements.push({ page: pagePath, mode, ...run.contrast });
        const found = axeProblems(run, axeTags);
        for (const { kind, detail, ...extra } of found) add(kind, pagePath, detail, { scheme: mode.name, ...extra });
        if (mode === MODES[MODES.length - 1]) {
          const distance = await sidewaysScroll(page);
          if (distance > 1) add('reflow', pagePath, 'the page scrolls sideways at 320 CSS pixels', { count: distance });
        }
      }
    } catch (e) {
      add('missing-file', pagePath, `${pagePath} did not load (${e.message.split('\n')[0]})`);
    }
    await page.close();
  }
  return problems;
}

async function runCheck(opts) {
  const siteDir = opts.siteDir || '.';
  const cnameFile = path.join(siteDir, 'CNAME');
  const site = deriveSite({
    repository: opts.repository,
    cname: fs.existsSync(cnameFile) ? fs.readFileSync(cnameFile, 'utf8') : '',
    basePath: opts.basePath,
    liveUrl: opts.liveUrl,
  });
  const axeSource = fs.readFileSync(path.join(path.dirname(require.resolve('axe-core')), 'axe.min.js'), 'utf8');
  const settings = {
    axeSource,
    axeTags: opts.axeTags || WCAG_AA_TAGS,
    ignorePaths: opts.ignorePaths || [],
    // less-contrast goes last, as its emulation stays on until the page closes.
    modes: [...MODES, ...(opts.moreContrast ? MORE_CONTRAST_MODES : []), ...(opts.lessContrast ? LESS_CONTRAST_MODES : [])],
  };
  const { chromium } = require('playwright-core');
  const server = await startStaticServer(siteDir, site.basePath);
  // Serve the copy under a name that is not localhost, and treat it as secure like the
  // live HTTPS site, so code that switches on localhost or on secure contexts behaves as it does live.
  const port = new URL(server.origin).port;
  const localUrl = `http://${LOCAL_HOST}:${port}${site.basePath}`;
  const browser = await chromium.launch({
    ...(opts.chromePath ? { executablePath: opts.chromePath } : { channel: 'chrome' }),
    args: [`--host-resolver-rules=MAP ${LOCAL_HOST} 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=http://${LOCAL_HOST}:${port}`],
  });
  try {
    const context = await browser.newContext({ bypassCSP: true, serviceWorkers: 'block' });
    let pages = opts.pages && opts.pages.length ? opts.pages : null;
    if (!pages) {
      const home = await context.newPage();
      const hrefs = await home.goto(localUrl, { timeout: 30000 }).then(() => home.$$eval('a[href]', (as) => as.map((a) => a.href)), () => []);
      await home.close();
      pages = pickPages(hrefs.filter((href) => !isIgnored(toSitePath(href, localUrl) || '', settings.ignorePaths)), localUrl, opts.maxPages || 10);
    }
    // Measure contrast on the copy being checked only; the live site needs no table.
    const measurements = [];
    const moreContrastSupport = [];
    const prProblems = await inspectSite(context, localUrl, pages, { ...settings, measurements, moreContrastSupport });
    let liveProblems = null;
    let comparisonNote = '';
    let liveUrl = site.liveUrl;
    if (liveUrl) {
      const status = await context.request.get(liveUrl, { timeout: 15000 }).then((r) => r.status(), (e) => e.message.split('\n')[0]);
      if (status === 200) liveProblems = await inspectSite(context, liveUrl, pages, settings);
      else { comparisonNote = `${liveUrl} returned ${status}`; liveUrl = null; }
    } else comparisonNote = 'turned off';
    let result = compareProblems(prProblems, liveProblems);
    if (liveProblems && result.newProblems.length) {
      // Check the live pages once more so a passing glitch there does not count as new.
      const again = [...new Set(result.newProblems.map((p) => p.page))];
      liveProblems.push(...await inspectSite(context, liveUrl, again, settings));
      result = compareProblems(prProblems, liveProblems);
    }
    return { result, pages, liveUrl, comparisonNote, measurements, moreContrastSupport };
  } finally {
    await browser.close();
    server.close();
  }
}

// A typo here would quietly skip the extra modes, so refuse anything but true or false.
function parseSwitch(name, value) {
  const v = (value || 'false').trim().toLowerCase();
  if (v !== 'true' && v !== 'false') throw new Error(`${name} must be true or false, not "${value}"`);
  return v === 'true';
}

async function main(env) {
  const sitePath = (p) => (p.startsWith('/') ? p : `/${p}`);
  const list = (v) => (v || '').split(/[\s,]+/).filter(Boolean);
  const report = await runCheck({
    siteDir: env.SITE_DIR,
    repository: env.GITHUB_REPOSITORY,
    pages: list(env.PAGES).map(sitePath),
    maxPages: Number(env.MAX_PAGES) || 10,
    basePath: env.BASE_PATH,
    liveUrl: env.LIVE_URL,
    axeTags: list(env.AXE_TAGS || WCAG_AA_TAGS.join(',')),
    ignorePaths: list(env.IGNORE_PATHS).map(sitePath),
    moreContrast: parseSwitch('more-contrast', env.MORE_CONTRAST),
    lessContrast: parseSwitch('less-contrast', env.LESS_CONTRAST),
    chromePath: env.CHROME_PATH,
  });
  const md = renderSummary(report);
  process.stdout.write(md);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
  for (const p of mergeSchemes(report.result.newProblems).slice(0, 10)) {
    console.log(`::error title=Site check::${describe(p).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);
  }
  for (const text of recommendMoreContrast(report.moreContrastSupport, report.measurements)) {
    console.log(`::warning title=Site check::${text.replace(/[*`]/g, '').replace(/%/g, '%25')}`);
  }
  return report.result.newProblems.length ? 1 : 0;
}

if (require.main === module) {
  main(process.env).then((code) => { process.exitCode = code; }, (e) => {
    console.log(`::error title=Site check::The check could not run: ${e.message.split('\n')[0]}`);
    process.exitCode = 1;
  });
}

const ALL_MODES = [...MODES, ...MORE_CONTRAST_MODES, ...LESS_CONTRAST_MODES];

module.exports = { ALL_MODES, emulateMode, deriveSite, resolveStaticPath, startStaticServer, pickPages, isIgnored, compareProblems, renderSummary, axeProblems, summariseContrast, unchangedModes, recommendMoreContrast, parseSwitch, runCheck };
