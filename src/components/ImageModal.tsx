import { useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent, UIEvent } from 'react';
import { preprocessBloggerImageUrl } from '../shared/imageUtils';

interface ImageModalProps {
    /** All image URLs from the post that was clicked. */
    imageUrls: string[];
    /** Whether the modal is currently visible. */
    isOpen: boolean;
    /** Called to dismiss the modal (clears the parent's modalImageUrl state). */
    onClose: () => void;
}

/**
 * Loading spinner displayed while an image is being fetched.
 */
function ImagePlaceholder({ size }: { size: number }) {
    return (
        <div
            style={{
                width: size,
                height: size,
                border: '4px solid rgba(255, 255, 255, 0.15)',
                borderTopColor: 'white',
                borderRadius: '50%',
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                animation: 'imgSpin 0.8s linear infinite',
                opacity: 0.6,
            }}
        />
    );
}

/**
 * Image wrapper that keeps a full-slide footprint while loading so mobile
 * scroll-snap does not jump when the bitmap arrives.
 */
function ImageWithPlaceholder({ src, alt }: { src: string; alt: string }) {
    const [loaded, setLoaded] = useState(false);

    useEffect(() => {
        setLoaded(false);
    }, [src]);

    return (
        <div
            style={{
                position: 'relative',
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}
        >
            {!loaded && <ImagePlaceholder size={48} />}
            <img
                src={src}
                alt={alt}
                onLoad={() => setLoaded(true)}
                draggable={false}
                style={{
                    maxWidth: '95%',
                    maxHeight: '90%',
                    width: 'auto',
                    height: 'auto',
                    objectFit: 'contain',
                    borderRadius: '0.5rem',
                    boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                    opacity: loaded ? 1 : 0,
                    transition: 'opacity 0.15s ease-out',
                }}
            />
        </div>
    );
}

/**
 * Full-screen image gallery modal.
 *
 * - Portal target is document.body (see PostsContainer).
 * - One scrollport with CSS scroll-snap (no nested virtual list) so mobile
 *   swipe does not fight a second overflow container.
 * - Browser Back is owned by the parent via a pushed `?img=1` history entry;
 *   this component only calls `onClose` (X / overlay / Escape).
 */
export function ImageModal({ imageUrls, isOpen, onClose }: ImageModalProps) {
    const [currentFocusIndex, setCurrentFocusIndex] = useState(0);
    const scrollerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) return;
        setCurrentFocusIndex(0);
        scrollerRef.current?.scrollTo({ top: 0 });
        // Focus the gallery so Arrow/Space navigate without an extra click.
        scrollerRef.current?.focus({ preventScroll: true });
    }, [isOpen, imageUrls]);

    const handleClose = useCallback(() => {
        onClose();
    }, [onClose]);

    const scrollToSlide = useCallback((index: number, behavior: ScrollBehavior = 'smooth') => {
        const el = scrollerRef.current;
        if (!el) return;
        const clamped = Math.max(0, Math.min(imageUrls.length - 1, index));
        const slide = el.clientHeight || 1;
        el.scrollTo({ top: clamped * slide, behavior });
        setCurrentFocusIndex(clamped);
    }, [imageUrls.length]);

    // Lock page scroll on both html and body. Overflow often lives on <html>
    // (so body-only hidden leaves the page scrollbar visible/usable). Fixed
    // body + top offset also blocks iOS/Android background scroll.
    useEffect(() => {
        if (!isOpen) return;

        const html = document.documentElement;
        const { body } = document;
        const scrollY = window.scrollY;
        const prev = {
            htmlOverflow: html.style.overflow,
            bodyOverflow: body.style.overflow,
            bodyPosition: body.style.position,
            bodyTop: body.style.top,
            bodyLeft: body.style.left,
            bodyRight: body.style.right,
            bodyWidth: body.style.width,
        };

        html.style.overflow = 'hidden';
        body.style.overflow = 'hidden';
        body.style.position = 'fixed';
        body.style.top = `-${scrollY}px`;
        body.style.left = '0';
        body.style.right = '0';
        body.style.width = '100%';

        return () => {
            html.style.overflow = prev.htmlOverflow;
            body.style.overflow = prev.bodyOverflow;
            body.style.position = prev.bodyPosition;
            body.style.top = prev.bodyTop;
            body.style.left = prev.bodyLeft;
            body.style.right = prev.bodyRight;
            body.style.width = prev.bodyWidth;
            window.scrollTo(0, scrollY);
        };
    }, [isOpen]);

    // Arrow / Space gallery navigation (replaces ListWithVirtualScroll button scroll).
    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                handleClose();
                return;
            }

            const isDown = event.key === 'ArrowDown' || event.key === 'ArrowRight' || event.key === ' ' || event.code === 'Space';
            const isUp = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
            if (!isDown && !isUp) return;

            event.preventDefault();
            if (isDown) scrollToSlide(currentFocusIndex + 1);
            if (isUp) scrollToSlide(currentFocusIndex - 1);
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, handleClose, scrollToSlide, currentFocusIndex]);

    if (!isOpen) return null;

    const handleOverlayClick = (event: MouseEvent<HTMLDivElement>) => {
        if (event.target === event.currentTarget) {
            handleClose();
        }
    };

    const handleScroll = (event: UIEvent<HTMLDivElement>) => {
        const el = event.currentTarget;
        const slide = el.clientHeight || 1;
        const next = Math.max(0, Math.min(imageUrls.length - 1, Math.round(el.scrollTop / slide)));
        setCurrentFocusIndex(next);
    };

    return (
        <div
            style={{
                position: 'fixed',
                inset: 0,
                // Above feed chrome (ScrollToTopButton is z-50).
                zIndex: 1000,
                backgroundColor: 'rgba(0, 0, 0, 0.9)',
                backdropFilter: 'blur(4px)',
                // Outer shell does not scroll — only the inner snap scroller does.
                overflow: 'hidden',
                overscrollBehavior: 'none',
            }}
            onClick={handleOverlayClick}
            role="dialog"
            aria-modal="true"
            aria-label="Image gallery"
        >
            <div style={{ position: 'absolute', top: '1rem', left: 0, right: 0, zIndex: 10, pointerEvents: 'none' }}>
                <button
                    type="button"
                    onClick={handleClose}
                    style={{
                        position: 'absolute',
                        right: '1rem',
                        backgroundColor: 'rgba(255, 255, 255, 0.2)',
                        color: 'white',
                        borderRadius: '9999px',
                        padding: '0.5rem',
                        transition: 'all 0.2s',
                        cursor: 'pointer',
                        backdropFilter: 'blur(4px)',
                        pointerEvents: 'auto',
                        border: 'none',
                    }}
                    aria-label="Close modal"
                >
                    <svg style={{ width: '1.5rem', height: '1.5rem' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                </button>
                <div
                    style={{
                        margin: '0 auto',
                        width: 'fit-content',
                        backgroundColor: 'rgba(0, 0, 0, 0.7)',
                        color: 'white',
                        padding: '0.5rem 1rem',
                        borderRadius: '9999px',
                        fontSize: '0.875rem',
                        fontWeight: 500,
                        backdropFilter: 'blur(4px)',
                    }}
                >
                    {currentFocusIndex + 1} / {imageUrls.length}
                </div>
            </div>

            <div
                ref={scrollerRef}
                tabIndex={0}
                onScroll={handleScroll}
                onClick={(event) => event.stopPropagation()}
                style={{
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    overflowY: 'auto',
                    overscrollBehavior: 'contain',
                    touchAction: 'pan-y',
                    scrollSnapType: 'y mandatory',
                    WebkitOverflowScrolling: 'touch',
                    outline: 'none',
                }}
            >
                {imageUrls.map((imageUrl, index) => {
                    const processedUrl = preprocessBloggerImageUrl(imageUrl);
                    return (
                        <div
                            key={`${processedUrl}-${index}`}
                            data-image-index={index}
                            style={{
                                height: '100%',
                                minHeight: '100%',
                                width: '100%',
                                flexShrink: 0,
                                scrollSnapAlign: 'start',
                                scrollSnapStop: 'always',
                            }}
                        >
                            <ImageWithPlaceholder
                                src={processedUrl}
                                alt={`Full size image ${index + 1}`}
                            />
                        </div>
                    );
                })}
            </div>

            <style>{`
                @keyframes imgSpin {
                    to { transform: translate(-50%, -50%) rotate(360deg); }
                }
            `}</style>
        </div>
    );
}
