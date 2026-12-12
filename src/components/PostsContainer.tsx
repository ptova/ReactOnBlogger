import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Post } from '../types/Post.ts';
import { getService } from '../services/serviceRegistry.ts';
import type { PostSource } from '../types/PostSource.ts';
import { LoadingSpinner } from './LoadingSpinner';
import { ErrorDisplay } from './ErrorDisplay';
import { PostCard } from './PostCard';
import { ImageModal } from './ImageModal';
import { extractImageUrlsFromHtml } from '../shared/contentUtils';
import { createPortal } from 'react-dom';
import { ScrollToTopButton } from './ScrollToTopButton';
import { ListWithVirtualScroll } from './ListWithVirtualScroll';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getConfig } from '../shared/config.ts';
import {
    buildInternalSearchUrl,
    filterPostsByLabels,
    findShowingIndex,
    isBloggerLabelSearchUrl,
    parseLabelParams,
    parseShowingParam,
    showingToExternalCursor,
    toShowingParam,
} from '../shared/utils.ts';
import { authorsToMap, filterFeedPosts, getSiteMeta } from '../services/siteMetaService.ts';

// Memoize PostCard so that only cards whose props actually change re-render.
// This is critical for virtual-scroll performance since the parent re-renders
// on every scroll-index change.
const MemoizedPostCard = memo(PostCard);

// ------------------------------------------------------------------------
// Reducer – centralises all post-list state transitions.
// Using a reducer (vs. many useState calls) keeps related state atomic:
// e.g., ADD_POSTS updates both the post array and the nextUrl cursor together.
// ------------------------------------------------------------------------

type State = {
    /** Accumulated posts across all loaded pages. */
    posts: Post[];
    /**
     * Cursor for the next page. `undefined` = not yet fetched, `null` = no
     * more pages available.
     */
    nextUrl: string | null | undefined;
    /** Non-null when a fetch failed; displayed by ErrorDisplay. */
    error: string | null;
    /** Index of the currently visible post, driven by ListWithVirtualScroll. */
    currentFocusIndex: number;
    /** True while a fetch is in-flight. */
    loading: boolean;
};

type Action =
    | { type: 'RESET_SOURCE'; payload: PostSource }
    | { type: 'ADD_POSTS'; payload: { newPosts: Post[]; nextUrl: string | null } }
    | { type: 'SET_ERROR'; payload: string | null }
    | { type: 'SET_CURRENT_FOCUS_INDEX'; payload: number }
    | { type: 'SET_LOADING'; payload: boolean };

const initialState: State = {
    posts: [],
    nextUrl: undefined,
    error: null,
    currentFocusIndex: 0,
    loading: false,
};

function postsReducer(state: State, action: Action): State {
    switch (action.type) {
        case 'RESET_SOURCE':
            // Wipe everything when the user navigates to a different source
            // (internal ↔ external) so stale posts don't flash.
            return { ...state, posts: [], nextUrl: undefined, error: null, currentFocusIndex: 0, loading: false };
        case 'ADD_POSTS':
            // Append new posts and advance the pagination cursor.
            return { ...state, posts: [...state.posts, ...action.payload.newPosts], nextUrl: action.payload.nextUrl };
        case 'SET_ERROR':
            return { ...state, error: action.payload };
        case 'SET_CURRENT_FOCUS_INDEX':
            return { ...state, currentFocusIndex: action.payload };
        case 'SET_LOADING':
            return { ...state, loading: action.payload };
        default:
            return state;
    }
}

// ------------------------------------------------------------------------
// Component
// ------------------------------------------------------------------------

/**
 * Main content area that manages the post list, loading, virtual scrolling,
 * error states, and image modal.
 *
 * The post source is determined from the URL parameter `:sourceType`:
 * - `/source/external` → uses the Blogger API service
 * - everything else → uses the internal HTML-scraping service
 *
 * New pages are fetched automatically when the user scrolls near the end of
 * the current list (triggered by `currentFocusIndex` approaching `posts.length`).
 */
