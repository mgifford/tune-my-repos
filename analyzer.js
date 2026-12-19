/**
 * GitHubAnalyzer - Repository analysis based on AGENTS.md
 */

const RepositoryEvidence = typeof module !== 'undefined' && module.exports
    ? require('./repository-evidence.js')
    : (typeof window !== 'undefined' ? window.RepositoryEvidence : globalThis.RepositoryEvidence);
const GovernanceResolution = typeof module !== 'undefined' && module.exports
    ? require('./governance-resolution.js')
    : (typeof window !== 'undefined' ? window.GovernanceResolution : globalThis.GovernanceResolution);
const LicenseEvidence = typeof module !== 'undefined' && module.exports
    ? require('./license-evidence.js')
    : (typeof window !== 'undefined' ? window.LicenseEvidence : globalThis.LicenseEvidence);
const ContributionPolicy = typeof module !== 'undefined' && module.exports
    ? require('./contribution-policy.js')
    : (typeof window !== 'undefined' ? window.ContributionPolicy : globalThis.ContributionPolicy);
const ActivityEvidence = typeof module !== 'undefined' && module.exports
    ? require('./activity-evidence.js')
    : (typeof window !== 'undefined' ? window.ActivityEvidence : globalThis.ActivityEvidence);
const NodeDns = typeof module !== 'undefined' && module.exports ? require('node:dns') : null;
const PROFILE_REQUEST_BUDGETS = Object.freeze({ basic: 8, detailed: 18, scheduled: 12, offline: 0 });

class GitHubAnalyzer {
    constructor(token = null) {
        this.token = token;
        this.apiBase = 'https://api.github.com';
        this.helpers = (typeof window !== 'undefined' && window.AnalyzerHelpers) || null;
        // Cache for organization .github repository checks
        this.orgGithubCache = new Map();
        this.orgGithubContextCache = new Map();
        this.requestCounts = { used: 0, by_endpoint: {} };
        this.requestBudgetLimit = null;
        this.budgetExhausted = false;
        this.webReads = 0;
        // The browser relies on the syntactic guard and CORS. The Node
        // collector enables DNS resolution before fetching untrusted links.
        this.resolveExternalHosts = false;
        
        // Debug logging helper - checks both window.debugMode and localStorage
        // to support cross-module debug state and persistence across reloads
        this.debugLog = (message, ...args) => {
            if (window.debugMode || localStorage.getItem('tune-my-repos-debug') === 'true') {
                console.log(`[ANALYZER] ${message}`, ...args);
            }
        };
        
        this.debugLog('GitHubAnalyzer initialized', { hasToken: !!token });
    }

