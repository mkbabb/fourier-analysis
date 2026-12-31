<script setup lang="ts">
import { computed } from "vue";
import { Badge } from "@mkbabb/glass-ui/badge";
import { Button } from "@mkbabb/glass-ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@mkbabb/glass-ui/dialog";
import { Separator } from "@mkbabb/glass-ui/separator";
import type { GalleryTier, Visualization } from "@/lib/types";
import { overlayUrl } from "@/lib/api";
import { useImageSources } from "@/composables/useImageSources";
import { useTimeAgo } from "@/lib/time";
import { basisChips } from "@/components/visualization/lib/basis-display";
import { VIZ_COLORS } from "@/lib/colors";
import TierMark from "./TierMark.vue";
import TierControl from "./TierControl.vue";
import LeaveSignal from "@/components/shared/LeaveSignal";
import {
    ArrowRight,
    Eye,
    Heart,
} from "@lucide/vue";

const props = defineProps<{
    /**
     * The host keeps the card mounted and drives it by `open`, so glass's
     * leave runs to its end; `entry` stays set until `left`.
     */
    open: boolean;
    entry: Visualization;
    adminMode?: boolean;
    isLiked?: boolean;
}>();

// X·F F-D5: an owner's draft image passes the read gate with the session.
const overlayHref = computed(() => overlayUrl(props.entry.image_slug));
const imageSource = useImageSources(() => [overlayHref.value]);

/**
 * X.F.W3 `.e` / `fr-GalleryCardModal GCM-47` ⊕ `GCM-39` — the union is
 * imported rather than re-spelled, and the payload label matches what is
 * actually emitted (`entry.slug`).
 */
const emit = defineEmits<{
    close: [];
    /** The card's leave has finished (its content unmounted). */
    left: [];
    like: [slug: string];
    /** UIA-F-96: the visualization's slug — the saved entity opens at `/v/`. */
    "open-visualizer": [slug: string];
    "set-tier": [slug: string, tier: GalleryTier];
}>();

// D.W4.c — re-pointed onto the glass-ui `<Dialog>` primitive (already in
// use at GalleryView.vue:381 for batch + AdminFlaggedPanel.vue:264 for
// flagged confirms). `<Dialog>` brings role="dialog" + focus-trap +
// Escape-close + return-focus for free — the previous hand-rolled Teleport
// + Transition + Escape listener retires.
const open = computed({
    get: () => props.open,
    set: (v: boolean) => { if (!v) emit("close"); },
});

/**
 * X.F.W3 `.e` / `fr-BasisSelector M-10` — the byte-identical twin of this
 * computed lived in the sibling file, and a third spelling on the canvas. All
 * three now call one builder: the key->family bridge and the mode-label ladder
 * are `lib/basis.ts`'s, and the chip assembly is the display table's.
 */
const basisLabels = computed(() => basisChips(props.entry.active_bases));

/** UIA-F-99: the human title is the dialog's title; the slug is its fallback. */
const name = computed(() => props.entry.title?.trim() || props.entry.slug);

/**
 * X.F.W3 `.e` / `fr-AdminUserList FR-AUL-17` ⊕ `fr-GalleryCardModal GCM-34` —
 * the local copy retires onto `lib/time.ts`.
 *
 * The copy this replaces had the sub-minute floor and nothing else: no cap
 * (`GCM-34`'s "truncates at days forever"), no negative guard, no NaN guard,
 * no `<time>`, and it sampled `Date.now()` DURING RENDER — so on a gallery
 * page left open the ages froze at whatever they read when the card last
 * patched. `useTimeAgo` binds the app's ONE shared clock.
 */
const created = useTimeAgo(() => props.entry.created_at);

