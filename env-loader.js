/**
 * Local development loader for config.js and .env.
 *
 * The published site has no token and no sign-in. config.js is no longer
 * tracked; on localhost (or file://) this loader tries the ignored local
 * config.js, then lets .env override it.
 */

(async function loadEnv() {
    // Development origins: loopback, file://, and .local development hosts.
    // The published GitHub Pages site is https and is not treated as development.
    const hostname = location.hostname;
    const isDevelopment = hostname === 'localhost' ||
                         hostname === '127.0.0.1' ||
                         hostname === '::1' ||
                         hostname === '[::1]' ||
                         hostname.endsWith('.local') ||
                         location.protocol === 'file:';

    function loadScript(src) {
        return new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = () => resolve(true);
            script.onerror = () => resolve(false);
            document.head.appendChild(script);
        });
    }

    if (isDevelopment) {
        // config.js is optional and gitignored. Probe first so a missing file
        // does not produce a failed request in the browser console.
        let hasConfig = false;
        if (location.protocol === 'file:') {
            hasConfig = await loadScript('config.js');
        } else {
            try {
                const probe = await fetch('config.js', { method: 'HEAD', cache: 'no-store' });
                hasConfig = probe.ok;
            } catch {
                hasConfig = false;
            }
            if (hasConfig) await loadScript('config.js');
        }

        // Support an older local config.js that declared a top-level const.
        if (!window.CONFIG && typeof CONFIG !== 'undefined' && CONFIG) {
            window.CONFIG = CONFIG;
        }
        window.CONFIG = window.CONFIG || { GITHUB_TOKEN: '' };
    } else {
        window.CONFIG = window.CONFIG || { GITHUB_TOKEN: '' };
        return;
    }

    try {
        const response = await fetch('.env');
        if (response.ok) {
            const text = await response.text();
            const lines = text.split('\n');

            for (const line of lines) {
                // Skip comments and empty lines.
                if (!line || line.trim().startsWith('#')) continue;

                // Parse KEY=value format.
                const match = line.match(/^([^=]+)=(.*)$/);
                if (match) {
                    const key = match[1].trim();
                    const value = match[2].trim();

                    // Only load GITHUB_TOKEN from .env.
                    if (key === 'GITHUB_TOKEN' && value && value !== 'your_token_here') {
                        // Override the config.js token.
                        window.CONFIG.GITHUB_TOKEN = value;
                        console.log('✓ Loaded GitHub token from .env file');
                    }
                }
            }
        }
    } catch (error) {
        // .env file doesn't exist or couldn't be loaded - that's OK.
        // Fall back to config.js.
        console.log('No .env file found, using config.js');
    }
})();
