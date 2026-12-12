import { describe, it, expect } from 'vitest';
import {
    parseShowingParam,
    showingToUpdatedMax,
    showingToExternalCursor,
    buildInternalUrlWithShowing,
    buildInternalSearchUrl,
    buildBloggerLabelQuery,
    parseLabelParams,
    filterPostsByLabels,
    isBloggerLabelSearchUrl,
    findShowingIndex,
    toShowingParam,
} from '../shared/utils';

describe('showing URL helpers', () => {
    it('parseShowingParam accepts day and ISO instants', () => {
        expect(parseShowingParam('2022-10-16')).toBe('2022-10-16');
        expect(parseShowingParam('2022-10-16T12:00:00Z')).toBe('2022-10-16T12:00:00Z');
        expect(parseShowingParam('2022-10-16T05:00:00-07:00')).toBe('2022-10-16T12:00:00Z');
        expect(parseShowingParam('2022-10-16T12:00:00.123Z')).toBe('2022-10-16T12:00:00Z');
        expect(parseShowingParam('not-a-date')).toBeNull();
        expect(parseShowingParam(null)).toBeNull();
    });

    it('toShowingParam keeps days and normalizes instants to UTC seconds', () => {
        expect(toShowingParam('2022-10-16')).toBe('2022-10-16');
        expect(toShowingParam('2022-10-16T10:00:00-08:00')).toBe('2022-10-16T18:00:00Z');
        expect(toShowingParam('2024-01-15T10:00:00.500Z')).toBe('2024-01-15T10:00:00Z');
    });

    it('showingToUpdatedMax is exclusive next day or +1s', () => {
        expect(showingToUpdatedMax('2022-10-16')).toBe('2022-10-17T00:00:00+00:00');
        expect(showingToUpdatedMax('2022-10-16T18:00:00Z')).toBe('2022-10-16T18:00:01+00:00');
    });

    it('showingToExternalCursor uses end of day or the instant', () => {
        expect(showingToExternalCursor('2022-10-16')).toBe('2022-10-16T23:59:59.999Z');
        expect(showingToExternalCursor('2022-10-16T18:00:00Z')).toBe('2022-10-16T18:00:00.000Z');
    });

    it('buildInternalUrlWithShowing adds updated-max on blogspot homepage', () => {
        const url = buildInternalUrlWithShowing('https://prova223112.blogspot.com/', '2022-10-16');
        expect(url).toContain('/search?');
        expect(url).toContain('updated-max=2022-10-17T00%3A00%3A00%2B00%3A00');
        expect(url).toContain('max-results=20');
    });

    it('buildInternalUrlWithShowing uses second-precision updated-max for instants', () => {
        const url = buildInternalUrlWithShowing(
            'https://prova223112.blogspot.com/',
            '2022-10-16T18:00:00Z',
        );
        expect(url).toContain('updated-max=2022-10-16T18%3A00%3A01%2B00%3A00');
    });

    it('buildInternalUrlWithShowing leaves local sample paths alone', () => {
        expect(buildInternalUrlWithShowing('examplePostSource.html', '2022-10-16')).toBe(
            'examplePostSource.html',
        );
    });

    it('findShowingIndex prefers exact day then on-or-before', () => {
        const posts = [
            { datePublished: '2022-10-16' },
            { datePublished: '2022-10-11' },
            { datePublished: '2022-08-01' },
            { datePublished: '2021-05-22' },
        ];
        expect(findShowingIndex(posts, '2022-08-01')).toBe(2);
        expect(findShowingIndex(posts, '2022-09-01')).toBe(2);
        expect(findShowingIndex(posts, '2020-01-01')).toBe(-1);
    });

    it('findShowingIndex matches UTC second then on-or-before', () => {
        const posts = [
            { datePublished: '2022-10-16T20:00:00Z' },
            { datePublished: '2022-10-16T18:00:00-00:00' },
            { datePublished: '2022-10-11T12:00:00Z' },
        ];
        expect(findShowingIndex(posts, '2022-10-16T18:00:00Z')).toBe(1);
        expect(findShowingIndex(posts, '2022-10-16T19:00:00Z')).toBe(1);
        expect(findShowingIndex(posts, '2022-10-10T00:00:00Z')).toBe(-1);
    });

    it('buildBloggerLabelQuery ANDs quoted labels', () => {
        expect(buildBloggerLabelQuery(['deviantART', 'FAV'])).toBe(
            'label:"deviantART" label:"FAV"',
        );
    });

    it('parseLabelParams reads repeated ?label=', () => {
        const params = new URLSearchParams('label=deviantART&label=FAV&label=');
        expect(parseLabelParams(params)).toEqual(['deviantART', 'FAV']);
    });

    it('buildInternalSearchUrl matches Blogger label search shape', () => {
        const url = buildInternalSearchUrl('https://blogasarchive1.blogspot.com/', {
            labels: ['deviantART', 'FAV'],
        });
        const parsed = new URL(url);
        expect(parsed.pathname).toBe('/search');
        expect(parsed.searchParams.get('q')).toBe('label:"deviantART" label:"FAV"');
        expect(parsed.searchParams.get('by-date')).toBe('true');
        expect(parsed.searchParams.get('max-results')).toBe('20');
    });

    it('buildInternalSearchUrl can combine labels with showing seek', () => {
        const url = buildInternalSearchUrl('https://blogasarchive1.blogspot.com/', {
            labels: ['kemono'],
            showing: '2022-10-16',
        });
        expect(url).toContain('q=label%3A%22kemono%22');
        expect(url).toContain('updated-max=2022-10-17T00%3A00%3A00%2B00%3A00');
    });

    it('isBloggerLabelSearchUrl detects q=label and /search/label/', () => {
        expect(isBloggerLabelSearchUrl(
            'https://blogasarchive1.blogspot.com/search?q=label%3A%2261%22&by-date=true',
        )).toBe(true);
        expect(isBloggerLabelSearchUrl('https://blogasarchive1.blogspot.com/search/label/61')).toBe(true);
        expect(isBloggerLabelSearchUrl('https://blogasarchive1.blogspot.com/')).toBe(false);
        expect(isBloggerLabelSearchUrl('examplePostSource.html')).toBe(false);
    });

    it('filterPostsByLabels keeps AND matches', () => {
        const posts = [
            { id: '1', labels: ['61', 'FAV'] },
            { id: '2', labels: ['FAV'] },
            { id: '3', labels: ['61'] },
        ];
        expect(filterPostsByLabels(posts, ['61']).map((p) => p.id)).toEqual(['1', '3']);
        expect(filterPostsByLabels(posts, ['61', 'FAV']).map((p) => p.id)).toEqual(['1']);
    });
});
