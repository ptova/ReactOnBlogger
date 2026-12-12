import type { Post } from '../../types/Post.ts';

/** Minimal shape of a JSON-LD script element found inside a Blogger post. */
interface JsonLdData {
    datePublished?: string;
}

const parser = new DOMParser();

/**
 * Parses a raw Blogger HTML page and extracts individual post containers
 * plus a link to the next (older) page.
 *
 * @param html - The full HTML string of a Blogger page.
 * @returns An object containing post elements and the next-page URL (or `null`).
 */
export function gatherPosts(html: string): { elements: Element[]; nextUrl: string | null } {
    const doc = parser.parseFromString(html, 'text/html');
    const olderLink = doc.querySelector('.blog-pager-older-link') as HTMLAnchorElement | null;
    return {
        elements: [...doc.querySelectorAll('.post-outer')],
        nextUrl: olderLink ? olderLink.href : null,
    };
}

/**
 * Resolves a post's publish date from the richest available source.
 *
 * Order:
 * 1. JSON-LD `datePublished` inside the post (classic Blogger themes)
 * 2. Parent `.date-outer > .date-header` text (archive/list themes)
 * 3. Permalink path `/YYYY/MM/` as a last-resort calendar month
 */
function extractDatePublished(postElement: Element): string {
    const scriptTag = postElement.querySelector('script[type="application/ld+json"]');
    if (scriptTag) {
        try {
            const jsonLdData: JsonLdData = JSON.parse(scriptTag.textContent || '');
            if (jsonLdData.datePublished) {
                return jsonLdData.datePublished;
            }
        } catch (e) {
            console.error('Failed to parse JSON-LD:', e);
        }
    }

    const dateHeader = postElement
        .closest('.date-outer')
        ?.querySelector('.date-header')
        ?.textContent
        ?.trim();
    if (dateHeader) {
        const parsed = new Date(dateHeader);
        if (!Number.isNaN(parsed.getTime())) {
            // Date-only (no time) — archive themes only expose the calendar day.
            const y = parsed.getFullYear();
            const m = String(parsed.getMonth() + 1).padStart(2, '0');
            const day = String(parsed.getDate()).padStart(2, '0');
            return `${y}-${m}-${day}`;
        }
    }

    const permalink = postElement.querySelector('.post-title.entry-title a')?.getAttribute('href') || '';
    const pathMatch = permalink.match(/\/(\d{4})\/(\d{2})\//);
    if (pathMatch) {
        const [, year, month] = pathMatch;
        return `${year}-${month}-01`;
    }

    return '';
}

/**
 * Extracts structured `Post` data from a single `.post-outer` DOM element.
 *
 * Fields are scraped from known Blogger CSS class selectors:
 * - title: `.post-title.entry-title > a`
 * - content: `.post-body.entry-content` (inner HTML)
 * - id: `a[name]` anchor
 * - labels: `.post-labels a[rel="tag"]`
 * - datePublished: JSON-LD, else `.date-header`, else permalink year/month
 *
 * @param postElement - A DOM element matching `.post-outer`.
 * @returns A normalised `Post` object.
 */
export function parsePost(postElement: Element): Post {
    const labels: string[] = [];
    const labelLinks = postElement.querySelectorAll('.post-labels a[rel="tag"]');
    labelLinks.forEach((link: Element) => {
        const labelText = link.textContent?.trim() || '';
        if (labelText) {
            labels.push(labelText);
        }
    });

    const idAnchor = postElement.querySelector('a[name]');
    const id = idAnchor ? idAnchor.getAttribute('name') || '' : '';

    const titleElement = postElement.querySelector('.post-title.entry-title');
    let title = '';
    if (titleElement) {
        const titleLink = titleElement.querySelector('a');
        title = titleLink ? titleLink.textContent?.trim() || '' : titleElement.textContent?.trim() || '';
    }

    const contentElement = postElement.querySelector('.post-body.entry-content');
    const content = contentElement?.innerHTML?.trim() || '';

    return { title, content, id, labels, datePublished: extractDatePublished(postElement) };
}
