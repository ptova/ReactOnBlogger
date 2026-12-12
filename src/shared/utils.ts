/** Day-only bookmark (legacy / date-header fallbacks). */
const SHOWING_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalize an instant to Blogger-level precision: seconds in UTC (`…Z`).
 * Blogger `published` / pager `updated-max` are second-resolution ISO-8601.
 */
export function toShowingInstant(date: Date): string {
    return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Formats a post's `datePublished` for `?showing=`.
 * - Date-only sources stay `YYYY-MM-DD`.
 * - Timed sources become second-precision UTC (`YYYY-MM-DDTHH:mm:ssZ`), matching
 *   Blogger API / JSON-LD resolution.
 */
export function toShowingParam(datePublished: string): string {
    const trimmed = datePublished.trim();
    if (SHOWING_DAY_RE.test(trimmed)) {
        return trimmed;
    }
    // Bare `YYYY-MM-DD…` without a real time component → keep the calendar day.
    if (/^\d{4}-\d{2}-\d{2}(?!T)/.test(trimmed) && !/\d{2}:\d{2}/.test(trimmed)) {
        return trimmed.slice(0, 10);
    }
    const d = new Date(trimmed);
    if (Number.isNaN(d.getTime())) {
        return trimmed;
    }
    return toShowingInstant(d);
}

/**
 * Validates `?showing=`: day (`YYYY-MM-DD`) or instant (ISO-8601, any offset).
 * Instants are normalized to UTC seconds for stable bookmarks.
 */
export function parseShowingParam(raw: string | null | undefined): string | null {
    if (!raw) return null;
    let value = raw.trim();
    try {
        value = decodeURIComponent(value);
    } catch {
        // keep raw
    }
    value = value.replace(' ', 'T');
    if (SHOWING_DAY_RE.test(value)) {
        return value;
    }
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) {
        return null;
    }
    // Reject non-date junk that Date oddly accepts only if it looks ISO-ish.
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
        return null;
    }
    return toShowingInstant(d);
}

export function isShowingDayOnly(showing: string): boolean {
    return SHOWING_DAY_RE.test(showing);
}

/**
 * Blogger `updated-max` is exclusive.
 * - Day bookmark → 00:00 UTC of the next day (include the whole calendar day).
 * - Instant bookmark → one second after the post (Blogger second resolution).
 */
export function showingToUpdatedMax(showing: string): string {
    if (isShowingDayOnly(showing)) {
        const [y, m, d] = showing.split('-').map(Number);
        const next = new Date(Date.UTC(y, m - 1, d + 1, 0, 0, 0));
        return next.toISOString().replace(/\.\d{3}Z$/, '+00:00');
    }
    const ms = new Date(showing).getTime();
    const next = new Date(ms + 1000);
    return next.toISOString().replace(/\.\d{3}Z$/, '+00:00');
}

/**
 * External Apps Script `startDate` cursor for a seek.
 * - Day → end of that UTC day.
 * - Instant → that instant (API accepts full ISO).
 */
export function showingToExternalCursor(showing: string): string {
    if (isShowingDayOnly(showing)) {
        return `${showing}T23:59:59.999Z`;
    }
    return new Date(showing).toISOString();
}

/** Epoch ms for a post date; date-only values use UTC midnight. */
function postPublishedMs(datePublished: string): number | null {
    const trimmed = datePublished.trim();
    if (SHOWING_DAY_RE.test(trimmed)) {
        const [y, m, d] = trimmed.split('-').map(Number);
        return Date.UTC(y, m - 1, d, 0, 0, 0, 0);
    }
    const ms = new Date(trimmed).getTime();
    return Number.isNaN(ms) ? null : ms;
}

/** SPA `?label=` values (trim, drop empties). Supports repeated params for AND. */
export function parseLabelParams(searchParams: URLSearchParams): string[] {
    return searchParams.getAll('label').map((label) => label.trim()).filter(Boolean);
}

