// Text and background colour pairs in styles.css, in every mode a visitor can ask for:
// AAA (WCAG 1.4.6) with more contrast, AA (WCAG 1.4.3) otherwise. Needs no browser, and
// covers hover, error and debug states that the site check does not open.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// Every :root rule in order, with the preferences its @media asks for.
const roots = [...css.matchAll(/(?:@media ([^{]+)\{\s*)?:root\s*\{([^}]*)\}/g)].map(([, media = '', body]) => ({
  dark: /prefers-color-scheme: dark/.test(media),
  contrast: (media.match(/prefers-contrast: (\w+)/) || [])[1],
  tokens: [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]),
}));

function tokensFor(dark, contrast) {
  const tokens = Object.fromEntries(roots
    .filter((r) => (!r.dark || dark) && (!r.contrast || r.contrast === contrast))
    .flatMap((r) => r.tokens));
  return (name) => {
    let value = tokens[`--${name}`];
    while (/^var\(/.test(value)) value = tokens[value.slice(4, -1)];
    assert.match(value || '', /^#[0-9a-f]{6}$/i, `--${name} is a six digit hex colour`);
    return value;
  };
}

function ratio(a, b) {
  const luminance = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

const onPage = ['text', 'text-secondary', 'link', 'link-visited', 'link-hover', 'status-good', 'status-warn', 'status-bad'];
const pairs = [
  ...onPage.flatMap((text) => [[text, 'background'], [text, 'surface']]),
  ['button-text', 'button-bg'], ['button-text', 'button-hover'],
  ['critical', 'tint-critical'], ['important', 'tint-important'], ['warning', 'tint-important'],
  ['recommended', 'tint-recommended'], ['success', 'tint-success'], ['optional', 'surface'],
  ['success', 'cache-hit-bg'], ['text', 'error-bg'], ['status-bad', 'error-bg'],
  ['info-text', 'info-bg'], ['info-heading', 'info-bg'], ['debug-text', 'debug-bg'],
];

for (const dark of [false, true]) {
  for (const contrast of ['no-preference', 'more', 'less']) {
    const needed = contrast === 'more' ? 7 : 4.5;
    test(`styles.css: text is at least ${needed}:1 in ${dark ? 'dark' : 'light'} mode, contrast ${contrast}`, () => {
      const token = tokensFor(dark, contrast);
      const low = pairs.map(([text, background]) => [`${text} on ${background}`, ratio(token(text), token(background))])
        .filter(([, r]) => r < needed).map(([name, r]) => `${name} ${r.toFixed(2)}`);
      assert.deepEqual(low, []);
    });
  }
}

test('styles.css: less contrast is softer than the default, and more contrast is stronger', () => {
  for (const dark of [false, true]) {
    const body = (contrast) => ratio(tokensFor(dark, contrast)('text'), tokensFor(dark, contrast)('background'));
    assert.ok(body('less') < body('no-preference'));
    assert.ok(body('more') > body('no-preference'));
  }
});
