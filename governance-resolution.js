/**
 * Resolve governance evidence without treating every organization file as an
 * inherited GitHub community health file. The allowlist and locations below
 * were checked against GitHub's "Creating a default community health file"
 * documentation on 2026-12-19. GitHub does not inherit license files.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.GovernanceResolution = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const GITHUB_DOCS_URL = 'https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/creating-a-default-community-health-file';
  const VERIFIED_ON = '2026-12-19';

  // These are the file types GitHub documents as inheritable. FUNDING,
  // SUPPORT, templates and vulnerability report forms are intentionally
  // listed even though the current analyzer does not recommend all of them:
  // the allowlist describes GitHub's behaviour, not our checklist.
  const INHERITABLE_FILE_TYPES = Object.freeze([
    'ACCESSIBILITY.md',
    'CODE_OF_CONDUCT.md',
    'CONTRIBUTING.md',
    'FUNDING.yml',
    'SECURITY.md',
    'VULNERABILITY_REPORT.yml',
    'VULNERABILITY_REPORT.yaml',
    'SUPPORT.md',
    'issue and pull request templates',
    'discussion category forms'
  ]);

  const GOVERNANCE_SPECS = Object.freeze({
    license: {
      id: 'license',
      metric: 'governance.license',
      displayName: 'LICENSE',
      findingName: 'LICENSE',
      severity: 'critical',
      purpose: 'usage rights and legal terms',
      why: 'Without a license, others have no legal right to use, modify, or redistribute the code, and contributors cannot tell which terms apply.',
      canonicalName: 'LICENSE',
      alternateNames: ['LICENSE.md', 'LICENSE.txt', 'LICENSE.rst', 'LICENCE', 'LICENCE.md', 'COPYING', 'COPYING.md', 'COPYING.txt', 'UNLICENSE'],
      locations: [''],
      inheritable: false,
      externalTerms: /\b(?:licen[cs]e|licensing)\b/i,
      externalContextTerms: /\b(?:licen[cs]e (?:file|terms|statement|policy)|licen[cs]ing (?:terms|information)|licensed under|license\.md|copying)\b/i,
      explanation: 'GitHub community health files do not include repository licenses.'
    },
    contributing: {
      id: 'contributing',
      metric: 'governance.contributing',
      displayName: 'CONTRIBUTING.md',
      findingName: 'CONTRIBUTING.md',
      severity: 'important',
      purpose: 'contribution process',
      why: 'Contributors otherwise have to guess the setup, test, and review process, which increases review friction and abandoned pull requests.',
      canonicalName: 'CONTRIBUTING.md',
      alternateNames: ['CONTRIBUTING', 'CONTRIBUTING.rst', 'CONTRIBUTING.txt', 'CONTRIBUTING.adoc'],
      locations: ['', '.github', 'docs'],
      inheritable: true,
      inheritanceNames: ['CONTRIBUTING.md'],
      externalTerms: /\bcontribut(?:e|ing|ion|ions)\b/i
    },
    code_of_conduct: {
      id: 'code_of_conduct',
      metric: 'governance.code_of_conduct',
      displayName: 'CODE_OF_CONDUCT.md',
      findingName: 'CODE_OF_CONDUCT.md',
      severity: 'recommended',
      purpose: 'community standards',
      why: 'It sets expectations for behavior and gives maintainers a documented way to respond to harassment or abuse.',
      canonicalName: 'CODE_OF_CONDUCT.md',
      alternateNames: ['CODE_OF_CONDUCT', 'CODE_OF_CONDUCT.rst', 'CODE_OF_CONDUCT.txt'],
      locations: ['', '.github', 'docs'],
      inheritable: true,
      inheritanceNames: ['CODE_OF_CONDUCT.md'],
      externalTerms: /\b(?:code of conduct|covenant|community standards)\b/i
    },
    security: {
      id: 'security',
      metric: 'governance.security',
      displayName: 'SECURITY.md',
      findingName: 'SECURITY.md',
      severity: 'important',
      purpose: 'vulnerability reporting',
      why: 'A private reporting channel lets security researchers disclose vulnerabilities before they become public issues.',
      canonicalName: 'SECURITY.md',
      alternateNames: ['SECURITY', 'SECURITY.rst', 'SECURITY.txt'],
      locations: ['', '.github', 'docs'],
      inheritable: true,
      inheritanceNames: ['SECURITY.md'],
      externalTerms: /\b(?:security|vulnerabilit(?:y|ies))\b/i,
      externalContextTerms: /\b(?:security (?:policy|advisory|reporting)|report(?:ing)? (?:a )?vulnerabilit(?:y|ies)|vulnerability (?:disclosure|reporting)|security\.md|responsible disclosure)\b/i
    },
    changelog: {
      id: 'changelog',
      metric: 'governance.changelog',
      displayName: 'CHANGELOG.txt',
      findingName: 'CHANGELOG.txt',
      severity: 'recommended',
      purpose: 'change tracking',
      why: 'A changelog lets users and maintainers see what changed and judge upgrade risk; it also gives releases a traceable history.',
      canonicalName: 'CHANGELOG.txt',
      alternateNames: ['CHANGELOG.md', 'CHANGELOG', 'CHANGELOG.rst', 'HISTORY.md'],
      locations: ['', '.github', 'docs'],
      inheritable: false,
      externalTerms: /\b(?:changelog|change log|release notes)\b/i,
      explanation: 'GitHub documents no default community health file for changelogs.'
    },
    accessibility: {
      id: 'accessibility',
      metric: 'governance.accessibility',
      displayName: 'ACCESSIBILITY.md',
      findingName: 'ACCESSIBILITY.md',
      severity: 'recommended',
      purpose: 'accessibility commitment and transparency',
      why: 'It records the target, scope, and evidence for accessibility so the project can maintain it instead of assuming it.',
      canonicalName: 'ACCESSIBILITY.md',
      alternateNames: ['ACCESSIBILITY', 'ACCESSIBILITY.rst'],
      locations: ['', '.github', 'docs'],
      inheritable: true,
      inheritanceNames: ['ACCESSIBILITY.md'],
      externalTerms: /\baccessib(?:le|ility)\b/i,
      externalContextTerms: /\b(?:accessibility (?:policy|statement|guidance|commitment)|accessibility\.md|wcag (?:target|conformance|statement))\b/i,
      explanation: 'ACCESSIBILITY.md is on the verified GitHub allowlist as of 2026-12-19.'
    },
    sustainability: {
      id: 'sustainability',
      metric: 'governance.sustainability',
      displayName: 'SUSTAINABILITY.md',
      findingName: 'SUSTAINABILITY.md',
      severity: 'recommended',
      purpose: 'digital sustainability and environmental impact',
      why: 'It makes resource trade-offs explicit and keeps environmental claims tied to measured evidence.',
      canonicalName: 'SUSTAINABILITY.md',
      alternateNames: ['SUSTAINABILITY', 'SUSTAINABILITY.rst'],
      locations: ['', '.github', 'docs'],
      inheritable: false,
      externalTerms: /\b(?:sustainab(?:le|ility)|environmental impact)\b/i,
      externalContextTerms: /\b(?:sustainability (?:policy|guide|statement|report)|sustainability\.md|environmental (?:impact|sustainability) (?:policy|statement|report))\b/i,
      explanation: 'GitHub documents no default community health file for SUSTAINABILITY.md.'
    }
  });

  function normalisePath(value) {
    return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  }

  function fileIndex(files) {
    const index = new Map();
    for (const value of files || []) {
      const original = String(value).replace(/\\/g, '/').replace(/^\.\//, '');
      const key = original.toLowerCase();
      if (!index.has(key)) index.set(key, original);
    }
    return index;
  }

  function candidateList(spec) {
    const names = [spec.canonicalName, ...(spec.alternateNames || [])];
    const locations = spec.locations && spec.locations.length > 0 ? spec.locations : [''];
    const candidates = [];
    for (const location of locations) {
      for (const name of names) {
        if (!name) continue;
        const path = location ? `${location}/${name}` : name;
        candidates.push({ path, canonical: location === '' && name === spec.canonicalName });
      }
    }
    return candidates;
  }

  /**
   * Find a repository-local file. `present` means the canonical root name;
   * all other supported names/locations are `alternate-location`.
   */
  function findRepositoryFile(spec, files) {
    const index = fileIndex(files);
    const candidates = candidateList(spec);
    for (const candidate of candidates) {
      const path = index.get(candidate.path.toLowerCase());
      if (path) {
        return {
          status: candidate.canonical ? 'present' : 'alternate-location',
          path,
          canonical_path: candidate.path,
          canonical: candidate.canonical
        };
      }
    }
    return null;
  }

  function normaliseOrgContext(orgContext) {
    if (orgContext === true) return { status: 'not-checked', files: null, public: null, default_branch: null, repository_url: null };
    if (orgContext === false) return { status: 'absent', files: emptySet(), public: false, default_branch: null, repository_url: null };
    if (orgContext === null || orgContext === undefined) return { status: 'not-checked', files: null, public: null, default_branch: null, repository_url: null };
    const raw = String(orgContext.status || orgContext.state || '').toLowerCase();
    const status = raw === 'available' || raw === 'present' ? 'available'
      : raw === 'absent' ? 'absent'
        : raw === 'private' ? 'private'
          : raw === 'lookup-failed' || raw === 'error' || raw === 'unavailable' ? 'lookup-failed'
            : 'not-checked';
    return {
      status,
      files: status === 'available' ? orgContext.files || [] : null,
      public: typeof orgContext.public === 'boolean' ? orgContext.public : null,
      default_branch: orgContext.default_branch || null,
      repository_url: orgContext.repository_url || null,
      truncated: Boolean(orgContext.truncated)
    };
  }

  function emptySet() {
    return [];
  }

  function orgFileset(context) {
    return fileIndex(context.files || []);
  }

  function inheritanceCandidatePaths(spec) {
    const names = spec.inheritanceNames && spec.inheritanceNames.length > 0
      ? spec.inheritanceNames
      : [spec.canonicalName];
    const paths = [];
    for (const location of ['.github', '', 'docs']) {
      for (const name of names) paths.push(location ? `${location}/${name}` : name);
    }
    return paths;
  }

  /**
   * Resolve an inherited default community health file. Licenses, changelogs
   * and sustainability policies are not on the allowlist and are never
   * reported as inherited.
   */
  function findInheritedFile(spec, orgContext) {
    const context = normaliseOrgContext(orgContext);
    if (!spec.inheritable) {
      return {
        status: 'not-eligible',
        explanation: spec.explanation || 'GitHub does not document this file type as inherited.'
      };
    }
    if (context.status === 'not-checked') {
      return { status: 'not-checked', explanation: 'The organization .github repository was not checked.' };
    }
    if (context.status === 'lookup-failed') {
      return { status: 'lookup-failed', explanation: 'The organization .github repository could not be read.' };
    }
    if (context.status === 'absent') {
      return { status: 'not-found', explanation: 'The owner has no organization-level .github repository.' };
    }
    if (context.status === 'private') {
      return {
        status: 'not-inherited',
        explanation: 'The organization .github repository is private. GitHub only inherits defaults from a public .github repository.'
      };
    }
    if (context.public === false) {
      return {
        status: 'not-inherited',
        explanation: 'The organization .github repository is not public, so its files are not inherited.'
      };
    }
    const files = orgFileset(context);
    for (const path of inheritanceCandidatePaths(spec)) {
      const actual = files.get(path.toLowerCase());
      if (actual) {
        return {
          status: 'inherited',
          path: actual,
          source_url: context.repository_url
            ? `${context.repository_url.replace(/\/$/, '')}/blob/${context.default_branch || 'main'}/${actual.split('/').map(encodeURIComponent).join('/')}`
            : null,
          verified_on: VERIFIED_ON,
          source: GITHUB_DOCS_URL
        };
      }
    }
    if (context.truncated) {
      return {
        status: 'not-checked',
        explanation: 'The organization .github tree response was truncated, so file absence is not established.'
      };
    }
    return { status: 'not-found', explanation: 'No matching default file exists in the public organization .github repository.' };
  }

  function stripCodeBlocks(text) {
    return String(text || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/~~~[\s\S]*?~~~/g, ' ')
      .replace(/`[^`]*`/g, ' ');
  }

  function externalLinks(text, pattern, contextPattern = null) {
    const source = stripCodeBlocks(text);
    const links = [];
    const markdown = /\[([^\]]{1,160})\]\(\s*(https?:\/\/[^\s)]+)\s*\)/g;
    let match;
    while ((match = markdown.exec(source))) {
      const label = match[1].replace(/\s+/g, ' ').trim();
      const url = match[2];
      const before = source.slice(Math.max(0, match.index - 120), match.index);
      const after = source.slice(markdown.lastIndex, markdown.lastIndex + 120);
      const context = `${before} ${after}`;
      const labelMatches = pattern.test(label);
      const contextMatches = contextPattern ? contextPattern.test(context) : pattern.test(context);
      if (!labelMatches && !contextMatches) continue;
      if (!safeExternalUrl(url)) continue;
      if (!links.some((item) => item.url === url)) {
        links.push({ label, url, matched_terms: [match[0].slice(0, 160)] });
      }
      if (links.length >= 3) break;
    }
    return links;
  }

  function ipv4Parts(host) {
    const text = String(host || '');
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(text)) return null;
    const parts = text.split('.').map(Number);
    return parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) ? parts : null;
  }

  function isPrivateIpv4(host) {
    const parts = ipv4Parts(host);
    if (!parts) return false;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    return false;
  }

  function ipv6Groups(host) {
    let text = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
    if (!text.includes(':')) return null;
    const lastColon = text.lastIndexOf(':');
    const tail = text.slice(lastColon + 1);
    if (tail.includes('.')) {
      const parts = ipv4Parts(tail);
      if (!parts) return null;
      text = `${text.slice(0, lastColon + 1)}${((parts[0] << 8) | parts[1]).toString(16)}:${((parts[2] << 8) | parts[3]).toString(16)}`;
    }
    const halves = text.split('::');
    if (halves.length > 2) return null;
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
    if (halves.length === 1 && left.length !== 8) return null;
    if (left.length + right.length >= 8 && halves.length === 2) return null;
    const groups = [...left, ...new Array(8 - left.length - right.length).fill('0'), ...right];
    if (groups.length !== 8) return null;
    const values = groups.map((group) => parseInt(group, 16));
    return values.every((value) => Number.isInteger(value) && value >= 0 && value <= 0xffff) ? values : null;
  }

  function isPrivateIpv6(host) {
    const groups = ipv6Groups(host);
    if (!groups) return false;
    if (groups.every((value) => value === 0)) return true; // ::
    if (groups.slice(0, 7).every((value) => value === 0) && groups[7] === 1) return true; // ::1
    if ((groups[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
    if ((groups[0] & 0xffc0) === 0xfe80) return true; // link local fe80::/10
    if ((groups[0] & 0xff00) === 0xff00) return true; // multicast
    if (groups[0] === 0x64 && groups[1] === 0xff9b) return true; // NAT64
    if (groups.slice(0, 5).every((value) => value === 0) && groups[5] === 0xffff) {
      const ipv4 = `${groups[6] >> 8}.${groups[6] & 255}.${groups[7] >> 8}.${groups[7] & 255}`;
      return isPrivateIpv4(ipv4);
    }
    return false;
  }

  function isIpLiteral(host) {
    const text = String(host || '').replace(/^\[|\]$/g, '');
    return Boolean(ipv4Parts(text) || ipv6Groups(text));
  }

  function isPrivateAddress(host) {
    const text = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
    return isPrivateIpv4(text) || isPrivateIpv6(text);
  }

  function safeExternalUrl(value) {
    try {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol)) return false;
      if (url.username || url.password) return false;
      let host = url.hostname.toLowerCase();
      if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
      host = host.replace(/\.+$/, '');
      if (!host) return false;
      if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')
        || host.endsWith('.internal') || host.endsWith('.home.arpa')) return false;
      if (isPrivateAddress(host)) return false;
      if (!isIpLiteral(host) && !host.includes('.')) return false; // single-label internal names
      return true;
    } catch {
      return false;
    }
  }

  function findLinkedExternalGuidance(readmeText, spec, repositoryUrl = '') {
    if (!readmeText) return null;
    const links = externalLinks(readmeText, spec.externalTerms, spec.externalContextTerms || null);
    if (links.length === 0) return null;
    return {
      status: 'linked-external',
      links,
      explanation: 'A documentation link mentions this topic. It is external guidance, not a repository file.'
    };
  }

  /**
   * Full resolution order: local canonical file, local supported alternate,
   * supported inherited default, linked external guidance, verified absence,
   * not checked, or lookup failed.
   */
  function resolveGovernanceFile({ spec, files, orgContext, readmeText, repositoryUrl } = {}) {
    if (!spec) throw new TypeError('resolveGovernanceFile needs a governance spec');
    const local = findRepositoryFile(spec, files);
    if (local) return { ...local, source_kind: 'repository', limitations: [] };

    const inherited = findInheritedFile(spec, orgContext);
    if (inherited.status === 'inherited') {
      return {
        ...inherited,
        source_kind: 'organization',
        limitations: [
          'The file is supplied by the public organization .github repository and is not present in this repository clone.',
          `Inheritance is based on GitHub's community health file allowlist checked ${VERIFIED_ON}.`
        ]
      };
    }
    if (spec.inheritable && (inherited.status === 'not-checked' || inherited.status === 'lookup-failed')) {
      return {
        status: inherited.status,
        explanation: inherited.explanation,
        source_kind: 'organization',
        limitations: [inherited.explanation]
      };
    }

    const linked = findLinkedExternalGuidance(readmeText, spec, repositoryUrl);
    if (linked) {
      return {
        ...linked,
        source_kind: 'documentation-link',
        limitations: [
          ...(inherited.status === 'not-inherited' ? [inherited.explanation] : []),
          'External guidance is not the same as a repository file and may not be included in clones or packages.'
        ]
      };
    }

    const limitations = [];
    if (inherited.status === 'not-inherited') limitations.push(inherited.explanation);
    if (!spec.inheritable) {
      limitations.push(spec.explanation || 'GitHub does not inherit this file type.');
      const context = normaliseOrgContext(orgContext);
      if (context.status === 'available' && context.public !== false) {
        const organizationFile = findRepositoryFile(spec, context.files || []);
        if (organizationFile) {
          limitations.push(
            `An organization .github ${organizationFile.path} file exists, but GitHub does not inherit this file type; it does not satisfy this repository check.`
          );
        }
      }
    }
    return {
      status: 'not-found',
      source_kind: 'repository-tree',
      explanation: inherited.explanation || 'No matching repository file was found in the checked locations.',
      limitations
    };
  }

  function stateForObservation(resolution) {
    switch (resolution.status) {
      case 'present':
      case 'alternate-location':
      case 'inherited':
      case 'linked-external':
      case 'not-found':
        return 'measured';
      case 'not-checked':
        return 'not-measured';
      case 'lookup-failed':
        return 'collection-error';
      default:
        return 'collection-error';
    }
  }

  return {
    GITHUB_DOCS_URL,
    VERIFIED_ON,
    INHERITABLE_FILE_TYPES,
    GOVERNANCE_SPECS,
    normalisePath,
    findRepositoryFile,
    findInheritedFile,
    findLinkedExternalGuidance,
    resolveGovernanceFile,
    stateForObservation,
    safeExternalUrl,
    isPrivateAddress,
    isIpLiteral,
    externalLinks
  };
});
