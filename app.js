/**
 * Main application logic for tune-my-repos
 */

// GitHub API rate limits (as of 2024)
const GITHUB_RATE_LIMITS = {
    unauthenticated: 60,  // requests per hour
    authenticated: 5000   // requests per hour
};

let allResults = [];
let currentSort = 'updated';
let analysisStats = {
    succeeded: 0,
    failed: 0,
    total: 0,
    retained: 0
};
let paginationState = {
    userOrOrg: null,
    page: 1,
    perPage: 50,
    hasMore: false
};

// Debug mode
let debugMode = false;

// Priorities configuration
let prioritiesConfig = null;

// Debug logging helper - checks localStorage for cross-session persistence
function debugLog(message, ...args) {
    // Check both debugMode and localStorage to support:
    // 1. debugMode variable (for same-session checks)
    // 2. localStorage (for persistence across reloads and cross-module access)
    if (debugMode || localStorage.getItem('tune-my-repos-debug') === 'true') {
        console.log(`[DEBUG] ${message}`, ...args);
    }
}

// Error logging helper with stack trace
function errorLog(message, error) {
    console.error(`[ERROR] ${message}`, error);
    if (error && error.stack) {
        console.error('Stack trace:', error.stack);
    }
}

// Global unhandled rejection handler
// Catches any unhandled promise rejections to prevent console clutter
window.addEventListener('unhandledrejection', (event) => {
    // Check if the error is from a browser extension
    // Extension errors typically have filenames that aren't part of our app
    const isExtensionError = event.reason && (
        event.filename?.includes('extension://') ||
        event.filename?.includes('chrome-extension://') ||
        event.filename?.includes('moz-extension://') ||
        // Common extension file patterns
        event.filename?.includes('background-redux') ||
        event.filename?.includes('content_script')
    );
    
    if (isExtensionError) {
        // Silently prevent extension errors from showing in console
        event.preventDefault();
        debugLog('Suppressed browser extension error:', event.reason);
        return;
    }
    
    // Log application errors for debugging
    errorLog('Unhandled promise rejection', event.reason);
    debugLog('Promise rejection details:', {
        reason: event.reason,
        promise: event.promise
    });
});

// Load priorities configuration
async function loadPrioritiesConfig() {
    try {
        debugLog('Loading priorities configuration...');
        const response = await fetch('priorities.json');
        if (response.ok) {
            prioritiesConfig = await response.json();
            console.log('Priorities configuration loaded');
            debugLog('Priorities config:', prioritiesConfig);
        } else {
            console.warn('Priorities configuration file not found (404), using default severity sorting');
        }
    } catch (error) {
        console.warn('Failed to fetch priorities configuration, using default severity sorting:', error);
        errorLog('Error loading priorities configuration', error);
    }
}

// Sort findings based on priority configuration
function sortFindings(findings) {
    if (!prioritiesConfig || prioritiesConfig.options.sort_strategy !== 'priority') {
        // Default: sort by severity
        const severityOrder = { critical: 0, important: 1, recommended: 2, optional: 3 };
        return [...findings].sort((a, b) => {
            return severityOrder[a.severity] - severityOrder[b.severity];
        });
    }
    
    // Build priority map
    const priorityMap = new Map();
    prioritiesConfig.priorities.forEach(p => {
        priorityMap.set(p.title, p);
    });
    
    // Sort by priority if available, then by severity
    const severityOrder = { critical: 0, important: 1, recommended: 2, optional: 3 };
    return [...findings].sort((a, b) => {
        const aPriority = priorityMap.get(a.title);
        const bPriority = priorityMap.get(b.title);
        
        // If both have priority, sort by priority number
        if (aPriority && bPriority) {
            return aPriority.priority - bPriority.priority;
        }
        
        // If only one has priority, it comes first
        if (aPriority) return -1;
        if (bPriority) return 1;
        
        // Neither has priority, sort by severity
        return severityOrder[a.severity] - severityOrder[b.severity];
    });
}

// DOM elements
const form = document.getElementById('analyzeForm');
const targetInput = document.getElementById('targetInput');
const analyzeBtn = document.getElementById('analyzeBtn');
const skipForksCheckbox = document.getElementById('skipForks');
const forceRefreshCheckbox = document.getElementById('forceRefresh');
const collectionProfileSelect = document.getElementById('collectionProfile');
const cacheStatusDiv = document.getElementById('cacheStatus');
const clearCacheBtn = document.getElementById('clearCacheBtn');
const clearCacheStatus = document.getElementById('clearCacheStatus');
// Per-repository results, 24 hours, in this browser only (see repo-cache.cjs)
let repoCache = null;
try {
    repoCache = window.RepoCache.createRepoCache(window.localStorage);
} catch {
    repoCache = null; // storage blocked (e.g. some private modes): run without it
}
const paginationControls = document.getElementById('paginationControls');
const loadMoreBtn = document.getElementById('loadMoreBtn');
const paginationInfo = document.getElementById('paginationInfo');
const loadingSection = document.getElementById('loadingSection');
const progressText = document.getElementById('progressText');
const batchProgress = document.getElementById('batchProgress');
const progressFill = document.getElementById('progressFill');
const progressStats = document.getElementById('progressStats');
const infoSection = document.getElementById('infoSection');
const infoMessage = document.getElementById('infoMessage');
const errorSection = document.getElementById('errorSection');
const errorMessage = document.getElementById('errorMessage');
const resultsSection = document.getElementById('resultsSection');
const sortOrderSelect = document.getElementById('sortOrder');
const exportJsonBtn = document.getElementById('exportJson');
const exportMarkdownBtn = document.getElementById('exportMarkdown');
const exportCsvBtn = document.getElementById('exportCsv');
const exportEvidenceBtn = document.getElementById('exportEvidenceJson');
const evidenceExportStatus = document.getElementById('evidenceExportStatus');

const debugIndicator = document.getElementById('debugIndicator');

// Initialize URL params when page loads
window.addEventListener('DOMContentLoaded', async () => {
    debugLog('DOMContentLoaded - initializing app');
    
    // Initialize synchronous components first
    initDebugMode();
    const shouldAutoSubmit = initURLParams();
    
    // Initialize async components with error handling
    try {
        await loadPrioritiesConfig();
    } catch (error) {
        console.error('Failed to load priorities config:', error);
    }
    
    // Auto-submit the form if a URL parameter was provided
    // This allows shareable links like ?u=civicactions to trigger analysis immediately
    if (shouldAutoSubmit) {
        debugLog('Auto-submitting form from URL parameter:', targetInput.value);
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }
});

// Initialize debug mode
function initDebugMode() {
    debugMode = localStorage.getItem('tune-my-repos-debug') === 'true';
    debugLog('Debug mode initialized:', debugMode);
    
    // Update UI indicator
    updateDebugIndicator();
    
    // Add keyboard shortcut for debug toggle (Ctrl+Shift+D)
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.shiftKey && e.key === 'D') {
            debugMode = !debugMode;
            localStorage.setItem('tune-my-repos-debug', debugMode ? 'true' : 'false');
            console.log(`Debug mode ${debugMode ? 'ENABLED' : 'DISABLED'}. Press Ctrl+Shift+D to toggle.`);
            if (debugMode) {
                console.log('Debug logging is now active. All API calls and errors will be logged.');
            }
            updateDebugIndicator();
        }
    });
    
    // Log debug instructions on startup
    console.log('💡 Tip: Press Ctrl+Shift+D to toggle debug mode for detailed logging');
}

// Update debug mode indicator
function updateDebugIndicator() {
    if (debugIndicator) {
        if (debugMode) {
            debugIndicator.classList.remove('hidden');
        } else {
            debugIndicator.classList.add('hidden');
        }
    }
}

/**
 * Initialize URL parameter handling
 * Reads the 'u' parameter from URL and populates the input field
 * Returns true if a URL parameter was found (so the caller can auto-submit)
 */
function initURLParams() {
    const urlParams = new URLSearchParams(window.location.search);
    const userParam = urlParams.get('u');
    
    if (userParam) {
        targetInput.value = userParam;
        return true;
    }
    return false;
}

/**
 * Update URL when the targetInput field changes
 * Updates the browser URL without reloading the page
 */