/**
 * X.F.W14.u — UIA-F-45: GCM-44's intent was "focus goes to the title", but the
 * handler was a bare `.prevent`: it stopped reka's first-tabbable focus and put
 * focus nowhere, so it stayed on the background card and Tab walked the page
 * behind the dialog. The handler now does what the note says: prevent the
 * default target, then focus the (programmatically focusable) title inside
 * the content, which puts focus inside the trap.
 */
function focusTitle(e: Event) {
    e.preventDefault();
    const title = (e.target as HTMLElement | null)?.querySelector<HTMLElement>("[data-initial-focus]");
    // Focus reads the page's layout. In the press, the dialog has just been
    // mounted and nothing is laid out yet; a frame on, it already is.
    requestAnimationFrame(() => title?.focus({ preventScroll: true }));
}
</script>

<template>
    <Dialog v-model:open="open">
        <!-- X.F.W14U.gallery — UIA-F-99 ⊕ UIA-F-188 ⊕ UIA-F-247: the modal is
             glass's Dialog as published — its plate un-bordered and un-shadowed
             by the consumer (the `border-2` rim and the `.modal-card` cast are
             deleted), a VISIBLE DialogHeader whose DialogTitle is the human title
             in the serif display step and whose DialogDescription carries the
             slug and the age. The Decomposition and Parameters "plates" become
             headed sections; the admin tier is one 3-state ToggleGroup; the
             CTA is the primary action. GCM-44 stands: focus opens on the title. -->
        <!-- X.F.W14V.au4 — A2-FO-L2-9: no `w-full`. It overrode glass's gutter
             clamp (`min(100% - 2 * --space-section, 32rem)`), so on a phone
             the room's corners sat on the viewport edges; the 28rem cap stays. -->
        <DialogContent
            surface="opaque"
            scroll
            class="max-w-[28rem]"
            @open-auto-focus="focusTitle"
        >
            <LeaveSignal @left="emit('left')" />
            <DialogHeader>
                <DialogTitle class="font-serif-math" tabindex="-1" data-initial-focus>
                    {{ name }}
                </DialogTitle>
                <DialogDescription class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span v-if="entry.title">{{ entry.slug }}</span>
                    <span v-if="entry.title" aria-hidden="true">·</span>
                    <time :datetime="created.datetime" :title="created.absolute">{{ created.text }}</time>
                    <!-- X.F.W14V.au4 — A2-FO-L1-10: the one tier readout. -->
                    <Badge v-if="entry.tier === 'featured' || entry.tier === 'saved'" variant="outline" size="sm">
                        <TierMark :tier="entry.tier" labelled :size="12" />
                    </Badge>
                </DialogDescription>
            </DialogHeader>

            <div class="modal-media">
                <img :src="imageSource(overlayHref)" alt="" />
            </div>

            <!-- Stats. GCM-36: the like control's name is fixed ("Like"), the
                 state rides `aria-pressed`, the count is its description. -->
            <div class="flex items-center gap-4">
                <span class="inline-flex items-center gap-[0.3rem] modal-stat text-muted-foreground">
                    <Eye :size="16" aria-hidden="true" />
                    <span class="tabular-nums">{{ entry.views }}</span>
                    <span>views</span>
                </span>
                <Button
                    emphasis="quiet"
                    size="sm"
                    class="like-btn"
                    :aria-pressed="isLiked"
                    aria-label="Like"
                    :aria-describedby="`modal-like-count-${entry.slug}`"
                    @click="emit('like', entry.slug)"
                >
                    <Heart :size="16" :fill="isLiked ? 'currentColor' : 'none'" aria-hidden="true" />
                    <span :id="`modal-like-count-${entry.slug}`" class="tabular-nums">{{ entry.likes }}</span>
                    <span class="text-muted-foreground" aria-hidden="true">likes</span>
                </Button>
            </div>

            <Separator decorative />

            <section class="modal-section" aria-labelledby="modal-decomposition">
                <h3 id="modal-decomposition" class="modal-section-title font-serif-math">Decomposition</h3>
                <p v-if="!basisLabels.length" class="text-small text-muted-foreground">
                    No basis functions recorded for this visualization.
                </p>
                <div v-else class="flex flex-wrap gap-1">
                    <Badge
                        v-for="b in basisLabels"
                        :key="b.label"
                        variant="outline"
                        size="sm"
                        class="basis-tint inline-flex items-center gap-[0.2rem] font-medium whitespace-nowrap"
                        :style="{ '--pill-c': b.color }"
                    >
                        <span class="font-serif-math font-semibold text-[1.1em]" aria-hidden="true">{{ b.icon }}</span>
                        {{ b.label }}
                    </Badge>
                </div>
            </section>

            <section class="modal-section" aria-labelledby="modal-parameters">
                <h3 id="modal-parameters" class="modal-section-title font-serif-math">Parameters</h3>
                <div class="flex items-center justify-between">
                    <span class="text-small text-muted-foreground">Harmonics</span>
                    <span class="text-base font-semibold tabular-nums" :style="{ color: VIZ_COLORS.fourier }">
                        N={{ entry.n_harmonics }}
                    </span>
                </div>
            </section>

            <section v-if="adminMode" class="modal-section">
                <!-- X.F.W14V.au4 — A2-FO-L1-10: the one tier setter. -->
                <TierControl :tier="entry.tier" @set="(t) => emit('set-tier', entry.slug, t)" />
            </section>

            <DialogFooter>
                <!-- UIA-F-96: opens the saved visualization (`/v/<slug>`), its
                     own settings, not the image's working draft. GCM-35: the
                     script F is ornament. -->
                <Button emphasis="primary" size="md" class="gap-1.5" @click="emit('open-visualizer', entry.slug)">
                    <span class="font-serif-math" aria-hidden="true">&Fscr;</span>
                    <span>Open Visualizer</span>
                    <ArrowRight class="h-4 w-4" aria-hidden="true" />
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