    recordRequest(url) {
        this.requestCounts = this.requestCounts || { used: 0, by_endpoint: {} };
        this.requestCounts.used += 1;
        let bucket = 'other';
        try {
            const path = new URL(url).pathname;
            if (/\/repos\/[^/]+\/\.github\/git\/trees\//.test(path)) bucket = 'organization-github-tree';
            else if (/\/repos\/[^/]+\/\.github$/.test(path)) bucket = 'organization-github-metadata';
            else if (/\/repos\/[^/]+\/[^/]+\/commits$/.test(path)) bucket = 'commits';
            else if (/\/repos\/[^/]+\/[^/]+\/releases$/.test(path)) bucket = 'releases';
            else if (/\/repos\/[^/]+\/[^/]+\/contributors$/.test(path)) bucket = 'contributors';
            else if (/\/repos\/[^/]+\/[^/]+\/git\/trees\//.test(path)) bucket = 'repository-tree';
            else if (/\/repos\/[^/]+\/[^/]+\/contents\//.test(path)) bucket = 'contents';
            else if (/\/repos\/[^/]+\/[^/]+\/?$/.test(path)) bucket = 'repository-metadata';
            this.requestCounts.by_endpoint[bucket] = (this.requestCounts.by_endpoint[bucket] || 0) + 1;
        } catch {
            this.requestCounts.by_endpoint.other = (this.requestCounts.by_endpoint.other || 0) + 1;
        }
        return this.requestCounts;
    }

    canSpendRequests(cost = 1) {
        if (!Number.isFinite(this.requestBudgetLimit)) return true;
        if (this.requestCounts.used + cost <= this.requestBudgetLimit) return true;
        this.budgetExhausted = true;
        return false;
    }

    evidenceStateForError(error) {
        const status = error && error.status;
        if (status === 404) return 'not-found';
        if (error && (error.rateLimited || status === 429 || /rate limit/i.test(error.message || ''))) return 'rate-limited';
        if (status === 401 || status === 403) return 'permission-denied';
        if (error && (error.name === 'AbortError' || /abort|timeout|timed out/i.test(error.message || ''))) return 'timeout';
        return 'collection-error';
    }

    async fetchOptionalJSON(url) {
        if (!this.canSpendRequests(1)) {
            return { ok: false, state: 'not-measured', error: 'Collection budget exhausted before this optional request.', budget_exhausted: true };
        }
        try {
            const page = await this.fetchJSONWithMeta(url);
            return { ok: true, state: 'measured', data: page.data, link: page.link };
        } catch (error) {
            return { ok: false, state: this.evidenceStateForError(error), error: error.message };
        }
    }

    async fetchJSONWithMeta(url) {
        this.debugLog('Fetching:', url);
        this.recordRequest(url);
        const headers = {
            'Accept': 'application/vnd.github.v3+json'
        };
        if (this.token) {
            headers['Authorization'] = `token ${this.token}`;
        }

        let response;
        try {
            response = await fetch(url, { headers });
        } catch (fetchError) {
            console.error('[ANALYZER] Fetch error:', fetchError);
            throw new Error(`Network error: ${fetchError.message}. Check your connection or CORS settings.`);
        }
        
        this.debugLog('Response status:', response.status, response.statusText);
        
        if (!response.ok) {
            const errorText = await response.text();
            this.debugLog('Error response body:', errorText);
            
            let error;
            try {
                error = JSON.parse(errorText);
            } catch (e) {
                error = { message: errorText };
            }
            
            const errorMessage = error.message || `GitHub API error: ${response.status}`;
            console.error('[ANALYZER] API error:', {
                url,
                status: response.status,
                statusText: response.statusText,
                error: errorMessage
            });
            
            const apiError = new Error(errorMessage);
            apiError.status = response.status;
            apiError.rateLimited = response.status === 429
                || (response.status === 403 && response.headers?.get?.('x-ratelimit-remaining') === '0');
            throw apiError;
        }
        
        const data = await response.json();
        this.debugLog('Response data received:', Object.keys(data).length, 'keys');
        return {
            data,
            status: response.status,
            link: response.headers?.get?.('Link') || null
        };
    }

    async fetchJSON(url) {
        const page = await this.fetchJSONWithMeta(url);
        return page.data;
    }

    /**
     * Fetch the repository README as plain text without spending a GitHub
     * API request. The raw host is used only for the README of the
     * repository being analysed, and the text is treated as untrusted input:
     * callers must not render it as HTML.
     *
     * @returns {Promise<string|null>} README text, or null when unavailable
     */
    async fetchReadmeText(owner, repo, branch, files) {
        const readmePath = Array.from(files).find((path) =>
            /^readme(\.(md|markdown|rst|txt))?$/i.test(path)
        );
        if (!readmePath) return null;

        const encodedPath = readmePath.split('/').map(encodeURIComponent).join('/');
        // Keep branch path separators as separators; encode only each segment.
        const encodedBranch = String(branch || 'main').split('/').map(encodeURIComponent).join('/');
        const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodedBranch}/${encodedPath}`;
        this.webReads = (this.webReads || 0) + 1;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
            this.debugLog('Fetching README for topic suggestions:', url);
            const response = await fetch(url, {
                signal: controller.signal,
                headers: { 'Accept': 'text/plain' }
            });
            if (!response.ok) return null;
            const contentType = response.headers?.get?.('content-type') || '';
            // Raw GitHub serves Markdown as text/plain (and sometimes
            // text/markdown). Reject binary/HTML-only responses rather than
            // rejecting the plain text this function exists to read.
            if (contentType && !/^(?:text\/|application\/(?:x-)?markdown|application\/octet-stream)/i.test(contentType)) {
                return null;
            }
            const text = await response.text();
            // A handful of repositories have enormous READMEs. Keyword
            // suggestions only need the beginning, and the cap keeps memory use
            // predictable.
            return text.slice(0, 200000);
        } catch (error) {
            this.debugLog('README fetch failed:', error.message);
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }

    rawHttpState(status) {
        if (status === 404 || status === 410) return 'not-found';
        if (status === 401 || status === 403) return 'permission-denied';
        if (status === 429) return 'rate-limited';
        return 'collection-error';
    }

    /**
     * Read a bounded raw repository file without spending a REST API request.
     * The returned text is untrusted data and is never rendered as HTML.
     */
    async fetchRawRepositoryText(owner, repo, branch, path, maxChars = 120000) {
        const encodedBranch = String(branch || 'main').split('/').map(encodeURIComponent).join('/');
        const encodedPath = String(path || '').split('/').map(encodeURIComponent).join('/');
        const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodedBranch}/${encodedPath}`;
        this.webReads = (this.webReads || 0) + 1;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
            this.debugLog('Fetching raw repository text:', url);
            const response = await fetch(url, { signal: controller.signal, headers: { 'Accept': 'text/plain' } });
            if (!response.ok) {
                return { state: this.rawHttpState(response.status), url, error: `HTTP ${response.status}` };
            }
            const contentType = response.headers?.get?.('content-type') || '';
            if (contentType && !/^(?:text\/|application\/(?:x-)?(?:markdown|octet-stream))/i.test(contentType)) {
                return { state: 'unsupported', url, error: `Unsupported content type: ${contentType}` };
            }
            const fullText = await response.text();
            return {
                state: 'measured',
                url,
                text: fullText.slice(0, maxChars),
                truncated: fullText.length > maxChars,
                content_type: contentType
            };
        } catch (error) {
            return {
                state: error && error.name === 'AbortError' ? 'timeout' : 'collection-error',
                url,
                error: error.message
            };
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Read a bounded, explicitly linked policy document. Only public HTTP(S)
     * URLs are considered; the text is evidence, never executable content.
     */
    async validatePublicDestination(url) {
        if (!GovernanceResolution.safeExternalUrl(url)) {
            return { ok: false, state: 'invalid-url', reason: 'URL is not an allowed public HTTP(S) destination.' };
        }
        if (this.resolveExternalHosts && NodeDns && NodeDns.promises) {
            const hostname = new URL(url).hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
            if (!GovernanceResolution.isIpLiteral(hostname)) {
                try {
                    const addresses = await NodeDns.promises.lookup(hostname, { all: true, verbatim: true });
                    if (addresses.length === 0 || addresses.some((record) => GovernanceResolution.isPrivateAddress(record.address))) {
                        return { ok: false, state: 'invalid-url', reason: `Host ${hostname} resolves to a non-public address.` };
                    }
                } catch (error) {
                    return { ok: false, state: 'collection-error', reason: `DNS lookup failed for ${hostname}: ${error.code || error.message}` };
                }
            }
        }
        return { ok: true };
    }

    /**
     * Fetch a public URL while validating every redirect hop before following
     * it. Redirects are not delegated to the fetch implementation.
     */
    async fetchPublicResponse(url, { headers = {}, timeoutMs = 8000, maxRedirects = 3 } = {}) {
        let current = url;
        for (let hop = 0; hop <= maxRedirects; hop++) {
            const destination = await this.validatePublicDestination(current);
            if (!destination.ok) {
                return { transport: 'error', state: destination.state, error: destination.reason, url: current };
            }
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                this.webReads = (this.webReads || 0) + 1;
                const response = await fetch(current, { headers, signal: controller.signal, redirect: 'manual' });
                if (response.type === 'opaqueredirect' || response.status === 0) {
                    return { transport: 'error', state: 'unsupported', error: 'Redirect destination could not be inspected safely.', url: current };
                }
                if ([301, 302, 303, 307, 308].includes(response.status)) {
                    const location = response.headers?.get?.('location');
                    if (!location) {
                        return { transport: 'error', state: 'collection-error', error: `HTTP ${response.status} without a Location header.`, url: current };
                    }
                    try {
                        current = new URL(location, current).href;
                    } catch {
                        return { transport: 'error', state: 'invalid-url', error: 'Redirect Location is not a valid URL.', url: current };
                    }
                    continue;
                }
                return { transport: 'response', response, url: current };
            } catch (error) {
                return {
                    transport: 'error',
                    state: error && error.name === 'AbortError' ? 'timeout' : 'collection-error',
                    error: error.message,
                    url: current
                };
            } finally {
                clearTimeout(timer);
            }
        }
        return { transport: 'error', state: 'invalid-url', error: 'Too many redirects.', url: current };
    }

    async fetchExternalPolicyText(url, maxChars = 120000) {
        this.debugLog('Fetching linked policy text:', url);
        try {
            const fetched = await this.fetchPublicResponse(url, {
                headers: { 'Accept': 'text/plain, text/markdown, text/html;q=0.8' },
                timeoutMs: 8000
            });
            if (fetched.transport !== 'response') {
                return { state: fetched.state, url: fetched.url, error: fetched.error };
            }
            const response = fetched.response;
            const finalUrl = fetched.url;
            if (!response.ok) {
                return { state: this.rawHttpState(response.status), url: finalUrl, error: `HTTP ${response.status}` };
            }
            const contentType = response.headers?.get?.('content-type') || '';
            if (contentType && !/^(?:text\/|application\/(?:x-)?(?:markdown|json|octet-stream))/i.test(contentType)) {
                return { state: 'unsupported', url, error: `Unsupported content type: ${contentType}` };
            }
            const fullText = await response.text();
            return {
                state: 'measured',
                url: finalUrl,
                text: fullText.slice(0, maxChars),
                truncated: fullText.length > maxChars,
                content_type: contentType
            };
        } catch (error) {
            return {
                state: error && error.name === 'AbortError' ? 'timeout' : 'collection-error',
                url,
                error: error.message
            };
        }
    }

    /**
     * Repository facts used by the deterministic starter templates and the UI.
     * These are copied from the metadata response, not inferred.
     */
    buildRepositoryMeta(repoData = {}) {
        return {
            description: (repoData.description || '').trim(),
            homepage: (repoData.homepage || '').trim(),
            license: repoData.license?.spdx_id || '',
            language: repoData.language || '',
            topics: Array.isArray(repoData.topics) ? [...repoData.topics] : [],
            default_branch: repoData.default_branch || 'main',
            has_pages: Boolean(repoData.has_pages)
        };
    }

    /**
     * Adoption context from repository metadata. These values are displayed
     * and used only for the community-reach sort; they must never be folded
     * into the maturity level. OCC's v2 methodology reaches the same
     * conclusion: stars, forks and downloads are context, not health.
     */
    buildCommunityContext(repoData = {}) {
        const metric = (value) => (Number.isFinite(value) ? value : null);
        return {
            stars: metric(repoData.stargazers_count),
            forks: metric(repoData.forks_count),
            watchers: metric(repoData.subscribers_count),
            contributors: null,
            contributors_state: 'not-fetched',
            observed_at: new Date().toISOString(),
            note: 'Adoption context only; not a maturity or quality score.'
        };
    }

    /**
     * Create the evidence bundle early enough for collectors to add
     * observations. The result-level shape is unchanged: evidence is additive.
     */
    ensureEvidence(result, repoData = {}, profile = 'basic') {
        if (result.evidence && Array.isArray(result.evidence.observations)) return result.evidence;
        const fullName = repoData.full_name || result.repository;
        if (!fullName) throw new TypeError('Cannot create evidence without a repository identity');
        const identity = RepositoryEvidence.buildRepositoryIdentity(repoData, fullName);
        result.evidence = RepositoryEvidence.makeBundle({
            repositories: [identity],
            observations: [],
            findings: [],
            profile: RepositoryEvidence.COLLECTION_PROFILES.includes(profile) ? profile : 'basic',
            collectedAt: new Date(),
            collection: {}
        });
        result.repository_identity = identity;
        return result.evidence;
    }

    /** Add or replace one observation in the current result bundle. */
    recordObservation(result, fields) {
        const bundle = this.ensureEvidence(result, {}, 'basic');
        const repository = bundle.repositories[0];
        const observation = RepositoryEvidence.makeObservation({
            repository_id: repository.repository_id,
            repository_url: repository.repository_url,
            forge_repository_id: repository.forge_repository_id,
            ...fields
        });
        const existing = bundle.observations.findIndex((item) => item.observation_id === observation.observation_id);
        if (existing >= 0) bundle.observations[existing] = observation;
        else bundle.observations.push(observation);
        return observation;
    }

    stableRuleIdForTitle(title) {
        const explicit = {
            'Missing ACCESSIBILITY.md': 'governance.accessibility-missing',
            'Missing SUSTAINABILITY.md': 'governance.sustainability-missing',
            'Missing CHANGELOG.txt': 'governance.changelog-missing',
            'Missing README': 'documentation.readme-missing',
            'Missing repository description': 'documentation.repository-description-missing',
            'Missing repository website': 'documentation.repository-website-missing',
            'Missing repository topics': 'documentation.repository-topics-missing',
            'No CI/CD workflows detected': 'testing.workflow-missing',
            'Missing issue templates': 'community.issue-templates-missing',
            'Missing pull request template': 'community.pull-request-template-missing',
            'Missing page title': 'discoverability.page-title-missing',
            'Missing meta description': 'discoverability.meta-description-missing',
            'Missing canonical URL': 'discoverability.canonical-url-missing',
            'Missing html lang attribute': 'discoverability.html-lang-missing',
            'Missing mobile viewport meta tag': 'discoverability.viewport-missing',
            'Page is marked noindex': 'discoverability.noindex',
            'Missing favicon': 'discoverability.favicon-missing',
            'Missing SVG favicon': 'discoverability.svg-favicon-missing',
            'Missing Open Graph metadata': 'discoverability.open-graph-missing',
            'Missing structured data (JSON-LD)': 'discoverability.json-ld-missing',
            'Invalid JSON-LD': 'discoverability.json-ld-invalid',
            'Missing page H1': 'discoverability.h1-missing',
            'Multiple H1 headings': 'discoverability.h1-multiple',
            'Missing robots.txt': 'discoverability.robots-missing',
            'robots.txt blocks all crawling': 'discoverability.robots-disallow-all',
            'robots.txt references an unreadable sitemap': 'discoverability.sitemap-unreadable',
            'Missing sitemap.xml': 'discoverability.sitemap-missing',
            'Empty sitemap.xml': 'discoverability.sitemap-empty',
            'Invalid sitemap.xml': 'discoverability.sitemap-invalid'
        };
        if (explicit[title]) return explicit[title];
        return `finding.${String(title || 'unnamed')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 80) || 'unnamed'}`;
    }

    /**
     * Add stable rule identifiers. Only findings with at least one observation
     * enter the evidence contract's findings array; legacy result findings
     * remain in the existing UI and exports until their collector is migrated.
     */
    finalizeEvidence(result, { profile, startedAt, collection } = {}) {
        const bundle = result.evidence || this.ensureEvidence(result, {}, profile || 'basic');
        const evidenceFindings = [];
        for (const finding of result.findings || []) {
            if (!finding.rule_id) finding.rule_id = this.stableRuleIdForTitle(finding.title);
            if (!finding.rule_version) finding.rule_version = '1.0';
            if (!finding.status) finding.status = finding.severity === 'optional' ? 'informational' : 'action-recommended';
            if (finding.automated_remediation === undefined) finding.automated_remediation = false;
            if (Array.isArray(finding.observation_ids) && finding.observation_ids.length > 0) {
                evidenceFindings.push(finding);
            }
        }
        result.evidence = RepositoryEvidence.makeBundle({
            repositories: bundle.repositories,
            observations: bundle.observations,
            findings: evidenceFindings,
            profile: bundle.collection_profile,
            collectedAt: bundle.collected_at,
            collection: {
                ...bundle.collection,
                ...(collection || {}),
                profile: bundle.collection_profile,
                started_at: startedAt || bundle.collection?.started_at || null,
                finished_at: new Date().toISOString()
            }
        });
        result.observations = result.evidence.observations;
        return result.evidence;
    }

    /**
     * Resolve the deployed page URL for a GitHub Pages site. A custom-domain
     * homepage wins; otherwise derive the standard github.io project or user
     * site. Returns null when the repository is not known to use Pages.
     */
    getPagesUrl(owner, repo, repoData = {}) {
        const homepage = String(repoData.homepage || '').trim();
        if (homepage && /^https?:\/\//i.test(homepage) && !/^https?:\/\/(www\.)?github\.com\//i.test(homepage)) {
            try {
                const url = new URL(homepage);
                if (!url.pathname.endsWith('/')) url.pathname = `${url.pathname}/`;
                return url.href;
            } catch {
                return homepage.endsWith('/') ? homepage : `${homepage}/`;
            }
        }
        if (!repoData.has_pages) return null;
        const ownerName = String(owner).toLowerCase();
        const repoName = String(repo).toLowerCase();
        if (repoName === `${ownerName}.github.io`) return `https://${ownerName}.github.io/`;
        return `https://${ownerName}.github.io/${repoName}/`;
    }

    /**
     * Fetch the deployed page HTML for metadata checks. A failure is unknown,
     * not an absent tag: the caller records a limitation instead of emitting
     * missing-metadata findings.
     */
    async fetchPageHtml(pageUrl) {
        try {
            const fetched = await this.fetchPublicResponse(pageUrl, {
                headers: { 'Accept': 'text/html' },
                timeoutMs: 8000
            });
            if (fetched.transport !== 'response') return null;
            const response = fetched.response;
            if (!response.ok) return null;
            const contentType = response.headers?.get?.('content-type') || '';
            if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) return null;
            const text = await response.text();
            return text.slice(0, 400000);
        } catch {
            return null;
        }
    }

    /**
     * Fetch a site-level text file (robots.txt or sitemap.xml). A 404/410 is
     * absent; a permission error, rate limit, timeout, or 5xx is unknown.
     */
    async fetchSiteText(url) {
        try {
            const fetched = await this.fetchPublicResponse(url, {
                headers: { 'Accept': 'text/plain, application/xml, text/xml' },
                timeoutMs: 6000
            });
            if (fetched.transport !== 'response') {
                return { state: 'unknown', url: fetched.url, message: fetched.error };
            }
            const response = fetched.response;
            if (response.status === 404 || response.status === 410) {
                return { state: 'absent', url: fetched.url };
            }
            if (!response.ok) {
                return { state: 'unknown', url: fetched.url, message: `HTTP ${response.status}` };
            }
            const text = await response.text();
            return { state: 'present', url: fetched.url, text: text.slice(0, 200000) };
        } catch (error) {
            return { state: 'unknown', url, message: error.message };
        }
    }

    /**
     * Check robots.txt and sitemap.xml at the site level. Missing files are
     * only reported when the file was actually absent; a failed fetch is
     * unknown and is recorded as a limitation.
     */
    async checkSiteFiles(pageUrl, result) {
        if (!this.helpers) return;
        let page;
        try {
            page = new URL(pageUrl);
        } catch {
            return;
        }

        const robotsUrl = new URL('/robots.txt', page.origin).href;
        const sitemapRelative = new URL('sitemap.xml', pageUrl).href;
        const sitemapRoot = new URL('/sitemap.xml', page.origin).href;

        const robotsResult = await this.fetchSiteText(robotsUrl);
        let robots;
        if (robotsResult.state === 'present') {
            robots = this.helpers.analyzeRobotsTxt(robotsResult.text, robotsUrl);
        } else if (robotsResult.state === 'absent') {
            robots = null;
        } else {
            robots = undefined;
            result.limitations.push(`robots.txt check unavailable at ${robotsUrl}: ${robotsResult.message}`);
        }

        const candidates = [];
        if (robots && robots.sitemapUrls && robots.sitemapUrls.length > 0) {
            for (const declared of robots.sitemapUrls) {
                try {
                    candidates.push(new URL(declared, pageUrl).href);
                } catch {
                    // Ignore an unparseable declared URL; it is not evidence.
                }
            }
        }
        candidates.push(sitemapRelative, sitemapRoot);

        let sitemap;
        let sitemapUrl = sitemapRelative;
        let sitemapUnknown = false;
        for (const candidate of [...new Set(candidates)]) {
            const siteResult = await this.fetchSiteText(candidate);
            if (siteResult.state === 'present') {
                sitemap = this.helpers.analyzeSitemapXml(siteResult.text, candidate);
                sitemapUrl = candidate;
                break;
            }
            if (siteResult.state === 'unknown') sitemapUnknown = true;
        }

        if (!sitemap) {
            if (sitemapUnknown) {
                result.limitations.push(`sitemap.xml check unavailable at ${[...new Set(candidates)].join(', ')}`);
                sitemap = undefined;
            } else if (robots && robots.hasSitemap) {
                result.limitations.push('robots.txt references a sitemap, but none of the checked sitemap URLs were readable');
                sitemap = undefined;
            } else {
                sitemap = null;
            }
        }

        const findings = this.helpers.siteFileFindings({ robots, sitemap }, pageUrl, {
            robotsUrl,
            sitemapUrl
        });
        if (result.evidence || result.repository) {
            const bundle = this.ensureEvidence(result, result.repository_identity || { full_name: result.repository }, result.evidence?.collection_profile || 'basic');
            const repository = bundle.repositories[0];
            const robotsObservation = this.recordObservation(result, {
                metric: 'site.robots',
                value: {
                    url: robotsUrl,
                    present: Boolean(robots),
                    disallow_all: Boolean(robots?.disallowAll),
                    has_sitemap: Boolean(robots?.hasSitemap)
                },
                state: robotsResult.state === 'present' ? 'measured' : robotsResult.state === 'absent' ? 'not-found' : 'collection-error',
                observed_at: new Date(),
                source_url: robotsUrl,
                method: 'deployed-site-robots-text-check',
                confidence: robotsResult.state === 'present' ? 'high' : 'low',
                limitations: ['robots.txt is a crawler instruction, not a search ranking or security guarantee.'],
                establishes: robotsResult.state === 'present'
                    ? 'Records the deployed robots.txt rules relevant to crawling and sitemap discovery.'
                    : robotsResult.state === 'absent'
                        ? 'Records a verified absent robots.txt response at the site root.'
                        : 'Records that the robots.txt check did not complete; absence was not inferred.'
            });
            const sitemapObservation = this.recordObservation(result, {
                metric: 'site.sitemap',
                value: {
                    url: sitemapUrl,
                    present: Boolean(sitemap),
                    url_count: sitemap?.urlCount ?? null,
                    valid: sitemap?.valid ?? null,
                    has_urls: sitemap?.hasUrls ?? null
                },
                state: sitemap ? 'measured' : sitemap === null ? 'not-found' : 'collection-error',
                observed_at: new Date(),
                source_url: sitemapUrl,
                method: 'deployed-site-sitemap-check',
                confidence: sitemap ? 'high' : 'low',
                limitations: ['A sitemap lists URLs for crawlers; it does not guarantee indexing or establish content quality.'],
                establishes: sitemap
                    ? 'Records the checked sitemap URL, format validity and number of URL entries.'
                    : sitemap === null
                        ? 'Records that no sitemap was readable at the checked site paths.'
                        : 'Records that the sitemap check was inconclusive; absence was not inferred.'
            });
            for (const finding of findings) {
                const observation = /robots/i.test(finding.title) ? robotsObservation : /sitemap/i.test(finding.title) ? sitemapObservation : null;
                if (!observation) continue;
                finding.rule_id = this.stableRuleIdForTitle(finding.title);
                finding.rule_version = '1.0';
                finding.status = 'action-recommended';
                finding.observation_ids = [observation.observation_id];
                finding.automated_remediation = false;
            }
        }
        result.findings.push(...findings);
        result.site_files = {
            robots: {
                url: robotsUrl,
                state: robotsResult.state,
                disallow_all: Boolean(robots?.disallowAll),
                has_sitemap: Boolean(robots?.hasSitemap)
            },
            sitemap: {
                url: sitemapUrl,
                state: sitemap ? 'present' : (sitemap === null ? 'absent' : 'unknown'),
                url_count: sitemap?.urlCount ?? null,
                valid: sitemap?.valid ?? null
            },
            checked_at: new Date().toISOString(),
            finding_count: findings.length
        };
    }

    /**
     * Check SEO/AEO metadata and favicon signals for a GitHub Pages site.
     * This is a metadata inspection, not a ranking or conformance claim.
     */
    async checkPageDiscoverability(owner, repo, repoData, result) {
        if (!repoData.has_pages) return;
        if (!this.helpers) return;

        const pageUrl = this.getPagesUrl(owner, repo, repoData);
        if (!pageUrl) return;
        const destination = await this.validatePublicDestination(pageUrl);
        if (!destination.ok) {
            result.limitations.push(`SEO/AEO checks skipped for ${pageUrl}: ${destination.reason}`);
            return;
        }

        await this.checkSiteFiles(pageUrl, result);

        try {
            const html = await this.fetchPageHtml(pageUrl);
            if (!html) {
                result.limitations.push(`SEO/AEO checks skipped: ${pageUrl} did not return HTML`);
                return;
            }
            const metadata = this.helpers.analyzePageMetadata(html, pageUrl);
            const findings = this.helpers.seoAeoFindings(metadata, pageUrl);
            if (result.evidence || result.repository) {
                const bundle = this.ensureEvidence(result, result.repository_identity || { full_name: result.repository }, result.evidence?.collection_profile || 'basic');
                const observation = this.recordObservation(result, {
                    metric: 'site.page_metadata',
                    value: metadata,
                    state: 'measured',
                    observed_at: new Date(),
                    source_url: pageUrl,
                    method: 'deployed-page-head-metadata-inspection',
                    confidence: 'high',
                    limitations: ['The check inspects deployed head metadata only; it does not judge page content, crawl the site or verify indexing.'],
                    establishes: 'Records observed page title, description, canonical, language, viewport, social metadata, heading counts and icon links.'
                });
                for (const finding of findings) {
                    finding.rule_id = this.stableRuleIdForTitle(finding.title);
                    finding.rule_version = '1.0';
                    finding.status = 'action-recommended';
                    finding.observation_ids = [observation.observation_id];
                    finding.automated_remediation = false;
                }
            }
            result.findings.push(...findings);
            result.page_checks = {
                url: pageUrl,
                checked_at: new Date().toISOString(),
                has_svg_favicon: metadata.hasSvgIcon,
                has_structured_data: metadata.jsonLdCount > 0,
                finding_count: findings.length
            };
        } catch (error) {
            // CORS, timeout, TLS, or a non-HTML response: unknown, not absent.
            result.limitations.push(`SEO/AEO checks skipped for ${pageUrl}: ${error.message}`);
        }
    }

    /**
     * Count contributors with one API request. The Link header's last-page
     * number is the participant count; when it is absent the list has one
     * page and its length is the count. Returns null when the count is not
     * available (for example a rate limit or an empty repository).
     */
    async fetchContributorCount(owner, repo) {
        const headers = { 'Accept': 'application/vnd.github.v3+json' };
        if (this.token) headers['Authorization'] = `token ${this.token}`;
        this.recordRequest(`${this.apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contributors?per_page=1&anon=1`);
        const response = await fetch(
            `${this.apiBase}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contributors?per_page=1&anon=1`,
            { headers }
        );
        if (response.status === 204) return 0;
        if (!response.ok) return null;
        const link = response.headers.get('Link');
        if (link) {
            const match = link.match(/[?&]page=(\d+)>; rel="last"/);
            if (match) return Number(match[1]);
        }
        const data = await response.json();
        return Array.isArray(data) ? data.length : null;
    }

    /**
     * Check if a file exists in the organization's .github repository
     * @param {string} owner - The organization name
     * @param {string} filename - The filename to check (e.g., 'CODE_OF_CONDUCT.md')
     * @returns {Promise<boolean>} - True if the file exists in org .github repo
     */
    async checkOrgGithubFile(owner, filename) {
        // Check cache first
        const cacheKey = `${owner}:${filename}`;
        if (this.orgGithubCache.has(cacheKey)) {
            this.debugLog(`Cache hit for org file: ${cacheKey}`);
            return this.orgGithubCache.get(cacheKey);
        }

        this.debugLog(`Checking org .github file: ${owner}/.github/${filename}`);
        try {
            // Try to fetch the file from organization's .github repository
            // This will check if https://github.com/[owner]/.github/blob/main/[filename] exists
            await this.fetchJSON(`${this.apiBase}/repos/${owner}/.github/contents/${filename}`);
            
            // File exists
            this.debugLog(`Org file exists: ${cacheKey}`);
            this.orgGithubCache.set(cacheKey, true);
            return true;
        } catch (error) {
            if (error.status === 404) {
                // A direct 404 means the file (or the organization .github
                // repository) is absent.
                this.debugLog(`Org file not found: ${cacheKey}`, error.message);
                this.orgGithubCache.set(cacheKey, false);
                return false;
            }
            // A rate limit, permission error, timeout, or server error means
            // unknown. Do not cache it and do not turn it into a finding.
            this.debugLog(`Org file check unavailable: ${cacheKey}`, error.message);
            return null;
        }
    }

    /**
     * Check if owner is an organization and has a .github repository
     * @param {string} owner - The owner name
     * @returns {Promise<boolean>} - True if owner is an org with .github repo
     */
    async hasOrgGithubRepo(owner) {
        const cacheKey = `${owner}:_has_github_repo`;
        if (this.orgGithubCache.has(cacheKey)) {
            this.debugLog(`Cache hit for org .github repo check: ${owner}`);
            return this.orgGithubCache.get(cacheKey);
        }

        this.debugLog(`Checking if org has .github repo: ${owner}`);
        try {
            // Check if the .github repository exists
            await this.fetchJSON(`${this.apiBase}/repos/${owner}/.github`);
            this.debugLog(`Org has .github repo: ${owner}`);
            this.orgGithubCache.set(cacheKey, true);
            return true;
        } catch (error) {
            if (error.status === 404) {
                // Either not an org, or no .github repo.
                this.debugLog(`Org does not have .github repo: ${owner}`, error.message);
                this.orgGithubCache.set(cacheKey, false);
                return false;
            }
            this.debugLog(`Org .github check unavailable: ${owner}`, error.message);
            return null;
        }
    }

    /**
     * One cached context for the owner's public .github repository: metadata
     * plus one bounded recursive tree. This avoids one contents request per
     * governance file and supports the allowlist's alternate locations.
     * Private `.github` repositories do not supply inherited defaults.
     */
    async getOrgGithubContext(owner) {
        const cacheKey = `${owner.toLowerCase()}:_org_context`;
        if (this.orgGithubContextCache.has(cacheKey)) {
            return this.orgGithubContextCache.get(cacheKey);
        }
        let context;
        try {
            const repo = await this.fetchJSON(`${this.apiBase}/repos/${owner}/.github`);
            if (repo.private === true) {
                context = { status: 'private', public: false, files: null, default_branch: repo.default_branch || null,
                    repository_url: repo.html_url || `https://github.com/${owner}/.github`, error: null };
            } else if (repo.private !== false) {
                context = { status: 'not-checked', public: null, files: null, default_branch: repo.default_branch || null,
                    repository_url: repo.html_url || `https://github.com/${owner}/.github`, error: 'Visibility of the organization .github repository was not reported.' };
            } else {
                try {
                    const tree = await this.fetchJSON(`${this.apiBase}/repos/${owner}/.github/git/trees/${repo.default_branch || 'main'}?recursive=1`);
                    context = {
                        status: 'available',
                        public: true,
                        files: Array.isArray(tree.tree) ? tree.tree.map((item) => item.path) : [],
                        truncated: Boolean(tree.truncated),
                        default_branch: repo.default_branch || 'main',
                        repository_url: repo.html_url || `https://github.com/${owner}/.github`,
                        error: null
                    };
                } catch (error) {
                    context = { status: 'lookup-failed', public: true, files: null, default_branch: repo.default_branch || null,
                        repository_url: repo.html_url || `https://github.com/${owner}/.github`, error: error.message };
                }
            }
        } catch (error) {
            context = error.status === 404
                ? { status: 'absent', public: false, files: [], default_branch: null, repository_url: null, error: null }
                : { status: 'lookup-failed', public: null, files: null, default_branch: null, repository_url: null, error: error.message };
        }
        if (!['lookup-failed', 'not-checked'].includes(context.status)) {
            this.orgGithubContextCache.set(cacheKey, context);
        }
        return context;
    }

    async analyzeRepository(owner, repo, progressCallback = null, options = {}) {
        this.debugLog(`=== Starting analysis for ${owner}/${repo} ===`);
        const startedAt = new Date();
        const profile = options.profile || 'basic';
        this.requestCounts = { used: 0, by_endpoint: {} };
        this.requestBudgetLimit = Number.isFinite(options.requestBudget)
            ? options.requestBudget
            : (PROFILE_REQUEST_BUDGETS[profile] ?? PROFILE_REQUEST_BUDGETS.basic);
        this.budgetExhausted = false;
        this.webReads = 0;
        
        const result = {
            repository: `${owner}/${repo}`,
            analyzed_at: new Date().toISOString(),
            classification: 'unknown',
            is_fork: false,
            fork_upstream: null,
            fork_status: null,
            maturity_level: 'low',
            findings: [],
            metrics: {},
            limitations: []
        };

        try {
            // Fetch repository metadata
            if (progressCallback) progressCallback('Fetching repository metadata...');
            this.debugLog('Fetching repository metadata...');
            const repoData = await this.fetchJSON(`${this.apiBase}/repos/${owner}/${repo}`);
            this.ensureEvidence(result, repoData, profile);
            this.requestCounts = this.requestCounts || { used: 0, by_endpoint: {} };
            this.debugLog('Repository metadata received:', {
                name: repoData.name,
                private: repoData.private,
                fork: repoData.fork,
                default_branch: repoData.default_branch
            });
            
            if (progressCallback) progressCallback('Analyzing fork status...');
            result.is_fork = repoData.fork;
            result.pushed_at = repoData.pushed_at || null;
            result.updated_at = repoData.updated_at || null;
            result.default_branch = repoData.default_branch || 'main';
            result.community = this.buildCommunityContext(repoData);
            result.repository_meta = this.buildRepositoryMeta(repoData);
            if (repoData.parent) {
                result.fork_upstream = repoData.parent.full_name;
                result.fork_status = 'unknown';
                result.limitations.push('Fork ahead/behind status requires additional API calls');
            }

            // One organization .github metadata request and one tree request
            // replace the previous per-file contents lookups. Private .github
            // repositories are recorded as non-inheriting, not guessed.
            if (progressCallback) progressCallback('Checking for organization-level governance files...');
            this.debugLog('Checking for organization .github repository...');
            const orgContext = await this.getOrgGithubContext(owner);

            // Fetch file tree
            if (progressCallback) progressCallback('Fetching repository file tree...');
            this.debugLog('Fetching file tree from branch:', repoData.default_branch);
            const tree = await this.fetchJSON(`${this.apiBase}/repos/${owner}/${repo}/git/trees/${repoData.default_branch}?recursive=1`);
            const files = new Set(tree.tree.map(item => item.path));
            if (progressCallback) progressCallback(`Found ${files.size} files in repository`);
            this.debugLog(`Found ${files.size} files in repository`);

            // README text is reused for topics, linked governance guidance and
            // detailed contribution-policy evidence. Raw GitHub does not spend
            // a REST API request; the text is untrusted data and never rendered.
            let readmeText = null;
            let readmePath = null;
            const localGovernanceGap = Object.values(GovernanceResolution.GOVERNANCE_SPECS)
                .some((spec) => !GovernanceResolution.findRepositoryFile(spec, files));
            const needsReadme = !repoData.topics || repoData.topics.length === 0
                || profile === 'detailed' || localGovernanceGap;
            if (needsReadme) {
                readmePath = Array.from(files).find((path) => /^readme(\.(md|markdown|rst|txt))?$/i.test(path)) || null;
                try {
                    readmeText = await this.fetchReadmeText(owner, repo, repoData.default_branch, files);
                } catch (error) {
                    result.limitations.push(`README keyword suggestions unavailable: ${error.message}`);
                }
            }
            const readmeUrl = readmePath
                ? `https://github.com/${owner}/${repo}/blob/${repoData.default_branch}/${readmePath.split('/').map(encodeURIComponent).join('/')}`
                : `https://github.com/${owner}/${repo}`;

            // Contributors cost one extra API request, so they are fetched only
            // for a single-repository analysis. Batch mode uses stars, forks and
            // watchers from the repository metadata for the community-reach sort.
            if (options.includeContributors || profile === 'detailed') {
                if (progressCallback) progressCallback('Fetching contributor count...');
                try {
                    const contributors = await this.fetchContributorCount(owner, repo);
                    if (contributors === null) {
                        result.community.contributors_state = 'unavailable';
                        result.limitations.push('Contributor count could not be read; community reach uses stars, forks and watchers only');
                    } else {
                        result.community.contributors = contributors;
                        result.community.contributors_state = 'measured';
                    }
                } catch (error) {
                    result.community.contributors_state = 'unavailable';
                    result.limitations.push(`Contributor count unavailable: ${error.message}`);
                }
            }

            // Classify repository
            if (progressCallback) progressCallback('Classifying repository type...');
            this.debugLog('Classifying repository...');
            result.classification = this.classifyRepository(files, repoData);
            result.repository_context = this.classifyRepositoryContext(files, repoData, result.classification);
            if (progressCallback) progressCallback(`Classified as: ${result.classification}`);
            this.debugLog('Classification:', result.classification);

            // Run analysis checks
            if (progressCallback) progressCallback('Checking license evidence...');
            this.debugLog('Running license evidence checks...');
            await this.checkLicenseEvidence(files, result, owner, repoData, {
                branch: repoData.default_branch || 'main',
                readmeText,
                readmeUrl,
                readmeChecked: readmeText !== null || !readmePath,
                treeTruncated: Boolean(tree.truncated),
                profile
            });

            if (progressCallback) progressCallback('Checking governance files (LICENSE, CONTRIBUTING, etc.)...');
            this.debugLog('Running governance file checks...');
            await this.checkGovernanceFiles(files, result, owner, orgContext, repoData, {
                readmeText,
                readmeUrl,
                readmeChecked: readmeText !== null || !readmePath,
                readmePath,
                branch: repoData.default_branch || 'main',
                profile,
                treeTruncated: Boolean(tree.truncated)
            });

            if (progressCallback && ['detailed', 'scheduled'].includes(profile)) {
                progressCallback('Checking contribution licensing guidance...');
            }
            this.debugLog('Checking contribution licensing evidence...');
            await this.checkContributionPolicyEvidence(files, result, owner, orgContext, repoData, {
                branch: repoData.default_branch || 'main',
                readmeText,
                readmeUrl,
                readmePath,
                profile,
                treeTruncated: Boolean(tree.truncated)
            });

            if (progressCallback && ['detailed', 'scheduled'].includes(profile)) {
                progressCallback('Checking bounded activity evidence...');
            }
            this.debugLog('Checking human/bot activity evidence...');
            await this.checkActivityEvidence(files, result, owner, repoData, {
                branch: repoData.default_branch || 'main',
                profile
            });
            
            if (progressCallback) progressCallback('Checking README quality...');
            this.debugLog('Checking README...');
            this.checkReadme(files, result);
            
            if (progressCallback) progressCallback('Checking About box metadata...');
            this.debugLog('Checking About metadata...');
            this.checkAboutMetadata(repoData, result, readmeText);
            
            if (progressCallback && repoData.has_pages) progressCallback('Checking deployed page metadata...');
            this.debugLog('Checking SEO/AEO metadata...');
            await this.checkPageDiscoverability(owner, repo, repoData, result);

            if (progressCallback) progressCallback('Checking CI/CD workflows...');
            this.debugLog('Checking CI/CD...');
            this.checkCIWorkflows(files, result);
            
            if (progressCallback) progressCallback('Checking community health files...');
            this.debugLog('Checking community files...');
            this.checkCommunityFiles(files, result);
            
            if (progressCallback) progressCallback('Checking dependencies...');
            this.debugLog('Checking dependencies...');
            this.checkDependencies(files, result);

            // Calculate maturity
            if (progressCallback) progressCallback('Calculating maturity score...');
            this.debugLog('Calculating maturity...');
            result.maturity_level = this.calculateMaturity(result);
            this.finalizeEvidence(result, {
                profile,
                startedAt,
                collection: {
                    requests: this.requestCounts ? {
                        ...this.requestCounts,
                        budget_limit: this.requestBudgetLimit,
                        budget_exhausted: Boolean(this.budgetExhausted)
                    } : null,
                    web_reads: this.webReads || 0,
                    duration_ms: Math.max(0, Math.round(Date.now() - startedAt.getTime())),
                    coverage: {
                        files_in_tree: files.size,
                        truncated_tree: Boolean(tree.truncated),
                        collection_profile: profile
                    }
                }
            });
            if (options.previousEvidence) {
                try {
                    result.evidence = RepositoryEvidence.mergeBundles(options.previousEvidence, result.evidence, {
                        now: new Date()
                    });
                    result.observations = result.evidence.observations;
                    result.limitations.push('Previous evidence was merged with this scan; observations not covered by the latest collection remain marked stale.');
                } catch (error) {
                    result.limitations.push(`Previous evidence could not be merged because its repository identity did not match: ${error.message}`);
                }
            }
            
            if (progressCallback) progressCallback('Analysis complete!');
            this.debugLog(`=== Analysis complete for ${owner}/${repo} ===`);
            this.debugLog('Findings count:', result.findings.length);

        } catch (error) {
            console.error('[ANALYZER] Analysis error:', error);
            this.debugLog('Analysis failed with error:', error.message);
            if (error.stack) {
                this.debugLog('Error stack:', error.stack);
            }
            throw new Error(`Analysis failed for ${owner}/${repo}: ${error.message}`);
        }

        return result;
    }

    /**
     * Collect license evidence without turning a filename, a GitHub SPDX
     * field or a phrase match into a legal conclusion. Metadata, file
     * locations, document candidates, REUSE structure and disagreement remain
     * separate observations.
     */
    async checkLicenseEvidence(files, result, owner, repoData = {}, context = {}) {
        const repository = this.ensureEvidence(result, repoData, context.profile || 'basic').repositories[0];
        const branch = context.branch || repoData.default_branch || repository.default_branch || 'main';
        const branchPath = String(branch).split('/').map(encodeURIComponent).join('/');
        const repoUrl = repository.repository_url.replace(/\/$/, '');
        const treeUrl = `${repoUrl}/tree/${branchPath}`;
        const metadataUrl = `https://api.github.com/repos/${owner}/${repoData.full_name ? repoData.full_name.split('/')[1] : repository.full_name.split('/')[1]}`;
        const metadataPresent = repoData && Object.prototype.hasOwnProperty.call(repoData, 'license');
        const metadata = repoData.license || null;
        const spdx = metadata && metadata.spdx_id ? metadata.spdx_id : null;
        const metadataValue = metadata ? {
            spdx_id: metadata.spdx_id || null,
            name: metadata.name || null,
            key: metadata.key || null,
            url: metadata.url || null
        } : null;
        const metadataLimitations = [
            'GitHub license metadata is an identification aid, not a legal assessment of the terms.'
        ];
        if (spdx === 'NOASSERTION') {
            metadataLimitations.push('NOASSERTION means GitHub could not characterize the license; it does not mean that no license exists.');
        } else if (metadataPresent && !metadata) {
            metadataLimitations.push('GitHub returned no recognized license metadata; this does not establish that no license exists.');
        }
        const metadataObs = this.recordObservation(result, {
            metric: 'license.metadata',
            value: metadataValue,
            state: metadataPresent ? 'measured' : 'not-measured',
            observed_at: new Date(),
            source_url: metadataUrl,
            method: 'github-repository-license-metadata',
            confidence: metadataPresent ? 'high' : 'unknown',
            limitations: metadataLimitations,
            establishes: metadata
                ? 'Records the SPDX identifier and name GitHub reported for this repository.'
                : 'Records that no license metadata was returned; it does not establish that the repository has no license.',
            collection_status: metadataPresent ? 'success' : 'not-attempted',
            subject: { type: 'repository-metadata', locator: 'license', url: metadataUrl }
        });

        const licenseFiles = LicenseEvidence.findLicenseFiles(files);
        const treeState = context.treeTruncated ? 'partial' : 'measured';
        const filesObs = this.recordObservation(result, {
            metric: 'license.repository_files',
            value: { paths: licenseFiles, count: licenseFiles.length },
            state: treeState,
            observed_at: new Date(),
            source_url: treeUrl,
            method: 'repository-tree-license-file-scan',
            confidence: 'high',
            limitations: [
                'Recognized root filenames are evidence of a file, not proof that its text grants an open-source license.',
                ...(context.treeTruncated ? ['The repository tree response was truncated; file absence may be incomplete.'] : [])
            ],
            establishes: 'Records the recognized license-like files at the repository root and their paths.',
            collection_status: context.treeTruncated ? 'partial' : 'success',
            subject: { type: 'repository-tree', locator: `${repository.repository_id}@${branch}`, url: treeUrl }
        });

        const reuse = LicenseEvidence.findReuseStructure(files);
        const reuseObs = this.recordObservation(result, {
            metric: 'license.reuse_structure',
            value: reuse,
            state: treeState,
            observed_at: new Date(),
            source_url: treeUrl,
            method: 'repository-tree-reuse-structure-scan',
            confidence: 'high',
            limitations: [
                'Presence of REUSE files or a LICENSES directory is not a REUSE compliance assessment.',
                `REUSE specification consulted for structure names: ${LicenseEvidence.REUSE_SPEC_URL}`
            ],
            establishes: 'Records REUSE-related paths and license-directory entries present in the repository tree.',
            subject: { type: 'repository-tree', locator: `${repository.repository_id}@${branch}`, url: treeUrl }
        });

        let identification = null;
        let identificationObs = null;
        const examplePath = licenseFiles[0] || null;
        const identificationUrl = examplePath
            ? `${repoUrl}/blob/${branchPath}/${examplePath.split('/').map(encodeURIComponent).join('/')}`
            : treeUrl;
        if (licenseFiles.length === 0) {
            identificationObs = this.recordObservation(result, {
                metric: 'license.document_identification',
                value: null,
                state: 'not-applicable',
                observed_at: new Date(),
                source_url: treeUrl,
                method: 'license-file-text-phrase-match',
                confidence: 'unknown',
                limitations: ['No recognized license file was present to read; no text identification was attempted.'],
                establishes: 'No license document text was available for identification.',
                collection_status: 'not-attempted',
                subject: { type: 'repository-tree', locator: `${repository.repository_id}@${branch}`, url: treeUrl }
            });
        } else {
            const samplePaths = licenseFiles.slice(0, 3);
            const readable = [];
            const failed = [];
            let anyTruncated = false;
            for (const path of samplePaths) {
                const read = await this.fetchRawRepositoryText(owner, repository.full_name.split('/')[1], branch, path);
                if (read.state === 'measured') {
                    readable.push({ path, text: read.text, url: read.url });
                    if (read.truncated) anyTruncated = true;
                } else {
                    failed.push({ path, state: read.state, error: read.error || null });
                }
            }
            if (readable.length === 0) {
                const state = failed[0]?.state || 'collection-error';
                identificationObs = this.recordObservation(result, {
                    metric: 'license.document_identification',
                    value: null,
                    state,
                    observed_at: new Date(),
                    source_url: identificationUrl,
                    method: 'license-file-text-phrase-match',
                    confidence: 'unknown',
                    limitations: [
                        'The recognized license file exists but its text could not be read; no identification or absence conclusion was produced.',
                        ...failed.map((item) => `${item.path}: ${item.state}${item.error ? ` (${item.error})` : ''}`)
                    ],
                    establishes: 'Records why license document text was not available for inspection.',
                    state_detail: failed[0]?.error || null,
                    subject: { type: 'file', locator: samplePaths[0], url: identificationUrl }
                });
            } else {
                identification = LicenseEvidence.identifyLicenseText(
                    readable.map((item) => `\n# ${item.path}\n${item.text}`).join('\n')
                );
                identificationObs = this.recordObservation(result, {
                    metric: 'license.document_identification',
                    value: identification,
                    state: 'partial',
                    observed_at: new Date(),
                    source_url: readable[0].url || identificationUrl,
                    method: 'license-file-text-phrase-match',
                    confidence: identification.candidates.some((candidate) => candidate.confidence === 'high') ? 'high' : 'medium',
                    limitations: [
                        ...identification.boundaries,
                        `Read ${readable.length} of ${samplePaths.length} sampled license file(s); the collection sample is capped at 3.`,
                        ...(failed.length > 0 ? [`Some license files could not be read: ${failed.map((item) => `${item.path} (${item.state})`).join(', ')}.`] : []),
                        ...(anyTruncated ? ['At least one license file was truncated before analysis.'] : []),
                        ...(licenseFiles.length > samplePaths.length ? ['Additional recognized license files were not sampled; multiple-license conclusions may be incomplete.'] : [])
                    ],
                    establishes: 'Records heuristic SPDX-compatible identifiers found in the sampled license document text; this is not a legal opinion.',
                    sample: {
                        size: readable.length,
                        population: 'recognized root license files',
                        excluded_automated: null,
                        truncated: anyTruncated || licenseFiles.length > samplePaths.length,
                        cap: 3
                    },
                    subject: { type: 'file', locator: readable[0].path, url: readable[0].url || identificationUrl }
                });
            }
        }

        const comparison = identification
            ? LicenseEvidence.compareLicenseEvidence(spdx, identification)
            : { status: 'not-comparable', metadata_spdx: spdx, document_candidates: [] };
        const comparisonObs = this.recordObservation(result, {
            metric: 'license.metadata_document_agreement',
            value: comparison,
            state: 'partial',
            observed_at: new Date(),
            source_url: metadataUrl,
            method: 'license-metadata-and-document-candidate-comparison',
            confidence: comparison.status === 'disagreement' ? 'medium' : 'low',
            limitations: [
                'Agreement is a comparison of GitHub metadata with heuristic document candidates; it is not a legal conclusion and does not prove every file uses the same license.'
            ],
            establishes: comparison.status === 'disagreement'
                ? 'Records a disagreement between GitHub metadata and the candidate identifiers found in sampled license text.'
                : 'Records whether the metadata and sampled document candidates were comparable; absence of comparison is not disagreement.',
            ...(comparison.status === 'disagreement'
                ? { conflicts_with: [metadataObs.observation_id, identificationObs?.observation_id].filter(Boolean) }
                : {})
        });

        const multiple = LicenseEvidence.multipleLicenseIndicators({
            files,
            metadataSpdx: spdx,
            identification
        });
        this.recordObservation(result, {
            metric: 'license.multiple_indicators',
            value: multiple,
            state: treeState,
            observed_at: new Date(),
            source_url: treeUrl,
            method: 'license-file-and-spdx-expression-indicator-scan',
            confidence: 'medium',
            limitations: ['Indicators can mean dual licensing, separate content/data licenses or generated material; no single license is selected.'],
            establishes: 'Records observable indicators that more than one license expression or license file may apply.'
        });

        if (typeof context.readmeText === 'string' || context.readmeChecked) {
            const links = typeof context.readmeText === 'string'
                ? GovernanceResolution.externalLinks(context.readmeText, /\b(?:licen[cs]e|licensing)\b/i)
                    .filter((link) => !link.url.startsWith(`${repoUrl}/`) && link.url !== repoUrl)
                    .slice(0, 3)
                : [];
            this.recordObservation(result, {
                metric: 'license.external_references',
                value: links.map((link) => ({ label: link.label, url: link.url })),
                state: context.readmeChecked ? (context.readmeText === null && context.readmeChecked ? 'not-measured' : 'measured') : 'not-measured',
                observed_at: new Date(),
                source_url: context.readmeUrl || treeUrl,
                method: 'readme-license-link-scan',
                confidence: context.readmeText === null ? 'unknown' : 'medium',
                limitations: ['A linked external licensing reference is not the same as an included repository license file.'],
                establishes: 'Records README links that refer to licenses or licensing; it does not classify the linked terms.'
            });
        }

        if (comparison.status === 'disagreement') {
            const conflictingIds = [metadataObs.observation_id, identificationObs?.observation_id, comparisonObs.observation_id].filter(Boolean);
            result.findings.push({
                category: 'governance',
                severity: 'important',
                title: 'License metadata and license text disagree',
                description: `GitHub reports ${comparison.metadata_spdx} while the sampled license text suggests ${comparison.document_candidates.join(', ')}.`,
                why_it_matters: 'A mismatch can mean the wrong license is shown to integrators, or that multiple licenses apply. Automated matching cannot decide which interpretation is correct.',
                recommendation: `Inspect the repository license file(s), any NOTICE or REUSE metadata, and the GitHub-detected license. Ask the maintainer or legal counsel to confirm the intended terms; do not change the license automatically.`,
                automated: false,
                time_estimate: '1–3 hours',
                requires_write_access: false,
                rule_id: 'license.metadata-document-disagreement',
                rule_version: '1.0',
                status: 'needs-review',
                observation_ids: conflictingIds,
                automated_remediation: false,
                evidence: [metadataUrl, identificationUrl]
            });
        }

        const identified = identification && identification.candidates && identification.candidates.length > 0;
        if ((!spdx || spdx === 'NOASSERTION') && !identified && (licenseFiles.length > 0 || spdx === 'NOASSERTION')) {
            result.findings.push({
                category: 'governance',
                severity: 'recommended',
                title: 'Review repository license evidence',
                description: licenseFiles.length > 0
                    ? 'A license-like file exists, but its text did not match a known candidate identifier and GitHub did not identify a license.'
                    : 'GitHub reports NOASSERTION and no recognized license file was found. This is not proof that no license exists.',
                why_it_matters: 'People need a clear, included license to know whether they may use, modify and redistribute the work. A filename or a "license" heading is not enough.',
                recommendation: 'Have a maintainer or legal adviser review the actual licensing terms and include a recognized license file if appropriate. Automated assessment must not choose a license for the project.',
                automated: false,
                time_estimate: '1–3 hours',
                requires_write_access: false,
                rule_id: 'license.identification-needed',
                rule_version: '1.0',
                status: 'needs-review',
                observation_ids: [metadataObs.observation_id, filesObs.observation_id, identificationObs?.observation_id].filter(Boolean),
                automated_remediation: false,
                evidence: [metadataUrl, treeUrl]
            });
        }
    }

    /**
     * Detailed-profile contribution licensing evidence. Sources are bounded:
     * repository text files, allowlisted inherited contribution guidance and
     * up to two explicitly linked external policy documents.
     */
    async checkContributionPolicyEvidence(files, result, owner, orgContext, repoData = {}, context = {}) {
        const repository = this.ensureEvidence(result, repoData, context.profile || 'basic').repositories[0];
        const branch = context.branch || repoData.default_branch || repository.default_branch || 'main';
        const branchPath = String(branch).split('/').map(encodeURIComponent).join('/');
        const repoUrl = repository.repository_url.replace(/\/$/, '');
        const repoName = repository.full_name.split('/')[1];
        const treeUrl = `${repoUrl}/tree/${branchPath}`;
        const profile = context.profile || 'basic';
        const metrics = ['contribution.cla_requirement', 'contribution.dco_requirement', 'contribution.signoff_requirement', 'contribution.inbound_outbound'];

        if (!['detailed', 'scheduled'].includes(profile)) {
            for (const metric of metrics) {
                this.recordObservation(result, {
                    metric,
                    value: null,
                    state: 'not-measured',
                    observed_at: new Date(),
                    source_url: treeUrl,
                    method: 'collection-profile-gate',
                    confidence: 'unknown',
                    limitations: ['The detailed collection profile was not selected, so contribution-policy text was not searched.'],
                    establishes: 'No conclusion about a contribution licensing requirement was drawn.',
                    collection_status: 'not-attempted',
                    subject: { type: 'repository-tree', locator: `${repository.repository_id}@${branch}`, url: treeUrl }
                });
            }
            result.contribution_policy = {
                cla: { value: null, state: 'not-measured' },
                dco: { value: null, state: 'not-measured' },
                signoff: { value: null, state: 'not-measured' },
                inbound_outbound: { value: null, state: 'not-measured' }
            };
            return;
        }

        const documents = [];
        const sourceDescriptions = [];
        const seenUrls = new Set();
        let sourceCountCapped = false;
        const maxDocuments = 8;
        const addDocument = (document) => {
            if (!document) return;
            const key = document.source_url || document.path;
            if (key && seenUrls.has(key)) return;
            if (documents.length >= maxDocuments) {
                sourceCountCapped = true;
                return;
            }
            if (key) seenUrls.add(key);
            documents.push(document);
            sourceDescriptions.push({
                path: document.path || null,
                source_url: document.source_url || null,
                source_kind: document.source_kind || 'repository',
                state: document.state || 'measured',
                truncated: Boolean(document.truncated)
            });
        };

        if (context.readmePath && typeof context.readmeText === 'string') {
            addDocument({
                path: context.readmePath,
                source_url: context.readmeUrl,
                source_kind: 'repository',
                state: 'measured',
                text: context.readmeText,
                truncated: context.readmeText.length >= 200000
            });
        } else if (context.readmePath) {
            addDocument({
                path: context.readmePath,
                source_url: context.readmeUrl,
                source_kind: 'repository',
                state: 'collection-error',
                text: '',
                note: 'The README exists in the repository tree but its text was not read.'
            });
        }

        const contributingSpec = GovernanceResolution.GOVERNANCE_SPECS.contributing;
        const contributingResolution = GovernanceResolution.resolveGovernanceFile({
            spec: contributingSpec,
            files,
            orgContext,
            readmeText: context.readmeText || null,
            repositoryUrl: repoUrl
        });
        if (['present', 'alternate-location'].includes(contributingResolution.status)) {
            const path = contributingResolution.path;
            const read = await this.fetchRawRepositoryText(owner, repoName, branch, path);
            addDocument({
                path,
                source_url: `${repoUrl}/blob/${branchPath}/${path.split('/').map(encodeURIComponent).join('/')}`,
                source_kind: 'repository',
                state: read.state,
                text: read.state === 'measured' ? read.text : '',
                truncated: Boolean(read.truncated),
                note: read.error || undefined
            });
        } else if (contributingResolution.status === 'inherited') {
            const path = contributingResolution.path;
            const orgBranch = orgContext && orgContext.default_branch ? orgContext.default_branch : 'main';
            const read = await this.fetchRawRepositoryText(owner, '.github', orgBranch, path);
            addDocument({
                path,
                source_url: contributingResolution.source_url || `${repoUrl}/blob/${branchPath}/${path}`,
                source_kind: 'inherited',
                state: read.state,
                text: read.state === 'measured' ? read.text : '',
                truncated: Boolean(read.truncated),
                note: read.error || undefined
            });
        }

        const extraCandidates = [...files]
            .filter((path) => /(^|\/)(?:governance|contributor|contribution|cla|dco)[^/]*\.(?:md|txt|rst)$/i.test(path))
            .filter((path) => path.toLowerCase() !== String(context.readmePath || '').toLowerCase())
            .filter((path) => !(contributingResolution.path && path.toLowerCase() === contributingResolution.path.toLowerCase()))
            .slice(0, 3);
        for (const path of extraCandidates) {
            const read = await this.fetchRawRepositoryText(owner, repoName, branch, path);
            addDocument({
                path,
                source_url: `${repoUrl}/blob/${branchPath}/${path.split('/').map(encodeURIComponent).join('/')}`,
                source_kind: 'repository',
                state: read.state,
                text: read.state === 'measured' ? read.text : '',
                truncated: Boolean(read.truncated),
                note: read.error || undefined
            });
        }

        const linkPattern = /\b(?:contribut(?:e|ing|ion)|contributor licen[cs]e|CLAs?|DCO|developer certificate of origin|contribution policy)\b/i;
        const linkText = [context.readmeText, ...documents.filter((document) => document.state === 'measured').map((document) => document.text)].filter((text) => typeof text === 'string');
        const linked = [];
        for (const text of linkText) {
            for (const link of GovernanceResolution.externalLinks(text, linkPattern)) {
                if (link.url.startsWith(`${repoUrl}/`) || link.url === repoUrl) continue;
                if (linked.some((item) => item.url === link.url)) continue;
                linked.push(link);
                if (linked.length >= 2) break;
            }
            if (linked.length >= 2) break;
        }
        for (const link of linked) {
            const read = await this.fetchExternalPolicyText(link.url);
            let text = '';
            if (read.state === 'measured') {
                text = /text\/html|application\/xhtml/i.test(read.content_type || '')
                    ? read.text.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
                    : read.text;
            }
            addDocument({
                path: link.label,
                source_url: link.url,
                source_kind: 'linked-external',
                state: read.state,
                text,
                truncated: Boolean(read.truncated),
                note: read.error || undefined
            });
        }

        const classification = ContributionPolicy.classifyContributionPolicy({ documents });
        const firstSource = sourceDescriptions.find((source) => source.state === 'measured')?.source_url || treeUrl;
        const observationIds = {};
        const categoryInfo = [
            ['cla', 'contribution.cla_requirement', 'Whether a Contributor License Agreement is currently required, optional or merely mentioned'],
            ['dco', 'contribution.dco_requirement', 'Whether a Developer Certificate of Origin is currently required, optional or merely mentioned'],
            ['signoff', 'contribution.signoff_requirement', 'Whether a sign-off or Signed-off-by line is required'],
            ['inbound_outbound', 'contribution.inbound_outbound', 'Whether an inbound-outbound licensing arrangement is mentioned']
        ];
        for (const [key, metric, establishes] of categoryInfo) {
            const category = classification[key];
            const matched = category.matches.find((match) => match.status === (category.value === 'required' ? 'required' : category.value));
            const observation = this.recordObservation(result, {
                metric,
                value: category.value,
                state: category.state,
                observed_at: new Date(),
                source_url: firstSource,
                method: 'contribution-policy-keyword-detection',
                confidence: category.confidence,
                limitations: category.limitations,
                establishes,
                ...(matched && matched.excerpt ? { excerpt: matched.excerpt } : {}),
                sample: {
                    size: category.source_count,
                    population: 'bounded README, contribution, governance and explicitly linked policy documents',
                    truncated: sourceCountCapped,
                    cap: maxDocuments,
                    excluded_automated: null
                },
                subject: { type: 'policy-text', locator: 'bounded-contribution-policy-search', url: firstSource }
            });
            observationIds[key] = observation.observation_id;
        }

        const sourceObservation = this.recordObservation(result, {
            metric: 'contribution.policy_sources',
            value: sourceDescriptions,
            state: sourceDescriptions.some((source) => source.state !== 'measured') ? 'partial' : 'measured',
            observed_at: new Date(),
            source_url: firstSource,
            method: 'bounded-contribution-policy-source-collection',
            confidence: 'high',
            limitations: [
                'Only bounded, explicitly relevant sources were read; the search is not exhaustive.',
                ...(sourceCountCapped ? [`The source cap of ${maxDocuments} was reached; additional relevant text was not read.`] : [])
            ],
            establishes: 'Records which bounded policy sources were available, their source kinds and whether they were read.',
            sample: { size: documents.length, cap: maxDocuments, truncated: sourceCountCapped, excluded_automated: null }
        });

        const conflicts = classification.conflicts || [];
        if (conflicts.length > 0) {
            result.findings.push({
                category: 'governance',
                severity: 'important',
                title: 'Conflicting contribution licensing guidance',
                description: `The reviewed sources make incompatible statements about ${conflicts.join(' and ')} requirements.`,
                why_it_matters: 'Contributors cannot tell which terms apply if one policy requires an agreement and another says it is optional or not required.',
                recommendation: 'Ask the maintainers to reconcile the contribution guidance and identify which document is authoritative. Do not infer a legal obligation from this automated comparison.',
                automated: false,
                time_estimate: '1–3 hours',
                requires_write_access: false,
                rule_id: 'governance.contribution-policy-conflict',
                rule_version: '1.0',
                status: 'needs-review',
                observation_ids: conflicts.map((key) => observationIds[key]).filter(Boolean),
                automated_remediation: false,
                evidence: sourceDescriptions.map((source) => source.source_url).filter(Boolean)
            });
        }

        if (['required', 'mentioned'].includes(classification.cla.value)) {
            const required = classification.cla.value === 'required';
            const observationId = observationIds.cla;
            if (!result.findings.some((finding) => finding.rule_id === 'governance.cla-review' && finding.observation_ids?.includes(observationId))) {
                result.findings.push({
                    category: 'governance',
                    severity: 'recommended',
                    title: 'Review contribution licensing terms',
                    description: required
                        ? 'Contribution guidance explicitly indicates a Contributor License Agreement requirement.'
                        : 'Contribution guidance mentions a Contributor License Agreement, but the automated search could not establish the current requirement.',
                    why_it_matters: 'A CLA can grant rights, impose obligations and interact with the project license in materially different ways. Mentioning one does not prove a compliance problem or settle which terms apply.',
                    recommendation: 'Identify the agreement, what rights it grants, how contributions are used and the project governance context before drawing a conclusion. Do not accept, reject or assign a license automatically.',
                    automated: false,
                    time_estimate: '1–3 hours',
                    requires_write_access: false,
                    rule_id: 'governance.cla-review',
                    rule_version: '1.0',
                    status: 'needs-review',
                    observation_ids: [observationId],
                    automated_remediation: false,
                    evidence: [firstSource]
                });
            }
        }

        const unavailable = [...new Map(
            [...(classification.cla.unavailable_sources || []), ...(classification.dco.unavailable_sources || [])]
                .map((source) => [source.source_url || `${source.path}:${source.state}`, source])
        ).values()];
        if (unavailable.length > 0 && (classification.cla.value === 'unknown' || classification.dco.value === 'unknown')) {
            result.findings.push({
                category: 'governance',
                severity: 'recommended',
                title: 'Contribution policy evidence is incomplete',
                description: `${unavailable.length} linked or inherited contribution source(s) could not be read, so a requirement could not be verified or ruled out.`,
                why_it_matters: 'A missing result is not evidence that no agreement applies, and a failed collection should not be presented as a verified absence.',
                recommendation: 'Open the listed source directly, confirm whether it is the authoritative contribution policy, and rerun the detailed profile when it is accessible.',
                automated: false,
                time_estimate: '15–45 minutes',
                requires_write_access: false,
                rule_id: 'governance.contribution-evidence-incomplete',
                rule_version: '1.0',
                status: 'needs-review',
                observation_ids: [observationIds.cla, observationIds.dco, sourceObservation.observation_id].filter(Boolean),
                automated_remediation: false,
                evidence: unavailable.map((source) => source.source_url).filter(Boolean)
            });
        }

        result.contribution_policy = {
            cla: { value: classification.cla.value, state: classification.cla.state },
            dco: { value: classification.dco.value, state: classification.dco.state },
            signoff: { value: classification.signoff.value, state: classification.signoff.state },
            inbound_outbound: { value: classification.inbound_outbound.value, state: classification.inbound_outbound.state },
            unavailable_sources: unavailable.length,
            source_count: documents.length
        };
    }

    /**
     * Detailed-profile activity, bot filtering, concentration and release
     * cadence. Samples are explicitly capped and no activity measure creates a
     * finding or changes maturity.
     */
    async checkActivityEvidence(files, result, owner, repoData = {}, context = {}) {
        const repository = this.ensureEvidence(result, repoData, context.profile || 'basic').repositories[0];
        const branch = context.branch || repoData.default_branch || repository.default_branch || 'main';
        const branchPath = String(branch).split('/').map(encodeURIComponent).join('/');
        const repoUrl = repository.repository_url.replace(/\/$/, '');
        const repoName = repository.full_name.split('/')[1];
        const treeUrl = `${repoUrl}/tree/${branchPath}`;
        const profile = context.profile || 'basic';
        const now = context.now || new Date();
        const archivedState = typeof repoData.archived === 'boolean' ? 'measured' : 'not-measured';
        this.recordObservation(result, {
            metric: 'activity.archived',
            value: typeof repoData.archived === 'boolean' ? repoData.archived : null,
            state: archivedState,
            observed_at: new Date(),
            source_url: `https://api.github.com/repos/${owner}/${repoName}`,
            method: 'github-repository-metadata',
            confidence: 'high',
            limitations: ['Archived status is repository metadata; historical evidence remains usable after archiving.'],
            establishes: 'Records whether GitHub marks the repository as archived.'
        });

        if (!['detailed', 'scheduled'].includes(profile)) {
            this.recordObservation(result, {
                metric: 'activity.commits_12m',
                value: null,
                state: 'not-measured',
                observed_at: new Date(),
                source_url: treeUrl,
                method: 'collection-profile-gate',
                confidence: 'unknown',
                limitations: ['The detailed collection profile was not selected, so commit history was not sampled.'],
                establishes: 'No activity or contributor conclusion was drawn.',
                collection_status: 'not-attempted'
            });
            this.recordObservation(result, {
                metric: 'activity.release_cadence',
                value: null,
                state: 'not-measured',
                observed_at: new Date(),
                source_url: treeUrl,
                method: 'collection-profile-gate',
                confidence: 'unknown',
                limitations: ['The detailed collection profile was not selected, so releases were not sampled.'],
                establishes: 'No release cadence conclusion was drawn.',
                collection_status: 'not-attempted'
            });
            result.activity = { evidence_state: 'not-measured', archived: typeof repoData.archived === 'boolean' ? repoData.archived : null };
            return;
        }

        const maxCommitPages = 3;
        const perPage = 100;
        const commitUrlBase = `https://api.github.com/repos/${owner}/${repoName}/commits`;
        let commits = [];
        let commitsState = 'measured';
        let commitsTruncated = false;
        let commitPagesRead = 0;
        for (let page = 1; page <= maxCommitPages; page++) {
            const url = `${commitUrlBase}?sha=${encodeURIComponent(branch)}&per_page=${perPage}&page=${page}`;
            const pageResult = await this.fetchOptionalJSON(url);
            if (!pageResult.ok) {
                commitsState = commits.length > 0 ? 'partial' : pageResult.state;
                if (pageResult.budget_exhausted) {
                    result.limitations.push('Commit sampling stopped because the per-repository API request budget was exhausted.');
                }
                break;
            }
            if (!Array.isArray(pageResult.data)) {
                commitsState = commits.length > 0 ? 'partial' : 'collection-error';
                break;
            }
            commits = commits.concat(pageResult.data);
            commitPagesRead += 1;
            if (pageResult.data.length < perPage) break;
            if (page === maxCommitPages) {
                commitsTruncated = true;
                break;
            }
            if (pageResult.link && !/rel="next"/.test(pageResult.link)) break;
        }

        const releasesUrl = `https://api.github.com/repos/${owner}/${repoName}/releases?per_page=100`;
        let releases = [];
        let releasesState = 'measured';
        let releasesTruncated = false;
        const releaseResult = await this.fetchOptionalJSON(releasesUrl);
        if (releaseResult.ok) {
            if (Array.isArray(releaseResult.data)) {
                releases = releaseResult.data;
                releasesTruncated = releases.length >= 100;
            } else {
                releasesState = 'collection-error';
            }
        } else {
            releasesState = releaseResult.state;
            if (releaseResult.budget_exhausted) {
                result.limitations.push('Release sampling was not attempted because the per-repository API request budget was exhausted.');
            }
        }

        const activity = ActivityEvidence.analyzeActivity({
            commits,
            commitsState,
            commitsTruncated,
            commitsCap: maxCommitPages * perPage,
            releases,
            releasesState,
            releasesTruncated,
            releasesCap: 100,
            archived: typeof repoData.archived === 'boolean' ? repoData.archived : null,
            now
        });
        result.activity = activity;
        const commitObservationState = activity.commits_truncated ? 'partial' : activity.commits_state;
        const releaseObservationState = activity.releases.truncated ? 'partial' : activity.releases.state;
        const commitSample = {
            size: activity.sample.examined_commits,
            population: 'default-branch commits returned by GitHub REST in the bounded sample',
            period_start: activity.sample.period_start,
            period_end: activity.sample.period_end,
            excluded_automated: activity.excluded_automated_contributors,
            truncated: activity.sample.truncated,
            cap: activity.sample.cap
        };
        const commitLimitations = [
            ...activity.limitations.filter((line) => /commit|bot|contributor|account/i.test(line)),
            `Read ${commitPagesRead} page(s) at up to ${perPage} commits per page.`
        ];
        const botEvidence = {
            ...activity.bot_identification,
            excluded_automated_commits: activity.excluded_automated_commits,
            excluded_ambiguous_commits: activity.excluded_ambiguous_commits,
            excluded_unknown_commits: activity.excluded_unknown_commits
        };
        const commitMetrics = [
            ['activity.latest_commit', activity.latest_commit_at, 'Records the newest commit date in the bounded default-branch sample.'],
            ['activity.latest_human_commit', activity.latest_human_commit_at, 'Records the newest commit date from a linked forge account not identified as automated.'],
            ['activity.latest_automated_commit', activity.latest_automated_commit_at, 'Records the newest commit date whose author had an automated-account indicator.'],
            ['activity.commits_12m', activity.commits_12m, 'Records the number of commits in the bounded sample dated within the preceding 12 months.'],
            ['activity.human_commits_12m', activity.human_commits_12m, 'Records included human commits in the 12-month sample; this is not a quality measure.'],
            ['activity.active_contributors_12m', activity.active_contributors_12m, 'Records distinct non-automated linked accounts with a commit in the 12-month sample.'],
            ['activity.contributor_concentration', activity.concentration_12m, 'Records the top contributor share and the number of contributors reaching half of included human commits; it does not infer authority.'],
            ['activity.bot_identification', botEvidence, 'Records the automated/ambiguous/unknown and excluded-commit counts and the methods used to classify contributors.']
        ];
        for (const [metric, value, establishes] of commitMetrics) {
            this.recordObservation(result, {
                metric,
                value,
                state: commitObservationState,
                observed_at: new Date(),
                source_url: `${commitUrlBase}?sha=${encodeURIComponent(branch)}&per_page=${perPage}`,
                method: metric === 'activity.bot_identification'
                    ? 'forge-account-and-naming-indicator-bot-filter'
                    : 'github-default-branch-commit-sample',
                confidence: commitObservationState === 'measured' ? 'medium' : 'low',
                limitations: commitLimitations,
                establishes,
                sample: commitSample,
                subject: { type: 'commit-sample', locator: `${repository.repository_id}@${branch}`, url: `${commitUrlBase}?sha=${encodeURIComponent(branch)}&per_page=${perPage}` }
            });
        }
        this.recordObservation(result, {
            metric: 'activity.release_cadence',
            value: activity.releases,
            state: releaseObservationState,
            observed_at: new Date(),
            source_url: releasesUrl,
            method: 'github-releases-sample',
            confidence: releaseObservationState === 'measured' ? 'medium' : 'low',
            limitations: activity.limitations.filter((line) => /release/i.test(line)),
            establishes: 'Records GitHub release counts and intervals in the bounded sample; it does not assert that GitHub is the only release channel.',
            sample: {
                size: activity.releases.interval_sample_size,
                population: 'GitHub releases in the preceding 12 months',
                period_start: activity.sample.period_start,
                period_end: activity.sample.period_end,
                excluded_automated: null,
                truncated: activity.releases.truncated,
                cap: activity.releases.cap
            }
        });
    }

    classifyRepository(files, repoData) {
        // Check for web application indicators
        if (files.has('package.json') || files.has('index.html')) {
            const hasWebFiles = Array.from(files).some(f => 
                f.startsWith('public/') || f.startsWith('static/') || f.startsWith('templates/')
            );
            if (hasWebFiles) return 'webapp';
        }

        // Check for CLI tool indicators
        if (Array.from(files).some(f => f.startsWith('cmd/') || f.startsWith('cli/'))) {
            return 'cli';
        }
        if (files.has('setup.py') || files.has('pyproject.toml')) {
            if (Array.from(files).some(f => f.includes('__main__.py'))) {
                return 'cli';
            }
        }

        // Check for library indicators
        if (files.has('setup.py') || files.has('pyproject.toml') || 
            files.has('package.json') || files.has('Cargo.toml')) {
            return 'library';
        }

        // Check for documentation-only
        const documentationFiles = Array.from(files).filter(f => f.endsWith('.md') || f.endsWith('.rst'));
        if (documentationFiles.length >= files.size * 0.7) {
            return 'docs';
        }

        // Check for config/policy repository
        if (files.has('AGENTS.md') || Array.from(files).some(f => f.startsWith('.github/workflows'))) {
            const codeFiles = Array.from(files).filter(f => 
                f.endsWith('.py') || f.endsWith('.js') || f.endsWith('.go') || f.endsWith('.rs')
            );
            if (codeFiles.length < 5) {
                return 'config';
            }
        }

        return 'mixed';
    }

    /**
     * Separate observed repository form from project intent. Intent is only
     * assigned from explicit description/topic wording or documented files;
     * otherwise it stays unknown. Archival and fork status are reported as
     * flags as well as the primary type so they are not lost.
     */
    classifyRepositoryContext(files, repoData = {}, baseClassification = 'unknown') {
        const description = `${repoData.description || ''} ${(repoData.topics || []).join(' ')}`.toLowerCase();
        const evidence = [];
        const hasPolicyDirectory = [...files].some((path) => /^policy\//.test(path));
        let intent = 'unknown';
        if (repoData.archived === true) {
            intent = 'archived_repository';
            evidence.push('GitHub repository metadata: archived=true');
        } else if (repoData.fork === true) {
            intent = 'fork';
            evidence.push(`GitHub repository metadata: fork=true${repoData.parent?.full_name ? `; upstream=${repoData.parent.full_name}` : ''}`);
        } else if (/\b(?:experimental|prototype|proof of concept|proof-of-concept|\bpoc\b|alpha|work in progress)\b/.test(description)) {
            intent = 'experimental';
            evidence.push('Repository description or topics use experimental/prototype wording');
        } else if (/\b(?:educational|education|tutorial|workshop|learning|course|teaching example|demo project)\b/.test(description)) {
            intent = 'educational_demonstration';
            evidence.push('Repository description or topics use educational/demonstration wording');
        } else if (/\b(?:standard|specification|profile|schema|protocol)\b/.test(description)
            && ['docs', 'config', 'mixed'].includes(baseClassification)) {
            intent = 'standards_repository';
            evidence.push('Repository description or topics use standards/specification wording');
        } else if (['docs', 'config', 'mixed'].includes(baseClassification)
            && (/\b(?:policy|governance|ruleset|rule set|compliance framework)\b/.test(description) || hasPolicyDirectory)) {
            intent = 'policy_repository';
            evidence.push(hasPolicyDirectory ? 'A policy/ directory exists in the repository tree' : 'Repository description or topics use policy wording');
        } else if (baseClassification === 'docs') {
            intent = 'documentation_repository';
            evidence.push('Existing classifier: documentation files are at least 70% of the tree');
        } else if (baseClassification === 'library') {
            intent = 'library';
            evidence.push('Existing classifier: a package/library manifest is present; maturity is not inferred');
        } else if (baseClassification === 'webapp') {
            intent = 'application';
            evidence.push('Existing classifier: web application files are present; production readiness is not inferred');
        } else if (baseClassification === 'cli') {
            intent = 'cli_tool';
            evidence.push('Existing classifier: CLI entry-point files are present');
        }
        if (/\b(?:mature|stable|widely used|battle[- ]tested)\b/.test(description) && ['library', 'application'].includes(intent)) {
            evidence.push('Description uses mature/stable wording; this is documented intent, not an independently verified maturity assessment');
        }
        const ciNotApplicable = ['documentation_repository', 'policy_repository', 'educational_demonstration', 'archived_repository'].includes(intent);
        return {
            intent,
            base_classification: baseClassification,
            is_fork: repoData.fork === true,
            is_archived: repoData.archived === true,
            evidence,
            assessment_considerations: {
                ci_workflow_expected: !ciNotApplicable,
                activity_is_not_a_quality_score: true,
                reason: ciNotApplicable
                    ? 'The repository type or lifecycle makes a generic CI recommendation inapplicable.'
                    : 'Activity remains evidence for context, not a quality score.'
            }
        };
    }

    async checkGovernanceFiles(files, result, owner, hasOrgGithub, repoData = {}, context = {}) {
        const accessibility = this.helpers
            ? this.helpers.detectAccessibilityContext(files, repoData)
            : { applicability: 'unknown', stack: [], infrastructure: [], guidance: [] };
        const accessibilityApplies = ['web-ui', 'docs-site'].includes(accessibility.applicability);
        const stackText = accessibility.stack.length > 0
            ? accessibility.stack.join(', ')
            : 'no framework detected';
        const infraText = accessibility.infrastructure.length > 0
            ? accessibility.infrastructure.join(', ')
            : 'no hosting or CI platform detected';

        const fallbackName = repoData.full_name || result.repository || `${owner}/unknown`;
        this.ensureEvidence(result, { ...repoData, full_name: fallbackName }, context.profile || 'basic');
        const bundle = result.evidence;
        const repository = bundle.repositories[0];
        const branch = context.branch || repoData.default_branch || repository.default_branch || 'main';
        const branchPath = String(branch).split('/').map(encodeURIComponent).join('/');
        const repositoryUrl = repository.repository_url.replace(/\/$/, '');
        const treeUrl = `${repositoryUrl}/tree/${branchPath}`;
        const readmeChecked = typeof context.readmeChecked === 'boolean'
            ? context.readmeChecked
            : typeof context.readmeText === 'string';
        const orgState = hasOrgGithub && typeof hasOrgGithub === 'object'
            ? String(hasOrgGithub.status || hasOrgGithub.state || 'not-checked')
            : hasOrgGithub === false ? 'absent' : 'not-checked';
        const orgUnknown = !['available', 'absent', 'private', 'present'].includes(orgState);

        for (const spec of Object.values(GovernanceResolution.GOVERNANCE_SPECS)) {
            const filename = spec.findingName;
            const severity = spec.id === 'accessibility'
                ? (accessibilityApplies ? 'recommended' : 'optional')
                : spec.severity;
            const resolution = GovernanceResolution.resolveGovernanceFile({
                spec,
                files,
                orgContext: hasOrgGithub,
                readmeText: context.readmeText || null,
                repositoryUrl
            });
            const state = GovernanceResolution.stateForObservation(resolution);
            const path = resolution.path || null;
            const sourceUrl = path && resolution.source_kind === 'repository'
                ? `${repositoryUrl}/blob/${branchPath}/${path.split('/').map(encodeURIComponent).join('/')}`
                : resolution.source_url
                    || (resolution.links && resolution.links[0] && resolution.links[0].url)
                    || treeUrl;
            const limitations = [...(resolution.limitations || [])];
            if (state === 'measured' && resolution.status === 'not-found') {
                limitations.push(readmeChecked
                    ? 'No matching local file or linked guidance was found in the checked README text and repository tree.'
                    : 'No matching repository file was found; linked README guidance was not checked.');
                limitations.push('Absence of a file is not evidence about undocumented practices or the presence of an unmet legal obligation.');
            }
            if (resolution.status === 'not-checked') {
                limitations.push('The organization .github lookup did not complete, so absence is not established.');
            }
            if (resolution.status === 'lookup-failed') {
                limitations.push('The organization .github lookup failed; absence is not established.');
            }
            const subject = path
                ? { type: 'file', locator: path, url: sourceUrl }
                : resolution.source_kind === 'documentation-link'
                    ? { type: 'documentation-link', locator: resolution.links[0].label, url: sourceUrl }
                    : { type: 'repository-tree', locator: `${repository.repository_id}@${branch}`, url: treeUrl };
            const establishes = {
                present: 'A repository file with the canonical name exists at the recorded path.',
                'alternate-location': 'A recognized repository file exists at a supported alternate path or filename.',
                inherited: 'The public organization .github repository contains a file type on GitHub\'s community health inheritance allowlist.',
                'linked-external': 'The README links to external guidance about this topic; it does not establish that a repository file exists.',
                'not-found': 'No matching file was found in the documented local locations; absence of guidance is not proof that no practice exists.',
                'not-checked': 'Whether an organization default file exists was not determined.',
                'lookup-failed': 'The organization .github lookup failed, so whether an inherited file exists was not determined.'
            }[resolution.status] || 'Records the governance file lookup result without deciding whether the project meets a policy.';
            const observation = this.recordObservation(result, {
                metric: spec.metric,
                value: resolution.status,
                state,
                observed_at: new Date(),
                source_url: sourceUrl,
                method: resolution.source_kind === 'organization'
                    ? 'github-community-health-inheritance-allowlist'
                    : resolution.source_kind === 'documentation-link'
                        ? 'readme-governance-link-scan'
                        : 'repository-tree-governance-file-check',
                confidence: ['present', 'alternate-location', 'inherited'].includes(resolution.status)
                    ? 'high'
                    : resolution.status === 'linked-external' ? 'medium' : 'low',
                limitations,
                establishes,
                subject,
                source_kind: resolution.source_kind,
                ...(state === 'collection-error' ? { state_detail: resolution.explanation || 'Organization .github lookup failed.' } : {}),
                ...(resolution.status === 'not-found' && orgUnknown && orgState !== 'private'
                    ? { collection_status: 'partial' }
                    : { collection_status: 'success' })
            });

            if (resolution.status === 'inherited') {
                result.limitations.push(
                    `${filename} inherited from organization-level https://github.com/${owner}/.github`
                );
                continue;
            }
            if (resolution.status === 'linked-external') {
                const link = resolution.links[0];
                result.limitations.push(
                    `${filename} is linked from README (${link.url}) rather than stored in this repository; external guidance was not treated as a repository file.`
                );
            }
            if (resolution.status === 'not-checked' || resolution.status === 'lookup-failed') {
                result.limitations.push(
                    `${filename} could not be checked in the organization .github repository; treat as unknown, not missing`
                );
                continue;
            }

            if (resolution.status === 'not-found' || resolution.status === 'linked-external') {
                if (orgUnknown && !readmeChecked) {
                    result.limitations.push(
                        `${filename} could not be checked in the organization .github repository; treat as unknown, not missing`
                    );
                    continue;
                }

                let missingAllowed = true;
                if (spec.id === 'license') {
                    const spdx = repoData.license && repoData.license.spdx_id;
                    if (spdx && spdx !== 'NOASSERTION') {
                        missingAllowed = false;
                        result.limitations.push(`GitHub reports license metadata ${spdx}; a missing local license file is not treated as a verified absence.`);
                    } else if (spdx === 'NOASSERTION') {
                        missingAllowed = false;
                        result.limitations.push('GitHub license metadata is NOASSERTION, which means the license could not be characterized; it does not mean no license exists.');
                    }
                }
                if (!missingAllowed) continue;

                let recommendation = `Add ${filename} (or equivalent) to clarify ${spec.purpose}`;
                if (spec.id === 'changelog') {
                    recommendation = 'Add CHANGELOG.txt (or a CHANGELOG.md/.rst equivalent) to clarify change tracking';
                } else if (spec.id === 'accessibility') {
                    recommendation += '. See the template at github.com/mgifford/ACCESSIBILITY.md.';
                    recommendation += ` This repository appears to be a ${accessibility.applicability} (${stackText}); detected infrastructure: ${infraText}.`;
                    if (accessibility.guidance.length > 0) recommendation += ` ${accessibility.guidance.join(' ')}`;
                } else if (spec.id === 'sustainability') {
                    recommendation += '. See the template at github.com/mgifford/SUSTAINABILITY.md';
                }
                if (spec.id === 'license' && resolution.status === 'linked-external') {
                    recommendation = 'Add a repository license file or another recognized location; an external link is relevant evidence but does not travel with clones or packages. Do not choose a license without the maintainer and legal advice.';
                } else if (resolution.status === 'linked-external') {
                    recommendation += ' A README link to external guidance exists, but it is not a repository file.';
                }

                const description = spec.id === 'accessibility'
                    ? `Accessibility is part of quality. Detected context: ${accessibility.applicability}; stack: ${stackText}; infrastructure: ${infraText}. ${this.getGovernanceRisk(filename)}`
                    : this.getGovernanceRisk(filename);
                result.findings.push({
                    category: 'governance',
                    severity,
                    title: `Missing ${filename}`,
                    description,
                    why_it_matters: spec.why,
                    recommendation,
                    automated: ['SECURITY.md', 'CONTRIBUTING.md'].includes(filename),
                    time_estimate: filename === 'LICENSE' || ['ACCESSIBILITY.md', 'SUSTAINABILITY.md'].includes(filename)
                        ? '1–3 hours'
                        : '15–45 minutes',
                    requires_write_access: true,
                    rule_id: `governance.${spec.id.replace(/_/g, '-')}-missing`,
                    rule_version: '1.0',
                    status: 'action-recommended',
                    observation_ids: [observation.observation_id],
                    automated_remediation: false,
                    evidence: [sourceUrl],
                    ...(spec.id === 'accessibility' ? { accessibility_context: accessibility } : {})
                });
            }
        }
    }

    checkReadme(files, result) {
        const readmePath = Array.from(files).find((path) =>
            /^readme(\.(md|markdown|rst|txt))?$/i.test(path)
        );
        const hasReadme = Boolean(readmePath);
        let observation = null;
        if (result.evidence || result.repository) {
            const bundle = this.ensureEvidence(result, result.repository_identity || { full_name: result.repository }, result.evidence?.collection_profile || 'basic');
            const repository = bundle.repositories[0];
            const branch = result.default_branch || repository.default_branch || 'main';
            const treeUrl = `${repository.repository_url.replace(/\/$/, '')}/tree/${String(branch).split('/').map(encodeURIComponent).join('/')}`;
            observation = this.recordObservation(result, {
                metric: 'documentation.readme',
                value: { present: hasReadme, path: readmePath || null },
                state: 'measured',
                observed_at: new Date(),
                source_url: readmePath
                    ? `${repository.repository_url.replace(/\/$/, '')}/blob/${String(branch).split('/').map(encodeURIComponent).join('/')}/${readmePath}`
                    : treeUrl,
                method: 'repository-tree-readme-presence-scan',
                confidence: 'high',
                limitations: ['Presence of a README file does not establish that its purpose, audience, scope or commands are accurate.'],
                establishes: 'Records whether a root README file is present and its path.'
            });
        }

        if (!hasReadme) {
            result.findings.push({
                category: 'documentation',
                severity: 'critical',
                title: 'Missing README',
                description: 'README is essential for communicating purpose, scope, and usage',
                why_it_matters: 'A README is the entry point for users and contributors; without it, the project\'s purpose and safe usage are unclear.',
                recommendation: 'Create README.md or README.rst with purpose, audience, scope, and basic usage',
                automated: true,
                time_estimate: '1–3 hours',
                requires_write_access: true,
                rule_id: 'documentation.readme-missing',
                rule_version: '1.0',
                status: 'action-recommended',
                ...(observation ? { observation_ids: [observation.observation_id] } : {}),
                automated_remediation: false
            });
        }
    }

    checkAboutMetadata(repoData, result, readmeText = null) {
        // Check for description
        const hasDescription = repoData.description && repoData.description.trim().length > 0;

        // Check for homepage/website
        const hasHomepage = repoData.homepage && repoData.homepage.trim().length > 0;

        // Check for topics (tags)
        const hasTopics = repoData.topics && repoData.topics.length > 0;

        let observations = {};
        if (result.evidence || result.repository) {
            const bundle = this.ensureEvidence(
                result,
                repoData.full_name ? repoData : { ...repoData, full_name: result.repository },
                result.evidence?.collection_profile || 'basic'
            );
            const repository = bundle.repositories[0];
            const sourceUrl = `https://api.github.com/repos/${repository.full_name}`;
            const record = (metric, value, state, establishes) => this.recordObservation(result, {
                metric,
                value,
                state,
                observed_at: new Date(),
                source_url: sourceUrl,
                method: 'github-repository-metadata',
                confidence: 'high',
                limitations: ['Repository metadata describes what the maintainers published in the About box; it is not a quality judgment.'],
                establishes
            });
            observations = {
                description: record(
                    'repository.description',
                    hasDescription ? repoData.description : null,
                    hasDescription ? 'measured' : 'not-found',
                    'Records the repository description from GitHub metadata.'
                ),
                homepage: record(
                    'repository.homepage',
                    hasHomepage ? repoData.homepage : null,
                    hasHomepage ? 'measured' : 'not-found',
                    'Records the homepage field from GitHub metadata.'
                ),
                topics: record(
                    'repository.topics',
                    Array.isArray(repoData.topics) ? repoData.topics : [],
                    'measured',
                    'Records the repository topics from GitHub metadata.'
                )
            };
        }

        // Missing description
        if (!hasDescription) {
            result.findings.push({
                category: 'documentation',
                severity: 'important',
                title: 'Missing repository description',
                description: 'The About box is often the first thing a visitor sees in search results and repository lists.',
                why_it_matters: 'A clear description helps users decide whether the repository solves their problem before they open it.',
                recommendation: 'Add a clear, concise description in the About section (Settings → Description)',
                automated: false,
                time_estimate: '15–45 minutes',
                requires_write_access: true,
                rule_id: 'documentation.repository-description-missing',
                rule_version: '1.0',
                status: 'action-recommended',
                ...(observations.description ? { observation_ids: [observations.description.observation_id] } : {}),
                automated_remediation: false
            });
        }

        // Missing website
        if (!hasHomepage) {
            result.findings.push({
                category: 'documentation',
                severity: 'recommended',
                title: 'Missing repository website',
                description: 'A website URL (documentation, demo, or project homepage) provides quick access to additional resources.',
                why_it_matters: 'A stable website gives users one place to find documentation, demos, and support instead of guessing from the README.',
                recommendation: 'Add a website URL in the About section if documentation or demo site exists',
                automated: false,
                time_estimate: '15–45 minutes',
                requires_write_access: true,
                rule_id: 'documentation.repository-website-missing',
                rule_version: '1.0',
                status: 'action-recommended',
                ...(observations.homepage ? { observation_ids: [observations.homepage.observation_id] } : {}),
                automated_remediation: false
            });
        }

        // Missing topics
        if (!hasTopics) {
            const suggestions = this.helpers
                ? this.helpers.suggestTopicsFromReadme(readmeText || '', repoData.topics || [], repoData)
                : [];
            if (suggestions.length > 0) {
                result.topic_suggestions = suggestions;
            }
            const suggestionText = suggestions.length > 0
                ? ` Suggested from README keywords: ${suggestions.join(', ')}. Review them before adding; topics should describe the project, not just appear in the text.`
                : '';
            result.findings.push({
                category: 'documentation',
                severity: 'recommended',
                title: 'Missing repository topics',
                description: 'Topics help GitHub search and topic pages surface the repository to people looking for it.',
                why_it_matters: 'Topics are one of the main ways people discover related projects; missing topics make the repository harder to find.',
                recommendation: `Add relevant topics in the About section (e.g., language, framework, domain keywords).${suggestionText}`,
                suggested_topics: suggestions,
                automated: false,
                time_estimate: '15–45 minutes',
                requires_write_access: true,
                rule_id: 'documentation.repository-topics-missing',
                rule_version: '1.0',
                status: 'action-recommended',
                ...(observations.topics ? { observation_ids: [observations.topics.observation_id] } : {}),
                automated_remediation: false
            });
        }
    }

    checkCIWorkflows(files, result) {
        const workflowPaths = Array.from(files).filter((path) => path.startsWith('.github/workflows/'));
        const hasWorkflows = workflowPaths.length > 0;
        let observation = null;
        if (result.evidence || result.repository) {
            const bundle = this.ensureEvidence(result, result.repository_identity || { full_name: result.repository }, result.evidence?.collection_profile || 'basic');
            const repository = bundle.repositories[0];
            const branch = result.default_branch || repository.default_branch || 'main';
            const treeUrl = `${repository.repository_url.replace(/\/$/, '')}/tree/${String(branch).split('/').map(encodeURIComponent).join('/')}`;
            observation = this.recordObservation(result, {
                metric: 'workflows.presence',
                value: { has_workflows: hasWorkflows, workflow_paths: workflowPaths.slice(0, 50) },
                state: 'measured',
                observed_at: new Date(),
                source_url: treeUrl,
                method: 'repository-tree-workflow-presence-scan',
                confidence: 'high',
                limitations: [
                    'A workflow file does not establish that tests pass, that required checks run, or that the workflow is effective.'
                ],
                establishes: 'Records whether workflow files exist and their bounded path list.',
                subject: { type: 'repository-tree', locator: `${repository.repository_id}@${branch}`, url: treeUrl }
            });
        }

        const context = result.repository_context;
        if (!hasWorkflows && context && context.assessment_considerations
            && context.assessment_considerations.ci_workflow_expected === false) {
            result.limitations.push(`Generic CI workflow recommendation not applied for repository type "${context.intent}".`);
            return;
        }

        if (!hasWorkflows) {
            result.findings.push({
                category: 'testing',
                severity: 'important',
                title: 'No CI/CD workflows detected',
                description: 'Automated testing and quality checks reduce bugs and improve confidence',
                why_it_matters: 'CI catches breakage before it reaches the default branch and makes contribution review more predictable.',
                recommendation: 'Add GitHub Actions workflow for tests, linting, and security scanning',
                automated: false,
                time_estimate: '1–3 hours',
                requires_write_access: true,
                rule_id: 'testing.workflow-missing',
                rule_version: '1.0',
                status: 'action-recommended',
                observation_ids: observation ? [observation.observation_id] : undefined,
                automated_remediation: false
            });
        }
    }

    checkCommunityFiles(files, result) {
        const issueTemplatePaths = Array.from(files).filter(f =>
            f.startsWith('.github/ISSUE_TEMPLATE/')
        );
        const hasIssueTemplates = issueTemplatePaths.length > 0;
        const hasPRTemplate = files.has('.github/PULL_REQUEST_TEMPLATE.md') || 
                              files.has('.github/pull_request_template.md') ||
                              files.has('.github/PULL_REQUEST_TEMPLATE.rst') ||
                              files.has('.github/pull_request_template.rst');
        let issueObservation = null;
        let prObservation = null;
        if (result.evidence || result.repository) {
            const bundle = this.ensureEvidence(result, result.repository_identity || { full_name: result.repository }, result.evidence?.collection_profile || 'basic');
            const repository = bundle.repositories[0];
            const branch = result.default_branch || repository.default_branch || 'main';
            const treeUrl = `${repository.repository_url.replace(/\/$/, '')}/tree/${String(branch).split('/').map(encodeURIComponent).join('/')}`;
            issueObservation = this.recordObservation(result, {
                metric: 'community.issue_templates',
                value: { present: hasIssueTemplates, paths: issueTemplatePaths.slice(0, 50) },
                state: 'measured',
                observed_at: new Date(),
                source_url: treeUrl,
                method: 'repository-tree-community-template-scan',
                confidence: 'high',
                limitations: ['A template directory does not establish that the templates are used, effective or current.'],
                establishes: 'Records whether issue template files exist under .github/ISSUE_TEMPLATE/.'
            });
            prObservation = this.recordObservation(result, {
                metric: 'community.pull_request_template',
                value: { present: hasPRTemplate },
                state: 'measured',
                observed_at: new Date(),
                source_url: treeUrl,
                method: 'repository-tree-community-template-scan',
                confidence: 'high',
                limitations: ['A template file does not establish that pull requests follow it.'],
                establishes: 'Records whether a recognized pull request template file exists.'
            });
        }

        if (!hasIssueTemplates) {
            result.findings.push({
                category: 'documentation',
                severity: 'recommended',
                title: 'Missing issue templates',
                description: 'Issue templates guide contributors and improve issue quality',
                why_it_matters: 'Templates guide reporters to include the details needed to reproduce and triage an issue, which shortens issue response time.',
                recommendation: 'Add issue templates for bug reports and feature requests',
                automated: true,
                time_estimate: '15–45 minutes',
                requires_write_access: true,
                rule_id: 'community.issue-templates-missing',
                rule_version: '1.0',
                status: 'action-recommended',
                ...(issueObservation ? { observation_ids: [issueObservation.observation_id] } : {}),
                automated_remediation: false
            });
        }

        if (!hasPRTemplate) {
            result.findings.push({
                category: 'documentation',
                severity: 'optional',
                title: 'Missing pull request template',
                description: 'PR templates ensure consistent, complete pull requests',
                why_it_matters: 'A short checklist makes pull requests easier to review and reduces back-and-forth before merge.',
                recommendation: 'Add .github/PULL_REQUEST_TEMPLATE.md with checklist',
                automated: true,
                time_estimate: '15–45 minutes',
                requires_write_access: true,
                rule_id: 'community.pull-request-template-missing',
                rule_version: '1.0',
                status: 'action-recommended',
                ...(prObservation ? { observation_ids: [prObservation.observation_id] } : {}),
                automated_remediation: false
            });
        }
    }

    checkDependencies(files, result) {
        const dependencyFiles = {
            'package.json': 'npm',
            'requirements.txt': 'pip',
            'pyproject.toml': 'python',
            'Gemfile': 'bundler',
            'go.mod': 'go',
            'Cargo.toml': 'cargo'
        };

        const foundDeps = Object.entries(dependencyFiles)
            .filter(([f, _]) => files.has(f))
            .map(([_, lang]) => lang);

        if (foundDeps.length > 0) {
            result.limitations.push(
                `Dependency vulnerability scanning for ${foundDeps.join(', ')} requires package analysis`
            );
        }
    }

    calculateMaturity(result) {
        // Aligned with the AGENTS.md maturity rubric. Adoption signals are
        // deliberately not inputs.
        const critical = result.findings.filter(f => f.severity === 'critical').length;
        const important = result.findings.filter(f => f.severity === 'important').length;
        const recommended = result.findings.filter(f => f.severity === 'recommended').length;

        if (critical > 0) return 'low';
        if (important > 0 || recommended >= 3) return 'medium';
        return 'high';
    }

    getGovernanceRisk(filename) {
        const risks = {
            'LICENSE': 'Legal uncertainty, unclear usage rights, potential compliance violations',
            'CONTRIBUTING.md': 'Contributors lack guidance, inconsistent contributions, review friction',
            'CODE_OF_CONDUCT.md': 'No community standards, potential for unaddressed harassment',
            'SECURITY.md': 'Security researchers lack reporting channel, delayed vulnerability disclosure',
            'CHANGELOG.txt': 'Users cannot track changes, difficult to assess upgrade impact',
            'CHANGELOG.md': 'Users cannot track changes, difficult to assess upgrade impact',
            'ACCESSIBILITY.md': 'No accessibility transparency, unclear WCAG conformance, potential barriers for disabled users',
            'SUSTAINABILITY.md': 'No sustainability policy, unclear environmental impact, missed opportunity for carbon reduction'
        };
        return risks[filename] || 'Governance gap';
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GitHubAnalyzer };
}