function updateURL() {
    const value = targetInput.value.trim();
    const url = new URL(window.location);
    
    if (value) {
        url.searchParams.set('u', value);
    } else {
        url.searchParams.delete('u');
    }
    
    // Update URL without reloading the page
    window.history.replaceState({}, '', url);
}

// Event listeners
form.addEventListener('submit', handleAnalyze);
exportJsonBtn.addEventListener('click', exportAsJSON);
exportMarkdownBtn.addEventListener('click', exportAsMarkdown);
exportCsvBtn.addEventListener('click', exportAsCSV);
if (exportEvidenceBtn) exportEvidenceBtn.addEventListener('click', exportEvidenceAsJSON);
loadMoreBtn.addEventListener('click', handleLoadMore);
if (sortOrderSelect) {
    sortOrderSelect.addEventListener('change', () => {
        currentSort = sortOrderSelect.value;
        if (allResults.length > 0) {
            displayResults(allResults);
        }
    });
}
targetInput.addEventListener('input', updateURL);
clearCacheBtn.addEventListener('click', () => {
    const removed = (repoCache ? repoCache.clear() : 0) + (window.analysisCache ? (window.analysisCache.clearAll() || 0) : 0);
    clearCacheStatus.textContent = removed ? 'Cached results cleared.' : 'Nothing was cached.';
});

/**
 * A token only exists for local development (config.js or .env). The
 * published site has no sign-in: a static page cannot complete GitHub's
 * OAuth flow without a server holding the client secret.
 */
function getGitHubToken() {
    if (window.CONFIG && window.CONFIG.GITHUB_TOKEN) return window.CONFIG.GITHUB_TOKEN;
    // Support older local config.js files that used a top-level const.
    if (typeof CONFIG !== 'undefined' && CONFIG && CONFIG.GITHUB_TOKEN) return CONFIG.GITHUB_TOKEN;
    return '';
}

async function handleAnalyze(e) {
    e.preventDefault();
    
    const targetValue = targetInput.value.trim();
    const token = getGitHubToken();
    const skipForks = skipForksCheckbox.checked;
    const forceRefresh = forceRefreshCheckbox.checked;
    const isSingleRepository = targetValue.includes('/');
    const requestedProfile = collectionProfileSelect ? collectionProfileSelect.value : 'basic';
    const profile = isSingleRepository && requestedProfile === 'detailed' ? 'detailed' : 'basic';
    let previousEntry = null;
    
    debugLog('=== Starting analysis ===');
    debugLog('Target:', targetValue);
    debugLog('Skip forks:', skipForks);
    debugLog('Force refresh:', forceRefresh);
    debugLog('Collection profile:', profile);
    debugLog('Token present:', !!token);
    
    if (!targetValue) {
        showError('Please enter a GitHub user, organization, or repository');
        return;
    }
    
    // Check cache first (unless force refresh is enabled)
    if (!forceRefresh && window.analysisCache) {
        debugLog('Checking cache...');
        const cached = window.analysisCache.get(targetValue, skipForks, profile);
        // A cached partial run (rate limited) must not block finishing it:
        // per-repository caching makes re-running cheap, so fall through.
        const cachedWasPartial = Boolean(cached && cached.analysisStats && cached.analysisStats.failed > 0);
        if (cached && !cachedWasPartial) {
            debugLog('Cache hit! Using cached results');
            const ageMinutes = Math.round(cached.age / 1000 / 60);
            showCacheStatus(true, ageMinutes);
            allResults = cached.results;
            
            // Restore analysis stats from cache
            if (cached.analysisStats) {
                analysisStats = { ...cached.analysisStats, retained: cached.analysisStats.retained || 0 };
            } else {
                // Legacy cache without stats - we can't know if there were failures
                // Assume all cached results were successful (may not be accurate for old partial analyses)
                // Impact: Legacy cached results won't show failure counts in exports even if failures occurred
                analysisStats = {
                    succeeded: cached.results.length,
                    failed: 0,
                    total: cached.results.length,
                    retained: 0
                };
            }
            
            displayResults(allResults);
            return;
        }
        debugLog('Cache miss, proceeding with fresh analysis');
    }
    
    // Clear cache status indicator
    hideCacheStatus();
    if (isSingleRepository && window.analysisCache) {
        previousEntry = window.analysisCache.getPrevious(targetValue, skipForks, profile);
    }
    
    // Debug: Log token status
    console.log('Token status:', token ? `Present (${token.substring(0, 4)}...)` : 'Not present');
    debugLog('Token length:', token ? token.length : 0);
    
    // Show rate limit warning if no token provided
    if (!token) {
        showInfo(`Analyzing public repositories only. GitHub allows ${GITHUB_RATE_LIMITS.unauthenticated} API requests per hour from your network, so a large account may only be partly analyzed. Single repositories (owner/repo) work best. For a scheduled scan of a whole account, see the <a href="maintenance.html">Maintenance Control Plane</a>.`);
    }
    
    // Reset UI
    hideAllSections();
    loadingSection.classList.remove('hidden');
    analyzeBtn.disabled = true;
    allResults = [];
    
    try {
        debugLog('Creating GitHubAnalyzer instance...');
        const analyzer = new GitHubAnalyzer(token);
        
        // Determine if it's a single repo (contains /) or user/org
        if (isSingleRepository) {
            debugLog('Single repository mode detected');
            // Single repo mode
            const [owner, repo] = targetValue.split('/', 2);
            debugLog(`Analyzing repository: ${owner}/${repo}`);
            progressText.textContent = `Analyzing ${targetValue}...`;
            const result = await analyzer.analyzeRepository(owner, repo, (status) => {
                debugLog('Progress:', status);
                progressText.textContent = status;
            }, {
                includeContributors: true,
                profile,
                previousEvidence: previousEntry?.results?.[0]?.evidence || null
            });
            debugLog('Repository analysis complete', result);
            allResults = [result];
            
            // Reset stats for single repo
            analysisStats.succeeded = 1;
            analysisStats.failed = 0;
            analysisStats.total = 1;
            analysisStats.retained = 0;
            
            // Cache the result
            if (window.analysisCache) {
                debugLog('Caching results...');
                window.analysisCache.set(targetValue, skipForks, allResults, analysisStats, profile);
            }
            
            displayResults(allResults);
        } else {
            debugLog('User/organization mode detected');
            // User/org mode - analyze all repos
            await analyzeBatch(analyzer, targetValue);
        }
    } catch (error) {
        errorLog('Analysis failed', error);

        if (isSingleRepository && previousEntry && Array.isArray(previousEntry.results) && previousEntry.results.length > 0) {
            allResults = previousEntry.results.map((result) => markResultRetained(result, error));
            analysisStats = previousEntry.analysisStats
                ? { ...previousEntry.analysisStats, retained: allResults.length }
                : { succeeded: allResults.length, failed: 0, total: allResults.length, retained: allResults.length };
            hideAllSections();
            resultsSection.classList.remove('hidden');
            displayResults(allResults);
            const savedAt = previousEntry.timestamp ? new Date(previousEntry.timestamp).toLocaleString() : 'the previous scan';
            showPlainInfo(`The refresh failed: ${error.message}. Showing saved results for ${targetValue} from ${savedAt}. The repository identity could not be re-verified after this failure. Evidence is marked stale and may no longer be current.`);
            return;
        }
        
        // Create a more detailed error message
        let errorDetails = error.message;
        if (error.stack) {
            debugLog('Error stack:', error.stack);
        }
        
        // Provide helpful context based on error type
        if (error.message.includes('404')) {
            errorDetails += '\n\n💡 Tip: Make sure the repository or user/organization exists and is accessible.';
        } else if (error.message.includes('403') || error.message.includes('rate limit')) {
            errorDetails += '\n\n💡 Tip: You may have hit the GitHub API rate limit. Try authenticating or wait for the limit to reset.';
        } else if (error.message.includes('Network')) {
            errorDetails += '\n\n💡 Tip: Check your internet connection. If you\'re running locally, make sure you\'re using an HTTP server (not file://).';
        }
        
        showError(errorDetails);
        console.error('Analysis error:', error);
    } finally {
        debugLog('Analysis completed, cleaning up UI');
        loadingSection.classList.add('hidden');
        batchProgress.classList.add('hidden');
        analyzeBtn.disabled = false;
        progressText.textContent = 'Analyzing repository...';
    }
}

