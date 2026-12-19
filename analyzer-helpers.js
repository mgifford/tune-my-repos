/**
 * Pure helpers shared by the analyzer and the UI.
 *
 * These functions do not touch the network or the DOM, so they can be unit
 * tested in Node and used unchanged in the browser. Keep them deterministic:
 * the same repository files and README text must always produce the same
 * suggestions and ordering.
 */

(function (root, factory) {
  const helpers = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = helpers;
  } else {
    root.AnalyzerHelpers = helpers;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Shown in every "Copy AI Prompt" so generated files are valid on GitHub.
  const GITHUB_MARKDOWN_INSTRUCTION = [
    'Output format: GitHub Flavored Markdown (GFM).',
    'Start with one level-1 heading (# Title), use ## and ### for sections, and use Markdown links, lists, and tables.',
    'Use fenced code blocks with a language tag only for literal code samples.',
    'Do not wrap the entire answer in a code fence and do not return HTML unless Markdown cannot express the content.',
    'Return only the finished file content, ready to paste into a GitHub file editor.'
  ].join(' ');

  function normaliseFiles(files) {
    if (!files) return [];
    const values = typeof files[Symbol.iterator] === 'function' ? Array.from(files) : [];
    return values.map((value) => String(value).replace(/\\/g, '/').toLowerCase());
  }

  function hasFile(files, pattern) {
    return files.some((file) => pattern.test(file));
  }

  // Detection is deliberately filename-based: the analyzer already has the
  // repository tree, and this avoids spending GitHub API requests reading
  // package manifests. It is a hint for tailoring the recommendation, not a
  // claim about how the application is built.
  function detectAccessibilityContext(files, repoData = {}) {
    const fileList = normaliseFiles(files);
    const stack = [];
    const infrastructure = [];
    const addStack = (name) => { if (!stack.includes(name)) stack.push(name); };
    const addInfra = (name) => { if (!infrastructure.includes(name)) infrastructure.push(name); };

    const hasHtml = fileList.some((file) => /\.html?$/.test(file));
    const hasDocs = hasFile(fileList, /(^|\/)(docs?|documentation)\//);
    const hasMarkdown = fileList.some((file) => /\.(md|mdx|rst)$/.test(file));
    const hasManifest = hasFile(fileList, /(^|\/)(package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|composer\.json|Gemfile)$/);
    const hasCli = hasFile(fileList, /^(bin|cmd|cli)\//) ||
      hasFile(fileList, /(^|\/)__main__\.py$/) ||
      hasFile(fileList, /(^|\/)bin\//);

    // Frameworks and platforms, identified only from files that are present.
    const frameworks = [
      [/next\.config\./, 'Next.js'],
      [/nuxt\.config\./, 'Nuxt'],
      [/vite\.config\./, 'Vite'],
      [/angular\.json$/, 'Angular'],
      [/svelte\.config\./, 'SvelteKit'],
      [/astro\.config\./, 'Astro'],
      [/gatsby-config\./, 'Gatsby'],
      [/remix\.config\./, 'Remix'],
      [/docusaurus\.config\./, 'Docusaurus'],
      [/mkdocs\.ya?ml$/, 'MkDocs'],
      [/hugo\.(toml|ya?ml)$/, 'Hugo'],
      [/(^|\/)_config\.yml$/, 'Jekyll'],
      [/(^|\/)manage\.py$/, 'Django'],
      [/(^|\/).*\.info\.yml$/, 'Drupal'],
      [/(^|\/)wp-config\.php$/, 'WordPress']
    ];
    for (const [pattern, name] of frameworks) {
      if (hasFile(fileList, pattern)) addStack(name);
    }

    if (hasFile(fileList, /(^|\/)package\.json$/)) addStack('JavaScript/Node.js');
    if (hasFile(fileList, /(^|\/)tsconfig\.json$/)) addStack('TypeScript');
    if (hasFile(fileList, /(^|\/)pyproject\.toml$/) || hasFile(fileList, /(^|\/)requirements\.txt$/)) addStack('Python');
    if (hasFile(fileList, /(^|\/)Cargo\.toml$/)) addStack('Rust');
    if (hasFile(fileList, /(^|\/)go\.mod$/)) addStack('Go');
    if (hasFile(fileList, /(^|\/)composer\.json$/)) addStack('PHP/Composer');
    if (hasFile(fileList, /(^|\/)Gemfile$/)) addStack('Ruby');
    if (hasFile(fileList, /(^|\/)Dockerfile$/) || hasFile(fileList, /(^|\/)docker-compose\.ya?ml$/)) addInfra('Docker');
    if (hasFile(fileList, /^\.github\/workflows\//)) addInfra('GitHub Actions');

    const homepage = typeof repoData.homepage === 'string' ? repoData.homepage.toLowerCase() : '';
    if (homepage.includes('github.io')) addInfra('GitHub Pages');
    if (hasFile(fileList, /(^|\/)CNAME$/)) addInfra('custom domain');
    if (hasFile(fileList, /(^|\/)netlify\.toml$/)) addInfra('Netlify');
    if (hasFile(fileList, /(^|\/)vercel\.json$/)) addInfra('Vercel');

    const hasWebUi = hasHtml || Boolean(stack.find((name) =>
      ['Next.js', 'Nuxt', 'Vite', 'Angular', 'SvelteKit', 'Astro', 'Gatsby', 'Remix', 'Docusaurus', 'Drupal', 'WordPress', 'Django'].includes(name)
    ));

    let applicability = 'unknown';
    if (hasWebUi) applicability = 'web-ui';
    else if (hasCli) applicability = 'cli';
    else if (hasDocs && hasMarkdown && !hasManifest) applicability = 'docs-site';
    else if (hasManifest) applicability = 'library';
    else if (hasMarkdown) applicability = 'docs-site';

    const guidance = {
      'web-ui': [
        'Record the WCAG 2.2 AA target, scope, and conformance status (target, partial, or unknown) rather than claiming conformance.',
        'Document keyboard-only operation, visible focus, zoom/reflow at 200%, screen-reader checks, and light/dark/forced-colors review.',
        'Add an automated accessibility check for the rendered pages and list any manual checks that remain.'
      ],
      'docs-site': [
        'Document heading order, meaningful link text, alt text for diagrams, and header cells for data tables.',
        'Check the rendered documentation site at 200% zoom and with a screen reader, not only the Markdown source.',
        'State which pages are in scope and which generated or third-party content is not.'
      ],
      cli: [
        'Document plain-text output, error-message clarity, and whether color is optional rather than the only signal.',
        'State that there is no browser UI, so WCAG 2.2 AA applies only to documentation and any generated HTML.',
        'List the terminal and screen-reader combinations that were tested.'
      ],
      library: [
        'Document accessibility expectations for the library documentation and any example UI it ships.',
        'State whether the library renders user-facing markup and, if so, which WCAG criteria that markup can affect.',
        'Keep the conformance status honest: target or unknown unless it was actually tested.'
      ],
      unknown: [
        'State whether this repository has any user-facing UI. If it does, document the WCAG 2.2 AA target and the checks performed.',
        'If there is no UI, say so explicitly instead of leaving the applicability unclear.'
      ]
    };

    return {
      applicability,
      stack,
      infrastructure,
      guidance: guidance[applicability] || guidance.unknown
    };
  }

  // Canonical GitHub topic names. Each pattern is matched against cleaned
  // README text; the topic is suggested only when the pattern actually occurs.
  const TOPIC_RULES = [
    { topic: 'accessibility', weight: 2, pattern: /\baccessib(?:le|ility)\b|\ba11y\b|\bscreen[\s-]?reader\b/g },
    { topic: 'wcag', weight: 3, pattern: /\bwcag(?:\s*2(?:\.\d)?)?\b/g },
    { topic: 'github-actions', weight: 2, pattern: /\bgithub actions\b/g },
    { topic: 'github-pages', weight: 2, pattern: /\bgithub pages\b|\bgithub\.io\b/g },
    { topic: 'javascript', pattern: /\bjavascript\b|\bjs\b/g },
    { topic: 'typescript', pattern: /\btypescript\b/g },
    { topic: 'nodejs', pattern: /\bnode(?:\.js|js)\b/g },
    { topic: 'python', pattern: /\bpython\b/g },
    { topic: 'django', pattern: /\bdjango\b/g },
    { topic: 'rust', pattern: /\brust\b|\bcargo\b/g },
    { topic: 'golang', pattern: /\bgolang\b/g },
    { topic: 'php', pattern: /\bphp\b/g },
    { topic: 'drupal', pattern: /\bdrupal\b/g },
    { topic: 'wordpress', pattern: /\bwordpress\b/g },
    { topic: 'react', pattern: /\breact\b/g },
    { topic: 'vue', pattern: /\bvue(?:\.js)?\b/g },
    { topic: 'svelte', pattern: /\bsvelte(?:kit)?\b/g },
    { topic: 'angular', pattern: /\bangular\b/g },
    { topic: 'nextjs', pattern: /\bnext\.js\b/g },
    { topic: 'nuxt', pattern: /\bnuxt\b/g },
    { topic: 'astro', pattern: /\bastro\b/g },
    { topic: 'tailwindcss', pattern: /\btailwind(?:css)?\b/g },
    { topic: 'css', pattern: /\bcss\b/g },
    { topic: 'html', pattern: /\bhtml\b/g },
    { topic: 'markdown', pattern: /\bmarkdown\b/g },
    { topic: 'documentation', pattern: /\bdocumentation\b|\bdocs\b/g },
    { topic: 'cli', pattern: /\bcommand[\s-]?line\b|\bcli\b|\bterminal\b/g },
    { topic: 'api', pattern: /\bapi\b/g },
    { topic: 'graphql', pattern: /\bgraphql\b/g },
    { topic: 'docker', pattern: /\bdocker\b|\bcontainer\b/g },
    { topic: 'kubernetes', pattern: /\bkubernetes\b|\bk8s\b/g },
    { topic: 'security', weight: 2, pattern: /\bsecurity\b|\bvulnerabilit(?:y|ies)\b/g },
    { topic: 'supply-chain', weight: 2, pattern: /\bsupply[\s-]?chain\b/g },
    { topic: 'dependabot', pattern: /\bdependabot\b/g },
    { topic: 'open-source', pattern: /\bopen[\s-]?source\b/g },
    { topic: 'ospo', weight: 2, pattern: /\bospo\b|\bopen source program office\b/g },
    { topic: 'sustainability', weight: 2, pattern: /\bsustainab(?:le|ility)\b/g },
    { topic: 'carbon', weight: 2, pattern: /\bcarbon\b|\bemissions?\b/g },
    { topic: 'green-software', weight: 2, pattern: /\bgreen software\b|\benergy[\s-]?efficien(?:t|cy)\b/g },
    { topic: 'testing', pattern: /\bunit tests?\b|\btest suite\b|\btesting\b/g },
    { topic: 'playwright', pattern: /\bplaywright\b/g },
    { topic: 'axe-core', pattern: /\baxe-core\b|\baxe core\b/g },
    { topic: 'design-system', pattern: /\bdesign system\b/g },
    { topic: 'i18n', pattern: /\binternationali[sz]ation\b|\bi18n\b|\blocali[sz]ation\b/g },
    { topic: 'privacy', pattern: /\bprivacy\b/g },
    { topic: 'seo', pattern: /\bseo\b|\bsearch engine optimization\b/g },
    { topic: 'pwa', pattern: /\bprogressive web app\b|\bpwa\b/g },
    { topic: 'static-site', pattern: /\bstatic site\b|\bstatic-site\b/g },
    { topic: 'jamstack', pattern: /\bjamstack\b/g }
  ];

  function cleanReadme(text) {
    return String(text)
      // Fenced code blocks and inline code are not evidence of the project's topic.
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/~~~[\s\S]*?~~~/g, ' ')
      .replace(/`[^`]*`/g, ' ')
      // URLs, images, and HTML tags add noise without adding topic signal.
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function normaliseTopic(topic) {
    return String(topic)
      .trim()
      .toLowerCase()
      .replace(/^#/, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 35);
  }

  /**
   * Suggest GitHub topics from README keywords.
   * @param {string} readmeText - raw README text (untrusted)
   * @param {string[]} existingTopics - topics already set on the repository
   * @param {object} repoData - optional repository metadata
   * @returns {string[]} up to five canonical topic names, most frequent first
   */
  function suggestTopicsFromReadme(readmeText, existingTopics = [], repoData = {}) {
    if (typeof readmeText !== 'string' || readmeText.trim() === '') return [];
    const text = cleanReadme(readmeText);
    const excluded = new Set(
      (Array.isArray(existingTopics) ? existingTopics : [])
        .map(normaliseTopic)
        .filter(Boolean)
    );
    const scored = [];
    for (const rule of TOPIC_RULES) {
      if (excluded.has(rule.topic)) continue;
      const matches = text.match(rule.pattern);
      if (matches && matches.length > 0) {
        scored.push({ topic: rule.topic, count: matches.length * (rule.weight || 1) });
      }
    }
    // Use the repository language as a tie-breaker only when the README did
    // not already provide an explicit technology keyword.
    if (typeof repoData.language === 'string') {
      const languageTopic = normaliseTopic(repoData.language);
      const knownLanguage = TOPIC_RULES.some((rule) => rule.topic === languageTopic);
      if (knownLanguage && !excluded.has(languageTopic) && !scored.some((item) => item.topic === languageTopic)) {
        scored.push({ topic: languageTopic, count: 1 });
      }
    }
    return scored
      .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic))
      .slice(0, 5)
      .map((item) => item.topic);
  }

  function formatCommunity(community) {
    if (!community) return '';
    const parts = [];
    const add = (key, singular, plural) => {
      const value = community[key];
      if (Number.isFinite(value)) {
        parts.push(`${value.toLocaleString('en-US')} ${value === 1 ? singular : plural}`);
      }
    };
    add('contributors', 'contributor', 'contributors');
    add('stars', 'star', 'stars');
    add('forks', 'fork', 'forks');
    add('watchers', 'watcher', 'watchers');
    return parts.length > 0
      ? `Adoption context: ${parts.join(' · ')}. Not a maturity score.`
      : '';
  }

  function decodeEntities(value) {
    return String(value)
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#0*39;|&apos;/gi, "'")
      .replace(/&nbsp;/gi, ' ');
  }

  function parseAttributes(tag) {
    const attributes = {};
    const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let match;
    while ((match = pattern.exec(tag))) {
      attributes[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
    }
    return attributes;
  }

  function stripTags(value) {
    return decodeEntities(String(value).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  }

  /**
   * Read indexable metadata from a deployed page without a DOM dependency.
   * This is intentionally a head/metadata inspection, not an SEO audit or a
   * ranking estimate. It returns facts; seoAeoFindings() turns them into
   * recommendations.
   */
  function analyzePageMetadata(html, pageUrl = '') {
    const source = String(html || '');
    const titleMatch = source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripTags(titleMatch[1]) : '';

    const meta = {};
    for (const tag of source.match(/<meta\b[^>]*>/gi) || []) {
      const attributes = parseAttributes(tag);
      const key = (attributes.name || attributes.property || attributes['http-equiv'] || '').toLowerCase();
      if (key && attributes.content !== undefined && !(key in meta)) {
        meta[key] = attributes.content;
      }
    }

    const links = [];
    for (const tag of source.match(/<link\b[^>]*>/gi) || []) {
      const attributes = parseAttributes(tag);
      links.push({
        rel: (attributes.rel || '').toLowerCase().split(/\s+/).filter(Boolean),
        href: attributes.href || '',
        type: (attributes.type || '').toLowerCase(),
        sizes: attributes.sizes || ''
      });
    }

    const htmlTag = (source.match(/<html\b[^>]*>/i) || [''])[0];
    const lang = (parseAttributes(htmlTag).lang || '').trim();
    const h1Count = (source.match(/<h1\b[^>]*>/gi) || []).length;
    const h2Count = (source.match(/<h2\b[^>]*>/gi) || []).length;

    const structuredDataTypes = [];
    let jsonLdCount = 0;
    let invalidJsonLd = 0;
    const jsonLdPattern = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let jsonLdMatch;
    while ((jsonLdMatch = jsonLdPattern.exec(source))) {
      jsonLdCount += 1;
      try {
        const parsed = JSON.parse(jsonLdMatch[1].trim());
        const stringified = JSON.stringify(parsed);
        for (const typeMatch of stringified.matchAll(/"@type"\s*:\s*"([^"]+)"/g)) {
          if (!structuredDataTypes.includes(typeMatch[1])) structuredDataTypes.push(typeMatch[1]);
        }
      } catch {
        invalidJsonLd += 1;
      }
    }

    const iconLinks = links.filter((link) =>
      link.rel.includes('icon') || link.rel.includes('apple-touch-icon')
    );
    const svgIcon = iconLinks.some((link) =>
      link.type === 'image/svg+xml' || /\.svg(?:[?#]|$)/i.test(link.href)
    );
    const appleTouchIcon = iconLinks.some((link) => link.rel.includes('apple-touch-icon'));
    const manifest = links.some((link) => link.rel.includes('manifest'));
    const canonical = (links.find((link) => link.rel.includes('canonical')) || {}).href || '';
    const robots = String(meta.robots || meta.googlebot || '').toLowerCase();

    return {
      url: pageUrl,
      title,
      description: (meta.description || '').trim(),
      canonical,
      lang,
      viewport: (meta.viewport || '').trim(),
      robots,
      noindex: /\bnoindex\b/.test(robots),
      themeColor: meta['theme-color'] || '',
      openGraph: {
        title: meta['og:title'] || '',
        description: meta['og:description'] || '',
        image: meta['og:image'] || '',
        url: meta['og:url'] || ''
      },
      twitter: {
        card: meta['twitter:card'] || '',
        title: meta['twitter:title'] || ''
      },
      hasIcon: iconLinks.length > 0,
      hasSvgIcon: svgIcon,
      hasAppleTouchIcon: appleTouchIcon,
      hasManifest: manifest,
      h1Count,
      h2Count,
      jsonLdCount,
      invalidJsonLd,
      structuredDataTypes
    };
  }

  function seoAeoFindings(metadata, pageUrl) {
    if (!metadata) return [];
    const findings = [];
    const add = (title, severity, description, why, recommendation, timeEstimate, evidence) => {
      findings.push({
        category: 'seo',
        severity,
        title,
        description,
        why_it_matters: why,
        recommendation,
        evidence: [pageUrl, ...(evidence || [])],
        automated: false,
        time_estimate: timeEstimate,
        requires_write_access: true
      });
    };

    if (!metadata.title) {
      add('Missing page title', 'important',
        'The deployed page has no non-empty <title> element.',
        'The title is the main search-result label and the browser-tab label; without it the page is harder to identify and cite.',
        'Add a unique, descriptive <title> to the page, ideally in the form “Page — Site”.',
        '15–45 minutes');
    }

    if (!metadata.description) {
      add('Missing meta description', 'recommended',
        'The page has no non-empty <meta name="description">.',
        'A concise description can be used as the search-result snippet and as a short answer-engine summary.',
        'Add a one- or two-sentence <meta name="description"> that states what the page offers. Do not stuff keywords.',
        '15–45 minutes');
    }

    if (!metadata.canonical) {
      add('Missing canonical URL', 'recommended',
        'The page has no <link rel="canonical">.',
        'A canonical URL helps search engines and answer engines attribute the page to one stable address, especially when the site is served from both a custom domain and github.io.',
        'Add <link rel="canonical" href="https://…/"> with the preferred public URL.',
        '15–45 minutes');
    }

    if (!metadata.lang) {
      add('Missing html lang attribute', 'important',
        'The <html> element has no lang attribute.',
        'Search engines and screen readers use the document language; without it, pronunciation and language targeting are less reliable.',
        'Add lang="en" (or the correct language) to <html>.',
        '15–45 minutes');
    }

    if (!metadata.viewport) {
      add('Missing mobile viewport meta tag', 'important',
        'The page has no viewport meta tag.',
        'Without a viewport tag, mobile browsers may render a desktop-width page and shrink the text, which hurts readability and mobile search experience.',
        'Add <meta name="viewport" content="width=device-width, initial-scale=1">.',
        '15–45 minutes');
    }

    if (metadata.noindex) {
      add('Page is marked noindex', 'important',
        'The robots meta tag contains noindex.',
        'A noindex page is deliberately excluded from search results; that may be intended, but it defeats discoverability if it is accidental.',
        'Remove noindex unless the page is intentionally excluded from search. If it is intentional, document why.',
        '15–45 minutes');
    }

    if (!metadata.hasIcon) {
      add('Missing favicon', 'recommended',
        'No icon link was found on the page.',
        'A favicon makes the tab, bookmark, and search result easier to recognise; without one, browsers show a generic page icon.',
        'Add an SVG favicon with a PNG/ICO fallback and an apple-touch-icon, then link them from the page head.',
        '15–45 minutes');
    } else if (!metadata.hasSvgIcon) {
      add('Missing SVG favicon', 'recommended',
        'An icon is present, but no SVG favicon was found.',
        'An SVG favicon stays sharp at every size and is a single small file; a raster-only icon can look blurry in tabs and bookmarks.',
        'Add <link rel="icon" type="image/svg+xml" href="/favicon.svg"> and keep a PNG or ICO fallback.',
        '15–45 minutes');
    }

    if (!metadata.openGraph.title && !metadata.openGraph.description) {
      add('Missing Open Graph metadata', 'optional',
        'The page has no og:title or og:description metadata.',
        'Open Graph tags control the title and summary shown when the page is shared in chat apps and social feeds.',
        'Add og:title, og:description, og:type, and og:url; add og:image when a suitable image exists.',
        '15–45 minutes');
    }

    if (metadata.jsonLdCount === 0) {
      add('Missing structured data (JSON-LD)', 'recommended',
        'No application/ld+json block was found.',
        'Structured data helps search and answer engines understand the page entity. It is not a ranking guarantee, and the appropriate type depends on the page.',
        'Add JSON-LD for the page type (for example WebSite, Organization, SoftwareApplication, or FAQPage). Keep it consistent with the visible content.',
        '1–3 hours');
    } else if (metadata.invalidJsonLd > 0) {
      add('Invalid JSON-LD', 'recommended',
        `${metadata.invalidJsonLd} JSON-LD block(s) could not be parsed.`,
        'Invalid structured data is ignored and can hide otherwise useful metadata.',
        'Validate the JSON-LD with the Schema Markup Validator and fix the parse error.',
        '15–45 minutes');
    }

    if (metadata.h1Count === 0) {
      add('Missing page H1', 'recommended',
        'No <h1> element was found.',
        'A single clear H1 gives readers and search engines the page’s main topic.',
        'Add one H1 that states the page purpose; use H2/H3 for sections.',
        '15–45 minutes');
    } else if (metadata.h1Count > 1) {
      add('Multiple H1 headings', 'optional',
        `${metadata.h1Count} <h1> elements were found.`,
        'Multiple top-level headings can make the page outline ambiguous for readers and machines.',
        'Use one H1 for the page topic and demote the others to H2.',
        '15–45 minutes');
    }

    return findings;
  }

  function analyzeRobotsTxt(text, url = '') {
    const source = String(text || '');
    const lines = source.split(/\r?\n/);
    const sitemapUrls = [];
    let groupIsWildcard = false;
    let disallowAll = false;
    let allowAll = false;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const separator = line.indexOf(':');
      if (separator < 0) continue;
      const key = line.slice(0, separator).trim().toLowerCase();
      const value = line.slice(separator + 1).trim();
      if (key === 'user-agent') {
        groupIsWildcard = value === '*';
      } else if (key === 'disallow' && groupIsWildcard && value === '/') {
        disallowAll = true;
      } else if (key === 'allow' && groupIsWildcard && value === '/') {
        allowAll = true;
      } else if (key === 'sitemap' && value) {
        sitemapUrls.push(value);
      }
    }

    return {
      url,
      present: true,
      disallowAll,
      allowAll,
      sitemapUrls,
      hasSitemap: sitemapUrls.length > 0,
      lineCount: lines.length
    };
  }

  function analyzeSitemapXml(text, url = '') {
    const source = String(text || '');
    const urlCount = (source.match(/<loc>\s*[^<]+<\/loc>/gi) || []).length;
    return {
      url,
      present: true,
      valid: /<urlset\b/i.test(source) || /<sitemapindex\b/i.test(source),
      urlCount,
      hasUrls: urlCount > 0
    };
  }

  function siteFileFindings({ robots, sitemap } = {}, pageUrl, urls = {}) {
    const findings = [];
    const add = (title, severity, description, why, recommendation, evidence, timeEstimate = '15–45 minutes') => {
      findings.push({
        category: 'seo',
        severity,
        title,
        description,
        why_it_matters: why,
        recommendation,
        evidence: [pageUrl, ...(evidence || [])].filter(Boolean),
        automated: false,
        time_estimate: timeEstimate,
        requires_write_access: true
      });
    };

    if (robots === null) {
      add('Missing robots.txt', 'recommended',
        'No robots.txt was found at the site root.',
        'robots.txt is the standard place to state crawl rules and point crawlers at the sitemap.',
        'Add robots.txt at the site root with a Sitemap: line and only the crawl rules that are actually needed.',
        [urls.robotsUrl]);
    } else if (robots && robots.disallowAll) {
      add('robots.txt blocks all crawling', 'important',
        'robots.txt has a wildcard User-agent group with Disallow: /.',
        'A wildcard Disallow: / asks every crawler to stay out; that may be intentional, but it defeats search discoverability if it is accidental.',
        'Remove the wildcard Disallow: / unless the site is intentionally excluded. If it is intentional, document why.',
        [urls.robotsUrl]);
    } else if (robots && !robots.hasSitemap) {
      add('robots.txt does not reference a sitemap', 'optional',
        'robots.txt has no Sitemap: line.',
        'A Sitemap: line helps crawlers find the sitemap without guessing the URL.',
        'Add a Sitemap: line with the absolute sitemap URL.',
        [urls.robotsUrl]);
    }

    if (sitemap === null) {
      add('Missing sitemap.xml', 'recommended',
        'No sitemap.xml was found at the checked site paths.',
        'A sitemap lists the canonical URLs so crawlers can discover pages that are not linked from the homepage.',
        'Add sitemap.xml with canonical, absolute URLs and reference it from robots.txt.',
        [urls.sitemapUrl]);
    } else if (sitemap && !sitemap.valid) {
      add('Invalid sitemap.xml', 'recommended',
        'The sitemap does not contain a urlset or sitemapindex element.',
        'An invalid sitemap is ignored, so its URLs are not discovered through it.',
        'Use a valid sitemap format with a urlset (or sitemapindex) root, and validate it.',
        [urls.sitemapUrl]);
    } else if (sitemap && !sitemap.hasUrls) {
      add('Sitemap has no URLs', 'recommended',
        'The sitemap contains no <loc> entries.',
        'An empty sitemap does not help crawlers discover anything.',
        'Add canonical page URLs or remove the empty sitemap until it has content.',
        [urls.sitemapUrl]);
    }

    return findings;
  }

  function timestamp(value) {
    if (!value) return 0;
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : 0;
  }

  /**
   * Sort repository results for display.
   * @param {object[]} results
   * @param {'updated'|'name'|'maturity'|'findings'|'community'} mode
   */
  function sortResults(results, mode = 'updated') {
    const list = Array.isArray(results) ? [...results] : [];
    const byName = (a, b) => String(a.repository || '').toLowerCase()
      .localeCompare(String(b.repository || '').toLowerCase());

    if (mode === 'name') return list.sort(byName);

    if (mode === 'maturity') {
      const order = { low: 0, medium: 1, high: 2 };
      return list.sort((a, b) => {
        const difference = (order[a.maturity_level] ?? 3) - (order[b.maturity_level] ?? 3);
        return difference || byName(a, b);
      });
    }

    if (mode === 'findings') {
      return list.sort((a, b) => {
        const difference = (b.findings || []).length - (a.findings || []).length;
        return difference || byName(a, b);
      });
    }

    // Community reach is adoption context, not a maturity score. Use a
    // transparent lexicographic order rather than inventing a weighted
    // composite: contributors (when measured), then stars, forks, watchers,
    // then recency. Missing values sort last.
    if (mode === 'community') {
      const value = (item, key) => {
        const number = item?.community?.[key];
        return Number.isFinite(number) ? number : -1;
      };
      return list.sort((a, b) => {
        return value(b, 'contributors') - value(a, 'contributors') ||
          value(b, 'stars') - value(a, 'stars') ||
          value(b, 'forks') - value(a, 'forks') ||
          value(b, 'watchers') - value(a, 'watchers') ||
          timestamp(b.pushed_at || b.updated_at) - timestamp(a.pushed_at || a.updated_at) ||
          byName(a, b);
      });
    }

    // Default: most recently pushed first. Fall back to updated_at for
    // repositories or cached entries that do not have pushed_at.
    return list.sort((a, b) => {
      const difference = timestamp(b.pushed_at || b.updated_at) - timestamp(a.pushed_at || a.updated_at);
      return difference || byName(a, b);
    });
  }

  return {
    GITHUB_MARKDOWN_INSTRUCTION,
    detectAccessibilityContext,
    suggestTopicsFromReadme,
    sortResults,
    formatCommunity,
    analyzePageMetadata,
    seoAeoFindings,
    analyzeRobotsTxt,
    analyzeSitemapXml,
    siteFileFindings
  };
});
