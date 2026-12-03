<script setup lang="ts">
import { FadingScroll } from "@mkbabb/glass-ui/fading-scroll";
import { spectrumColor, type TrigHarmonic } from "@/lib/equation/harmonics";

defineProps<{
    harmonics: TrigHarmonic[];
    hoveredCurve: string | null;
    /** UIA-F-201 — the series' variable (the equation's), one across the page. */
    variable?: string;
    /** X-DS pass 2 · DS-F2-C9: a narrow plot — one wrapped row under the
     *  curves, no plate (the hue dots and labels are kept). */
    wrapped?: boolean;
    /** X-DS pass 4 · DS-F4-C7: how many harmonics the plot has drawn so far
     *  (the timeline's N); entries past it are named but not yet on screen. */
    drawn?: number;
    /** The plot's layers shown (a hidden layer's rows dim with it, on a fade). */
    showOriginal?: boolean;
    showHarmonics?: boolean;
}>();

const emit = defineEmits<{
    hover: [key: string];
    leave: [];
}>();
</script>

<template>
    <!-- `D-7` ⊕ `FR-EQR-23` — ONE adoption, two records. `scrollbar-width: thin`
         was the ENTIRE overflow affordance on a column that routinely overflows
         (one entry per harmonic, up to the UI's 100), and `M-R2`'s ordering lock
         is discharged by the same edit: the producer's port ships `tabindex="0"`
         and `role="region"` when named, so the `scrollable-region-focusable`
         finding cannot fire ahead of the hover findings on this route. -->
    <FadingScroll
        v-if="harmonics.length"
        axis="y"
        aria-label="Curve legend"
        class="legend-overlay"
        :class="wrapped ? 'legend-overlay--wrapped' : 'legend-overlay--column'"
    >
        <div class="legend-entry" :class="{ 'is-hovered': hoveredCurve === 'sum' }"
            @pointerenter="emit('hover', 'sum')" @pointerleave="emit('leave')">
            <span class="legend-dot legend-dot--golden" />
            <span class="legend-label legend-label--golden">Sum</span>
        </div>
        <div class="legend-entry" :class="{ 'is-hovered': hoveredCurve === 'original', 'is-layer-off': showOriginal === false }"
            @pointerenter="emit('hover', 'original')" @pointerleave="emit('leave')">
            <span class="legend-dot legend-dot--dashed" />
            <span class="legend-label">f({{ variable ?? "x" }})</span>
        </div>
        <div v-if="!wrapped" class="legend-divider" />
        <div
            v-for="(h, i) in harmonics" :key="h.k"
            class="legend-entry"
            :class="{ 'is-hovered': hoveredCurve === `h-${i}`, 'is-undrawn': drawn != null && i >= drawn, 'is-layer-off': showHarmonics === false }"
            @pointerenter="emit('hover', `h-${i}`)"
            @pointerleave="emit('leave')"
        >
            <span class="legend-dot legend-dot--harmonic" :style="{ '--legend-hue': spectrumColor(i, harmonics.length) }" />
            <span class="legend-label">n={{ h.k }}</span>
        </div>
    </FadingScroll>
</template>

<style scoped>
@reference "tailwindcss";

/* The port's own `overflow-y` / `scrollbar-width` belong to `<FadingScroll>`
   now; what stays here is placement, plate and rhythm. */
/* X.F.W14U.eq — UIA-F-205: the legend is the plot's second cell (its own
   gutter), never an overlay on the curves. */
.legend-overlay {
    flex: none;
    align-self: flex-start;
    max-height: 100%;
    padding: 0.5rem;
    min-width: 5.5rem;
}
.legend-entry + .legend-entry {
    margin-top: 2px;
}
/* X-DS pass 4 · DS-F4-C7: beside the plot the legend is plate-less too (the
   DS-F2-C9 wrapped legend's idiom), set off from the curves by one hairline
   rule, not a glass plate inside the plot's plate.
   X-DS F2R · DS-F2R-C5: the column stretches to the plot's height, so the
   rule runs the plot's full side instead of stopping in mid-air at the
   legend's own content height. */
.legend-overlay--column {
    align-self: stretch;
    border-inline-start: 1px solid var(--border);
}
.legend-overlay--wrapped {
    display: flex;
    flex-wrap: wrap;
    align-self: stretch;
    min-width: 0;
    max-height: 4.5rem;
    padding: 0;
    column-gap: 0.25rem;
}
.legend-overlay--wrapped .legend-entry + .legend-entry {
    margin-top: 0;
}

.legend-entry {
    @apply flex items-center gap-2.5 px-2 py-1 rounded cursor-default;
    /* LAST-TEN F-27: the small-state clock (it was 100 ms `ease`). */
    transition:
        background-color var(--spring-press-duration) var(--spring-press),
        opacity var(--duration-normal) var(--ease-standard);
}
/* A layer the stage dock hides dims its rows with it, on a fade. */
.legend-entry.is-layer-off {
    opacity: 0.4;
}
.legend-entry:hover,
.legend-entry.is-hovered {
    background: color-mix(in srgb, var(--foreground) 6%, transparent);
}

.legend-divider {
    height: 1px;
    margin: 3px 0;
    background: color-mix(in srgb, var(--foreground) 6%, transparent);
}

.legend-dot {
    @apply shrink-0 rounded-full;
    width: 10px;
    height: 10px;
}
/* X-DS pass 1 · F1-10 — the flat amber dot; its glow is deleted. */
.legend-dot--golden {
    background: var(--viz-amber);
}
/* X-DS F4C · DS-F4C-C2: f is a dashed line on the plot, so its key is a short
   dashed line, not a dashed ring (which read as a spinner). The entry centres
   its items, so the 2px rule sits on the row's dot axis; it overhangs the
   10px dot column by 2px each side, so the labels stay on one edge.
   X-DS fourier pass 6 · DS-F6-C2: the key is inked as its curve is drawn
   (ConvergencePlot strokes f in the canvas's `--muted-foreground`). */
.legend-dot--dashed {
    width: 14px;
    height: 0;
    margin-inline: -2px;
    border-radius: 0;
    border-top: 2px dashed var(--muted-foreground);
}

.legend-label {
    @apply select-none;
    font-family: var(--font-mono);
    color: var(--muted-foreground);
    /* FORTY-SECOND A: the legend is read, so it takes the small step (14 px). */
    font-size: var(--type-small);
    line-height: var(--type-leading-small);
}
/* DS-F4-C7: a drawn harmonic is named in full ink; one the sweep has not
   reached yet keeps the muted ink and a hollow dot (its hue as a ring). */
.legend-entry:not(.is-undrawn) .legend-label {
    color: var(--foreground);
}
.legend-dot--harmonic {
    background: var(--legend-hue);
}
.legend-entry.is-undrawn .legend-dot--harmonic {
    background: transparent;
    border: 1.5px solid var(--legend-hue);
}
/* Canon F9: the hue marks the sum; bold restated it. */
.legend-label--golden {
    color: var(--viz-amber);
}
</style>
