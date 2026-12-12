import type { Post } from '../types/Post.ts';
import { getConfig } from '../shared/config.ts';

/** Label used on the special site-meta post (also excluded from the feed). */
export const AUTHOR_MAP_META_LABEL = 'NO_SHOW';

const DIGIT_KEY = /^\d+$/;
const parser = new DOMParser();

export interface AuthorEntry {
    label: string;
    name: string;
    count?: number;
    latest?: string;
}

export interface NavEntry {
    title: string;
    labels: string[];
    count?: number;
}

export interface SiteNav {
    fav: NavEntry[];
    new: NavEntry[];
    type: NavEntry[];
}

export interface SiteMeta {
    updated?: string;
    authors: AuthorEntry[];
    nav: SiteNav;
}

const EMPTY_NAV: SiteNav = { fav: [], new: [], type: [] };
const EMPTY_META: SiteMeta = { authors: [], nav: EMPTY_NAV };

/** Module-level cache so the meta post is fetched once per page load. */
let cachedMeta: SiteMeta | null = null;
let loadPromise: Promise<SiteMeta> | null = null;

function asFiniteNumber(value: unknown): number | undefined {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '') {
        const n = Number(value);
        if (Number.isFinite(n)) return n;
    }
    return undefined;
}

function parseAuthorEntry(raw: unknown): AuthorEntry | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const row = raw as Record<string, unknown>;
    const label = typeof row.label === 'string' ? row.label.trim() : '';
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!label || !name) return null;
    const entry: AuthorEntry = { label, name };
    const count = asFiniteNumber(row.count);
    if (count !== undefined) entry.count = count;
    if (typeof row.latest === 'string' && row.latest.trim()) entry.latest = row.latest.trim();
    return entry;
}

function parseNavEntry(raw: unknown): NavEntry | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const row = raw as Record<string, unknown>;
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const labels = Array.isArray(row.labels)
        ? row.labels
            .filter((label): label is string => typeof label === 'string')
            .map((label) => label.trim())
            .filter(Boolean)
        : [];
    if (!title || labels.length === 0) return null;
    const entry: NavEntry = { title, labels };
    const count = asFiniteNumber(row.count);
    if (count !== undefined) entry.count = count;
    return entry;
}

function parseNavSection(raw: unknown): NavEntry[] {
    if (!Array.isArray(raw)) return [];
    return raw.map(parseNavEntry).filter((entry): entry is NavEntry => entry != null);
}

/**
 * Legacy flat map: `{ "61": "SomeAuthor", "updated": "…" }`.
 * Digit keys become author entries; everything else is ignored.
 */
export function authorsFromFlatJson(raw: Record<string, unknown>): AuthorEntry[] {
    const out: AuthorEntry[] = [];
    for (const [key, value] of Object.entries(raw)) {
        if (!DIGIT_KEY.test(key)) continue;
        if (typeof value !== 'string') continue;
        const name = value.trim();
        if (!name) continue;
        out.push({ label: key, name });
    }
    return out;
}

/** Builds the PostCard lookup map from structured author rows. */
export function authorsToMap(authors: AuthorEntry[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const author of authors) {
        out[author.label] = author.name;
    }
    return out;
}

/**
 * @deprecated Prefer `authorsToMap(parseSiteMetaFromJson(...).authors)`.
 * Kept for tests that still exercise the flat-object path.
 */
export function authorMapFromJson(raw: unknown): Record<string, string> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return authorsToMap(authorsFromFlatJson(raw as Record<string, unknown>));
}

/**
 * Parses the NO_SHOW JSON document into site meta.
 * Supports structured `{ authors, nav }` and legacy flat `{ "61": "Name" }`.
 */
export function parseSiteMetaFromJson(raw: unknown): SiteMeta {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...EMPTY_META };

    const doc = raw as Record<string, unknown>;
    const updated = typeof doc.updated === 'string' ? doc.updated : undefined;

    let authors: AuthorEntry[] = [];
    if (Array.isArray(doc.authors)) {
        authors = doc.authors.map(parseAuthorEntry).filter((entry): entry is AuthorEntry => entry != null);
    } else {
        // Legacy flat map — only digit keys are authors.
        authors = authorsFromFlatJson(doc);
    }

    const navRaw = doc.nav;
    const nav: SiteNav = { ...EMPTY_NAV };
    if (navRaw && typeof navRaw === 'object' && !Array.isArray(navRaw)) {
        const sections = navRaw as Record<string, unknown>;
        nav.fav = parseNavSection(sections.fav);
        nav.new = parseNavSection(sections.new);
        nav.type = parseNavSection(sections.type);
    }

    return { updated, authors, nav };
}

