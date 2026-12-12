import type { Post } from '../types/Post';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { extractImageUrlsFromHtml } from '../shared/contentUtils';
import { resolveAuthorLabel } from '../services/authorMapService';

interface PostCardProps {
    post: Post;
    /** Called when an image inside the post content is clicked, with all image URLs in the post. */
    onImageClick: (imageUrl: string[]) => void;
    /** Numeric label id → author display name (from the NO_SHOW map post). */
    authorMap?: Record<string, string>;
}

// Tailwind class strings are pre-built as constants to avoid object recreation
// on every render, which would break memo() optimisation in PostsContainer.
// Card fills its virtual-slide slot; column flex so the prose region owns leftover height.
const articleStyles = ['h-full', 'min-h-0', 'box-border', 'flex', 'flex-col', 'overflow-hidden', 'bg-gray-900', 'rounded-xl', 'p-4', 'sm:p-6', 'md:p-8', 'shadow-lg', 'hover:shadow-xl', 'transition-shadow', 'duration-300'].join(' ');
const titleStyles = ['shrink-0', 'text-gray-100', 'text-xl', 'sm:text-2xl', 'md:text-3xl', 'font-bold', 'mb-3', 'sm:mb-4', 'leading-tight', 'truncate', 'max-w-full'].join(' ');
const metaContainerStyles = ['shrink-0', 'mb-4', 'sm:mb-5', 'pb-3', 'sm:pb-4', 'border-b-2', 'border-gray-800'].join(' ');
const dateStyles = ['text-gray-400', 'text-sm', 'block', 'mb-3'].join(' ');
const labelsRowStyles = ['relative', 'flex', 'items-center', 'justify-center', 'gap-2', 'min-w-0'].join(' ');
const labelsTrackStyles = ['flex', 'min-w-0', 'flex-1', 'flex-nowrap', 'items-center', 'gap-2', 'overflow-hidden'].join(' ');
const labelsTrackCenteredStyles = [labelsTrackStyles, 'justify-center'].join(' ');
const labelsTrackClippedStyles = [labelsTrackStyles, 'justify-start'].join(' ');
const labelsPopupStyles = [
    'absolute', 'left-0', 'right-0', 'top-full', 'z-20', 'mt-2',
    'flex', 'flex-wrap', 'gap-2', 'justify-center',
    'rounded-lg', 'border', 'border-gray-700', 'bg-gray-900', 'p-3',
    'shadow-xl',
].join(' ');
const labelStyles = ['bg-gradient-to-r', 'from-purple-500', 'to-indigo-600', 'text-white', 'px-3', 'py-1', 'rounded-full', 'text-xs', 'sm:text-sm', 'font-medium', 'whitespace-nowrap', 'no-underline', 'cursor-pointer', 'hover:opacity-90', 'focus:outline-none', 'focus-visible:ring-2', 'focus-visible:ring-white/60'].join(' ');
const moreButtonStyles = [labelStyles, 'shrink-0', 'border-0'].join(' ');
const separatorStyles = ['[&_.separator]:!p-0'].join(' ');
// Fit media by both axes (contain): width ≤ card, height ≤ 60vh. Do not set
// min-height — that forced short cards to overflow. Prose flex scroll keeps
// any leftover tall content inside the card.
const imageStyles = ['[&_img]:!max-w-full', '[&_img]:!max-h-[60vh]', '[&_img]:!w-auto', '[&_img]:!h-auto', '[&_img]:!object-contain', '[&_img]:!rounded-lg', '[&_img]:!my-4'].join(' ');
const videoStyles = ['[&_iframe]:!max-w-full', '[&_iframe]:!max-h-[60vh]', '[&_iframe]:!min-h-0', '[&_iframe]:!w-auto', '[&_iframe]:!rounded-lg'].join(' ');
const imageLinkStyles = ['[&_a:has(img)]:!flex', '[&_a:has(img)]:!justify-center', '[&_a:has(img)]:!items-center', '[&_a:has(img)]:!cursor-pointer'].join(' ');
const paragraphStyles = '[&_p]:mb-4';
const linkStyles = ['[&_a]:text-indigo-400', '[&_a]:no-underline', '[&_a]:border-b', '[&_a]:border-transparent', '[&_a]:transition-colors', '[&_a:hover]:border-indigo-400'].join(' ');
// Long Blogger `.originalUrl` hrefs are unbroken strings; without wrap they
// spill past the card and force a horizontal scrollbar (brown theme bleed on mobile).
const overflowStyles = [
    'overflow-x-hidden',
    'overflow-wrap-anywhere',
    '[&_a]:break-all',
    '[&_.originalUrl]:block',
    '[&_.originalUrl]:max-w-full',
    '[&_img]:max-w-full',
    '[&_table]:max-w-full',
    '[&_pre]:max-w-full',
    '[&_pre]:overflow-x-auto',
].join(' ');
// flex-1 + min-h-0 keeps the scrollbar inside the card instead of max-h-[70vh]
// (which overflows when title/meta + 70vh exceed the short slide).
const proseContentStyles = ['prose-content', 'flex-1', 'min-h-0', 'text-gray-300', 'leading-relaxed', 'text-sm', 'sm:text-base', 'overflow-y-auto', overflowStyles, imageStyles, imageLinkStyles, paragraphStyles, linkStyles, videoStyles, separatorStyles].join(' ');

