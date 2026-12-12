/**
 * GitHubAnalyzer - Repository analysis based on AGENTS.md
 */

class GitHubAnalyzer {
    constructor(token = null) {
        this.token = token;
        this.apiBase = 'https://api.github.com';
        this.helpers = (typeof window !== 'undefined' && window.AnalyzerHelpers) || null;
        // Cache for organization .github repository checks
        this.orgGithubCache = new Map();
        
        // Debug logging helper - checks both window.debugMode and localStorage
        // to support cross-module debug state and persistence across reloads
        this.debugLog = (message, ...args) => {
            if (window.debugMode || localStorage.getItem('tune-my-repos-debug') === 'true') {
                console.log(`[ANALYZER] ${message}`, ...args);
            }
        };
        
        this.debugLog('GitHubAnalyzer initialized', { hasToken: !!token });
    }

    async fetchJSON(url) {
        this.debugLog('Fetching:', url);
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
            throw apiError;
        }
        
        const data = await response.json();
        this.debugLog('Response data received:', Object.keys(data).length, 'keys');
        return data;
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
            if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) return null;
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
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
            const response = await fetch(pageUrl, {
                signal: controller.signal,
                headers: { 'Accept': 'text/html' },
                redirect: 'follow'
            });
            if (!response.ok) return null;
            const contentType = response.headers?.get?.('content-type') || '';
            if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) return null;
            const text = await response.text();
            return text.slice(0, 400000);
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Fetch a site-level text file (robots.txt or sitemap.xml). A 404/410 is
     * absent; a permission error, rate limit, timeout, or 5xx is unknown.
     */
    async fetchSiteText(url) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        try {
            const response = await fetch(url, {
                signal: controller.signal,
                headers: { 'Accept': 'text/plain, application/xml, text/xml' }
            });
            if (response.status === 404 || response.status === 410) {
                return { state: 'absent', url };
            }
            if (!response.ok) {
                return { state: 'unknown', url, message: `HTTP ${response.status}` };
            }
            const text = await response.text();
            return { state: 'present', url, text: text.slice(0, 200000) };
        } catch (error) {
            return { state: 'unknown', url, message: error.message };
        } finally {
            clearTimeout(timer);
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

        await this.checkSiteFiles(pageUrl, result);

        try {
            const html = await this.fetchPageHtml(pageUrl);
            if (!html) {
                result.limitations.push(`SEO/AEO checks skipped: ${pageUrl} did not return HTML`);
                return;
            }
            const metadata = this.helpers.analyzePageMetadata(html, pageUrl);
            const findings = this.helpers.seoAeoFindings(metadata, pageUrl);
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

    async analyzeRepository(owner, repo, progressCallback = null, options = {}) {
        this.debugLog(`=== Starting analysis for ${owner}/${repo} ===`);
        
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

            // Check if owner has an organization .github repository
            if (progressCallback) progressCallback('Checking for organization-level governance files...');
            this.debugLog('Checking for organization .github repository...');
            const hasOrgGithub = await this.hasOrgGithubRepo(owner);

            // Fetch file tree
            if (progressCallback) progressCallback('Fetching repository file tree...');
            this.debugLog('Fetching file tree from branch:', repoData.default_branch);
            const tree = await this.fetchJSON(`${this.apiBase}/repos/${owner}/${repo}/git/trees/${repoData.default_branch}?recursive=1`);
            const files = new Set(tree.tree.map(item => item.path));
            if (progressCallback) progressCallback(`Found ${files.size} files in repository`);
            this.debugLog(`Found ${files.size} files in repository`);

            // README text is only needed when the About box has no topics.
            // Fetched from raw.githubusercontent.com so it does not consume a
            // GitHub API request; failures are recorded as limitations rather
            // than treated as "no README".
            let readmeText = null;
            if (!repoData.topics || repoData.topics.length === 0) {
                try {
                    readmeText = await this.fetchReadmeText(owner, repo, repoData.default_branch, files);
                } catch (error) {
                    result.limitations.push(`README keyword suggestions unavailable: ${error.message}`);
                }
            }

            // Contributors cost one extra API request, so they are fetched only
            // for a single-repository analysis. Batch mode uses stars, forks and
            // watchers from the repository metadata for the community-reach sort.
            if (options.includeContributors) {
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
            if (progressCallback) progressCallback(`Classified as: ${result.classification}`);
            this.debugLog('Classification:', result.classification);

            // Run analysis checks
            if (progressCallback) progressCallback('Checking governance files (LICENSE, CONTRIBUTING, etc.)...');
            this.debugLog('Running governance file checks...');
            await this.checkGovernanceFiles(files, result, owner, hasOrgGithub, repoData);
            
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

    async checkGovernanceFiles(files, result, owner, hasOrgGithub, repoData = {}) {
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

        const governanceFiles = {
            'LICENSE': {
                severity: 'critical',
                purpose: 'usage rights and legal terms',
                why: 'Without a license, others have no legal right to use, modify, or redistribute the code, and contributors cannot tell which terms apply.',
                alternates: ['LICENSE.md', 'LICENSE.txt', 'COPYING', 'COPYING.md']
            },
            'CONTRIBUTING.md': {
                severity: 'important',
                purpose: 'contribution process',
                why: 'Contributors otherwise have to guess the setup, test, and review process, which increases review friction and abandoned pull requests.'
            },
            'CODE_OF_CONDUCT.md': {
                severity: 'recommended',
                purpose: 'community standards',
                why: 'It sets expectations for behavior and gives maintainers a documented way to respond to harassment or abuse.'
            },
            'SECURITY.md': {
                severity: 'important',
                purpose: 'vulnerability reporting',
                why: 'A private reporting channel lets security researchers disclose vulnerabilities before they become public issues.'
            },
            'CHANGELOG.txt': {
                severity: 'recommended',
                purpose: 'change tracking',
                why: 'A changelog lets users and maintainers see what changed and judge upgrade risk; it also gives releases a traceable history.',
                alternates: ['CHANGELOG.md', 'CHANGELOG.rst']
            },
            'ACCESSIBILITY.md': {
                severity: accessibilityApplies ? 'recommended' : 'optional',
                purpose: 'accessibility commitment and transparency',
                why: 'It records the target, scope, and evidence for accessibility so the project can maintain it instead of assuming it.',
                alternates: ['ACCESSIBILITY.rst'],
                context: accessibility
            },
            'SUSTAINABILITY.md': {
                severity: 'recommended',
                purpose: 'digital sustainability and environmental impact',
                why: 'It makes resource trade-offs explicit and keeps environmental claims tied to measured evidence.',
                alternates: ['SUSTAINABILITY.rst']
            }
        };

        for (const [filename, config] of Object.entries(governanceFiles)) {
            const names = [filename, ...(config.alternates || [])];
            const variations = [];
            for (const name of names) {
                variations.push(
                    name,
                    name.toLowerCase(),
                    `.github/${name}`,
                    `.github/${name.toLowerCase()}`
                );
            }

            const foundInRepo = variations.some(v => files.has(v));

            // Check if file exists in organization .github repository.
            // `null` means the check itself failed; that is unknown, not absent.
            let foundInOrgGithub = false;
            let orgCheckUnknown = false;
            if (!foundInRepo && hasOrgGithub === true) {
                // Check only the canonical name in the organization .github
                // repository; alternates are checked in the repository tree
                // only, so this does not multiply API requests.
                foundInOrgGithub = await this.checkOrgGithubFile(owner, filename);
                if (foundInOrgGithub === null) orgCheckUnknown = true;
            } else if (!foundInRepo && hasOrgGithub === null) {
                orgCheckUnknown = true;
            }

            if (!foundInRepo && !foundInOrgGithub) {
                if (orgCheckUnknown) {
                    result.limitations.push(
                        `${filename} could not be checked in the organization .github repository; treat as unknown, not missing`
                    );
                    continue;
                }
                let recommendation = `Add ${filename} (or equivalent) to clarify ${config.purpose}`;

                if (filename === 'CHANGELOG.txt') {
                    recommendation = 'Add CHANGELOG.txt (or a CHANGELOG.md/.rst equivalent) to clarify change tracking';
                } else if (filename === 'ACCESSIBILITY.md') {
                    recommendation += '. See the template at github.com/mgifford/ACCESSIBILITY.md.';
                    recommendation += ` This repository appears to be a ${accessibility.applicability} (${stackText}); detected infrastructure: ${infraText}.`;
                    if (accessibility.guidance.length > 0) {
                        recommendation += ` ${accessibility.guidance.join(' ')}`;
                    }
                } else if (filename === 'SUSTAINABILITY.md') {
                    recommendation += '. See the template at github.com/mgifford/SUSTAINABILITY.md';
                }

                const description = filename === 'ACCESSIBILITY.md'
                    ? `Accessibility is part of quality. Detected context: ${accessibility.applicability}; stack: ${stackText}; infrastructure: ${infraText}. ${this.getGovernanceRisk(filename)}`
                    : this.getGovernanceRisk(filename);

                result.findings.push({
                    category: 'governance',
                    severity: config.severity,
                    title: `Missing ${filename}`,
                    description,
                    why_it_matters: config.why,
                    recommendation,
                    automated: ['SECURITY.md', 'CONTRIBUTING.md'].includes(filename),
                    time_estimate: filename === 'LICENSE' || ['ACCESSIBILITY.md', 'SUSTAINABILITY.md'].includes(filename)
                        ? '1–3 hours'
                        : '15–45 minutes',
                    requires_write_access: true,
                    ...(filename === 'ACCESSIBILITY.md' ? { accessibility_context: accessibility } : {})
                });
            } else if (foundInOrgGithub) {
                // File is inherited from organization .github repository
                // Add this as informational note, not a finding
                result.limitations.push(
                    `${filename} inherited from organization-level https://github.com/${owner}/.github`
                );
            }
        }
    }

    checkReadme(files, result) {
        const hasReadme = Array.from(files).some(f => 
            f.toLowerCase() === 'readme.md' || 
            f.toLowerCase() === 'readme.rst' || 
            f.toLowerCase() === 'readme'
        );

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
                requires_write_access: true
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
                requires_write_access: true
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
                requires_write_access: true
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
                requires_write_access: true
            });
        }
    }

    checkCIWorkflows(files, result) {
        const hasWorkflows = Array.from(files).some(f => f.startsWith('.github/workflows/'));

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
                requires_write_access: true
            });
        }
    }

    checkCommunityFiles(files, result) {
        const hasIssueTemplates = Array.from(files).some(f => 
            f.startsWith('.github/ISSUE_TEMPLATE/')
        );
        const hasPRTemplate = files.has('.github/PULL_REQUEST_TEMPLATE.md') || 
                              files.has('.github/pull_request_template.md') ||
                              files.has('.github/PULL_REQUEST_TEMPLATE.rst') ||
                              files.has('.github/pull_request_template.rst');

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
                requires_write_access: true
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
                requires_write_access: true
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
