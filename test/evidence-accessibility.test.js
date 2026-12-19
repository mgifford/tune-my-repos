const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

test('evidence UI: a skip link is the first body link and targets the main landmark', () => {
  const body = html.slice(html.indexOf('<body>'));
  const firstAnchor = body.match(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
  assert.ok(firstAnchor);
  assert.equal(firstAnchor[1], '#mainContent');
  assert.match(firstAnchor[2], /Skip to main content/);
  assert.match(html, /<main\b[^>]*id="mainContent"[^>]*tabindex="-1"/);
});

test('evidence UI: the collection profile and evidence export have associated visible instructions', () => {
  assert.match(html, /<label\s+for="collectionProfile">Evidence collection profile<\/label>/);
  assert.match(html, /<select\s+id="collectionProfile"\s+aria-describedby="collectionProfileHelp">/);
  assert.match(html, /<small\s+id="collectionProfileHelp">[\s\S]*Account scans always use the basic profile/);
  assert.match(html, /<button\s+id="exportEvidenceJson"[^>]*type="button"[^>]*aria-describedby="evidenceExportHelp"/);
  assert.match(html, /<p\s+id="evidenceExportHelp"[^>]*>Optional shared evidence export/);
  assert.match(html, /<p\s+id="evidenceExportStatus"[^>]*role="status"/);
});

test('evidence UI: the new evidence modules load before the analyzer and renderer', () => {
  const required = [
    'repository-evidence.js', 'governance-resolution.js', 'license-evidence.js',
    'contribution-policy.js', 'activity-evidence.js', 'evidence-view.js'
  ];
  for (const script of required) {
    const match = html.match(new RegExp(`<script src="${script.replace('.', '\\.')}"></script>`));
    assert.ok(match, `${script} is not loaded`);
    assert.ok(html.indexOf(script) < html.indexOf('<script src="app.js">'), `${script} must load before app.js`);
  }
  assert.ok(html.indexOf('repository-evidence.js') < html.indexOf('<script src="analyzer.js">'));
});

test('evidence UI: state labels are text and disclosures use native details and summary', () => {
  assert.match(app, /state\.textContent = view\.labelState\(item\.state\)/);
  assert.match(app, /state\.textContent = row\.state_label/);
  assert.match(app, /const details = document\.createElement\('details'\)/);
  assert.match(app, /const summary = document\.createElement\('summary'\)/);
  assert.match(app, /if \(autoOpen\) \{[\s\S]*?Evidence sources and limitations/);
  assert.doesNotMatch(app, /details\.open\s*=/, 'native disclosure state must not be forced by the evidence renderer');
  assert.match(app, /view\.evidenceRows\(result\)\.forEach/);
});

test('evidence styles: keyboard focus, forced colours, contrast preferences and reduced motion are covered', () => {
  assert.match(css, /color-scheme:\s*light dark/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media\s*\(forced-colors:\s*active\)/);
  assert.match(css, /@media\s*\(prefers-contrast:\s*more\)/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /\.skip-link:focus/);
  assert.match(css, /\.evidence-state\s*\{[\s\S]*?border:\s*1px solid currentColor/);
});

test('evidence UI: the existing prioritised checklist remains the finding list for each card', () => {
  assert.match(app, /Prioritized checklist \(P1 first\)/);
  assert.match(app, /const evidencePanel = createEvidencePanel\(result/);
  assert.match(app, /const sortedFindings = sortFindings\(result\.findings\)/);
  assert.match(app, /card\.appendChild\(evidencePanel\)/);
});

test('evidence UI: a retained-stale warning is not overwritten by the cache-only summary', () => {
  assert.match(app, /failedCount === 0 && retainedCount === 0 && fromCache > 0/);
  assert.match(app, /previousResultMatchesRepository\(previousCandidate, repo\.id\)/);
  assert.match(app, /previousResultMatchesRepository\(previousRest, repos\[rest\]\.id\)/);
});
