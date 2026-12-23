import type { SVGProps } from "react";

/**
 * Glyphs the design system draws differently from the installed Lucide set.
 * They follow the Lucide conventions: 24 px grid, round caps, currentColor.
 */
function Glyph({ children, ...props }: SVGProps<SVGSVGElement>) {
    return (
        <svg
            aria-hidden="true"
            fill="none"
            focusable="false"
            height={24}
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.8}
            viewBox="0 0 24 24"
            width={24}
            {...props}
        >
            {children}
        </svg>
    );
}

type GlyphProps = Omit<SVGProps<SVGSVGElement>, "children">;

export function SparkleGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="m12 3-1.6 4.6L6 9l4.4 1.4L12 15l1.6-4.6L18 9l-4.4-1.4z" />
        </Glyph>
    );
}

export function SparklePlusGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="m12 3-1.6 4.6L6 9l4.4 1.4L12 15l1.6-4.6L18 9l-4.4-1.4z" />
            <path d="M19 14v4" />
            <path d="M17 16h4" />
        </Glyph>
    );
}

export function SlidersGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M4 6h7M15 6h5" />
            <circle cx="13" cy="6" r="2" />
            <path d="M4 12h5M13 12h7" />
            <circle cx="11" cy="12" r="2" />
            <path d="M4 18h9M17 18h3" />
            <circle cx="15" cy="18" r="2" />
        </Glyph>
    );
}

export function RefreshGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M21 12a9 9 0 1 1-9-9" />
            <path d="M21 3v6h-6" />
        </Glyph>
    );
}

export function PencilGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
        </Glyph>
    );
}

export function PlusGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M12 5v14M5 12h14" />
        </Glyph>
    );
}

export function SkipBackGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M19 20 9 12l10-8z" />
            <path d="M5 19V5" />
        </Glyph>
    );
}

export function SkipForwardGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="m5 4 10 8-10 8z" />
            <path d="M19 5v14" />
        </Glyph>
    );
}

export function PlayGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <polygon points="5 3 19 12 5 21 5 3" />
        </Glyph>
    );
}

export function TagGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M20.59 13.41L13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
            <path d="M7 7h.01" />
        </Glyph>
    );
}

export function BellGlyph(props: GlyphProps) {
    return (
        <Glyph {...props}>
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </Glyph>
    );
}
