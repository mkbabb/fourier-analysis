import type { ImageMeta, Visualization, WithETag } from "@/lib/types";

/**
 * What `/s/<slug>` read to learn which page the slug opens, handed to that page
 * so it does not ask the server for it again. Each is taken once: a later open
 * of the same piece reads it fresh.
 */
let visualization: { slug: string; read: WithETag<Visualization> } | null = null;
let image: { slug: string; meta: ImageMeta } | null = null;

export function handVisualization(slug: string, read: WithETag<Visualization>): void {
    visualization = { slug, read };
}
export function handImage(slug: string, meta: ImageMeta): void {
    image = { slug, meta };
}

export function takeVisualization(slug: string): WithETag<Visualization> | null {
    const held = visualization;
    visualization = null;
    return held?.slug === slug ? held.read : null;
}
export function takeImage(slug: string): ImageMeta | null {
    const held = image;
    image = null;
    return held?.slug === slug ? held.meta : null;
}