/**
 * Displays a single blog post as a full-viewport card.
 *
 * Layout (top to bottom):
 * 1. Title (truncated with ellipsis)
 * 2. Metadata: formatted date + labels with overflow indicator
 * 3. Rendered HTML content (from Blogger's post body)
 *
 * Image click handling uses event delegation: a single click listener on the
 * content container checks if the click target is an `<a>` wrapping an `<img>`,
 * and if so, opens the image gallery modal with all post images.
 */
function labelDisplay(label: string, index: number, authorMap: Record<string, string>): string {
    // Theme parity: only the first label is the author id.
    return index === 0 ? resolveAuthorLabel(label, authorMap) : label;
}

export function PostCard({ post, onImageClick, authorMap = {} }: PostCardProps) {
    const contentRef = useRef<HTMLDivElement>(null);
    const labelsRowRef = useRef<HTMLDivElement>(null);
    const labelsTrackRef = useRef<HTMLDivElement>(null);
    /** Whether the single-row label track clips content (shows trailing +). */
    const [overflows, setOverflows] = useState(false);
    /** Overlay popup listing every label when + is clicked. */
    const [labelsOpen, setLabelsOpen] = useState(false);

    // Measure overflow whenever labels / author names / layout width change.
    useEffect(() => {
        const track = labelsTrackRef.current;
        if (!track) return;

        const measure = () => {
            setOverflows(track.scrollWidth > track.clientWidth + 1);
        };
        measure();

        const observer = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(measure)
            : null;
        observer?.observe(track);
        window.addEventListener('resize', measure);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', measure);
        };
    }, [post.labels, authorMap, labelsOpen]);

    // Close the labels popup on Escape / outside click.
    // (Popup state resets on remount — MemoizedPostCard is keyed by post.id.)
    useEffect(() => {
        if (!labelsOpen) return;

        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setLabelsOpen(false);
        };
        const onPointerDown = (event: MouseEvent | PointerEvent) => {
            const row = labelsRowRef.current;
            if (row && !row.contains(event.target as Node)) {
                setLabelsOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('pointerdown', onPointerDown);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('pointerdown', onPointerDown);
        };
    }, [labelsOpen]);

    /**
     * Delegated click listener on the content container.
     * When an `<a>` wrapping an `<img>` is clicked, extracts all image URLs
     * from the post content and opens the image gallery modal.
     *
     * Event delegation is used instead of per-image listeners because the
     * content is injected via dangerouslySetInnerHTML, so we can't attach
     * React event handlers to inner elements.
     */
    useEffect(() => {
        const contentDiv = contentRef.current;
        if (!contentDiv) return;

        const handleClick = (event: MouseEvent) => {
            const target = event.target as HTMLElement;
            const link = target.closest('a');
            const img = target.closest('img') ?? target.querySelector('img');
            if (!link || !img) return;

            event.preventDefault();
            onImageClick(extractImageUrlsFromHtml(post.content));
        };

        contentDiv.addEventListener('click', handleClick);
        return () => contentDiv.removeEventListener('click', handleClick);
    }, [post.content, onImageClick]);

    return (
        <article className={articleStyles} tabIndex={-1} style={{ outline: 'none' }}>
            <h2 className={titleStyles} title={post.title}>
                {post.title}
            </h2>

            <div className={metaContainerStyles}>
                <span className={dateStyles}>
                    {new Date(
                        /^\d{4}-\d{2}-\d{2}$/.test(post.datePublished)
                            ? `${post.datePublished}T12:00:00`
                            : post.datePublished,
                    ).toLocaleDateString('en-US', {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                        ...(/^\d{4}-\d{2}-\d{2}$/.test(post.datePublished)
                            ? {}
                            : { hour: '2-digit' as const, minute: '2-digit' as const }),
                    })}
                </span>
                {/*
                  Single clipped label row. When chips overflow, a trailing +
                  opens an overlay popup with the full set (no hover expand).
                */}
                <div ref={labelsRowRef} className={labelsRowStyles}>
                    <div
                        ref={labelsTrackRef}
                        className={overflows ? labelsTrackClippedStyles : labelsTrackCenteredStyles}
                    >
                        {post.labels.map((label, index) => {
                            const display = labelDisplay(label, index, authorMap);
                            return (
                                <Link
                                    key={index}
                                    to={`/?label=${encodeURIComponent(label)}`}
                                    className={labelStyles}
                                    title={display !== label ? label : `Posts labeled ${label}`}
                                    onClick={(event) => event.stopPropagation()}
                                >
                                    {display}
                                </Link>
                            );
                        })}
                    </div>
                    {overflows && (
                        <button
                            type="button"
                            className={moreButtonStyles}
                            aria-expanded={labelsOpen}
                            aria-label={labelsOpen ? 'Hide all labels' : 'Show all labels'}
                            onClick={(event) => {
                                event.stopPropagation();
                                setLabelsOpen((open) => !open);
                            }}
                        >
                            +
                        </button>
                    )}
                    {labelsOpen && (
                        <div className={labelsPopupStyles} role="dialog" aria-label="All labels">
                            {post.labels.map((label, index) => {
                                const display = labelDisplay(label, index, authorMap);
                                return (
                                    <Link
                                        key={`popup-${index}`}
                                        to={`/?label=${encodeURIComponent(label)}`}
                                        className={labelStyles}
                                        title={display !== label ? label : `Posts labeled ${label}`}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setLabelsOpen(false);
                                        }}
                                    >
                                        {display}
                                    </Link>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            <div ref={contentRef} className={proseContentStyles}>
                <div dangerouslySetInnerHTML={{ __html: post.content }} />
            </div>
        </article>
    );
}
