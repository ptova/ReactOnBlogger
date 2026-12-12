/**
 * Back-compat re-exports. Prefer importing from `siteMetaService.ts`.
 */
export {
    AUTHOR_MAP_META_LABEL,
    authorMapFromJson,
    authorsToMap,
    buildLabelFeedPath,
    filterFeedPosts,
    getAuthorMap,
    getSiteMeta,
    parseAuthorMapFromHtml,
    parseSiteMetaFromHtml,
    parseSiteMetaFromJson,
    resetAuthorMapCacheForTests,
    resetSiteMetaCacheForTests,
    resolveAuthorLabel,
    shouldExcludeFromFeed,
} from './siteMetaService.ts';

export type {
    AuthorEntry,
    NavEntry,
    SiteMeta,
    SiteNav,
} from './siteMetaService.ts';
