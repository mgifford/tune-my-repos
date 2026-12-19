const test = require('node:test');
const assert = require('node:assert/strict');

const license = require('../license-evidence.js');

const MIT_TEXT = 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.';
const APACHE_TEXT = 'Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/LICENSE-2.0';
const AGPL_TEXT = 'GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007\n\nThis license is designed to ensure cooperation. The GNU General Public License permits other arrangements.';
const GPL_TEXT = 'GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\n\nSection 13 refers to the GNU Affero General Public License for network use.';

test('license: root filenames are found while REUSE files are a separate structure', () => {
  const files = ['LICENSE', 'LICENSE-MIT', 'COPYING.LESSER', 'docs/LICENSE.md', 'LICENSES/MIT.txt', 'LICENSES/Apache-2.0.txt', 'REUSE.toml', '.reuse/dep5', 'src/index.js'];
  assert.deepEqual(license.findLicenseFiles(files), ['COPYING.LESSER', 'LICENSE', 'LICENSE-MIT']);
  const reuse = license.findReuseStructure(files);
  assert.equal(reuse.reuse_toml, true);
  assert.equal(reuse.dep5, true);
  assert.deepEqual(reuse.licenses_directory, ['LICENSES/Apache-2.0.txt', 'LICENSES/MIT.txt']);
  assert.equal(reuse.has_reuse_structure, true);
});

test('license: common document phrases produce candidates, not a license assignment', () => {
  const mit = license.identifyLicenseText(MIT_TEXT);
  assert.deepEqual(mit.candidates.map((item) => item.spdx_id), ['MIT']);
  assert.equal(mit.candidates[0].confidence, 'medium');
  assert.equal(mit.unidentified, false);
  assert.match(mit.boundaries.join(' '), /not a legal opinion/);

  const apache = license.identifyLicenseText(APACHE_TEXT);
  assert.deepEqual(apache.candidates.map((item) => item.spdx_id), ['Apache-2.0']);
});

test('license: an SPDX header has higher confidence and can express alternatives', () => {
  const result = license.identifyLicenseText('// SPDX-License-Identifier: MIT OR Apache-2.0\nsome source');
  assert.deepEqual(result.expressions, ['MIT OR Apache-2.0']);
  assert.deepEqual(result.candidates.map((item) => item.spdx_id).sort(), ['Apache-2.0', 'MIT']);
  assert.ok(result.candidates.every((item) => item.confidence === 'high'));
  assert.equal(license.multipleLicenseIndicators({ metadataSpdx: 'MIT OR Apache-2.0', identification: result }).multiple, true);
});

test('license: SPDX WITH exceptions are not counted as a second license', () => {
  const result = license.identifyLicenseText('// SPDX-License-Identifier: GPL-2.0-only WITH Classpath-exception-2.0');
  assert.deepEqual(result.candidates.map((item) => item.spdx_id), ['GPL-2.0-only']);
  assert.equal(license.multipleLicenseIndicators({ identification: result }).multiple, false);
});

test('license: parenthesised SPDX expressions compare by license ID, not by punctuation', () => {
  const result = license.identifyLicenseText('// SPDX-License-Identifier: (MIT OR Apache-2.0) AND BSD-3-Clause');
  assert.deepEqual(result.candidates.map((item) => item.spdx_id).sort(), ['Apache-2.0', 'BSD-3-Clause', 'MIT']);
  assert.equal(license.compareLicenseEvidence('Apache-2.0', result).status, 'consistent');
  assert.equal(result.candidates.some((item) => item.spdx_id.includes(')')), false);
});

test('license: a LICENSE filename with unfamiliar text is unidentified, not assumed open source', () => {
  const result = license.identifyLicenseText('All rights reserved. Internal use only. Contact legal before redistribution.');
  assert.equal(result.unidentified, true);
  assert.deepEqual(result.candidates, []);
});

test('license: NOASSERTION is undetermined rather than an absence or a disagreement', () => {
  const identification = license.identifyLicenseText(MIT_TEXT);
  const result = license.compareLicenseEvidence('NOASSERTION', identification);
  assert.equal(result.status, 'undetermined');
  assert.equal(result.metadata_spdx, 'NOASSERTION');
  assert.ok(result.reason.includes('does not establish that no license exists'));
});

test('license: GNU family detection does not create cross-license candidates from body references', () => {
  const agpl = license.identifyLicenseText(AGPL_TEXT);
  assert.deepEqual(agpl.candidates.map((item) => item.spdx_id), ['AGPL-3.0-only']);
  const gpl = license.identifyLicenseText(GPL_TEXT);
  assert.deepEqual(gpl.candidates.map((item) => item.spdx_id), ['GPL-3.0-only']);
});

test('license: a GitHub GNU family identifier is not reported as a disagreement with a specific -or-later document', () => {
  const agpl = license.identifyLicenseText(`${AGPL_TEXT}\n\nYou may use this under version 3 or, at your option, any later version.`);
  assert.equal(license.compareLicenseEvidence('AGPL-3.0', agpl).status, 'consistent');
  assert.equal(license.compareLicenseEvidence('AGPL-3.0', agpl).basis, 'gnu-version-family');
});

test('license: the GNU How to Apply appendix does not turn a sole-version text into or-later', () => {
  const withAppendix = `${AGPL_TEXT}\n\nHow to Apply These Terms to Your New Programs\n\nIf you develop a new program, you may use either version 3 of the License, or (at your option) any later version.`;
  const result = license.identifyLicenseText(withAppendix);
  assert.deepEqual(result.candidates.map((item) => item.spdx_id), ['AGPL-3.0-only']);
  assert.equal(license.compareLicenseEvidence('AGPL-3.0-only', result).status, 'consistent');
});

test('license: metadata and document candidates can agree, disagree or be non-comparable', () => {
  const mit = license.identifyLicenseText(MIT_TEXT);
  assert.equal(license.compareLicenseEvidence('MIT', mit).status, 'consistent');
  assert.equal(license.compareLicenseEvidence('Apache-2.0', mit).status, 'disagreement');
  assert.equal(license.compareLicenseEvidence(null, mit).status, 'not-comparable');
  const unknownDocument = license.identifyLicenseText('All rights reserved.');
  assert.equal(license.compareLicenseEvidence('MIT', unknownDocument).status, 'not-comparable');
});

test('license: multiple indicators do not attempt to choose among licenses', () => {
  const indicators = license.multipleLicenseIndicators({
    files: ['LICENSE', 'LICENSE-APACHE', 'LICENSES/MIT.txt'],
    metadataSpdx: 'MIT OR Apache-2.0',
    identification: license.identifyLicenseText(MIT_TEXT)
  });
  assert.equal(indicators.multiple, true);
  assert.ok(indicators.indicators.includes('multiple-root-license-files'));
  assert.ok(indicators.indicators.includes('metadata-spdx-expression'));
});
