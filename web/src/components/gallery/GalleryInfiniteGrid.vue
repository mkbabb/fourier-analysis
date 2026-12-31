<script setup lang="ts">
import type { GalleryTier, Visualization } from "@/lib/types";
import { InfiniteScroll } from "@mkbabb/glass-ui/infinite-scroll";
import { Skeleton } from "@mkbabb/glass-ui/skeleton";
import GalleryCard from "./GalleryCard.vue";

defineProps<{
    entries: Visualization[];
    /** A listing is on its way: a new first page (the cards on screen stay until it lands), or the next one. */
    loading: boolean;
    /** The next page is on its way: its row of placeholders stands under the cards. */
    loadingMore: boolean;
    hasMore: boolean;
    adminMode: boolean;
    likedHashes: Set<string>;
    selectedHashes?: Set<string>;
}>();

/**
 * X.F.W3 `.e` / `fr-GalleryCardModal GCM-47` ⊕ `GCM-39` — the union is
 * imported, and the relayed payload is named for what the card sends: a slug.
 */
const emit = defineEmits<{
    "load-more": [];
    "card-click": [entry: Visualization];
    like: [slug: string];
    "set-tier": [slug: string, tier: GalleryTier];
    delete: [slug: string];
    "toggle-select": [slug: string, checked: boolean];
}>();
</script>

<template>
    <div class="gallery-grid-host flex flex-col gap-2 px-[var(--page-gutter)]">
        <InfiniteScroll :has-more="hasMore" :is-loading="loading" @load-more="emit('load-more')">
            <div class="gallery-grid grid gap-3" :data-admin="adminMode || undefined">
                <GalleryCard
                    v-for="entry in entries"
                    :key="entry.slug"
                    :entry="entry"
                    :admin-mode="adminMode"
                    :liked-hashes="likedHashes"
                    :selected="selectedHashes?.has(entry.slug) ?? false"
                    @click="emit('card-click', entry)"
                    @like="emit('like', $event)"
                    @set-tier="(slug, tier) => emit('set-tier', slug, tier)"
                    @delete="emit('delete', $event)"
                    @toggle-select="(slug, checked) => emit('toggle-select', slug, checked)"
                />
            </div>
            <!-- X.F.W14U.gallery — UIA-F-184 ⊕ UIA-F-247: loading is glass
                 Skeleton cards in the grid's own measure (the hand-rolled
                 transparent-topped ring is retired, F-71's carry), and the "N
                 loaded" / "No more entries" chatter is gone. LAST-TEN F-02:
                 the next page's row spans the grid's width (`w-full`; in the
                 loader's centring row it shrank to one column). The first
                 page's stand is `GalleryPlaceholders`. -->
            <template #loading>
                <div
                    v-if="loadingMore"
                    class="gallery-grid grid w-full gap-3 pt-3"
                    role="status"
                    aria-label="Loading more visualizations"
                >
                    <Skeleton v-for="i in 3" :key="i" class="aspect-[4/3] rounded-card" />
                </div>
            </template>
        </InfiniteScroll>
    </div>
</template>

<style scoped src="./gallery-grid.css"></style>
