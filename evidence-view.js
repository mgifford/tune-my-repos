/**
 * Presentation helpers for repository evidence.
 *
 * These functions turn observations into short, text-first labels for the
 * existing results cards and Markdown export. They do not compute a score or
 * add recommendations beyond those already produced by the policy layer.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.EvidenceView = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STATE_LABELS = {
    measured: 'Measured',
    partial: 'Partial',
    cached: 'Cached',
    stale: 'Stale',
    'not-measured': 'Not measured',
    'not-found': 'Not found',
    'not-applicable': 'Not applicable',
    'rate-limited': 'Rate limited',
    'permission-denied': 'Permission denied',
    timeout: 'Timed out',
    'collection-error': 'Collection error',
    pending: 'Pending',
    unsupported: 'Unsupported',
    'invalid-url': 'Invalid URL',
    'needs-review': 'Needs review',
    'action-recommended': 'Action recommended',
    informational: 'Informational',
    resolved: 'Resolved'
  };

  const VALUE_LABELS = {
    required: 'Required',
    optional: 'Optional',
    not_required: 'Not required',
    mentioned: 'Mentioned',
    not_detected: 'Not detected in reviewed sources',
    unknown: 'Unknown',
    conflicting: 'Conflicting guidance'
  };

  const GOVERNANCE_VALUES = {
    present: 'Present in repository',
    'alternate-location': 'Present at a supported alternate location',
    inherited: 'Inherited from the organization',
    'linked-external': 'Linked from the README',
    'not-found': 'Not found in checked locations',
    'not-checked': 'Not checked',
    'lookup-failed': 'Lookup failed'
  };

  const METRIC_LABELS = {
    'governance.license': 'License file',
    'governance.contributing': 'Contribution guide',
    'governance.code_of_conduct': 'Code of conduct',
    'governance.security': 'Security policy',
    'governance.changelog': 'Changelog',
    'governance.accessibility': 'Accessibility guidance',
    'governance.sustainability': 'Sustainability guidance',
    'license.metadata': 'GitHub license metadata',
    'license.repository_files': 'License files',
    'license.document_identification': 'License text candidate',
    'license.metadata_document_agreement': 'Metadata and text comparison',
    'license.multiple_indicators': 'Multiple license indicators',
    'license.reuse_structure': 'REUSE structure',
    'license.external_references': 'External licensing references',
    'contribution.cla_requirement': 'Contribution license agreement',
    'contribution.dco_requirement': 'Developer Certificate of Origin',
    'contribution.signoff_requirement': 'Commit sign-off',
    'contribution.inbound_outbound': 'Inbound and outbound licensing',
    'contribution.policy_sources': 'Contribution policy sources',
    'activity.latest_commit': 'Latest commit',
    'activity.latest_human_commit': 'Latest identified human commit',
    'activity.latest_automated_commit': 'Latest identified automated commit',
    'activity.commits_12m': 'Commits in 12 months',
    'activity.human_commits_12m': 'Human commits in 12 months',
    'activity.active_contributors_12m': 'Active contributors in 12 months',
    'activity.contributor_concentration': 'Contributor concentration',
    'activity.bot_identification': 'Bot identification',
    'activity.release_cadence': 'Release cadence',
    'activity.archived': 'Archived status',
    'documentation.readme': 'README',
    'repository.description': 'Repository description',
    'repository.homepage': 'Repository website',
    'repository.topics': 'Repository topics',
    'workflows.presence': 'CI workflows',
    'community.issue_templates': 'Issue templates',
    'community.pull_request_template': 'Pull request template',
    'site.robots': 'Site robots.txt',
    'site.sitemap': 'Site sitemap',
    'site.page_metadata': 'Deployed page metadata'
  };

  function labelState(state) {
    return STATE_LABELS[state] || String(state || 'Unknown');
  }

  function t(value, maxLength = 280) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);
  }

  function escapeInline(value) {
    return t(value, 500).replace(/([\\`*_[\]<>])/g, '\\$1');
  }

  function observations(result) {
    return Array.isArray(result?.evidence?.observations) ? result.evidence.observations : [];
  }

  function find(result, metric) {
    return observations(result).find((observation) => observation.metric === metric) || null;
  }

  function valueText(observation) {
    if (!observation) return 'Not measured';
    const value = observation.value;
    if (observation.metric.startsWith('site.')
      && !['measured', 'cached', 'stale', 'not-found'].includes(observation.state)) {
      return labelState(observation.state);
    }
    if (observation.metric.startsWith('governance.')) {
      return GOVERNANCE_VALUES[value] || t(value);
    }
    if (observation.metric.startsWith('contribution.') && observation.metric !== 'contribution.policy_sources') {
      const base = VALUE_LABELS[value] || t(value);
      if (['mentioned', 'required'].includes(value) && observation.metric === 'contribution.cla_requirement') {
        return `${base}; terms not assessed`;
      }
      return base;
    }
    switch (observation.metric) {
      case 'license.metadata': {
        const spdx = value && value.spdx_id;
        if (!spdx) return 'No recognized license identifier reported';
        if (spdx === 'NOASSERTION') return 'NOASSERTION: license not characterized';
        return t(spdx);
      }
      case 'license.repository_files':
        if (!value || !Number.isFinite(value.count)) return 'Not measured';
        return value.count === 0 ? 'No recognized root license file found' : `${value.count} recognized file(s): ${(value.paths || []).join(', ')}`;
      case 'license.document_identification': {
        if (!value) return 'No text identification';
        const ids = (value.candidates || []).map((candidate) => candidate.spdx_id).filter(Boolean);
        return ids.length > 0 ? `${ids.join(', ')} (heuristic candidate)` : 'No known license candidate found';
      }
      case 'license.metadata_document_agreement': {
        if (!value) return 'Not compared';
        if (value.status === 'disagreement') return 'Disagreement between metadata and text candidates';
        if (value.status === 'consistent') return 'Metadata and text candidates agree';
        if (value.status === 'undetermined') return 'Undetermined';
        return 'Not comparable';
      }
      case 'license.multiple_indicators':
        return value && value.multiple ? `Yes: ${(value.indicators || []).join(', ')}` : 'No multiple-license indicator found';
      case 'license.reuse_structure':
        if (!value) return 'Not measured';
        if (value.has_reuse_structure) return `REUSE-related structure present (${value.licenses_directory?.length || 0} LICENSES file(s))`;
        return 'No REUSE-related structure found in the checked tree';
      case 'license.external_references':
        return Array.isArray(value) && value.length > 0 ? `${value.length} README link(s) to licensing references` : 'No external licensing reference found in checked README text';
      case 'contribution.policy_sources': {
        const sources = Array.isArray(value) ? value : [];
        return `${sources.length} source(s) checked${sources.some((source) => source.state !== 'measured') ? '; at least one unavailable' : ''}`;
      }
      case 'activity.latest_human_commit':
      case 'activity.latest_automated_commit':
      case 'activity.latest_commit':
        return value ? t(value) : (observation.state === 'measured' ? 'None identified in sample' : 'Not measured');
      case 'activity.commits_12m':
      case 'activity.human_commits_12m':
      case 'activity.active_contributors_12m':
        return Number.isFinite(value) ? String(value) : 'Not measured';
      case 'activity.contributor_concentration': {
        if (!value || value.denominator === 0 || value.top_contributor_share === null) return 'Not available: no included human commits';
        const share = Math.round(value.top_contributor_share * 100);
        return `Top contributor ${share}% (${value.numerator} of ${value.denominator} included human commits); ${value.contributors_for_50_percent} contributor(s) reach half`;
      }
      case 'activity.bot_identification': {
        if (!value) return 'Not measured';
        return `${value.automated_contributors} automated contributor(s); ${value.ambiguous_contributors} ambiguous`;
      }
      case 'activity.release_cadence': {
        if (!value || value.count_12m === null) return 'Not measured';
        if (value.count_12m === 0) return 'No GitHub releases in the 12-month sample';
        return `${value.count_12m} GitHub release(s) in 12 months; median interval ${value.median_interval_days === null ? 'not available' : `${value.median_interval_days} days`}`;
      }
      case 'activity.archived':
        return typeof value === 'boolean' ? (value ? 'Yes' : 'No') : 'Not measured';
      case 'documentation.readme':
        return value && value.present ? 'Present' : 'Not found at the repository root';
      case 'repository.description':
        return value ? 'Present' : 'Not provided';
      case 'repository.homepage':
        return value ? 'Present' : 'Not provided';
      case 'repository.topics':
        return Array.isArray(value) && value.length > 0 ? `${value.length} topic(s)` : 'No topics set';
      case 'workflows.presence':
        return value && value.has_workflows ? `${value.workflow_paths?.length || 0} workflow file(s)` : 'No workflow file found';
      case 'community.issue_templates':
        return value && value.present ? 'Present' : 'Not found';
      case 'community.pull_request_template':
        return value && value.present ? 'Present' : 'Not found';
      case 'site.robots':
        if (!value) return 'Not measured';
        if (!value.present) return 'Not found';
        return `Present${value.disallow_all ? '; disallows all crawling' : ''}${value.has_sitemap ? '; declares a sitemap' : ''}`;
      case 'site.sitemap':
        if (!value) return 'Not measured';
        if (!value.present) return 'Not found';
        return `${value.url_count ?? 0} URL(s); ${value.valid ? 'valid format' : 'invalid format'}`;
      case 'site.page_metadata':
        return value ? `${value.title ? 'Title present' : 'No title'}; ${value.description ? 'description present' : 'no description'}` : 'Not measured';
      default:
        if (value === null || value === undefined) return 'Not measured';
        if (typeof value === 'object') return t(JSON.stringify(value), 200);
        return t(value);
    }
  }

  function summaryItemFromGovernance(result, metric) {
    const observation = find(result, metric);
    const label = METRIC_LABELS[metric] || metric;
    if (!observation) return { label, value: 'Not measured', state: 'not-measured', observation_id: null };
    return { label, value: valueText(observation), state: observation.state, observation_id: observation.observation_id };
  }

  function licenseSummary(result) {
    const metadata = find(result, 'license.metadata');
    const files = find(result, 'license.repository_files');
    const identification = find(result, 'license.document_identification');
    const comparison = find(result, 'license.metadata_document_agreement');
    const candidates = identification?.value?.candidates || [];
    if (comparison?.value?.status === 'disagreement') {
      return { label: 'Repository license', value: 'Metadata and license text candidates disagree; review needed', state: comparison.state || 'partial', observation_id: comparison.observation_id };
    }
    if (metadata?.value?.spdx_id && metadata.value.spdx_id !== 'NOASSERTION') {
      return { label: 'Repository license', value: valueText(metadata), state: metadata.state, observation_id: metadata.observation_id };
    }
    if (candidates.length > 0) {
      return { label: 'Repository license', value: `${candidates.map((candidate) => candidate.spdx_id).join(', ')} (heuristic candidate)`, state: identification.state || 'partial', observation_id: identification.observation_id };
    }
    if (metadata?.value?.spdx_id === 'NOASSERTION') {
      return { label: 'Repository license', value: 'NOASSERTION: license not characterized', state: metadata.state, observation_id: metadata.observation_id };
    }
    if (files && files.value?.count === 0) {
      return { label: 'Repository license', value: 'No recognized root license file found', state: files.state, observation_id: files.observation_id };
    }
    if (files?.value?.count > 0) {
      return { label: 'Repository license', value: 'License file present; text not identified', state: identification?.state || files.state || 'partial', observation_id: identification?.observation_id || files.observation_id };
    }
    return { label: 'Repository license', value: 'Not measured', state: 'not-measured', observation_id: null };
  }

  function contributionSummary(result, metric, label) {
    const observation = find(result, metric);
    if (!observation) return { label, value: 'Not measured', state: 'not-measured', observation_id: null };
    return {
      label,
      value: observation.state === 'not-measured' && observation.value === null ? 'Not measured' : valueText(observation),
      state: observation.state,
      observation_id: observation.observation_id
    };
  }

  function topFinding(result) {
    const order = { critical: 0, important: 1, recommended: 2, optional: 3 };
    const findings = Array.isArray(result?.findings) ? [...result.findings] : [];
    findings.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));
    return findings[0] || null;
  }

  /** Text-first summary for the result card. It runs no policy and adds no score. */
  function buildEvidenceSummary(result) {
    const items = [
      licenseSummary(result),
      contributionSummary(result, 'contribution.cla_requirement', 'Contribution agreement'),
      contributionSummary(result, 'contribution.dco_requirement', 'DCO requirement'),
      (() => {
        const observation = find(result, 'activity.latest_human_commit');
        if (!observation) return { label: 'Human activity', value: 'Not measured', state: 'not-measured', observation_id: null };
        const date = observation.value;
        return {
          label: 'Human activity',
          value: date ? `Latest identified human commit: ${t(date)}` : (observation.state === 'measured' ? 'No identified human commit in sample' : 'Not measured'),
          state: observation.state,
          observation_id: observation.observation_id
        };
      })(),
      summaryItemFromGovernance(result, 'governance.security'),
      (() => {
        const concentration = find(result, 'activity.contributor_concentration');
        if (!concentration) return { label: 'Contributor concentration', value: 'Not measured', state: 'not-measured', observation_id: null };
        return { label: 'Contributor concentration', value: valueText(concentration), state: concentration.state, observation_id: concentration.observation_id };
      })(),
      { label: 'Organizational diversity', value: 'Not measured: forge accounts do not identify organizational affiliation', state: 'not-measured', observation_id: null }
    ];
    const top = topFinding(result);
    if (top) items.push({ label: 'Next action', value: top.title, state: top.status || 'action-recommended', observation_id: (top.observation_ids || [])[0] || null });
    return items;
  }

  function coverageSummary(result) {
    const obs = observations(result);
    const counts = {};
    for (const observation of obs) counts[observation.state] = (counts[observation.state] || 0) + 1;
    const states = Object.entries(counts).map(([state, count]) => `${count} ${labelState(state).toLowerCase()}`).join(', ');
    const collection = result?.evidence?.collection || {};
    const requests = collection.requests || null;
    const profile = result?.evidence?.collection_profile || 'unknown';
    let text = `${obs.length} observation(s)${states ? ` (${states})` : ''}; collection profile ${profile}.`;
    if (requests && Number.isFinite(requests.used)) {
      text += ` ${requests.used} GitHub API request(s) used${Number.isFinite(requests.budget_limit) ? ` of a ${requests.budget_limit} request budget` : ''}.`;
    }
    return text;
  }

  function evidenceRows(result) {
    return observations(result).map((observation) => ({
      observation_id: observation.observation_id,
      label: METRIC_LABELS[observation.metric] || observation.metric,
      metric: observation.metric,
      value: valueText(observation),
      state: observation.state,
      state_label: labelState(observation.state),
      observed_at: observation.observed_at,
      source_url: observation.source_url,
      method: observation.method,
      limitations: observation.limitations || []
    }));
  }

  function markdownEvidence(result) {
    const lines = ['### Repository evidence', ''];
    for (const item of buildEvidenceSummary(result)) {
      lines.push(`- **${escapeInline(item.label)}:** ${escapeInline(item.value)} (${escapeInline(labelState(item.state))})`);
    }
    lines.push('', `**Evidence coverage:** ${escapeInline(coverageSummary(result))}`, '');
    const rows = evidenceRows(result)
      .filter((row) => [
        'governance.license', 'license.metadata', 'license.document_identification', 'license.metadata_document_agreement',
        'contribution.cla_requirement', 'contribution.dco_requirement',
        'activity.latest_human_commit', 'activity.contributor_concentration', 'activity.release_cadence'
      ].includes(row.metric));
    if (rows.length > 0) {
      lines.push('**Evidence details:**', '');
      for (const row of rows) {
        lines.push(`- ${escapeInline(row.label)}: ${escapeInline(row.value)} (${escapeInline(row.state_label)}); observed ${escapeInline(row.observed_at)}; [source](${row.source_url})`);
      }
      lines.push('');
    }
    lines.push('This is evidence and policy interpretation, not a compliance or legal conclusion. Full provenance is in the evidence JSON export.', '');
    return lines.join('\n');
  }

  return {
    STATE_LABELS,
    VALUE_LABELS,
    METRIC_LABELS,
    labelState,
    valueText,
    buildEvidenceSummary,
    coverageSummary,
    evidenceRows,
    markdownEvidence
  };
});