/**
 * Extracts and parses `#author_details_json` from a Blogger HTML page
 * (including the React theme shell where classic markup is hidden).
 */
export function parseSiteMetaFromHtml(html: string): SiteMeta {
    const doc = parser.parseFromString(html, 'text/html');
    const el = doc.querySelector('#author_details_json');
    const text = el?.textContent?.trim() ?? '';
    if (!text) return { ...EMPTY_META };
    try {
        return parseSiteMetaFromJson(JSON.parse(text));
    } catch (err) {
        console.error('Failed to parse #author_details_json:', err);
        return { ...EMPTY_META };
    }
}

/** @deprecated Use parseSiteMetaFromHtml — returns only the author name map. */
export function parseAuthorMapFromHtml(html: string): Record<string, string> {
    return authorsToMap(parseSiteMetaFromHtml(html).authors);
}

/**
 * Resolves a raw Blogger label to a display name when it is a mapped numeric id.
 * Non-digit labels and unmapped ids are returned unchanged.
 * Callers should only apply this to the first post label (author id).
 */
export function resolveAuthorLabel(raw: string, map: Record<string, string>): string {
    const key = raw.trim();
    if (!DIGIT_KEY.test(key)) return raw;
    return map[key] ?? raw;
}

/**
 * True when the post is the site-meta post and must not appear in the feed.
 */
export function shouldExcludeFromFeed(post: Post, mapPostId: string): boolean {
    if (mapPostId && post.id === mapPostId) return true;
    if (post.labels.includes(AUTHOR_MAP_META_LABEL)) return true;
    return false;
}

/** Filters out the NO_SHOW / configured site-meta post from a batch. */
export function filterFeedPosts(posts: Post[], mapPostId: string): Post[] {
    return posts.filter((post) => !shouldExcludeFromFeed(post, mapPostId));
}

/** SPA path for an AND label filter (`/?label=A&label=B`). */
export function buildLabelFeedPath(labels: string[]): string {
    const params = new URLSearchParams();
    for (const label of labels) {
        const trimmed = label.trim();
        if (trimmed) params.append('label', trimmed);
    }
    const query = params.toString();
    return query ? `/?${query}` : '/';
}

/**
 * Fetches and caches site meta from `AUTHOR_MAP_URL`.
 * Returns empty meta when the URL is empty or the fetch/parse fails.
 */
export async function getSiteMeta(): Promise<SiteMeta> {
    if (cachedMeta) return cachedMeta;
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
        try {
            const { AUTHOR_MAP_URL } = await getConfig();
            if (!AUTHOR_MAP_URL) {
                cachedMeta = { ...EMPTY_META };
                return cachedMeta;
            }
            const response = await fetch(AUTHOR_MAP_URL);
            if (!response.ok) {
                throw new Error(`Site meta HTTP ${response.status}`);
            }
            const html = await response.text();
            cachedMeta = parseSiteMetaFromHtml(html);
            return cachedMeta;
        } catch (err) {
            console.error('Failed to load site meta:', err);
            cachedMeta = { ...EMPTY_META };
            return cachedMeta;
        } finally {
            loadPromise = null;
        }
    })();

    return loadPromise;
}

/** Author id → name map (derived from cached / fetched site meta). */
export async function getAuthorMap(): Promise<Record<string, string>> {
    const meta = await getSiteMeta();
    return authorsToMap(meta.authors);
}

/** Test helper: clear the module cache between cases. */
export function resetSiteMetaCacheForTests(): void {
    cachedMeta = null;
    loadPromise = null;
}

/** @deprecated Use resetSiteMetaCacheForTests. */
export function resetAuthorMapCacheForTests(): void {
    resetSiteMetaCacheForTests();
}