/**
 * Blogger search `q` for one or more labels (AND), matching tag links like
 * `q=label:"deviantART"+label:"FAV"` (form-encoded `+` = space between terms).
 */
export function buildBloggerLabelQuery(labels: string[]): string {
    return labels
        .map((label) => label.trim())
        .filter(Boolean)
        .map((label) => `label:"${label.replace(/"/g, '')}"`)
        .join(' ');
}

/** True when `url` is a Blogger label/search request (server already filtered). */
export function isBloggerLabelSearchUrl(url: string | undefined | null): boolean {
    if (!url || !/^https?:\/\//i.test(url)) return false;
    try {
        const parsed = new URL(url);
        if (parsed.pathname.includes('/search/label/')) return true;
        const q = parsed.searchParams.get('q') ?? '';
        return /(?:^|\s)label:/.test(q) || parsed.searchParams.has('label');
    } catch {
        return false;
    }
}

/**
 * Builds a Blogger `/search` URL for label filter and/or `updated-max` seek.
 * Relative/local sample paths cannot be rewritten and are returned unchanged.
 */
export function buildInternalSearchUrl(
    baseUrl: string,
    opts: { labels?: string[]; showing?: string | null } = {},
): string {
    if (!/^https?:\/\//i.test(baseUrl)) {
        return baseUrl;
    }

    const labels = (opts.labels ?? []).map((label) => label.trim()).filter(Boolean);
    const showing = opts.showing ?? null;
    if (labels.length === 0 && !showing) {
        return baseUrl;
    }

    const url = new URL(baseUrl);
    // Always use /search for filtered views (homepage ignores q=).
    if (url.pathname === '/' || url.pathname === '' || !url.pathname.includes('/search')) {
        url.pathname = '/search';
    }
    // Drop leftover homepage-only params before applying label/seek filters.
    url.search = '';
    if (labels.length > 0) {
        url.searchParams.set('q', buildBloggerLabelQuery(labels));
        url.searchParams.set('by-date', 'true');
    }
    url.searchParams.set('max-results', '20');
    if (showing) {
        url.searchParams.set('updated-max', showingToUpdatedMax(showing));
    }
    return url.toString();
}

/** Keep posts that include every requested label (AND). */
export function filterPostsByLabels<T extends { labels: string[] }>(
    posts: T[],
    labels: string[],
): T[] {
    const required = labels.map((label) => label.trim()).filter(Boolean);
    if (required.length === 0) return posts;
    return posts.filter((post) => required.every((label) => post.labels.includes(label)));
}

/**
 * Builds a Blogger list/search URL that starts at `showing` via `updated-max`.
 * Relative/local sample paths cannot seek server-side and are returned unchanged.
 */
export function buildInternalUrlWithShowing(baseUrl: string, showing: string): string {
    return buildInternalSearchUrl(baseUrl, { showing });
}

/**
 * Index of the post to land on for a `?showing=` bookmark.
 * Prefers an exact match (same day, or same UTC second); otherwise the first
 * post on or before the bookmark (list is newest-first). Returns -1 if none.
 */
export function findShowingIndex(
    posts: { datePublished: string }[],
    showing: string,
): number {
    if (isShowingDayOnly(showing)) {
        const exact = posts.findIndex((p) => toShowingParam(p.datePublished).slice(0, 10) === showing);
        if (exact >= 0) return exact;
        return posts.findIndex((p) => {
            const day = toShowingParam(p.datePublished).slice(0, 10);
            return SHOWING_DAY_RE.test(day) && day <= showing;
        });
    }

    const targetMs = new Date(showing).getTime();
    if (Number.isNaN(targetMs)) return -1;
    const targetSec = Math.floor(targetMs / 1000);

    const exact = posts.findIndex((p) => {
        const ms = postPublishedMs(p.datePublished);
        return ms != null && Math.floor(ms / 1000) === targetSec;
    });
    if (exact >= 0) return exact;

    return posts.findIndex((p) => {
        const ms = postPublishedMs(p.datePublished);
        return ms != null && ms <= targetMs;
    });
}