// Load More is no longer needed since we fetch all repos at once
// Keeping this function for backwards compatibility but it won't be used
async function handleLoadMore() {
    // This function is deprecated - we now fetch all repositories automatically
    console.warn('handleLoadMore called but is deprecated - all repos are fetched automatically');
}

async function analyzeBatch(analyzer, userOrOrg, page = 1, append = false) {
    try {
        debugLog(`=== Starting batch analysis for ${userOrOrg} ===`);
        
        // Fetch ALL repos for this user/org across all pages
        const skipForks = skipForksCheckbox.checked;
        progressText.textContent = `Fetching repositories for ${userOrOrg}...`;
        const headers = {
            'Accept': 'application/vnd.github.v3+json'
        };
        
        // Local development token, if any (config.js or .env)
        const token = getGitHubToken();
        
        // Only add Authorization header if token is provided
        if (token) {
            headers['Authorization'] = `token ${token}`;
        }
        
        debugLog('Determining account type (user vs organization)...');
        
        // Determine if this is an organization or a user
        let reposEndpoint;
        try {
            const accountResponse = await fetch(
                `https://api.github.com/users/${userOrOrg}`,
                { headers }
            );
            
            debugLog('Account check response status:', accountResponse.status);
            
            if (accountResponse.ok) {
                const accountData = await accountResponse.json();
                // GitHub API returns 'type' field: 'User' or 'Organization'
                const isOrg = accountData.type === 'Organization';
                
                if (isOrg) {
                    reposEndpoint = `https://api.github.com/orgs/${userOrOrg}/repos`;
                    console.log(`Detected organization: ${userOrOrg}, using /orgs endpoint`);
                    debugLog('Organization detected:', accountData);
                } else {
                    reposEndpoint = `https://api.github.com/users/${userOrOrg}/repos`;
                    console.log(`Detected user: ${userOrOrg}, using /users endpoint`);
                    debugLog('User account detected:', accountData);
                }
            } else {
                // If we can't determine the type, fall back to /users endpoint
                console.warn(`Could not determine account type for ${userOrOrg}, falling back to /users endpoint`);
                debugLog('Account type check failed with status:', accountResponse.status);
                reposEndpoint = `https://api.github.com/users/${userOrOrg}/repos`;
            }
        } catch (error) {
            // If there's an error checking the account type, fall back to /users endpoint
            console.warn(`Error checking account type for ${userOrOrg}:`, error.message);
            errorLog('Error checking account type', error);
            reposEndpoint = `https://api.github.com/users/${userOrOrg}/repos`;
        }
        
        debugLog('Using endpoint:', reposEndpoint);
        
        // Fetch all pages of repositories
        let allRepos = [];
        let currentPage = page;
        let hasMorePages = true;
        
        while (hasMorePages) {
            progressText.textContent = `Fetching repositories for ${userOrOrg} (page ${currentPage})...`;
            debugLog(`Fetching page ${currentPage}...`);
            
            let response;
            try {
                // Sort by recently updated, fetch in pages of 100 (max per page)
                const fetchUrl = `${reposEndpoint}?sort=updated&direction=desc&per_page=100&page=${currentPage}`;
                debugLog('Fetching:', fetchUrl);
                response = await fetch(fetchUrl, { headers });
            } catch (fetchError) {
                // Network error, CORS issue, or connection problem
                errorLog('Network error fetching repositories', fetchError);
                throw new Error(`Network error fetching repositories: ${fetchError.message}. Make sure you're serving the app via HTTP server (not file://) or use authentication.`);
            }
            
            debugLog('Repos page response status:', response.status);
            
            if (!response.ok) {
                let errorMsg = `HTTP ${response.status} ${response.statusText}`;
                try {
                    const errorData = await response.json();
                    debugLog('Error response data:', errorData);
                    if (errorData.message) {
                        errorMsg += `: ${errorData.message}`;
                    }
                    // Check for rate limiting
                    if (response.status === 403 && response.headers.get('X-RateLimit-Remaining') === '0') {
                        const resetTime = new Date(parseInt(response.headers.get('X-RateLimit-Reset')) * 1000);
                        errorMsg += ` Rate limit exceeded. Resets at ${resetTime.toLocaleTimeString()}`;
                    }
                } catch (e) {
                    // If we can't parse the error response, just use the status
                }
                throw new Error(`Failed to fetch repositories: ${errorMsg}`);
            }
            
            const repos = await response.json();
            
            // If we got fewer repos than the max per page, we've reached the end
            if (repos.length === 0) {
                hasMorePages = false;
            } else {
                allRepos = allRepos.concat(repos);
                console.log(`Fetched page ${currentPage}: ${repos.length} repos (total so far: ${allRepos.length})`);
                
                // Check if there are more pages (if we got 100 repos, there might be more)
                if (repos.length < 100) {
                    hasMorePages = false;
                } else {
                    currentPage++;
                }
            }
        }
        
        console.log(`Fetched all repositories: ${allRepos.length} total`);
        progressText.textContent = `Fetched ${allRepos.length} repositories, filtering and analyzing...`;
        
        // Filter out forks if requested
        let repos = allRepos;
        if (skipForks) {
            const originalCount = repos.length;
            repos = repos.filter(repo => !repo.fork);
            const skippedCount = originalCount - repos.length;
            if (skippedCount > 0) {
                console.log(`Skipped ${skippedCount} forked repositories out of ${originalCount} total`);
                if (repos.length === 0) {
                    showInfo(`All ${originalCount} repositories were forks and were skipped. Uncheck "Skip forked repositories" to analyze them.`);
                } else {
                    showInfo(`Skipped ${skippedCount} forked repositories. Analyzing ${repos.length} non-fork repositories.`);
                }
            }
        }
        
        // Update pagination state
        paginationState.userOrOrg = userOrOrg;
        paginationState.page = currentPage;
        paginationState.hasMore = false; // We fetched everything
        
        if (!repos || repos.length === 0) {
            showError(`No repositories found for ${userOrOrg}`);
            return;
        }
        
        // Show batch progress
        batchProgress.classList.remove('hidden');
        const progressBar = document.getElementById('progressFill');
        const progressStats = document.getElementById('progressStats');
        
        debugLog(`Starting analysis of ${repos.length} repositories`);
        
        // Analyze each repo
        const batchResults = [];
        let failedCount = 0;
        let fromCache = 0;
        let retainedCount = 0;
        let rateLimited = false;
        const useRepoCache = repoCache && !forceRefreshCheckbox.checked;
        for (let i = 0; i < repos.length; i++) {
            const repo = repos[i];
            const percent = Math.round(((i + 1) / repos.length) * 100);
            progressBar.style.width = `${percent}%`;
            progressStats.textContent = `${i + 1} / ${repos.length}`;
            progressText.textContent = `Analyzing ${repo.full_name}...`;
            
            debugLog(`[${i + 1}/${repos.length}] Analyzing ${repo.full_name}...`);

            const cachedResult = useRepoCache ? repoCache.get(repo.full_name, repo.pushed_at) : null;
            if (cachedResult) {
                batchResults.push(cachedResult);
                fromCache++;
                continue; // no API request spent on this repository
            }
            const previousCandidate = repoCache ? repoCache.getPrevious(repo.full_name) : null;
            const previousEntry = previousResultMatchesRepository(previousCandidate, repo.id)
                ? previousCandidate
                : null;
            
            try {
                const result = await analyzer.analyzeRepository(repo.owner.login, repo.name, null, {
                    profile: 'basic',
                    includeContributors: false,
                    previousEvidence: previousEntry?.result?.evidence || null
                });
                batchResults.push(result);
                if (repoCache) repoCache.set(repo.full_name, repo.pushed_at, result);
                debugLog(`[${i + 1}/${repos.length}] ✓ ${repo.full_name} completed`);
            } catch (error) {
                console.error(`Error analyzing ${repo.full_name}:`, error);
                errorLog(`Failed to analyze ${repo.full_name}`, error);
                if (previousEntry?.result) {
                    batchResults.push(markResultRetained(previousEntry.result, error));
                    retainedCount += 1;
                    debugLog(`[${i + 1}/${repos.length}] retained stale result for ${repo.full_name}`);
                } else {
                    failedCount++;
                }
                // Stop early once the API quota is exhausted; remaining requests would only fail
                if (/rate limit/i.test(error.message || '')) {
                    rateLimited = true;
                    for (let rest = i + 1; rest < repos.length; rest++) {
                        const previousRest = repoCache ? repoCache.getPrevious(repos[rest].full_name) : null;
                        if (previousResultMatchesRepository(previousRest, repos[rest].id)) {
                            batchResults.push(markResultRetained(previousRest.result, error));
                            retainedCount += 1;
                        } else {
                            failedCount += 1;
                        }
                    }
                    break;
                }
                // Continue with other repos even if one fails
            }
        }
        
        // Log summary
        console.log(`Analysis complete: ${batchResults.length} results shown (${retainedCount} stale retained), ${failedCount} failed out of ${repos.length} total`);
        debugLog(`=== Batch analysis complete ===`);
        debugLog('Results:', {
            succeeded: batchResults.length,
            failed: failedCount,
            total: repos.length,
            retained: retainedCount
        });
        
        // Update analysis stats
        analysisStats.succeeded = batchResults.length;
        analysisStats.failed = failedCount;
        analysisStats.total = repos.length;
        analysisStats.retained = retainedCount;
        
        if (failedCount > 0 && batchResults.length === 0) {
            showError(`All ${failedCount} repository analyses failed. Check the browser console for details.`);
            return;
        }
        
        allResults = batchResults;
        
        // Cache the results
        if (window.analysisCache && retainedCount === 0) {
            window.analysisCache.set(userOrOrg, skipForksCheckbox.checked, allResults, analysisStats, 'basic');
        }
        
        // Show warning if there were partial failures
        if (failedCount > 0 || retainedCount > 0) {
            const token = getGitHubToken();
            const failedSentence = failedCount > 0
                ? ` ${failedCount} ${rateLimited ? 'were not analyzed because the GitHub API rate limit was reached' : 'failed'}.`
                : '';
            let warningMessage = `⚠️ Partial analysis: ${batchResults.length} of ${repos.length} repositories shown${fromCache ? ` (${fromCache} from this browser's cache)` : ''}${retainedCount ? ` (${retainedCount} retained as stale after a failed refresh)` : ''}.${failedSentence} The summary below covers only the repositories with results. `;
            if (!token) {
                warningMessage += `GitHub allows ${GITHUB_RATE_LIMITS.unauthenticated} API requests per hour from your network; the limit resets within an hour. Finished repositories are kept in this browser for 24 hours, so <strong>run the same analysis again after the limit resets to continue where it stopped</strong>. For a scheduled scan of a whole account, see the <a href="maintenance.html">Maintenance Control Plane</a>.`;
            } else {
                warningMessage += `This may be due to rate limiting or individual repository access issues. Check the browser console for details.`;
            }
            showInfo(warningMessage);
        }
        
        if (failedCount === 0 && retainedCount === 0 && fromCache > 0) {
            showInfo(`All ${repos.length} repositories analyzed; ${fromCache} came from this browser's 24-hour cache, so only ${repos.length - fromCache} needed GitHub API requests.`);
        }

        displayResults(allResults);
        
        // Hide pagination controls since we fetched everything
        paginationControls.classList.add('hidden');
    } catch (error) {
        throw error;
    }
}

function displayOverallStats(results) {
    const statsCard = document.getElementById('summaryStats');
    statsCard.classList.remove('hidden');
    
    document.getElementById('totalRepos').textContent = results.length;
    
    const maturityCounts = { low: 0, medium: 0, high: 0 };
    results.forEach(r => maturityCounts[r.maturity_level]++);
    const avgMaturity = maturityCounts.high > results.length / 2 ? 'High' :
                       maturityCounts.low > results.length / 2 ? 'Low' : 'Medium';
    document.getElementById('avgMaturity').textContent = avgMaturity;
    
    const totalCritical = results.reduce((sum, r) => 
        sum + r.findings.filter(f => f.severity === 'critical').length, 0);
    document.getElementById('totalCritical').textContent = totalCritical;
    
    const totalImportant = results.reduce((sum, r) => 
        sum + r.findings.filter(f => f.severity === 'important').length, 0);
    document.getElementById('totalImportant').textContent = totalImportant;
}

function createFindingItem(finding, result, rank = 0) {
    const findingItem = document.createElement('div');
    findingItem.className = 'finding-item';

    const findingText = document.createElement('div');
    findingText.className = 'finding-text';
    if (rank > 0) {
        const priority = document.createElement('span');
        priority.className = 'priority-tag';
        priority.textContent = `P${rank}`;
        priority.setAttribute('aria-label', `Priority ${rank}`);
        priority.title = `Priority ${rank}`;
        findingText.appendChild(priority);
        findingText.appendChild(document.createTextNode(' '));
    }
    const title = document.createElement('strong');
    title.textContent = finding.title;
    findingText.appendChild(title);
    findingText.appendChild(document.createTextNode(`: ${finding.recommendation}`));
    findingItem.appendChild(findingText);

    if (finding.why_it_matters) {
        const why = document.createElement('p');
        why.className = 'finding-why';
        why.textContent = `Why this matters: ${finding.why_it_matters}`;
        findingItem.appendChild(why);
    }

    const actionLink = getActionLink(finding, result.repository, result);
    if (actionLink) {
        const actionDiv = document.createElement('div');
        actionDiv.className = 'finding-action';
        actionDiv.innerHTML = actionLink;
        findingItem.appendChild(actionDiv);
    }

    return findingItem;
}

function createEvidencePanel(result, { autoOpen = false } = {}) {
    const view = window.EvidenceView;
    if (!view || !result.evidence || !Array.isArray(result.evidence.observations) || result.evidence.observations.length === 0) {
        return null;
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'repo-evidence';

    const heading = document.createElement('h4');
    heading.className = 'repo-evidence-heading';
    heading.textContent = 'Repository evidence';
    wrapper.appendChild(heading);

    const appendSummary = (parent) => {
        const coverage = document.createElement('p');
        coverage.className = 'evidence-coverage';
        coverage.textContent = view.coverageSummary(result);
        parent.appendChild(coverage);

        const summaryList = document.createElement('dl');
        summaryList.className = 'evidence-summary-list';
        view.buildEvidenceSummary(result).forEach((item) => {
            const row = document.createElement('div');
            row.className = 'evidence-summary-row';
            const term = document.createElement('dt');
            term.textContent = item.label;
            const detail = document.createElement('dd');
            const value = document.createElement('span');
            value.className = 'evidence-summary-value';
            value.textContent = item.value;
            detail.appendChild(value);
            const state = document.createElement('span');
            state.className = 'evidence-state';
            state.dataset.state = item.state || 'not-measured';
            state.textContent = view.labelState(item.state);
            detail.appendChild(document.createTextNode(' '));
            detail.appendChild(state);
            row.appendChild(term);
            row.appendChild(detail);
            summaryList.appendChild(row);
        });
        parent.appendChild(summaryList);
    };

    const appendSources = (parent) => {
        const sourcesHeading = document.createElement('h5');
        sourcesHeading.textContent = 'Evidence sources and limitations';
        parent.appendChild(sourcesHeading);

        const list = document.createElement('ul');
        list.className = 'evidence-observation-list';
        view.evidenceRows(result).forEach((row) => {
            const item = document.createElement('li');
            const title = document.createElement('strong');
            title.textContent = row.label;
            item.appendChild(title);
            item.appendChild(document.createTextNode(': '));
            item.appendChild(document.createTextNode(row.value));
            item.appendChild(document.createTextNode(' '));
            const state = document.createElement('span');
            state.className = 'evidence-state';
            state.dataset.state = row.state;
            state.textContent = row.state_label;
            item.appendChild(state);
            item.appendChild(document.createTextNode(` Observed ${row.observed_at}. Method: ${row.method}. `));

            const link = document.createElement('a');
            link.href = row.source_url;
            link.target = '_blank';
            link.rel = 'noopener';
            link.textContent = `Source for ${row.label}`;
            const opens = document.createElement('span');
            opens.className = 'visually-hidden';
            opens.textContent = ' (opens in new tab)';
            link.appendChild(opens);
            item.appendChild(link);

            if (row.limitations.length > 0) {
                const limits = document.createElement('p');
                limits.className = 'evidence-limitations';
                limits.textContent = `Limitations: ${row.limitations.join(' ')}`;
                item.appendChild(limits);
            }
            list.appendChild(item);
        });
        parent.appendChild(list);
    };

    if (autoOpen) {
        // Single-repository result: keep the short summary visible and put the
        // long source list behind a native disclosure.
        const summaryBlock = document.createElement('div');
        summaryBlock.className = 'repo-evidence-body';
        appendSummary(summaryBlock);
        wrapper.appendChild(summaryBlock);

        const details = document.createElement('details');
        details.className = 'evidence-disclosure';
        const summary = document.createElement('summary');
        summary.className = 'evidence-disclosure-summary';
        summary.textContent = `Evidence sources and limitations (${result.evidence.observations.length} observations)`;
        details.appendChild(summary);
        const body = document.createElement('div');
        body.className = 'repo-evidence-body';
        appendSources(body);
        details.appendChild(body);
        wrapper.appendChild(details);
        return wrapper;
    }

    // Batch results: collapse the whole summary so the prioritized checklist
    // remains the first thing a reader encounters in each card.
    const details = document.createElement('details');
    details.className = 'evidence-disclosure';
    const summary = document.createElement('summary');
    summary.className = 'evidence-disclosure-summary';
    summary.textContent = `Repository evidence summary and sources (${result.evidence.observations.length} observations)`;
    details.appendChild(summary);
    const body = document.createElement('div');
    body.className = 'repo-evidence-body';
    appendSummary(body);
    appendSources(body);
    details.appendChild(body);
    wrapper.appendChild(details);
    return wrapper;
}

function createRepoCard(result, options = {}) {
    const card = document.createElement('div');
    card.className = 'repo-result-card';

    const header = document.createElement('div');
    header.className = 'repo-header';

    const maturityClass = `maturity-${result.maturity_level}`;
    const criticalCount = result.findings.filter(f => f.severity === 'critical').length;
    const importantCount = result.findings.filter(f => f.severity === 'important').length;

    header.innerHTML = `
        <h3>
            <a href="https://github.com/${result.repository}" target="_blank" rel="noopener">${result.repository}</a>
        </h3>
        <div class="repo-meta">
            <span class="badge badge-${result.classification}">${result.classification}</span>
            <span class="badge ${maturityClass}">${result.maturity_level} maturity</span>
            ${criticalCount > 0 ? `<span class="badge badge-critical">${criticalCount} critical</span>` : ''}
            ${importantCount > 0 ? `<span class="badge badge-important">${importantCount} important</span>` : ''}
        </div>
    `;

    card.appendChild(header);

    const evidencePanel = createEvidencePanel(result, { autoOpen: options.autoOpenEvidence });
    if (evidencePanel) card.appendChild(evidencePanel);

    // Adoption context is deliberately separate from maturity. Stars and
    // forks are not a quality score; the contributor count is fetched only
    // for a single-repository analysis.
    const communityLine = window.AnalyzerHelpers?.formatCommunity
        ? window.AnalyzerHelpers.formatCommunity(result.community)
        : '';
    if (communityLine) {
        const community = document.createElement('p');
        community.className = 'repo-community';
        community.textContent = communityLine;
        card.appendChild(community);
    }

    // Keep the optional templates visible even when their findings are in the
    // collapsed section. The template link should not depend on finding order.
    const missingTitles = new Set(result.findings.map(f => f.title));
    const templates = [];
    if (missingTitles.has('Missing ACCESSIBILITY.md')) {
        templates.push({ label: 'ACCESSIBILITY.md', url: 'https://github.com/mgifford/ACCESSIBILITY.md' });
    }
    if (missingTitles.has('Missing SUSTAINABILITY.md')) {
        templates.push({ label: 'SUSTAINABILITY.md', url: 'https://github.com/mgifford/SUSTAINABILITY.md' });
    }
    if (templates.length > 0) {
        const templateLine = document.createElement('p');
        templateLine.className = 'template-links';
        templateLine.appendChild(document.createTextNode('Optional templates for missing files: '));
        templates.forEach((template, index) => {
            if (index > 0) templateLine.appendChild(document.createTextNode(' · '));
            const link = document.createElement('a');
            link.href = template.url;
            link.target = '_blank';
            link.rel = 'noopener';
            link.textContent = template.label;
            templateLine.appendChild(link);
        });
        card.appendChild(templateLine);
    }

    // Show top findings and collapsible details
    if (result.findings.length > 0) {
        const sortedFindings = sortFindings(result.findings);
        const topCount = prioritiesConfig?.options?.top_findings_count || 5;
        const topFindings = sortedFindings.slice(0, topCount);
        const findingsList = document.createElement('div');
        findingsList.className = 'findings-summary';

        const checklistLabel = document.createElement('p');
        checklistLabel.className = 'findings-label';
        checklistLabel.textContent = 'Prioritized checklist (P1 first)';
        card.appendChild(checklistLabel);

        topFindings.forEach((finding, index) => {
            findingsList.appendChild(createFindingItem(finding, result, index + 1));
        });

        card.appendChild(findingsList);

        if (sortedFindings.length > topCount) {
            const details = document.createElement('details');
            details.className = 'findings-details';

            const remainingCount = sortedFindings.length - topCount;
            const summary = document.createElement('summary');
            summary.className = 'findings-summary-toggle';
            summary.textContent = `View ${remainingCount} more issue${remainingCount !== 1 ? 's' : ''}`;
            details.appendChild(summary);

            const additionalFindings = document.createElement('div');
            additionalFindings.className = 'findings-summary additional-findings';
            sortedFindings.slice(topCount).forEach((finding, index) => {
                additionalFindings.appendChild(createFindingItem(finding, result, topCount + index + 1));
            });

            details.appendChild(additionalFindings);
            card.appendChild(details);
        }
    } else {
        const noIssues = document.createElement('p');
        noIssues.className = 'no-issues';
        noIssues.textContent = '✅ No issues found';
        card.appendChild(noIssues);
    }

    return card;
}

function hideAllSections() {
    errorSection.classList.add('hidden');
    infoSection.classList.add('hidden');
    resultsSection.classList.add('hidden');
}

function showError(message) {
    // Don't show empty or whitespace-only messages
    if (!message || !message.trim()) {
        debugLog('showError called with empty message, ignoring');
        return;
    }
    
    errorMessage.innerHTML = '';
    
    // Split message into main error and tips/details
    const parts = message.split('\n\n');
    const mainError = parts[0];
    const additionalInfo = parts.slice(1);
    
    // Create main error text (safe - no user input)
    const errorText = document.createElement('div');
    errorText.textContent = mainError;
    errorText.style.marginBottom = '10px';
    errorMessage.appendChild(errorText);
    
    // Add additional info if present (safe - generated internally)
    if (additionalInfo.length > 0) {
        const infoDiv = document.createElement('div');
        infoDiv.style.marginTop = '10px';
        infoDiv.style.padding = '10px';
        infoDiv.style.background = 'rgba(255, 255, 255, 0.1)';
        infoDiv.style.borderRadius = '4px';
        // Note: innerHTML used here for internal content only (tips with emoji, no user input)
        infoDiv.innerHTML = additionalInfo.join('<br><br>');
        errorMessage.appendChild(infoDiv);
    }
    
    // Add debug instructions with kbd element
    const debugInfo = document.createElement('div');
    debugInfo.style.marginTop = '15px';
    debugInfo.style.fontSize = '0.9em';
    debugInfo.style.opacity = '0.8';
    
    const strong = document.createElement('strong');
    strong.textContent = 'Need more details?';
    
    const kbd = document.createElement('kbd');
    kbd.textContent = 'Ctrl+Shift+D';
    
    debugInfo.appendChild(document.createTextNode('💡 '));
    debugInfo.appendChild(strong);
    debugInfo.appendChild(document.createTextNode(' Press '));
    debugInfo.appendChild(kbd);
    debugInfo.appendChild(document.createTextNode(' to enable debug mode, then check the browser console (F12) for detailed logs.'));
    
    errorMessage.appendChild(debugInfo);
    
    errorSection.classList.remove('hidden');
    infoSection.classList.add('hidden');
    resultsSection.classList.add('hidden');
    
    console.error('[ERROR] Error displayed to user:', mainError);
}

function showPlainInfo(message) {
    if (!message || !message.trim()) return;
    infoMessage.textContent = message;
    infoSection.classList.remove('hidden');
    errorSection.classList.add('hidden');
}

/**
 * Keep a previous result after a failed refresh, but label every retained
 * measurement as stale. The cache entry itself is not overwritten.
 */
function markResultRetained(result, failure) {
    const retained = JSON.parse(JSON.stringify(result || {}));
    const detail = failure && failure.message ? failure.message : String(failure || 'Refresh failed');
    retained.retained_after_failed_refresh = true;
    retained.limitations = Array.isArray(retained.limitations) ? [...retained.limitations] : [];
    retained.limitations.push(`The latest refresh failed: ${detail}. Previously collected evidence is shown as stale; it may no longer be current.`);
    if (retained.evidence && window.RepositoryEvidence?.markBundleStale) {
        try {
            retained.evidence = window.RepositoryEvidence.markBundleStale(retained.evidence, {
                at: new Date(),
                state: 'collection-error',
                detail
            });
            retained.observations = retained.evidence.observations;
            retained.evidence.latest_attempt = {
                at: new Date().toISOString(),
                state: 'collection-error',
                detail
            };
        } catch (error) {
            debugLog('Could not mark retained evidence stale', error);
        }
    }
    return retained;
}

function previousResultMatchesRepository(previousEntry, repositoryId) {
    return Boolean(window.RepositoryEvidence?.resultMatchesRepositoryId?.(previousEntry?.result, repositoryId));
}

function showInfo(message) {
    // Don't show empty or whitespace-only messages
    if (!message || !message.trim()) {
        debugLog('showInfo called with empty message, ignoring');
        return;
    }
    infoMessage.innerHTML = message;
    infoSection.classList.remove('hidden');
    errorSection.classList.add('hidden');
}

function showCacheStatus(isHit, ageMinutes) {
    if (!cacheStatusDiv) return;
    
    cacheStatusDiv.classList.remove('hidden');
    cacheStatusDiv.classList.add('cache-hit');
    cacheStatusDiv.innerHTML = `<strong>📦 Cached results</strong> (${ageMinutes} ${ageMinutes === 1 ? 'minute' : 'minutes'} old) - Check "Force refresh" to fetch fresh data`;
}

function hideCacheStatus() {
    if (!cacheStatusDiv) return;
    
    cacheStatusDiv.classList.add('hidden');
    cacheStatusDiv.classList.remove('cache-hit');
    cacheStatusDiv.innerHTML = '';
}

function displayResults(results) {
    if (!results || results.length === 0) {
        showError('No results to display. This could mean: (1) All repositories were skipped as forks, (2) No repositories were found, or (3) All analyses failed. Check the browser console for details.');
        return;
    }

    const sorted = window.AnalyzerHelpers?.sortResults
        ? window.AnalyzerHelpers.sortResults(results, currentSort)
        : results;

    resultsSection.classList.remove('hidden');
    errorSection.classList.add('hidden');
    const container = document.getElementById('resultsContainer');
    container.innerHTML = '';

    // Show overall stats if multiple repos
    if (sorted.length > 1) {
        displayOverallStats(sorted);
    } else {
        document.getElementById('summaryStats').classList.add('hidden');
    }

    sorted.forEach(result => {
        container.appendChild(createRepoCard(result, { autoOpenEvidence: sorted.length === 1 }));
    });
}

const GITHUB_MARKDOWN_INSTRUCTION = window.AnalyzerHelpers?.GITHUB_MARKDOWN_INSTRUCTION ||
    'Output GitHub Flavored Markdown (GFM): one level-1 heading, Markdown headings, links, lists, tables, and fenced code blocks only for literal code. Do not wrap the entire answer in a code fence. Return only the finished file content.';

function withGitHubMarkdown(prompt) {
    return `${prompt}\n\nFormat requirements: ${GITHUB_MARKDOWN_INSTRUCTION}`;
}

function getTemplate(finding, result) {
    return window.Templates?.buildTemplate
        ? window.Templates.buildTemplate(finding, result)
        : null;
}

function clipboardButton(text, label, kind = 'prompt', buttonLabel = '📋 Copy AI Prompt', hiddenLabel = '') {
    // The handler is inline for now, so escape backslashes, quotes, and newlines.
    const escaped = String(text)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/\r?\n/g, '\\n');
    const hidden = hiddenLabel || ` for ${label}`;
    return `<button class="action-btn" type="button" title="${kind === 'template' ? 'Copy a deterministic starter file; review the TODOs.' : 'Copy a prompt for an AI assistant.'}" onclick="copyToClipboard('${escaped}', '${kind}'); return false;">${buttonLabel}<span class="visually-hidden">${hidden}</span></button>`;
}

function promptButton(prompt, label) {
    return clipboardButton(prompt, label, 'prompt', '📋 Copy AI Prompt', ` for ${label}`);
}

function templateButton(finding, result) {
    const template = getTemplate(finding, result);
    if (!template) return '';
    return clipboardButton(template.content, template.filename, 'template', '📋 Copy starter file', ` for ${template.filename} (no AI)`);
}

function aiPromptFor(finding, prompt, result) {
    const template = getTemplate(finding, result);
    const base = template
        ? `${prompt}\n\nStart from this deterministic starter file and adapt it to the repository. Keep the TODO markers that need human input; do not invent commands, contacts, versions, or measurements.\n\n${template.content}`
        : prompt;
    return withGitHubMarkdown(base);
}

function getActionLink(finding, repoUrl, result = null) {
    const [owner, repo] = repoUrl.split('/');
    const branch = encodeURIComponent(result?.default_branch || 'main');
    const createFile = (filename, label, icon = '📝') =>
        `<a href="https://github.com/${owner}/${repo}/new/${branch}?filename=${filename}" target="_blank" class="action-btn" rel="noopener">${icon} Create ${label}</a>`;

    switch(finding.title) {
        case 'Missing LICENSE':
            return `<a href="https://github.com/${owner}/${repo}/community/license/new?branch=${branch}" target="_blank" class="action-btn" rel="noopener">📄 Add License</a> (GitHub makes this easy)`;

        case 'Missing CODE_OF_CONDUCT.md': {
            const cocPrompt = aiPromptFor(finding, `Create a CODE_OF_CONDUCT.md file for ${repoUrl} using the Contributor Covenant template. Include:
- A welcoming and inclusive statement
- Standards for behavior (Be Respectful, Be Professional, Be Considerate)
- Examples of unacceptable behavior
- Responsibilities of maintainers
- Scope of application (project spaces and public spaces when representing the project)
- Enforcement process and consequences
- How to report concerns. Use the project's documented contact method, or state that reports go to the maintainers through GitHub when no private channel exists. Do not invent an email address.

Base it on the Contributor Covenant 2.1: https://www.contributor-covenant.org/version/2/1/code_of_conduct/`, result);
            return `
                <a href="https://www.contributor-covenant.org/version/2/1/code_of_conduct/" target="_blank" class="action-btn" rel="noopener">📚 View <span class="visually-hidden">CODE_OF_CONDUCT.md</span> Guide</a>
                ${templateButton(finding, result)} ${promptButton(cocPrompt, 'CODE_OF_CONDUCT.md')} ${createFile('CODE_OF_CONDUCT.md', 'CODE_OF_CONDUCT.md')}
            `;
        }

        case 'Missing SECURITY.md': {
            const securityPrompt = aiPromptFor(finding, `Create a SECURITY.md file for ${repoUrl} that includes:
- Supported versions, or state clearly that the project has no versioned releases and is continuously deployed from the default branch
- How to report vulnerabilities privately through GitHub's private vulnerability reporting (Security tab)
- What to include in a report and what never to include (credentials, tokens, private data)
- The security update process and disclosure expectations
- Scope: browser-side code, GitHub Actions workflows, and local token handling

Do not invent an email address. If the project publishes a security email, include it; otherwise state that GitHub private vulnerability reporting is the supported channel.`, result);
            return `<a href="https://docs.github.com/en/code-security/getting-started/adding-a-security-policy-to-your-repository" target="_blank" class="action-btn" rel="noopener">📚 View <span class="visually-hidden">SECURITY.md</span> Guide</a>
                    ${templateButton(finding, result)} ${promptButton(securityPrompt, 'SECURITY.md')} ${createFile('SECURITY.md', 'SECURITY.md')}`;
        }

        case 'Missing CONTRIBUTING.md': {
            const contributingPrompt = aiPromptFor(finding, `Create a comprehensive CONTRIBUTING.md file for the ${repoUrl} repository. It should include:
- How to set up the development environment
- Coding standards and style guidelines
- How to submit changes (pull request process)
- How to report bugs and request features
- Testing requirements
- Code review process
- Community guidelines and communication channels

Tailor the content to match the project type and tech stack. Make it welcoming and clear for new contributors. It should clearly welcome people with disabilities as valuable contributors. It should be inspired by https://gitlab.com/tgdp/templates/-/blob/main/CONTRIBUTING.md`, result);
            return `<a href="https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/setting-guidelines-for-repository-contributors" target="_blank" class="action-btn" rel="noopener">📚 View <span class="visually-hidden">CONTRIBUTING.md</span> Guide</a>
            ${templateButton(finding, result)} ${promptButton(contributingPrompt, 'CONTRIBUTING.md')}${createFile('CONTRIBUTING.md', 'CONTRIBUTING.md', '📖')}`;
        }

        case 'Missing README': {
            const readmePrompt = aiPromptFor(finding, `Create a comprehensive README.md file for the ${repoUrl} repository. It should include:
- What the project does
- How to get started installing this project
- How to get involved

Tailor the content to match the project type and tech stack. Make it welcoming and clear. It should be inspired by https://github.com/banesullivan/README`, result);
            return `<a href="https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes" target="_blank" class="action-btn" rel="noopener">📚 View <span class="visually-hidden">README</span> Guide</a>
            ${templateButton(finding, result)} ${promptButton(readmePrompt, 'README')} ${createFile('README.md', 'README.md', '📖')}`;
        }

        case 'Missing repository description':
            return `<a href="https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics#about-topics" target="_blank" class="action-btn" rel="noopener">📚 View <span class="visually-hidden">About section</span> Guide</a> <a href="https://github.com/${owner}/${repo}/settings" target="_blank" class="action-btn" rel="noopener">⚙️ Edit About Section</a>`;

        case 'Missing repository website':
            return `<a href="https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics" target="_blank" class="action-btn" rel="noopener">📚 View <span class="visually-hidden">About section</span> Guide</a> <a href="https://github.com/${owner}/${repo}/settings" target="_blank" class="action-btn" rel="noopener">⚙️ Edit About Section</a>`;

        case 'Missing repository topics':
            return `<a href="https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics" target="_blank" class="action-btn" rel="noopener">📚 View <span class="visually-hidden">repository topics</span> Guide</a> <a href="https://github.com/${owner}/${repo}" target="_blank" class="action-btn" rel="noopener">🏷️ Add Topics</a>`;

        case 'Missing CHANGELOG.txt':
        case 'Missing CHANGELOG.md': {
            const changelogPrompt = aiPromptFor(finding, `Create a CHANGELOG.txt file for ${repoUrl}. Use a simple, scannable structure with a title section and dated entries.
Group changes under Added, Changed, Deprecated, Removed, Fixed, and Security.
Use the real version numbers, dates, and changes from the repository history. Do not invent releases or dates; if the history is unavailable, write "Unreleased" and list the known changes.`, result);
            return `${templateButton(finding, result)} ${promptButton(changelogPrompt, 'CHANGELOG.txt')} ${createFile('CHANGELOG.txt', 'CHANGELOG.txt', '📋')}`;
        }

        case 'Missing ACCESSIBILITY.md': {
            const context = finding.accessibility_context || {};
            const stack = (context.stack || []).join(', ') || 'technology not detected';
            const infrastructure = (context.infrastructure || []).join(', ') || 'hosting and CI not detected';
            const guidance = (context.guidance || []).join(' ');
            const accessibilityPrompt = aiPromptFor(finding, `Create an ACCESSIBILITY.md file for ${repoUrl}. This repository is detected as: ${context.applicability || 'unknown'}.
Detected technology: ${stack}.
Detected infrastructure: ${infrastructure}.
Cover the following, adapted to that technology:
${guidance || 'State whether the repository has a user-facing UI, record the WCAG 2.2 AA target, and list the checks performed.'}

Record the conformance status as target, partial, or unknown. Do not claim conformance that was not tested.`, result);
            return `<a href="https://github.com/mgifford/ACCESSIBILITY.md" target="_blank" class="action-btn" rel="noopener">📋 View ACCESSIBILITY.md Template</a> ${templateButton(finding, result)} ${promptButton(accessibilityPrompt, 'ACCESSIBILITY.md')} ${createFile('ACCESSIBILITY.md', 'ACCESSIBILITY.md')}`;
        }

        case 'Missing SUSTAINABILITY.md': {
            const sustainabilityPrompt = aiPromptFor(finding, `Create a SUSTAINABILITY.md file for ${repoUrl}. It should:
- State the scope and ownership of sustainability decisions
- Separate local process energy, remote inference energy, GitHub Actions runtime, and GitHub API request counts
- Say that missing data is not zero and that a partial estimate is not a total
- Keep claims evidence-based and avoid a single, unsupported sustainability score
- Include a short pull-request checklist for new dependencies, external scripts, and AI usage

Do not invent measurements, environmental claims, or coefficients.`, result);
            return `<a href="https://github.com/mgifford/SUSTAINABILITY.md" target="_blank" class="action-btn" rel="noopener">📋 View SUSTAINABILITY.md Template</a> ${templateButton(finding, result)} ${promptButton(sustainabilityPrompt, 'SUSTAINABILITY.md')} ${createFile('SUSTAINABILITY.md', 'SUSTAINABILITY.md')}`;
        }

        case 'Missing pull request template': {
            const prPrompt = aiPromptFor(finding, `Create a .github/PULL_REQUEST_TEMPLATE.md for ${repoUrl}. Include what changed, why, testing, accessibility checks, and a short checklist. Keep the starter's TODO markers where a human must add project-specific details.`, result);
            return `${templateButton(finding, result)} ${promptButton(prPrompt, 'pull request template')} ${createFile('.github/PULL_REQUEST_TEMPLATE.md', 'Pull request template')}`;
        }

        case 'Missing issue templates': {
            const issuePrompt = aiPromptFor(finding, `Create issue templates for ${repoUrl}, starting with a bug report at .github/ISSUE_TEMPLATE/bug_report.md. Ask for reproduction steps, expected behavior, environment, and redacted context. Keep the starter's TODO markers.`, result);
            return `${templateButton(finding, result)} ${promptButton(issuePrompt, 'issue templates')} ${createFile('.github/ISSUE_TEMPLATE/bug_report.md', 'Bug report template')}`;
        }

        default:
            return null;
    }
}

function copyToClipboard(text, kind = 'prompt') {
    navigator.clipboard.writeText(text).then(() => {
        const message = kind === 'template'
            ? 'Starter file copied. Review every TODO before committing; no AI was used.'
            : 'Prompt copied to clipboard! Paste it into your AI assistant. It asks for GitHub Flavored Markdown.';
        showInfo(message);
    }).catch(err => {
        console.error('Failed to copy:', err);
    });
}

function displayFindings(findings) {
    const container = document.getElementById('findingsContainer');
    container.innerHTML = '';
    
    if (findings.length === 0) {
        container.innerHTML = '<div class="summary-card"><h3>✅ No issues found!</h3></div>';
        return;
    }
    
    // Group by severity
    const bySeverity = {
        critical: findings.filter(f => f.severity === 'critical'),
        important: findings.filter(f => f.severity === 'important'),
        recommended: findings.filter(f => f.severity === 'recommended'),
        optional: findings.filter(f => f.severity === 'optional')
    };
    
    const severityIcons = {
        critical: '🔴',
        important: '🟡',
        recommended: '🔵',
        optional: '⚪'
    };
    
    for (const [severity, items] of Object.entries(bySeverity)) {
        if (items.length === 0) continue;
        
        const section = document.createElement('div');
        section.className = 'findings-category';
        
        const header = document.createElement('div');
        header.className = 'category-header';
        header.innerHTML = `
            <span style="font-size: 1.5rem">${severityIcons[severity]}</span>
            <h3>${severity.toUpperCase()}</h3>
            <span class="severity-badge severity-${severity}">${items.length} issue${items.length > 1 ? 's' : ''}</span>
        `;
        section.appendChild(header);
        
        items.forEach(finding => {
            const card = createFindingCard(finding);
            section.appendChild(card);
        });
        
        container.appendChild(section);
    }
}

function createFindingCard(finding) {
    const card = document.createElement('div');
    card.className = `finding-card ${finding.severity}`;
    
    const title = document.createElement('div');
    title.className = 'finding-title';
    title.textContent = finding.title;
    
    const meta = document.createElement('div');
    meta.className = 'finding-meta';
    meta.innerHTML = `
        <span>📁 ${finding.category}</span>
        <span>⏱️ ${finding.time_estimate}</span>
        <span>🤖 ${finding.automated ? 'Can automate' : 'Manual'}</span>
        ${finding.requires_write_access ? '<span>🔒 Requires write access</span>' : ''}
    `;
    
    const description = document.createElement('div');
    description.className = 'finding-description';
    const whyLabel = document.createElement('strong');
    whyLabel.textContent = 'Why this matters:';
    description.appendChild(whyLabel);
    description.appendChild(document.createTextNode(` ${finding.why_it_matters || finding.description}`));

    const recommendation = document.createElement('div');
    recommendation.className = 'finding-recommendation';
    const actionLabel = document.createElement('strong');
    actionLabel.textContent = 'Recommended action:';
    recommendation.appendChild(actionLabel);
    recommendation.appendChild(document.createTextNode(` ${finding.recommendation}`));
    
    card.appendChild(title);
    card.appendChild(meta);
    card.appendChild(description);
    card.appendChild(recommendation);
    
    return card;
}

function exportAsJSON() {
    if (!allResults || allResults.length === 0) return;
    
    const exportData = {
        analyzed_at: new Date().toISOString(),
        evidence_schema_version: window.RepositoryEvidence?.SCHEMA_VERSION || null,
        total_analyzed: allResults.length,
        failed_count: analysisStats.failed,
        retained_count: analysisStats.retained || 0,
        total_attempted: analysisStats.total,
        repositories: allResults
    };
    
    const json = JSON.stringify(exportData, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    const filename = allResults.length === 1 
        ? `${allResults[0].repository.replace('/', '-')}-analysis.json`
        : 'batch-analysis.json';
    a.href = url;
    a.download = filename;
    a.click();
    
    URL.revokeObjectURL(url);
}

/**
 * Opt-in shared evidence export. This is a separate action from the existing
 * analysis JSON so private or unknown-visibility repositories are not
 * accidentally included in an interoperability artifact.
 */
function exportEvidenceAsJSON() {
    if (!allResults || allResults.length === 0) return;
    const lib = window.RepositoryEvidence;
    if (!lib) {
        if (evidenceExportStatus) evidenceExportStatus.textContent = 'The shared evidence module is not available. Reload the page and try again.';
        return;
    }
    const bundles = allResults.map((result) => result.evidence).filter((bundle) => bundle && Array.isArray(bundle.observations));
    if (bundles.length === 0) {
        if (evidenceExportStatus) evidenceExportStatus.textContent = 'No shared evidence is available for these results. Run the analysis again to collect it.';
        return;
    }

    let safe;
    try {
        const combined = bundles.length === 1 ? bundles[0] : lib.combineBundles(bundles);
        safe = lib.publicBundle(combined);
    } catch (error) {
        errorLog('Evidence export failed', error);
        if (evidenceExportStatus) evidenceExportStatus.textContent = 'The evidence export could not be assembled. No file was downloaded.';
        return;
    }
    if (!safe) {
        if (evidenceExportStatus) evidenceExportStatus.textContent = 'No public repository evidence was exported. Private or unknown-visibility repositories are left out.';
        return;
    }

    safe.collection = {
        ...(safe.collection || {}),
        export: {
            mode: 'opt-in',
            generated_at: new Date().toISOString(),
            excludes: ['private repositories', 'unknown-visibility repositories', 'authentication credentials', 'full policy documents']
        }
    };

    const blob = new Blob([JSON.stringify(safe, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safe.repositories.length === 1
        ? `${safe.repositories[0].full_name.replace('/', '-')}-repository-evidence.json`
        : 'repository-evidence.json';
    anchor.click();
    URL.revokeObjectURL(url);

    const omitted = allResults.length - safe.repositories.length;
    if (evidenceExportStatus) {
        evidenceExportStatus.textContent = `Exported shared evidence for ${safe.repositories.length} public ${safe.repositories.length === 1 ? 'repository' : 'repositories'}${omitted > 0 ? `; ${omitted} other result${omitted === 1 ? ' was' : 's were'} omitted because it was not public or had no evidence` : ''}.`;
    }
}

function exportAsCSV() {
    if (!allResults || allResults.length === 0) return;
    
    let csv = '';
    
    // Add summary as header comment if there were failures
    if (analysisStats.failed > 0) {
        csv += `# Summary: ${allResults.length} analyzed successfully, ${analysisStats.failed} failed out of ${analysisStats.total} total\n`;
    }
    
    csv += 'Repository,Classification,Maturity,Fork,Critical,Important,Recommended,Optional\n';
    
    allResults.forEach(result => {
        const critical = result.findings.filter(f => f.severity === 'critical').length;
        const important = result.findings.filter(f => f.severity === 'important').length;
        const recommended = result.findings.filter(f => f.severity === 'recommended').length;
        const optional = result.findings.filter(f => f.severity === 'optional').length;
        
        csv += `"${result.repository}","${result.classification}","${result.maturity_level}","${result.is_fork}",${critical},${important},${recommended},${optional}\n`;
    });
    
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = 'repository-analysis.csv';
    a.click();
    
    URL.revokeObjectURL(url);
}

function exportAsMarkdown() {
    if (!allResults || allResults.length === 0) return;
    
    let md = `# Repository Analysis Report\n\n`;
    md += `**Analyzed:** ${new Date().toLocaleString()}\n`;
    md += `**Total Repositories:** ${allResults.length}\n`;
    
    // Add info about failures if any
    if (analysisStats.failed > 0) {
        md += `**⚠️ Note:** ${analysisStats.failed} repositories failed analysis out of ${analysisStats.total} total\n`;
    }
    md += `\n`;
    
    allResults.forEach(result => {
        md += `## ${result.repository}\n\n`;
        md += `- **Classification:** ${result.classification}\n`;
        md += `- **Maturity:** ${result.maturity_level}\n`;
        md += `- **Fork:** ${result.is_fork}\n`;
        if (result.community) {
            const communityLine = window.AnalyzerHelpers?.formatCommunity
                ? window.AnalyzerHelpers.formatCommunity(result.community)
                : '';
            if (communityLine) md += `- **Community:** ${communityLine}\n`;
        }
        md += `\n`;

        if (result.evidence && window.EvidenceView?.markdownEvidence) {
            md += window.EvidenceView.markdownEvidence(result);
        }
        
        if (result.limitations && result.limitations.length > 0) {
            md += `**Limitations:**\n\n`;
            result.limitations.forEach(item => { md += `- ${item}\n`; });
            md += `\n`;
        }

        if (result.findings.length > 0) {
            md += `### Issues (${result.findings.length})\n\n`;
            result.findings.forEach(f => {
                md += `- **${f.title}** (${f.severity}): ${f.recommendation}\n`;
                if (f.why_it_matters) {
                    md += `  - **Why this matters:** ${f.why_it_matters}\n`;
                }
                if (Array.isArray(f.suggested_topics) && f.suggested_topics.length > 0) {
                    md += `  - **Suggested topics:** ${f.suggested_topics.join(', ')}\n`;
                }
            });
            md += `\n`;
        }
    });
    
    md += `---\n*Generated by tune-my-repos*\n`;
    
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = 'repository-analysis.md';
    a.click();
    
    URL.revokeObjectURL(url);
}
