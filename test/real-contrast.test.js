const test = require('node:test');
const assert = require('node:assert/strict');
const { describeChange, isMeasured, targetFor, renderReport } = require('../scripts/real-contrast.cjs');

const plain = { contrast: 'no-preference', forced: false };

test('real contrast: says what the page sees when the setting is on', () => {
  assert.equal(describeChange(plain, { contrast: 'more', forced: false }), 'prefers-contrast: more');
  assert.equal(describeChange(plain, { contrast: 'more', forced: true }), 'forced colours, prefers-contrast: more');
});

test('real contrast: no change or no first result is unknown, not a pass', () => {
  assert.match(describeChange(plain, plain), /could not be determined/);
  assert.match(describeChange(undefined, plain), /could not be determined/);
});

test('real contrast: AAA applies only to more contrast in the page\'s own colours', () => {
  assert.equal(targetFor({ contrast: 'more', forced: false }), 'AAA');
  assert.equal(targetFor({ contrast: 'more', forced: true }), 'system colours, 4.5:1');
  assert.equal(targetFor({ contrast: 'less', forced: false }), 'AA');
});

test('real contrast: a page where axe found no text was not tested', () => {
  assert.equal(isMeasured({ passed: 0, below: [] }), false);
  assert.equal(isMeasured(undefined), false);
  assert.equal(isMeasured({ passed: 3, below: [] }), true);
});

test('real contrast: the report says which text is below target, and how much was measured', () => {
  const row = { setting: 'Dark', browser: 'Safari 1', page: '/a/', change: 'prefers-contrast: more', target: 'AAA', measured: 40, below: ['.hint 5:1'], unmeasured: 2 };
  const report = renderReport({ system: 'Test', rows: [row], problems: [] });
  assert.match(report, /\| AAA \| 40 \| 1 \| 2 \|/);
  assert.match(report, /- Dark, Safari 1, \/a\/: `\.hint 5:1`/);
});

test('real contrast: the report lists what was not tested', () => {
  const report = renderReport({ system: 'Test', rows: [], problems: ['Safari, setting on: no | session'] });
  assert.match(report, /### Not tested\n\n- Safari, setting on: no \\\| session/);
  assert.match(report, /not show WCAG conformance/);
});