<style scoped>
/* UIA-F-247: the media sits on `--radius-media` inside the Dialog's padding,
   at its own aspect (the contour overlay is contained, never cropped). */
.modal-media {
    display: flex;
    align-items: center;
    justify-content: center;
    aspect-ratio: 16 / 10;
    overflow: hidden;
    border-radius: var(--radius-media);
    background: var(--muted);
}
.modal-media img {
    width: 100%;
    height: 100%;
    object-fit: contain;
}

.modal-section {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
}
/* X-DS pass 6 · DS-F8-C2: one type ladder in the dialog. The title takes glass's
   dialog-title step (it outranks the body-step description); a section heading
   and its field labels share glass's `small` step, the heading carried by its
   weight; the views readout takes the step of the like control beside it. */
.modal-section-title {
    font-size: var(--type-small);
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--foreground);
}

/* A.W2.e — basis-tint colour projection over `<Badge variant="outline">`,
   the GalleryCard recipe. */
.basis-tint {
    background: color-mix(in srgb, var(--pill-c) 12%, transparent);
    border-color: color-mix(in srgb, var(--pill-c) 30%, transparent);
    color: var(--pill-c);
}

/* GCM-45 — the flat stat-counter look; the state paints from `aria-pressed`
   (FR-COB-3). X.F.W14V.au1 — A2-FO-L2-17: the local `min-height: 1.5rem`
   literal is deleted. Unlayered, it beat glass Button's coarse-pointer floor
   (`[data-control-target]` → `--touch-target`), so on touch the Like measured
   82.5×34. The target is glass's again: 24 px on a fine pointer, 44 on touch. */
.modal-stat {
    font-size: var(--control-text-sm);
}

.like-btn {
    padding: 0.25rem 0.375rem;
    margin-inline-start: -0.375rem;
    background: transparent;
    gap: 0.3rem;
    color: var(--muted-foreground);
}
.like-btn:hover,
.like-btn[aria-pressed="true"] {
    color: var(--like);
    background: transparent;
}
</style>
