<script setup lang="ts">
/**
 * Convergence transport — play control, the one scrub composition, N=… count.
 *
 * X.F.W3 `.a` — `fr-AnimationControls C-4 / M-1 / M-14` ⊕ `fr-ConvergenceTimeline
 * L·D-7`. This file WAS a verbatim fork of `visualization/GlassTimeline.vue` (renamed `FourierTimeline.vue` at X.F.W14V.u4, UIA-F-239):
 * the same latch, the same `[0..1] → [0..100]` adapter, the same dead retint
 * token, re-authored a second time because the original had no `modelValue` and
 * no emits and bound the animation store directly. The composition is
 * parameterised now, so what is left here is what was always genuinely this
 * site's: a play button, a harmonic count, and the wiring between them.
 *
 * The scrub axis, the session pair, the caret and the announcement all live in
 * the composition. This host's own contribution to them is one decision —
 * `step` — and it is the decision `C·C-7` demanded be made inside the
 * re-derivation rather than after it. See below.
 *
 * ⊘ The parent's event surface is UNCHANGED (`toggle-play` · `scrub-start` ·
 * `scrub-move` · `scrub-end` over `t` · `playing` · `activeCount` ·
 * `totalHarmonics`): `ConvergencePlot.vue` is another unit's file, and a fold
 * that re-cut its callsite would be this unit writing outside its bounds.
 */
import { Button } from "@mkbabb/glass-ui/button";
import { Pause, Play } from "@lucide/vue";
import FourierTimeline from "@/components/shared/FourierTimeline.vue";

const props = defineProps<{
    /** The sweep's position as it is shown, read here so it re-renders this row and not the plot above it. */
    at: () => number;
    playing: boolean;
    activeCount: number;
    totalHarmonics: number;
}>();

const emit = defineEmits<{
    "toggle-play": [];
    "scrub-start": [];
    "scrub-move": [t: number];
    "scrub-end": [];
}>();

/**
 * `fr-ConvergenceTimeline C·C-7`, THE AXIS DECISION.
 *
 * The integer `[0..100]` axis the fork carried under-resolved the quantity this
 * control actually moves: adjacent harmonics are 0.004823 apart at the tightest,
 * and 99 of 99 pairs fell inside a single step — so a third of the sweep
 * addressed positions the reader could not reach. `:max="1000"` was the named
 * ANTI-CURE, on the ground that it multiplies the announcement rate tenfold.
 *
 * On the float axis, step and announcement are no longer the same knob. `0.001`
 * is five times finer than the tightest harmonic gap, so every pair is
 * addressable; and the announcement is `valueText`, keyed on the HARMONIC
 * COUNT, so it changes at most once per harmonic however fine the step is. The
 * anti-cure's objection is answered by arithmetic rather than conceded to.
 */
const STEP = 0.001;

/**
 * `D·D-4` / `C·C-3` / `D·D-3` — the `aria-valuenow`/`-valuemin`/`-valuemax`
 * trio this replaces was a FALLTHROUGH onto the component root, where the
 * primitive's own range attributes already live on the thumb, so the three
 * either did nothing or announced a different quantity (the harmonic COUNT)
 * than the control moves (the sweep position). `aria-valuetext` went the same
 * way. The count is the humane reading of the position, so it is authored ONTO
 * the thumb through the producer's `valueText` prop — and the count also keeps
 * the live region below, which is what a reader not on the control hears.
 */
const harmonicValueText = (): string =>
    `${props.activeCount} of ${props.totalHarmonics} harmonics`;
</script>

<template>
    <div class="timeline-dock">
        <!-- `D·D-3` / `C·C-2` (SP-7) — the play control was named by nothing at
             all: an icon-only Button over two inline SVGs. The label carries the
             ACTION, and `aria-pressed` already carried the state. -->
        <!-- X-DS pass 9 · DS-F11-C1: secondary, so Compute is the one primary. -->
        <Button
            emphasis="secondary"
            size="md" icon-only
            class="play-btn"
            :aria-label="playing ? 'Pause the convergence sweep' : 'Play the convergence sweep'"
            :aria-pressed="playing"
            @click="emit('toggle-play')"
        >
            <!-- X.F.W14U.eq — UIA-F-253: the app's glyph set (lucide), not two
                 inline Font Awesome paths. -->
            <Transition name="icon-swap" mode="out-in">
                <!-- X-DS pass 2 · DS-F2-C10: the one glyph set (filled, size-4),
                     as /v's playback control. -->
                <Pause v-if="playing" class="size-4" fill="currentColor" />
                <Play v-else class="size-4" fill="currentColor" />
            </Transition>
        </Button>

        <div class="timeline-track-wrap">
            <FourierTimeline
                class="convergence-timeline"
                :model-value="at()"
                :step="STEP"
                accessible-name="Convergence sweep position"
                :value-text="harmonicValueText"
                @update:model-value="emit('scrub-move', $event)"
                @scrub-start="emit('scrub-start')"
                @scrub-end="emit('scrub-end')"
            />
        </div>

        <span class="timeline-count" role="status" aria-live="polite">N={{ activeCount }}/{{ totalHarmonics }}</span>
    </div>
</template>

<style scoped>
@reference "tailwindcss";

.timeline-dock {
    @apply flex items-center gap-2 mt-2;
}

.timeline-count {
    font-family: var(--font-mono);
    font-size: var(--type-small);
    color: var(--muted-foreground);
    /* Read text at the small step (audit 42); "N=100/100" at most, so the
       track never moves as the digits change. */
    width: 9ch;
    text-align: right;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
}

/* `D·D-5` + `C·C-5` (SP-9) — the literal box is gone, so the primitive's own
   `icon-only` geometry governs on the comfort axis.
   X.F.W14U.eq — UIA-F-253: the rest of the local repaint (border, plate,
   backdrop, ink, hover and pressed fills over glass's Button) is deleted with
   the Font Awesome paths: the Button's `emphasis` owns its surface, and its
   `aria-pressed` state is the producer's to paint. */
.play-btn {
    flex-shrink: 0;
}

.timeline-track-wrap {
    @apply flex-1 min-w-0 relative flex items-center;
    padding: 0 0.125rem;
}

/* X-DS pass 3 · DS-F3-C5: the 20px track knob is deleted; the composition's
   own thin track (FourierTimeline) is this host's too. */

/* ── Transitions ── */
.icon-swap-enter-active,
.icon-swap-leave-active {
    /* LAST-TEN F-27: the small-state clock (it was 100 ms `ease`). */
    transition: opacity var(--duration-control) var(--ease-out), transform var(--duration-control) var(--spring-press);
}
.icon-swap-enter-from { opacity: 0; transform: scale(0.7); }
.icon-swap-leave-to   { opacity: 0; transform: scale(0.7); }
/* Reduced motion: the glyphs cross-fade at their size. */
@media (prefers-reduced-motion: reduce) {
    .icon-swap-enter-from, .icon-swap-leave-to { transform: none; }
}
</style>