export function PostsContainer() {
    const params = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    // Default to 'internal' for any path that isn't /source/external.
    const postSource: PostSource = params.sourceType === 'external' ? 'external' : 'internal';
    const activeLabels = useMemo(() => parseLabelParams(searchParams), [searchParams]);
    const labelsKey = activeLabels.join('\0');
    const [state, dispatch] = useReducer(postsReducer, initialState);
    /**
     * Non-null when the image gallery modal is open. Contains all image URLs
     * extracted from the post that was clicked. Using an array (vs. boolean)
     * lets the modal know which images to show.
     *
     * Open/close is driven by `?img=1` (see effects below) so we never flash
     * open then clear before the search-param update commits.
     */
    const [modalImageUrl, setModalImageUrl] = useState<string[] | null>(null);
    const galleryUrlsRef = useRef<string[] | null>(null);
    /** Numeric label → author name from the NO_SHOW map post (empty until loaded). */
    const [authorMap, setAuthorMap] = useState<Record<string, string>>({});
    /**
     * Guards against duplicate fetch requests. The auto-load effect can fire
     // multiple times before the previous fetch completes; this ref ensures
     // only one request is in-flight at a time.
     */
    const loadTriggeredRef = useRef(false);
    /**
     * Active bookmark date while we locate/scroll to it. Held in state so the
     * URL sync does not overwrite `?showing=` with the first loaded card.
     */
    const [seekTarget, setSeekTarget] = useState<string | null>(() =>
        parseShowingParam(searchParams.get('showing')),
    );
    /**
     * When the feed was opened with `?showing=`, keep that param on index 0
     * after landing so refresh still restores. Null for a normal top-of-feed.
     */
    const feedSeekRef = useRef<string | null>(seekTarget);
    /** One-shot seek applied only to the first fetch of this feed session. */
    const pendingSeekRef = useRef<string | null>(seekTarget);
    /** Labels for the active feed (SPA `?label=` → Blogger `q=label:"…"`). */
    const feedLabelsRef = useRef<string[]>(activeLabels);
    /** One-shot labels applied only to the first fetch of this feed session. */
    const pendingLabelsRef = useRef<string[] | null>(activeLabels.length > 0 ? activeLabels : null);
    /** Imperative scroll target for ListWithVirtualScroll after a seek match. */
    const [scrollToIndexRequest, setScrollToIndexRequest] = useState<number | null>(null);

    // Reset when switching source or active label filter.
    useEffect(() => {
        dispatch({ type: 'RESET_SOURCE', payload: postSource });
        const currentParams = new URLSearchParams(window.location.search);
        const seek = parseShowingParam(currentParams.get('showing'));
        const labels = parseLabelParams(currentParams);
        feedSeekRef.current = seek;
        pendingSeekRef.current = seek;
        feedLabelsRef.current = labels;
        pendingLabelsRef.current = labels.length > 0 ? labels : null;
        setSeekTarget(seek);
        setScrollToIndexRequest(null);
        loadTriggeredRef.current = false;
    }, [postSource, labelsKey]);

    // Load site meta once (authors + curated nav live in the NO_SHOW post).
    useEffect(() => {
        let cancelled = false;
        getSiteMeta().then((meta) => {
            if (!cancelled) setAuthorMap(authorsToMap(meta.authors));
        });
        return () => {
            cancelled = true;
        };
    }, []);

    /**
     * Home / brand nav: same-route Link used to no-op. NavBar now navigates with
     * `state.resetFeed`; clear seek/labels, jump to top, and reload if the feed
     * was filtered (bookmark seek or label search).
     */
    const handledHomeResetRef = useRef<number | null>(null);
    const [homeScrollPending, setHomeScrollPending] = useState(false);
    useEffect(() => {
        const resetAt = (location.state as { resetFeed?: number } | null)?.resetFeed;
        if (!resetAt || handledHomeResetRef.current === resetAt) return;
        handledHomeResetRef.current = resetAt;

        const wasFilteredFeed =
            feedSeekRef.current != null
            || pendingSeekRef.current != null
            || seekTarget != null
            || feedLabelsRef.current.length > 0
            || (pendingLabelsRef.current?.length ?? 0) > 0;

        feedSeekRef.current = null;
        pendingSeekRef.current = null;
        feedLabelsRef.current = [];
        pendingLabelsRef.current = null;
        setSeekTarget(null);
        setScrollToIndexRequest(null);
        setHomeScrollPending(true);

        if (wasFilteredFeed) {
            dispatch({ type: 'RESET_SOURCE', payload: postSource });
            loadTriggeredRef.current = false;
        } else {
            dispatch({ type: 'SET_CURRENT_FOCUS_INDEX', payload: 0 });
        }

        window.scrollTo({ top: 0, behavior: 'auto' });
        setSearchParams((prev) => {
            if (!prev.has('showing') && !prev.has('label')) return prev;
            const next = new URLSearchParams(prev);
            next.delete('showing');
            next.delete('label');
            return next;
        }, { replace: true });
    }, [location.state, postSource, seekTarget, setSearchParams]);

    // After home reset, force virtual list to index 0 (null first so duplicate 0 works).
    useEffect(() => {
        if (!homeScrollPending) return;
        if (state.posts.length === 0) return;
        setScrollToIndexRequest(0);
        setHomeScrollPending(false);
    }, [homeScrollPending, state.posts.length]);

    /**
     * Fetches the next page of posts from whichever service is active.
     * Handles the full loading lifecycle: sets loading state, dispatches
     * results or errors, and clears loading when done.
     *
     * The first fetch of a filtered session seeds the query:
     * - internal → Blogger `/search` with `q=label:"…"` and/or `updated-max`
     * - external → Apps Script `startDate` cursor (labels not supported)
     */
    const loadMorePosts = useCallback(async (nextUrl: string | undefined) => {
        dispatch({ type: 'SET_LOADING', payload: true });
        try {
            const labels = feedLabelsRef.current;
            let cursor = nextUrl;
            if (cursor === undefined) {
                const seek = pendingSeekRef.current;
                pendingSeekRef.current = null;
                pendingLabelsRef.current = null;
                if (postSource === 'internal' && (seek || labels.length > 0)) {
                    const { MAIN_POST_SOURCE_URL } = await getConfig();
                    cursor = buildInternalSearchUrl(MAIN_POST_SOURCE_URL, {
                        labels,
                        showing: seek,
                    });
                } else if (postSource === 'external' && seek) {
                    cursor = showingToExternalCursor(seek);
                }
            }

            const loadFn = getService(postSource);
            const { AUTHOR_MAP_POST_ID } = await getConfig();
            // Local/sample sources cannot hit Blogger `/search`; keep paging and
            // filter client-side until we collect a batch (or run out of pages).
            const matched: Post[] = [];
            let pageCursor: string | undefined = cursor;
            let nextUrlOut: string | null = null;
            for (let page = 0; page < 8; page += 1) {
                const res = await loadFn(pageCursor);
                nextUrlOut = res.nextUrl;
                const serverFiltered = isBloggerLabelSearchUrl(pageCursor ?? null);
                const labeled = (postSource === 'internal' && labels.length > 0 && !serverFiltered)
                    ? filterPostsByLabels(res.newPosts, labels)
                    : res.newPosts;
                // Drop the author-map meta post (by id and/or NO_SHOW label).
                const batch = filterFeedPosts(labeled, AUTHOR_MAP_POST_ID);
                matched.push(...batch);
                if (serverFiltered || labels.length === 0 || matched.length > 0 || !res.nextUrl) {
                    break;
                }
                pageCursor = res.nextUrl;
            }
            dispatch({ type: 'ADD_POSTS', payload: { newPosts: matched, nextUrl: nextUrlOut } });
        } catch (err) {
            dispatch({
                type: 'SET_ERROR',
                payload: err instanceof Error ? err.message : 'An error occurred',
            });
            console.error('Failed to load more posts:', err);
        } finally {
            dispatch({ type: 'SET_LOADING', payload: false });
        }
    }, [postSource]);

    /**
     * Infinite-scroll trigger: when the focused index is within 5 items of the
     * end of the loaded posts, auto-fetch the next page. The 5-item threshold
     * provides a prefetch buffer so the user rarely sees the loading state.
     *
     * Guard conditions:
     * - No fetch in-flight (`!state.loading`)
     * - More pages available (`state.nextUrl !== null`)
     * - No error state (don't keep retrying automatically)
     * - Not already triggered (`!loadTriggeredRef.current`)
     */
    useEffect(() => {
        if (state.loading || state.nextUrl === null || state.error || loadTriggeredRef.current) return;
        const threshold = Math.max(0, state.posts.length - 5);
        if (state.currentFocusIndex < threshold) return;

        loadTriggeredRef.current = true;
        loadMorePosts(state.nextUrl).finally(() => {
            loadTriggeredRef.current = false;
        });
    }, [state.currentFocusIndex, state.posts.length, state.loading, loadMorePosts, state.nextUrl, state.error]);

    const onIndexChange = useCallback((newIndex: number) => {
        dispatch({ type: 'SET_CURRENT_FOCUS_INDEX', payload: newIndex });
    }, []);

    /**
     * After posts arrive for a bookmark seek: scroll to the matching day, or
     * keep paging older until we find it / run out of pages.
     */
    useEffect(() => {
        if (!seekTarget || state.loading || state.posts.length === 0) return;

        const idx = findShowingIndex(state.posts, seekTarget);
        if (idx >= 0) {
            setScrollToIndexRequest(idx);
            setSeekTarget(null);
            return;
        }

        if (state.nextUrl && !loadTriggeredRef.current) {
            loadTriggeredRef.current = true;
            loadMorePosts(state.nextUrl).finally(() => {
                loadTriggeredRef.current = false;
            });
            return;
        }

        // Exhausted pages without a match — stop seeking, keep whatever is loaded.
        setSeekTarget(null);
    }, [seekTarget, state.posts, state.loading, state.nextUrl, loadMorePosts]);

    /**
     * Keep `?showing=` in sync with the focused post's publish instant (UTC
     * seconds when available; day-only for date-header fallbacks).
     * While `seekTarget` is set, hold the bookmark date (do not replace it with
     * the first card). The first card omits the param unless this feed was
     * opened from a bookmark seek. Uses replace so scrolling does not spam history.
     */
    useEffect(() => {
        if (seekTarget) {
            setSearchParams((prev) => {
                if (prev.get('showing') === seekTarget) return prev;
                const next = new URLSearchParams(prev);
                next.set('showing', seekTarget);
                return next;
            }, { replace: true });
            return;
        }

        const post = state.posts[state.currentFocusIndex];
        if (!post?.datePublished) return;
        const showing = toShowingParam(post.datePublished);
        const omitShowing = state.currentFocusIndex === 0 && !feedSeekRef.current;

        setSearchParams((prev) => {
            if (omitShowing) {
                if (!prev.has('showing')) return prev;
                const next = new URLSearchParams(prev);
                next.delete('showing');
                return next;
            }
            if (prev.get('showing') === showing) return prev;
            const next = new URLSearchParams(prev);
            next.set('showing', showing);
            return next;
        }, { replace: true });
    }, [state.currentFocusIndex, state.posts, setSearchParams, seekTarget]);

    /**
     * Open the image gallery by pushing `?img=1`. URLs are kept in a ref until
     * the search param commits — setting React state first raced the clear
     * effect and immediately closed the modal.
     */
    const openImageModal = useCallback((urls: string[]) => {
        if (urls.length === 0) return;
        galleryUrlsRef.current = urls;
        setSearchParams((prev) => {
            if (prev.get('img') === '1') {
                setModalImageUrl(urls);
                return prev;
            }
            const next = new URLSearchParams(prev);
            next.set('img', '1');
            return next;
        });
    }, [setSearchParams]);

    /**
     * Close gallery via history back when `img=1` is present (shared with
     * hardware Back). The search-param effect clears modal state.
     */
    const closeImageModal = useCallback(() => {
        if (searchParams.get('img') === '1') {
            navigate(-1);
            return;
        }
        galleryUrlsRef.current = null;
        setModalImageUrl(null);
    }, [navigate, searchParams]);

    // `?img=1` ↔ modal visibility (Back pops the param; open pushes it).
    useEffect(() => {
        if (searchParams.get('img') === '1') {
            setModalImageUrl(galleryUrlsRef.current);
            return;
        }
        galleryUrlsRef.current = null;
        setModalImageUrl(null);
    }, [searchParams]);

    /**
     * Keyboard Enter handler: when the user presses Enter on a focused post,
     * extract all image URLs from that post's content and open the gallery modal.
     */
    const onEnter = useCallback((index: number) => {
        const post = state.posts[index];
        if (!post) return;
        openImageModal(extractImageUrlsFromHtml(post.content));
    }, [state.posts, openImageModal]);

    // Build the element array for the virtual scroll list.
    // MemoizedPostCard avoids re-rendering cards whose post data hasn't changed.
    const elements = state.posts.map((post) => (
        <MemoizedPostCard key={post.id} post={post} onImageClick={openImageModal} authorMap={authorMap} />
    ));

    return (
        <>
            <ListWithVirtualScroll
                elements={elements}
                visibleBuffer={5}
                // Disable keyboard scrolling when modal is open so arrow keys
                // don't move the background while the gallery is active.
                buttonScrollDisabled={modalImageUrl !== null}
                onIndexChange={onIndexChange}
                onEnter={onEnter}
                scrollToIndexRequest={scrollToIndexRequest}
            />

            {state.loading && (
                // When no posts exist yet, show a centered full-height spinner.
                // Otherwise, a smaller inline spinner below the list.
                <div className={`flex justify-center ${state.posts.length === 0 ? 'items-center min-h-[200px]' : 'py-4'}`}>
                    <LoadingSpinner />
                </div>
            )}

            {!state.nextUrl && state.posts.length > 0 && (
                <div className="text-center text-gray-500 py-8">No more posts to load</div>
            )}

            {state.error && !state.loading && (
                <div className="mt-4">
                    <ErrorDisplay error={state.error} />
                </div>
            )}

            <ScrollToTopButton />

            {/*
              Image modal is rendered via createPortal into document.body so it
              escapes the sticky header and layout constraints. It appears
              whenever modalImageUrl is non-null (set by PostCard image clicks
              or keyboard Enter).
            */}
            {modalImageUrl !== null && createPortal(
                <ImageModal imageUrls={modalImageUrl} isOpen={true} onClose={closeImageModal} />,
                document.body,
            )}
        </>
    );
}
