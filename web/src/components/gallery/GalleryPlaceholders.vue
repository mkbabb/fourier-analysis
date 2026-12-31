<script setup lang="ts">
import { Skeleton } from "@mkbabb/glass-ui/skeleton";
import { Card } from "@mkbabb/glass-ui/card";

/**
 * The first page's stand-in while it loads: card-shaped, in the columns the
 * cards will take (LAST-TEN F-02). It is its own block, not the grid's first
 * children: the answer may open with the featured strip, and a grid already on
 * the page was pushed down by the strip's height as it came in. The page fades
 * from this block to the answer in place (`GalleryView`), so nothing moves.
 */
</script>

<template>
    <div class="gallery-grid-host px-[var(--page-gutter)]">
        <span class="sr-only" role="status">Loading visualizations</span>
        <div class="gallery-grid grid gap-3" aria-hidden="true">
            <Card v-for="i in 6" :key="i" size="md" surface="opaque" class="gallery-card-placeholder">
                <Skeleton class="aspect-[4/3] rounded-media" />
                <Skeleton class="placeholder-line w-2/3" />
                <Skeleton class="placeholder-line placeholder-line--meta w-1/2" />
                <Skeleton class="placeholder-line placeholder-line--badges w-2/5" />
                <Skeleton class="placeholder-line placeholder-line--meta w-1/3" />
            </Card>
        </div>
    </div>
</template>

<style scoped src="./gallery-grid.css"></style>
<style scoped>
/* A first-page placeholder in the card's own measures (GalleryCard: the
   md pad and gap, the 4:3 media, then the title, meta, basis and stats
   rows). */
.gallery-card-placeholder {
    display: flex;
    flex-direction: column;
    gap: var(--card-gap);
    padding: var(--card-pad);
}
.placeholder-line {
    block-size: 1.3rem;
    border-radius: var(--radius-floor, 0.25rem);
}
.placeholder-line--meta {
    block-size: 1.2rem;
}
.placeholder-line--badges {
    block-size: 1.375rem;
}
</style>
