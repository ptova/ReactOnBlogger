/**
 * Runtime configuration shared across services.
 *
 * Loaded once and cached for the lifetime of the page. The config source differs
 * between development and production:
 * - Development: reads from hiddenEnv.json (gitignored) and Vite env vars.
 * - Production: reads from a #HiddenEnv DOM element injected by the Blogger theme.
 */
export interface Config {
    /** URL or path to the internal Blogger HTML page to scrape. */
    MAIN_POST_SOURCE_URL: string;
    /**
     * URL of the deployed Apps Script web app that proxies the Blogger API.
     * Only needed if the external post source is used.
     */
    APPS_SCRIPT_URL: string;
    /**
     * Permalink of the special NO_SHOW post that holds `#author_details_json`
     * (numeric label id → author display name). Empty disables the fetch.
     */
    AUTHOR_MAP_URL: string;
    /**
     * Blogger post id of the author-map post; excluded from the feed.
     * Empty disables id-based exclusion (label `NO_SHOW` still filters).
     */
    AUTHOR_MAP_POST_ID: string;
}

/** Cached config to avoid re-parsing on every getConfig() call. */
let cachedConfig: Config | null = null;

/**
 * Loads the app configuration from the appropriate source.
 *
 * In development (import.meta.env.DEV), the config comes from two places:
 * 1. `hiddenEnv.json` — a gitignored file in the project root containing
 *    secrets like APPS_SCRIPT_URL.
 * 2. Vite env vars (`VITE_*`) — for values that can be committed.
 *
 * In production, the Blogger theme template injects a `<div id="HiddenEnv">`
 * element whose `data-info` attribute contains a JSON string with the config.
 * This avoids exposing secrets in the built JS bundle.
 */
async function loadConfig(): Promise<Config> {
    if (import.meta.env.DEV) {
        const hiddenConfig = await import('../../hiddenEnv.json');
        const file = hiddenConfig.default as unknown as Record<string, string>;
        const envAppsScript = import.meta.env.VITE_APPS_SCRIPT_URL;
        const fileAppsScript = file['APPS_SCRIPT_URL'];
        return {
            MAIN_POST_SOURCE_URL: import.meta.env.VITE_MAIN_POST_SOURCE_URL || 'examplePostSource.html',
            APPS_SCRIPT_URL: envAppsScript || fileAppsScript || '',
            // Prefer a same-origin fixture so offline/`examplePostSource.html`
            // still resolves author chips without hitting the private blog.
            AUTHOR_MAP_URL:
                import.meta.env.VITE_AUTHOR_MAP_URL
                || file['AUTHOR_MAP_URL']
                || 'exampleAuthorMap.html',
            AUTHOR_MAP_POST_ID:
                import.meta.env.VITE_AUTHOR_MAP_POST_ID
                || file['AUTHOR_MAP_POST_ID']
                || '4732512091661955026',
        };
    }

    // Production: parse config from the DOM element injected by Blogger theme.
    const element = document.querySelector('#HiddenEnv') as HTMLElement | null;
    const raw = element?.dataset?.info;
    const parsed: Partial<Config> = raw ? JSON.parse(raw) : {};
    return {
        MAIN_POST_SOURCE_URL: parsed.MAIN_POST_SOURCE_URL ?? '',
        APPS_SCRIPT_URL: parsed.APPS_SCRIPT_URL ?? '',
        // Fall back to the known NO_SHOW permalink when theme HiddenEnv was
        // pasted before these keys existed (same-origin fetch on the live blog).
        AUTHOR_MAP_URL: parsed.AUTHOR_MAP_URL
            || 'https://prova223112.blogspot.com/2026/12/noshow.html',
        AUTHOR_MAP_POST_ID: parsed.AUTHOR_MAP_POST_ID || '4732512091661955026',
    };
}

/**
 * Returns the app configuration, loading it on first call and caching thereafter.
 * Safe to call multiple times from any module — the async load only happens once.
 */
export async function getConfig(): Promise<Config> {
    if (!cachedConfig) {
        cachedConfig = await loadConfig();
    }
    return cachedConfig;
}
