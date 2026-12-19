/**
 * Deterministic, bounded license evidence helpers.
 *
 * These functions identify candidate SPDX expressions and document signals.
 * They do not select a license, assess legal compatibility, or decide whether
 * a license is open source. GitHub metadata and document text are kept as
 * separate observations so a disagreement is visible rather than overwritten.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.LicenseEvidence = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SPDX_LICENSE_LIST_URL = 'https://spdx.org/licenses/';
  const OSI_LICENSE_LIST_URL = 'https://opensource.org/licenses/';
  const REUSE_SPEC_URL = 'https://reuse.software/spec-3.3/';
  const LICENSE_FILE_PATTERN = /^(?:licen[cs]e|copying|unlicense)(?:[-._][a-z0-9._-]+)?$/i;
  const MAX_TEXT_CHARS = 200000;

  function normaliseText(value) {
    return String(value || '').replace(/\r/g, '\n').slice(0, MAX_TEXT_CHARS).toLowerCase().replace(/\s+/g, ' ');
  }

  function basename(path) {
    return String(path || '').replace(/\\/g, '/').split('/').pop();
  }

  function findLicenseFiles(files) {
    return [...new Set([...files || []].map((path) => String(path).replace(/\\/g, '/'))) ]
      .filter((path) => !path.includes('/') && LICENSE_FILE_PATTERN.test(path))
      .sort((a, b) => a.localeCompare(b));
  }

  function findReuseStructure(files) {
    const paths = [...new Set([...files || []].map((path) => String(path).replace(/\\/g, '/')))];
    const licensesDir = paths.filter((path) => /^licenses\//i.test(path) && !path.endsWith('/'));
    const dep5 = paths.some((path) => /^\.reuse\/dep5$/i.test(path));
    const reuseToml = paths.some((path) => /^reuse\.toml$/i.test(path));
    return {
      reuse_toml: reuseToml,
      dep5: dep5,
      licenses_directory: licensesDir.sort((a, b) => a.localeCompare(b)),
      has_reuse_structure: reuseToml || dep5 || licensesDir.length > 0
    };
  }

  /**
   * Parse the SPDX expression subset used in license headers. Parentheses and
   * WITH exceptions are kept out of the license-ID list: an exception is not a
   * second license.
   */
  function parseSpdxExpression(expression) {
    const tokens = String(expression || '').match(/\(|\)|[A-Za-z0-9][A-Za-z0-9.+-]*/g) || [];
    if (tokens.length === 0) return { ok: false, licenses: [], exceptions: [] };
    let index = 0;
    const licenses = [];
    const exceptions = [];
    const peek = () => tokens[index];
    const take = () => tokens[index++];
    const isId = (token) => /^[A-Za-z0-9][A-Za-z0-9.+-]*$/.test(token || '');

    const parseTerm = () => {
      const token = peek();
      if (token === '(') {
        take();
        if (!parseOr()) return false;
        if (peek() !== ')') return false;
        take();
        return true;
      }
      if (!isId(token)) return false;
      const license = take();
      if (!licenses.includes(license)) licenses.push(license);
      if (peek() && peek().toUpperCase() === 'WITH') {
        take();
        const exception = take();
        if (!isId(exception)) return false;
        exceptions.push(exception);
      }
      return true;
    };

    const parseAnd = () => {
      if (!parseTerm()) return false;
      while (peek() && peek().toUpperCase() === 'AND') {
        take();
        if (!parseTerm()) return false;
      }
      return true;
    };

    const parseOr = () => {
      if (!parseAnd()) return false;
      while (peek() && peek().toUpperCase() === 'OR') {
        take();
        if (!parseAnd()) return false;
      }
      return true;
    };

    const ok = parseOr() && index === tokens.length;
    return { ok, licenses: ok ? licenses : [], exceptions: ok ? exceptions : [] };
  }

  function splitSpdxExpression(expression) {
    return parseSpdxExpression(expression).licenses;
  }

  function extractSpdxHeaders(text) {
    const expressions = [];
    const pattern = /SPDX-License-Identifier\s*:\s*([^\r\n*]+)/gi;
    let match;
    while ((match = pattern.exec(String(text || '')))) {
      const expression = match[1].replace(/\*\/\s*$/, '').trim();
      if (expression && /^[A-Za-z0-9.()+-]+(?:\s+(?:OR|AND|WITH)\s+[A-Za-z0-9.()+-]+)*$/i.test(expression)) {
        if (!expressions.includes(expression)) expressions.push(expression);
      }
      if (expressions.length >= 20) break;
    }
    return expressions;
  }

  function textCandidate(spdxId, confidence, signals, text) {
    return {
      spdx_id: spdxId,
      confidence,
      method: 'phrase-match',
      matched_signals: signals.filter(([, pattern]) => pattern.test(text)).map(([name]) => name)
    };
  }

  function identifyLicenseText(input) {
    const raw = String(input || '').slice(0, MAX_TEXT_CHARS);
    const text = normaliseText(raw);
    // Use the first GNU license title in the document. GPLv3 and AGPLv3 both
    // mention other GNU licenses later in their body; those references must
    // not create a second candidate for the same license file.
    const gnuTitleMatch = text.match(/\bgnu (affero |lesser |library )?general public license\b/);
    const gnuTitle = gnuTitleMatch
      ? (gnuTitleMatch[1] === 'affero ' ? 'agpl' : gnuTitleMatch[1] ? 'lgpl' : 'gpl')
      : null;
    const expressions = extractSpdxHeaders(raw);
    const candidates = [];
    const add = (candidate) => {
      if (!candidate || candidates.some((item) => item.spdx_id === candidate.spdx_id)) return;
      candidates.push(candidate);
    };

    for (const expression of expressions) {
      for (const id of parseSpdxExpression(expression).licenses) {
        add({ spdx_id: id, confidence: 'high', method: 'spdx-header', matched_signals: ['spdx-license-identifier'] });
      }
    }

    const checks = [
      ['MIT', [
        ['permission grant', /permission is hereby granted, free of charge/],
        ['as-is warranty', /the software is provided ["']?as is["']?/]
      ]],
      ['Apache-2.0', [
        ['apache license', /apache license/],
        ['version 2.0', /version 2\.0|apache\.org\/licenses\/license-2\.0/]
      ]],
      ['AGPL-3.0-only', [
        ['affero license', /gnu affero general public license/],
        ['version 3', /version 3/]
      ]],
      ['GPL-3.0-only', [
        ['gpl text', /gnu general public license/],
        ['version 3', /version 3/]
      ]],
      ['LGPL-3.0-only', [
        ['lesser gpl text', /gnu lesser general public license/],
        ['version 3', /version 3/]
      ]],
      ['MPL-2.0', [
        ['mozilla public license', /mozilla public license/],
        ['version 2.0', /version 2\.0/]
      ]],
      ['BSL-1.0', [
        ['boost software license', /boost software license/],
        ['version 1.0', /version 1\.0/]
      ]],
      ['BSD-3-Clause', [
        ['redistribution text', /redistribution and use in source and binary forms/],
        ['endorsement clause', /neither the name/]
      ]],
      ['ISC', [
        ['isc permission grant', /permission to use, copy, modify, and\/or distribute this software for any purpose with or without fee/]
      ]],
      ['CC0-1.0', [
        ['cc0 label', /cc0 1\.0 universal|creative commons zero/]
      ]],
      ['CC-BY-4.0', [
        ['cc by label', /creative commons attribution 4\.0/]
      ]],
      ['Unlicense', [
        ['unlicense text', /free and unencumbered software released into the public domain/]
      ]],
      ['Elastic-2.0', [
        ['elastic license', /elastic license 2\.0/]
      ]],
      ['BUSL-1.1', [
        ['business source license', /business source license 1\.1/]
      ]]
    ];

    const gnuFamily = {
      'AGPL-3.0-only': 'agpl',
      'GPL-3.0-only': 'gpl',
      'LGPL-3.0-only': 'lgpl'
    };
    for (const [spdxId, signals] of checks) {
      if (gnuFamily[spdxId] && gnuTitle && gnuFamily[spdxId] !== gnuTitle) continue;
      if (signals.every(([, pattern]) => pattern.test(text))) {
        add(textCandidate(spdxId, 'medium', signals, text));
      }
    }

    // A version-3 GNU text that includes the "or later" grant identifies the
    // SPDX -or-later expression; without it, do not guess between -only and
    // a separately granted later-version option.
    // GPLv3 and AGPLv3 license texts include a "How to Apply" template notice
    // containing "any later version". It is an example, not this project's
    // grant. Look for a project notice before the appendix only.
    const appendixIndex = text.search(/how to apply these terms/i);
    const noticeText = appendixIndex >= 0 ? text.slice(0, appendixIndex) : text;
    const isGpl3 = candidates.some((item) => item.spdx_id === 'GPL-3.0-only');
    const isLgpl3 = candidates.some((item) => item.spdx_id === 'LGPL-3.0-only');
    const isAgpl3 = candidates.some((item) => item.spdx_id === 'AGPL-3.0-only');
    if (isGpl3 && /version 3\b.{0,120}?any later version/.test(noticeText)) {
      candidates.find((item) => item.spdx_id === 'GPL-3.0-only').spdx_id = 'GPL-3.0-or-later';
    }
    if (isLgpl3 && /version 3\b.{0,120}?any later version/.test(noticeText)) {
      candidates.find((item) => item.spdx_id === 'LGPL-3.0-only').spdx_id = 'LGPL-3.0-or-later';
    }
    if (isAgpl3 && /version 3\b.{0,120}?any later version/.test(noticeText)) {
      candidates.find((item) => item.spdx_id === 'AGPL-3.0-only').spdx_id = 'AGPL-3.0-or-later';
    }

    candidates.sort((a, b) => {
      const order = { high: 0, medium: 1, low: 2 };
      return order[a.confidence] - order[b.confidence] || a.spdx_id.localeCompare(b.spdx_id);
    });

    return {
      candidates,
      expressions,
      unidentified: candidates.length === 0,
      text_was_truncated: String(input || '').length > MAX_TEXT_CHARS,
      boundaries: [
        'Phrase matching is heuristic and is not a legal opinion.',
        'A matching SPDX identifier does not establish that the whole repository uses one license or that the terms are compatible.'
      ]
    };
  }

  function canonicalId(id) {
    const value = String(id || '').trim();
    if (!value) return '';
    const aliases = {
      'GPL-3.0': 'GPL-3.0-only',
      'GPL-2.0': 'GPL-2.0-only',
      'LGPL-3.0': 'LGPL-3.0-only',
      'LGPL-2.1': 'LGPL-2.1-only',
      'AGPL-3.0': 'AGPL-3.0-only'
    };
    return (aliases[value.toUpperCase()] || value).toLowerCase();
  }

  function compareLicenseEvidence(metadataSpdx, identification) {
    const metadata = String(metadataSpdx || '').trim();
    const candidates = (identification && identification.candidates) || [];
    const expressions = (identification && identification.expressions) || [];
    const documentIds = [...new Set([
      ...candidates.map((item) => item.spdx_id),
      ...expressions.flatMap((expression) => parseSpdxExpression(expression).licenses)
    ])].filter(Boolean);
    if (!metadata) {
      return { status: 'not-comparable', reason: 'GitHub metadata did not report a license identifier.', metadata_spdx: null, document_candidates: documentIds };
    }
    if (metadata.toUpperCase() === 'NOASSERTION') {
      return { status: 'undetermined', reason: 'GitHub returned NOASSERTION; it does not establish that no license exists.', metadata_spdx: 'NOASSERTION', document_candidates: documentIds };
    }
    if (documentIds.length === 0) {
      return { status: 'not-comparable', reason: 'No identifiable license document candidate was collected.', metadata_spdx: metadata, document_candidates: [] };
    }
    const metadataIds = splitSpdxExpression(metadata).map(canonicalId).filter(Boolean);
    const documentCanonical = documentIds.map(canonicalId);
    const shared = metadataIds.filter((id) => documentCanonical.includes(id));
    if (shared.length > 0) {
      return { status: 'consistent', metadata_spdx: metadata, document_candidates: documentIds, shared };
    }
    const metadataFamilyAmbiguous = splitSpdxExpression(metadata)
      .map((id) => id.toUpperCase())
      .filter((id) => /^(?:AGPL|GPL|LGPL)-\d+(?:\.\d+)*$/.test(id));
    if (metadataFamilyAmbiguous.length > 0) {
      const familyBase = (id) => canonicalId(id).replace(/-(?:only|or-later)$/, '');
      const documentFamilies = documentCanonical.map(familyBase);
      const familyMatch = metadataFamilyAmbiguous
        .map((id) => canonicalId(id).replace(/-(?:only|or-later)$/, ''))
        .filter((family) => documentFamilies.includes(family));
      if (familyMatch.length > 0) {
        return {
          status: 'consistent',
          basis: 'gnu-version-family',
          reason: 'GitHub reported a GNU family identifier without distinguishing -only from -or-later; the document gives the more specific expression.',
          metadata_spdx: metadata,
          document_candidates: documentIds,
          shared: familyMatch
        };
      }
    }
    const lowConfidence = candidates.every((item) => item.confidence === 'low');
    if (lowConfidence) {
      return { status: 'undetermined', reason: 'Document identification had low confidence.', metadata_spdx: metadata, document_candidates: documentIds };
    }
    return { status: 'disagreement', metadata_spdx: metadata, document_candidates: documentIds };
  }

  function multipleLicenseIndicators({ files = [], metadataSpdx = null, identification = null } = {}) {
    const indicators = [];
    const licenseFiles = findLicenseFiles(files);
    const reuse = findReuseStructure(files);
    const expressions = identification?.expressions || [];
    const candidates = identification?.candidates || [];
    if (licenseFiles.length > 1) indicators.push('multiple-root-license-files');
    if (reuse.licenses_directory.length > 1) indicators.push('multiple-reuse-license-directory-files');
    if (/ \b(?:OR|AND)\b|^\s*\(?\s*[A-Za-z0-9.+-]+\s+(?:OR|AND)\s+/i.test(metadataSpdx || '')) {
      indicators.push('metadata-spdx-expression');
    }
    if (expressions.some((expression) => /\s+(?:OR|AND)\s+/i.test(expression)) || expressions.length > 1) {
      indicators.push('document-spdx-expressions');
    }
    if (candidates.length > 1) indicators.push('multiple-document-candidates');
    return { multiple: indicators.length > 0, indicators };
  }

  return {
    SPDX_LICENSE_LIST_URL,
    OSI_LICENSE_LIST_URL,
    REUSE_SPEC_URL,
    LICENSE_FILE_PATTERN,
    findLicenseFiles,
    findReuseStructure,
    extractSpdxHeaders,
    parseSpdxExpression,
    splitSpdxExpression,
    identifyLicenseText,
    compareLicenseEvidence,
    multipleLicenseIndicators
  };
});
