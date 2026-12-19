/**
 * Deterministic contribution-policy keyword analysis.
 *
 * The detector is deliberately conservative: a keyword, a quotation, an
 * example or a historical note is not a current requirement. It returns
 * "mentioned" or "unknown" when the context does not support a stronger
 * conclusion. It never accepts an agreement or votes on its terms.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ContributionPolicy = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VALUES = Object.freeze([
    'required', 'optional', 'not_required', 'mentioned',
    'not_detected', 'conflicting', 'unknown'
  ]);
  const CLA_TERM = /\bContributor Licen[cs]e Agreements?\b|\bCLAs?\b/;
  const DCO_TERM = /\bDeveloper Certificate of Origin\b|\bDCOs?\b/;
  const SIGNOFF_TERM = /\bSigned-off-by\b|\bsign[- ]?offs?\b|\bsign off\b/i;
  const INBOUND_OUTBOUND_TERM = /\binbound\s*=\s*outbound\b|\binbound (?:licensing )?(?:equals|is equivalent to) outbound\b/i;

  const REQUIREMENT_CUE = /\b(?:must|shall|required?|requires|mandatory|needs? to|have to|has to|expected to|asked to|enforce[ds]?)\b/i;
  const OPTIONAL_CUE = /\b(?:optional|optionally|voluntary|at (?:your|the contributor's) (?:option|discretion)|if (?:you|they)? ?(?:wish|want|choose))\b/i;
  const POSSIBILITY_CUE = /\b(?:may|might|can)\s+(?:also\s+)?(?:sign|complete|agree|submit|use|provide)\b/i;
  const NEGATION_PATTERNS = [
    /\b(?:do|does|did)\s+not\s+(?:require|need|ask for)\b/i,
    /\b(?:don't|doesn't|didn't)\s+(?:require|need|have to)\b/i,
    /\b(?:do|does|did)\s+not\s+(?:have to|need to)\s+(?:sign|complete|agree|submit|provide)\b/i,
    /\b(?:not|never)\s+(?:required|necessary|needed|mandatory|enforced)\b/i,
    /\bno\s+(?:longer\s+)?(?:CLA|DCO|contributor licen[cs]e agreement|developer certificate of origin|agreement)\b/i,
    /\bno\s+longer\s+(?:require|requires|need|needs)\b/i,
    /\bnot\s+mandatory\b/i
  ];
  const HISTORY_CUE = /\b(?:used to|previously|formerly|historically|in the past|until \d{4})\b/i;
  const EDU_CUE = /\b(?:what (?:is|are)|overview|explained|tutorial|introduction to|learn about|this (?:section|guide|article|page) (?:explains|discusses|describes))\b/i;
  const GENERIC_SUBJECT = /\b(?:some|many|most|other|several|a number of|different)\s+(?:open[- ]source\s+)?(?:projects|organizations|organisations|repositories|maintainers|companies|foundations)\b/i;
  const QUOTATION_CUE = /\b(?:another|a different|other)\s+(?:project|organization|organisation|repository)\b|\btheir (?:CLA|DCO|agreement)\b|\bquoted?\b|\bexcerpt\b|\breproduced\b/i;

  function excerpt(text, maxLength = 240) {
    return String(text || '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
  }

  function documentIsAvailable(document) {
    if (!document || typeof document.text !== 'string') return false;
    const state = document.state || 'measured';
    return ['measured', 'cached', 'stale'].includes(state);
  }

  function paragraphsFrom(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const paragraphs = [];
    let inFence = false;
    let buffer = [];
    let quoted = false;

    const flush = () => {
      if (buffer.length > 0) {
        paragraphs.push({ text: buffer.join(' ').replace(/\s+/g, ' ').trim(), quoted });
        buffer = [];
      }
    };

    for (const rawLine of lines) {
      if (/^\s*(?:```|~~~)/.test(rawLine)) {
        inFence = !inFence;
        flush();
        continue;
      }
      if (inFence) continue;
      if (/^\s*$/.test(rawLine)) {
        flush();
        continue;
      }
      const isQuoted = /^\s*>/.test(rawLine);
      if (buffer.length > 0 && isQuoted !== quoted) flush();
      quoted = isQuoted;
      buffer.push(rawLine.replace(/^\s*>\s?/, ''));
    }
    flush();
    return paragraphs;
  }

  function splitClauses(sentence) {
    return String(sentence || '')
      .split(/\s*;\s*|\s+(?:but|however|whereas)\s+/i)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function sentencesFrom(paragraph) {
    const matches = paragraph.match(/[^.!?]+(?:[.!?]+|$)/g) || [paragraph];
    return matches.map((part) => part.trim()).filter(Boolean);
  }

  function contextIsNotPolicy(text) {
    const flags = [];
    if (GENERIC_SUBJECT.test(text)) flags.push('generic-subject');
    if (EDU_CUE.test(text)) flags.push('educational');
    if (QUOTATION_CUE.test(text)) flags.push('quotation-or-example');
    if (HISTORY_CUE.test(text)) flags.push('historical');
    if (flags.length === 0) return null;
    // Explicit first-person policy wording overrides generic educational
    // framing, except where the text says it is another project's policy.
    if (flags.includes('quotation-or-example')) return flags;
    if (/\b(?:this project|this repository)\b/i.test(text)) return null;
    if (/\b(?:we|our)\b/i.test(text) && !flags.includes('generic-subject')) return null;
    return flags;
  }

  function classifyClause(clause, quoted) {
    const text = clause.replace(/\s+/g, ' ').trim();
    if (!text) return null;
    if (quoted) return 'quoted';

    const negative = NEGATION_PATTERNS.find((pattern) => pattern.test(text)) ||
      (/\bno\s+(?:CLA|DCO|contributor licen[cs]e agreement|developer certificate of origin)\b/i.test(text));
    if (negative) return 'not_required';

    const history = HISTORY_CUE.test(text);
    if (/\bno longer\b/i.test(text)) return 'not_required';
    if (OPTIONAL_CUE.test(text)) return 'optional';
    if (history) return 'historical';
    if (POSSIBILITY_CUE.test(text)) return 'optional';
    if (/\b(?:may|might|could)\s+be\s+(?:required|necessary|asked)\b/i.test(text)) return 'mentioned';
    if (REQUIREMENT_CUE.test(text) || /\bsign(?:ing)?\s+(?:the|a|our|an)?\s*(?:CLA|DCO|contributor licen[cs]e agreement)\b/i.test(text)
      || /\bSigned-off-by\b.*\b(?:required|include|add)\b/i.test(text)) {
      return 'required';
    }
    return 'mentioned';
  }

  function scanDocuments(documents, termPattern, options = {}) {
    const available = [];
    const unavailable = [];
    const matches = [];

    for (const document of documents || []) {
      if (!documentIsAvailable(document)) {
        unavailable.push({
          source_url: document?.source_url || null,
          path: document?.path || null,
          state: document?.state || 'unavailable',
          note: document?.note || 'Source was not available for text analysis.'
        });
        continue;
      }
      available.push(document);
      for (const paragraph of paragraphsFrom(document.text)) {
        for (const sentence of sentencesFrom(paragraph.text)) {
          for (const clause of splitClauses(sentence)) {
            if (!termPattern.test(clause)) continue;
            let status = classifyClause(clause, paragraph.quoted);
            if (status === null) continue;
            const contextFlags = paragraph.quoted ? ['quoted'] : contextIsNotPolicy(clause);
            if (contextFlags && ['required', 'optional', 'not_required'].includes(status)) {
              // A current explicit negation remains meaningful even if the
              // surrounding paragraph is educational. An obligation inside an
              // example or quote is not this project's requirement.
              if (status !== 'not_required' || paragraph.quoted) {
                status = 'mentioned';
              }
            }
            matches.push({
              status,
              path: document.path || null,
              source_url: document.source_url || null,
              source_kind: document.source_kind || 'repository',
              excerpt: excerpt(clause),
              signals: [
                ...(contextFlags || []),
                ...(status === 'required' ? ['requirement-cue'] : []),
                ...(status === 'optional' ? ['optional-cue'] : []),
                ...(status === 'not_required' ? ['negation-cue'] : []),
                ...(status === 'historical' ? ['historical-cue'] : [])
              ]
            });
            if (matches.length >= 100) return { matches, available, unavailable };
          }
        }
      }
    }
    return { matches, available, unavailable };
  }

  function summarize(matches, available, unavailable, options = {}) {
    const required = matches.filter((item) => item.status === 'required');
    const optional = matches.filter((item) => item.status === 'optional');
    const notRequired = matches.filter((item) => item.status === 'not_required');
    const conflict = required.length > 0 && (optional.length > 0 || notRequired.length > 0);

    let value;
    if (conflict) value = 'conflicting';
    else if (required.length > 0) value = 'required';
    else if (notRequired.length > 0) value = 'not_required';
    else if (optional.length > 0) value = 'optional';
    else if (matches.length > 0) value = 'mentioned';
    else if (available.length === 0 || unavailable.length > 0) value = 'unknown';
    else value = 'not_detected';

    if (options.deriveFromDcoRequired && options.dcoRequired) {
      value = 'required';
      if (!matches.some((item) => item.signals.includes('implied-by-dco'))) {
        matches.push({
          status: 'required',
          path: null,
          source_url: options.dcoSourceUrl || null,
          source_kind: 'derived',
          excerpt: 'A Developer Certificate of Origin requirement implies a sign-off line.',
          signals: ['implied-by-dco']
        });
      }
    }

    let state = 'measured';
    if (value === 'unknown') state = available.length > 0 ? 'partial' : 'not-measured';
    else if (conflict || value === 'mentioned' || unavailable.length > 0) state = 'partial';
    if (value === 'not_detected' && unavailable.length > 0) {
      value = 'unknown';
      state = available.length > 0 ? 'partial' : 'not-measured';
    }

    const limitations = [];
    if (unavailable.length > 0) {
      limitations.push(`${unavailable.length} relevant source(s) could not be read; absence of a requirement is not established from the remaining sources.`);
    }
    if (available.length === 0) limitations.push('No contribution policy text was available for analysis.');
    if (conflict) limitations.push('Available sources make incompatible statements about a current contribution requirement; human review is needed.');
    if (matches.some((item) => item.signals.includes('quotation-or-example'))) {
      limitations.push('Requirement wording in a quotation or another project\'s policy was not treated as this project\'s policy.');
    }
    if (matches.some((item) => item.signals.includes('historical'))) {
      limitations.push('Historical mentions were not treated as current requirements.');
    }
    limitations.push('Keyword and clause detection does not establish the legal meaning, scope or adequacy of an agreement.');

    return {
      value,
      state,
      confidence: ['required', 'optional', 'not_required', 'conflicting'].includes(value)
        ? (unavailable.length > 0 ? 'medium' : 'high')
        : value === 'not_detected' ? 'medium' : 'low',
      matches,
      unavailable_sources: unavailable,
      limitations,
      source_count: available.length
    };
  }

  /**
   * @param {object} input
   * @param {Array<{text:string,path?:string,source_url?:string,state?:string,source_kind?:string}>} input.documents
   */
  function classifyContributionPolicy({ documents = [] } = {}) {
    const cla = scanDocuments(documents, CLA_TERM);
    const dco = scanDocuments(documents, DCO_TERM);
    const signoff = scanDocuments(documents, SIGNOFF_TERM);
    const inoutbound = scanDocuments(documents, INBOUND_OUTBOUND_TERM);

    const claSummary = summarize(cla.matches, cla.available, cla.unavailable);
    const dcoSummary = summarize(dco.matches, dco.available, dco.unavailable);
    const signoffSummary = summarize(signoff.matches, signoff.available, signoff.unavailable, {
      deriveFromDcoRequired: dcoSummary.value === 'required',
      dcoRequired: dcoSummary.value === 'required',
      dcoSourceUrl: (dco.matches.find((item) => item.status === 'required') || {}).source_url || null
    });
    const inboundSummary = summarize(inoutbound.matches, inoutbound.available, inoutbound.unavailable);
    if (inboundSummary.value === 'required' || inboundSummary.value === 'optional' || inboundSummary.value === 'not_required') {
      // inbound=outbound is a licensing arrangement, not an obligation. Its
      // presence is useful evidence but the classifier does not infer a duty.
      inboundSummary.value = 'mentioned';
      inboundSummary.state = inoutbound.matches.length > 0 ? 'partial' : inboundSummary.state;
    }

    return {
      cla: claSummary,
      dco: dcoSummary,
      signoff: signoffSummary,
      inbound_outbound: inboundSummary,
      conflicts: [
        ...(claSummary.value === 'conflicting' ? ['cla'] : []),
        ...(dcoSummary.value === 'conflicting' ? ['dco'] : [])
      ]
    };
  }

  return {
    VALUES,
    CLA_TERM,
    DCO_TERM,
    SIGNOFF_TERM,
    INBOUND_OUTBOUND_TERM,
    paragraphsFrom,
    sentencesFrom,
    splitClauses,
    classifyContributionPolicy
  };
});
