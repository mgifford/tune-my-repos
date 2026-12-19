/**
 * Versioned repository evidence helpers shared by the browser analyzer and
 * deterministic CLI/test code.
 *
 * The payload starts with OCC's atlas-import contract: schema_version, source,
 * methodology, and observations carrying repository_id, metric, value, state,
 * observed_at, source_url and method. The remaining fields add provenance
 * without changing those meanings. No network or DOM access lives here.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.RepositoryEvidence = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA_VERSION = '1.0';
  const SOURCE = 'tune-my-repos';
  const METHODOLOGY_VERSION = '1.0';
  const COLLECTOR_VERSION = '1.0.0';
  const METHODOLOGY = `tune-my-repos-repository-evidence-${METHODOLOGY_VERSION}`;

  // Kept identical to OCC's atlas-import state enum so an export can be
  // imported without translating or dropping values.
  const STATES = Object.freeze([
    'measured', 'cached', 'stale', 'partial', 'rate-limited', 'timeout',
    'pending', 'not-found', 'permission-denied', 'unsupported', 'invalid-url',
    'not-applicable', 'not-measured', 'collection-error'
  ]);
  const FRESHNESS = Object.freeze(['fresh', 'stale', 'unknown', 'not-applicable']);
  const CONFIDENCE = Object.freeze(['high', 'medium', 'low', 'unknown']);
  const COLLECTION_PROFILES = Object.freeze(['basic', 'detailed', 'scheduled', 'offline']);
  const EXPORT_PROFILES = Object.freeze([...COLLECTION_PROFILES, 'mixed']);
  const VISIBILITIES = Object.freeze(['public', 'private', 'unknown']);
  const FAILURE_STATES = new Set([
    'rate-limited', 'timeout', 'permission-denied', 'unsupported',
    'not-measured', 'collection-error', 'pending'
  ]);
  const EVIDENCE_STATES = new Set(['measured', 'partial', 'cached', 'stale', 'not-found']);

  function dateOnly(value = new Date()) {
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    const text = String(value || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    const parsed = Date.parse(text);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
  }

  function dateTime(value = new Date()) {
    if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
    const parsed = Date.parse(String(value || ''));
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
  }

  function isHttpUrl(value) {
    try {
      const url = new URL(String(value));
      return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
    } catch {
      return false;
    }
  }

  function repositoryId(fullName) {
    const normalized = String(fullName || '').trim().toLowerCase()
      .replace(/^https?:\/\/(?:www\.)?github\.com\//, '')
      .replace(/^git@github\.com:/, '')
      .replace(/\.git$/, '')
      .replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(normalized)) {
      throw new TypeError(`Cannot build a canonical repository identity from "${fullName}"`);
    }
    return `github:${normalized}`;
  }

  function finiteId(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
  }

  /**
   * Build the immutable and human-facing parts of repository identity. The
   * mutable owner/name pair is never the only key when a forge numeric ID is
   * available. Rename aliases are accepted from prior evidence, not guessed
   * from a current API response.
   */
  function buildRepositoryIdentity(repoData = {}, fallbackFullName = '') {
    const fullName = String(repoData.full_name || fallbackFullName || '').trim();
    const id = repositoryId(fullName);
    const visibility = repoData.private === true
      ? 'private'
      : repoData.private === false || repoData.visibility === 'public'
        ? 'public'
        : repoData.visibility === 'private' ? 'private' : 'unknown';
    const upstream = repoData.parent || repoData.source || null;
    const aliases = Array.isArray(repoData.previous_full_names)
      ? repoData.previous_full_names.map((name) => repositoryId(name))
      : [];
    return {
      repository_id: id,
      repository_url: isHttpUrl(repoData.html_url) ? repoData.html_url : `https://github.com/${fullName}`,
      forge_repository_id: finiteId(repoData.id),
      full_name: fullName,
      visibility,
      default_branch: repoData.default_branch || null,
      fork: Boolean(repoData.fork),
      fork_upstream: upstream && upstream.full_name ? {
        repository_id: repositoryId(upstream.full_name),
        forge_repository_id: finiteId(upstream.id),
        full_name: upstream.full_name
      } : null,
      archived: Boolean(repoData.archived),
      previous_repository_ids: [...new Set(aliases.filter((alias) => alias !== id))]
    };
  }

  function observationKey(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 96);
  }

  /** Deterministic and independent of the evidence value, so a scan can replace it in place. */
  function observationId(repoId, metric, discriminator = '') {
    const suffix = observationKey(discriminator);
    return `${repoId}#${metric}${suffix ? `:${suffix}` : ''}`;
  }

  function publicSafeExcerpt(value, maxLength = 280) {
    return String(value ?? '')
      .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, '[token redacted]')
      .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[token redacted]')
      .replace(/\b(?:xox[baprs]-[A-Za-z0-9-]{10,}|glpat-[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{16,})\b/g, '[token redacted]')
      .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g, '[token redacted]')
      .replace(/\b(?:Bearer\s+)[A-Za-z0-9._~+/-]{16,}/gi, 'Bearer [token redacted]')
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[private key redacted]')
      .replace(/\b(?:password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*[^\s'"<>]{4,}/gi, '[credential redacted]')
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email redacted]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLength);
  }

  /**
   * Normalise one observation. `value` must be present, including when it is
   * null: missing measurements are never represented by numeric sentinels.
   */
  function makeObservation(input = {}) {
    const required = ['repository_id', 'metric', 'state', 'source_url', 'method'];
    for (const key of required) {
      if (!input[key]) throw new TypeError(`Observation is missing ${key}`);
    }
    if (!Object.prototype.hasOwnProperty.call(input, 'value')) {
      throw new TypeError('Observation is missing value (use null for an unavailable measurement)');
    }
    if (!STATES.includes(input.state)) throw new TypeError(`Unknown evidence state: ${input.state}`);
    if (!/^[a-z0-9][a-z0-9_.-]*$/.test(input.metric)) throw new TypeError(`Invalid metric name: ${input.metric}`);
    if (!isHttpUrl(input.source_url)) throw new TypeError(`Observation source_url must be http(s): ${input.source_url}`);

    const id = input.observation_id || observationId(input.repository_id, input.metric, input.discriminator);
    const fresh = input.freshness || (input.state === 'stale' ? 'stale' : 'fresh');
    if (!FRESHNESS.includes(fresh)) throw new TypeError(`Unknown freshness: ${fresh}`);
    if (input.confidence && !CONFIDENCE.includes(input.confidence)) {
      throw new TypeError(`Unknown confidence: ${input.confidence}`);
    }

    const observation = {
      schema_version: SCHEMA_VERSION,
      observation_id: id,
      repository_id: input.repository_id,
      repository_url: input.repository_url || input.source_url,
      forge_repository_id: finiteId(input.forge_repository_id),
      metric: input.metric,
      value: input.value,
      state: input.state,
      observed_at: dateOnly(input.observed_at),
      collected_at: dateTime(input.collected_at),
      source_url: input.source_url,
      commit_sha: input.commit_sha || null,
      method: String(input.method),
      methodology_version: input.methodology_version || METHODOLOGY_VERSION,
      collector_version: input.collector_version || COLLECTOR_VERSION,
      confidence: input.confidence || 'unknown',
      freshness: fresh,
      limitations: Array.isArray(input.limitations) ? [...new Set(input.limitations.map(String))] : [],
      establishes: String(input.establishes || 'Records the named repository fact; it does not by itself establish compliance or quality.')
    };
    if (input.collection_status) observation.collection_status = input.collection_status;
    if (input.subject) observation.subject = input.subject;
    if (input.sample) observation.sample = input.sample;
    if (input.last_attempt) observation.last_attempt = input.last_attempt;
    if (Array.isArray(input.conflicts_with) && input.conflicts_with.length > 0) {
      observation.conflicts_with = [...new Set(input.conflicts_with.map(String))];
    }
    if (input.excerpt) observation.excerpt = publicSafeExcerpt(input.excerpt);
    if (input.state_detail) observation.state_detail = publicSafeExcerpt(input.state_detail, 200);
    if (input.retained) observation.retained = true;
    if (input.source_kind) observation.source_kind = input.source_kind;
    return observation;
  }

  function assertUnique(values, label) {
    const seen = new Set();
    for (const value of values) {
      if (seen.has(value)) throw new Error(`Duplicate ${label}: ${value}`);
      seen.add(value);
    }
  }

  /**
   * Assemble a self-contained bundle. Rejecting an observation whose
   * repository is not in the bundle prevents accidental cross-repository
   * attribution at the contract boundary as well as in the collector.
   */
  function makeBundle({
    repositories,
    observations = [],
    findings = [],
    profile = 'basic',
    collectedAt = new Date(),
    collection = {}
  } = {}) {
    const repoList = (Array.isArray(repositories) ? repositories : [repositories]).filter(Boolean);
    if (repoList.length === 0) throw new TypeError('An evidence bundle needs at least one repository');
    const allowedProfiles = repoList.length > 1 || profile === 'mixed' ? EXPORT_PROFILES : COLLECTION_PROFILES;
    if (!allowedProfiles.includes(profile)) throw new TypeError(`Unknown collection profile: ${profile}`);
    const ids = new Set(repoList.map((repo) => repo.repository_id));
    for (const repo of repoList) {
      if (!/^(github|gitlab):[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo.repository_id || '')) {
        throw new TypeError(`Invalid repository identity: ${repo.repository_id}`);
      }
    }
    for (const obs of observations) {
      if (!ids.has(obs.repository_id)) {
        throw new Error(`EVIDENCE_IDENTITY_MISMATCH: observation ${obs.observation_id} does not belong to this bundle`);
      }
    }
    assertUnique(observations.map((obs) => obs.observation_id), 'observation_id');
    assertUnique(repositories.map((repo) => repo.repository_id), 'repository_id');

    return {
      schema_version: SCHEMA_VERSION,
      source: SOURCE,
      methodology: METHODOLOGY,
      // OCC's Atlas import schema defines collected_at as a date. Keep the
      // precise timestamp in a separate additive field.
      collected_at: dateOnly(collectedAt),
      collected_at_time: dateTime(collectedAt),
      collection_profile: profile,
      collector: { name: SOURCE, version: COLLECTOR_VERSION },
      repositories: repoList,
      observations: [...observations].sort((a, b) => a.observation_id.localeCompare(b.observation_id)),
      findings: findings.map((finding) => ({ ...finding })),
      collection
    };
  }

  function identityMatches(previous, incoming) {
    const a = previous || {};
    const b = incoming || {};
    if (finiteId(a.forge_repository_id) && finiteId(b.forge_repository_id)) {
      return a.forge_repository_id === b.forge_repository_id;
    }
    return Boolean(a.repository_id && b.repository_id && a.repository_id === b.repository_id);
  }

  /** Guard app-level stale fallback with the immutable ID, never just the name. */
  function resultMatchesRepositoryId(result, repositoryId) {
    const expected = finiteId(repositoryId);
    if (!expected) return false;
    return (result?.evidence?.repositories || [])
      .some((repository) => finiteId(repository.forge_repository_id) === expected);
  }

  function buildIdentityMap(previousRepositories, incomingRepositories) {
    const map = new Map();
    for (const incoming of incomingRepositories) {
      const candidates = previousRepositories.filter((previous) => identityMatches(previous, incoming));
      if (candidates.length > 1) {
        throw new Error(`EVIDENCE_IDENTITY_AMBIGUOUS: ${incoming.repository_id} matches more than one previous repository`);
      }
      const previous = candidates[0] || null;
      if (previous && previous.repository_id !== incoming.repository_id) {
        const bothPinned = finiteId(previous.forge_repository_id) && finiteId(incoming.forge_repository_id);
        if (!bothPinned) {
          throw new Error(`EVIDENCE_IDENTITY_MISMATCH: ${previous.repository_id} cannot be renamed without immutable forge IDs`);
        }
        map.set(previous.repository_id, incoming.repository_id);
      }
    }
    return map;
  }

  function mergeLimitations(previous, extra) {
    return [...new Set([...(previous.limitations || []), ...extra])];
  }

  function mergeAttempt(previous, incoming, now) {
    return {
      at: incoming.collected_at || dateTime(now),
      state: incoming.state,
      ...(incoming.state_detail ? { detail: incoming.state_detail } : {})
    };
  }

  /**
   * Merge observations while preserving measured evidence through a failed or
   * incomplete refresh. A renamed repository is accepted only when immutable
   * forge IDs agree; otherwise input is rejected. Observations not covered by
   * the latest collection are retained as stale rather than silently erased.
   */
  function mergeObservations(previous = [], incoming = [], options = {}) {
    const previousById = new Map();
    for (const obs of previous) {
      if (previousById.has(obs.observation_id)) throw new Error(`Duplicate observation_id: ${obs.observation_id}`);
      previousById.set(obs.observation_id, obs);
    }

    const now = options.now || new Date();
    const retainMissing = options.retainMissing !== false;
    const identityMap = options.identityMap || new Map();
    const mergedById = new Map();
    const matchedPreviousIds = new Set();

    for (const next of incoming) {
      const priorRepositoryId = [...identityMap.entries()].find(([, nextId]) => nextId === next.repository_id)?.[0];
      const nextSuffix = next.observation_id.startsWith(next.repository_id)
        ? next.observation_id.slice(next.repository_id.length)
        : null;
      // Observation IDs include repository_id, so a rename changes the ID.
      // The part after the identity is stable and preserves the match.
      const prior = previousById.get(next.observation_id)
        || (priorRepositoryId && nextSuffix !== null
          ? previous.find((item) => item.repository_id === priorRepositoryId
            && item.observation_id.endsWith(nextSuffix))
          : null);
      if (prior) matchedPreviousIds.add(prior.observation_id);

      if (FAILURE_STATES.has(next.state) && prior && EVIDENCE_STATES.has(prior.state)) {
        const retained = {
          ...prior,
          repository_id: next.repository_id,
          repository_url: next.repository_url || prior.repository_url,
          forge_repository_id: next.forge_repository_id ?? prior.forge_repository_id,
          observation_id: next.observation_id,
          state: 'stale',
          freshness: 'stale',
          collection_status: 'failed',
          retained: true,
          last_attempt: mergeAttempt(prior, next, now),
          limitations: mergeLimitations(prior, [
            `Latest refresh ${next.state}; retained the previous ${prior.state} observation from ${prior.observed_at}.`,
            ...(next.state_detail ? [next.state_detail] : [])
          ])
        };
        mergedById.set(retained.observation_id, retained);
        continue;
      }

      mergedById.set(next.observation_id, next);
      if (prior && prior.observation_id !== next.observation_id) mergedById.delete(prior.observation_id);
    }

    if (retainMissing) {
      for (const prior of previous) {
        if (mergedById.has(prior.observation_id)) continue;
        if (matchedPreviousIds.has(prior.observation_id)) continue;
        if (!EVIDENCE_STATES.has(prior.state)) continue;
        if (prior.state === 'stale' && prior.retained) {
          mergedById.set(prior.observation_id, prior);
          continue;
        }
        const renamedRepositoryId = identityMap.get(prior.repository_id);
        const retained = {
          ...prior,
          repository_id: renamedRepositoryId || prior.repository_id,
          state: 'stale',
          freshness: 'stale',
          collection_status: 'not-attempted',
          retained: true,
          last_attempt: {
            at: dateTime(now),
            state: 'not-measured',
            detail: 'The latest collection did not cover this observation.'
          },
          limitations: mergeLimitations(prior, [
            'The latest collection did not cover this observation; the previous evidence was retained and marked stale.'
          ])
        };
        if (renamedRepositoryId && prior.observation_id.startsWith(prior.repository_id)) {
          retained.observation_id = `${renamedRepositoryId}${prior.observation_id.slice(prior.repository_id.length)}`;
        }
        mergedById.set(retained.observation_id, retained);
      }
    }

    return [...mergedById.values()].sort((a, b) => a.observation_id.localeCompare(b.observation_id));
  }

  /**
   * Merge a previous bundle with a newer one. Incoming findings are the newest
   * policy interpretation; prior observations remain available as stale
   * evidence when a refresh failed or did not cover them.
   */
  function mergeBundles(previous, incoming, options = {}) {
    const prevRepos = previous.repositories || [];
    const nextRepos = incoming.repositories || [];
    if (prevRepos.length === 1 && nextRepos.length === 1 && !identityMatches(prevRepos[0], nextRepos[0])) {
      throw new Error(`EVIDENCE_IDENTITY_MISMATCH: ${prevRepos[0].repository_id} and ${nextRepos[0].repository_id} are different repositories`);
    }
    for (const next of nextRepos) {
      const sameName = prevRepos.filter((previousRepo) => previousRepo.repository_id === next.repository_id);
      const matches = prevRepos.filter((previousRepo) => identityMatches(previousRepo, next));
      if (sameName.length > 0 && matches.length === 0) {
        throw new Error(`EVIDENCE_IDENTITY_MISMATCH: ${next.repository_id} reuses a repository name with a different immutable forge ID`);
      }
    }
    const identityMap = buildIdentityMap(prevRepos, nextRepos);

    const previousById = new Map((previous.observations || []).map((item) => [item.observation_id, item]));
    for (const obs of incoming.observations || []) {
      if (!nextRepos.some((repo) => repo.repository_id === obs.repository_id)) {
        throw new Error(`EVIDENCE_IDENTITY_MISMATCH: ${obs.observation_id} is not in the incoming repository identity`);
      }
      const identicalId = previousById.get(obs.observation_id);
      if (identicalId) {
        const priorRepo = prevRepos.find((repo) => repo.repository_id === identicalId.repository_id);
        const nextRepo = nextRepos.find((repo) => repo.repository_id === obs.repository_id);
        if (priorRepo && nextRepo && !identityMatches(priorRepo, nextRepo)) {
          throw new Error(`EVIDENCE_IDENTITY_MISMATCH: ${obs.observation_id} has a different immutable repository identity`);
        }
      }
    }

    const mergedRepoMap = new Map(nextRepos.map((next) => [next.repository_id, next]));
    const mergedRepos = nextRepos.map((next) => {
      const aliases = new Set([
        ...(next.previous_repository_ids || []),
        ...prevRepos.filter((prev) => identityMatches(prev, next) && prev.repository_id !== next.repository_id)
          .map((prev) => prev.repository_id)
      ]);
      return { ...next, previous_repository_ids: [...aliases] };
    });

    const observations = mergeObservations(previous.observations || [], incoming.observations || [], {
      now: options.now,
      retainMissing: options.retainMissing,
      identityMap
    });
    for (const obs of observations) {
      if (mergedRepoMap.has(obs.repository_id)) continue;
      const previousRepo = prevRepos.find((repo) => repo.repository_id === obs.repository_id);
      if (!previousRepo) {
        throw new Error(`EVIDENCE_IDENTITY_MISMATCH: retained observation ${obs.observation_id} has no repository identity`);
      }
      mergedRepoMap.set(obs.repository_id, { ...previousRepo, retained_repository: true });
    }

    return {
      ...incoming,
      repositories: [...mergedRepos, ...[...mergedRepoMap.values()].filter((repo) => !nextRepos.some((next) => next.repository_id === repo.repository_id))],
      observations,
      previous_bundle_collected_at: previous.collected_at || null,
      previous_merged_at: dateTime(options.now || new Date())
    };
  }

  /**
   * Keep a saved bundle when a fresh collection fails before a replacement is
   * available. Previous observations become stale evidence, never fresh data.
   */
  function markBundleStale(bundle, options = {}) {
    if (!bundle || !Array.isArray(bundle.observations)) {
      throw new TypeError('markBundleStale needs an evidence bundle');
    }
    const at = dateTime(options.at || new Date());
    const state = options.state || 'collection-error';
    if (!STATES.includes(state)) throw new TypeError(`Unknown evidence state: ${state}`);
    const detail = options.detail || 'The refresh did not complete.';
    return {
      ...bundle,
      observations: bundle.observations.map((obs) => {
        if (!EVIDENCE_STATES.has(obs.state)) return obs;
        return {
          ...obs,
          state: 'stale',
          freshness: 'stale',
          retained: true,
          last_attempt: { at, state, detail },
          limitations: mergeLimitations(obs, [
            `Refresh attempt at ${at} failed (${state}); retained the previous ${obs.state} observation from ${obs.observed_at}.`
          ])
        };
      }),
      previous_bundle_collected_at: bundle.collected_at || null,
      previous_merged_at: at
    };
  }

  /** Combine per-repository bundles into one OCC-compatible export body. */
  function combineBundles(bundles = []) {
    if (!Array.isArray(bundles) || bundles.length === 0) {
      throw new TypeError('combineBundles needs at least one bundle');
    }
    const repositories = [];
    const observations = [];
    const findings = [];
    const seenFindings = new Set();
    let collectedAt = null;

    for (const bundle of bundles) {
      for (const repo of bundle.repositories || []) repositories.push(repo);
      for (const obs of bundle.observations || []) observations.push(obs);
      for (const finding of bundle.findings || []) {
        const key = `${finding.rule_id}\u0000${finding.status}\u0000${(finding.observation_ids || []).join(',')}`;
        if (!seenFindings.has(key)) {
          seenFindings.add(key);
          findings.push(finding);
        }
      }
      const bundleTime = bundle.collected_at_time || bundle.collected_at;
      if (bundleTime && (!collectedAt || bundleTime > collectedAt)) collectedAt = bundleTime;
    }

    const uniqueRepos = [...new Map(repositories.map((repo) => [repo.repository_id, repo])).values()];
    const uniqueObservations = [...new Map(observations.map((obs) => [obs.observation_id, obs])).values()];
    return makeBundle({
      repositories: uniqueRepos,
      observations: uniqueObservations,
      findings,
      profile: 'mixed',
      collectedAt: collectedAt || new Date(),
      collection: { bundle_count: bundles.length }
    });
  }

  function occlusions(bundle) {
    return (bundle.observations || [])
      .filter((obs) => !(bundle.repositories || []).some((repo) => repo.repository_id === obs.repository_id))
      .map((obs) => obs.observation_id);
  }

  /**
   * The narrow payload accepted by OCC's existing Atlas import schema. Pass a
   * repositoryId for a multi-repository bundle. OCC's current importer keys
   * only by metric, so one repository per import is the interoperable unit.
   */
  function toOccImportPayload(bundle, repositoryId = null) {
    const repositories = repositoryId
      ? (bundle.repositories || []).filter((repo) => repo.repository_id === repositoryId)
      : (bundle.repositories || []);
    if (repositoryId && repositories.length === 0) {
      throw new Error(`EVIDENCE_IDENTITY_MISMATCH: repository ${repositoryId} is not in this bundle`);
    }
    const ids = new Set(repositories.map((repo) => repo.repository_id));
    const requested = repositoryId
      ? (bundle.observations || []).filter((obs) => ids.has(obs.repository_id))
      : (bundle.observations || []);
    const candidate = repositoryId ? { ...bundle, repositories, observations: requested } : bundle;
    const bad = occlusions(candidate);
    if (bad.length > 0) throw new Error(`EVIDENCE_IDENTITY_MISMATCH: ${bad.join(', ')}`);
    return {
      schema_version: SCHEMA_VERSION,
      source: bundle.source || SOURCE,
      methodology: bundle.methodology || METHODOLOGY,
      collected_at: dateOnly(bundle.collected_at || new Date()),
      observations: requested.map((obs) => ({
        repository_id: obs.repository_id,
        metric: obs.metric,
        value: obs.value,
        state: obs.state,
        observed_at: obs.observed_at,
        source_url: obs.source_url,
        method: obs.method,
        ...(obs.note ? { note: obs.note } : {})
      }))
    };
  }

  /**
   * Split a multi-repository bundle into the one-repository payloads OCC's
   * current merge_import implementation can consume without overwriting a
   * metric from another repository.
   */
  function toOccImportPayloads(bundle) {
    return (bundle.repositories || []).map((repo) => toOccImportPayload(bundle, repo.repository_id));
  }

  /**
   * Remove non-public repositories before export. Unknown visibility is
   * excluded, because "not known to be private" is not proof of public status.
   */
  function publicBundle(bundle) {
    const repositories = (bundle.repositories || []).filter((repo) => repo.visibility === 'public');
    const ids = new Set(repositories.map((repo) => repo.repository_id));
    if (repositories.length === 0) return null;
    const observations = (bundle.observations || []).filter((obs) => ids.has(obs.repository_id));
    const observationIds = new Set(observations.map((obs) => obs.observation_id));
    const findings = (bundle.findings || [])
      .map((finding) => ({
        ...finding,
        observation_ids: (finding.observation_ids || []).filter((id) => observationIds.has(id))
      }))
      .filter((finding) => finding.observation_ids.length > 0)
      .map((finding) => {
        if (finding.excerpt) finding.excerpt = publicSafeExcerpt(finding.excerpt);
        return finding;
      });
    return makeBundle({
      repositories,
      observations,
      findings,
      profile: bundle.collection_profile === 'mixed' ? 'mixed' : bundle.collection_profile,
      collectedAt: bundle.collected_at_time || bundle.collected_at,
      collection: bundle.collection || {}
    });
  }

  return {
    SCHEMA_VERSION,
    SOURCE,
    METHODOLOGY,
    METHODOLOGY_VERSION,
    COLLECTOR_VERSION,
    STATES,
    FRESHNESS,
    CONFIDENCE,
    COLLECTION_PROFILES,
    EXPORT_PROFILES,
    VISIBILITIES,
    FAILURE_STATES,
    dateOnly,
    dateTime,
    isHttpUrl,
    repositoryId,
    buildRepositoryIdentity,
    observationId,
    publicSafeExcerpt,
    makeObservation,
    makeBundle,
    identityMatches,
    resultMatchesRepositoryId,
    mergeObservations,
    mergeBundles,
    markBundleStale,
    combineBundles,
    toOccImportPayload,
    toOccImportPayloads,
    publicBundle
  };
});
