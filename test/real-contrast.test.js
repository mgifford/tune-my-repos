const test = require('node:test');
const assert = require('node:assert/strict');
const { describeChange, targetFor, renderReport } = require('../scripts/real-contrast.cjs');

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
  assert.equal(targetFor({ contrast: 'more', forced: true }), 'system colours');
  assert.equal(targetFor({ contrast: 'less', forced: false }), 'AA');
});

test('real contrast: the report lists what was not tested', () => {
  const report = renderReport({ system: 'Test', rows: [], problems: ['Safari, setting on: no | session'] });
  assert.match(report, /### Not tested\n\n- Safari, setting on: no \\\| session/);
  assert.match(report, /not show WCAG conformance/);
});
