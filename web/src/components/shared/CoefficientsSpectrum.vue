<script setup lang="ts">
/**
 * CoefficientsSpectrum — the shared Fourier-spectrum readout extracted from
 * the visualization route's `CoefficientsPanel` (D7) and the equation route's
 * `EqCoefficientsPanel` (D11). The two consumers were ~95% identical: the
 * amplitude-bar `TransitionGroup`, the per-component hover tooltip, and the
 * count/expand readout. Since X.F.W14V.au3 (A2-FO-L1-6) the two panels are
 * one, `shared/CoefficientsPanel.vue`. The `#graph` slot that carried the
 * visualization route's `FrequencyGraph` had no filler after UIA-F-169 (one
 * amplitude view); it and the orphaned `FrequencyGraph.vue` are deleted
 * (X.F.W14V.au6, A2-FO-L1-22).
 *
 * B.W2.c — per-component amplitude readouts are damped numerals and the
 * bespoke `:hover` CSS tooltip lifts to the glass-ui `Tooltip` primitive
 * (the local shim wraps `Tooltip` + `TooltipTrigger` + `TooltipContent`),
 * discharging the L5 §5 A8 LOW a11y gap.
 *
 * F.W1 / B-4 — `@mkbabb/glass-ui/animated-digit` is definition-absent at the
 * adopted pin and this file was its only consumer repo-wide. The cure is NOT a
 * rename: the damping composable `useAnimatedNumber` is published on `./motion`
 * at BOTH pins, so the readout is hand-wired below onto the producer's own
 * smoother, with the tabular-numeral font features owned here (`fira-code
 * tabular-nums`) rather than inherited from a deleted component. `initial`
 * seeds the smoother at the first amplitude, so a freshly mounted row does not
 * animate up from zero.
 */
import { computed, defineComponent, h, toRef } from "vue";
import { Button } from "@mkbabb/glass-ui/button";
import { FadingScroll } from "@mkbabb/glass-ui/fading-scroll";
import { useAnimatedNumber } from "@mkbabb/glass-ui/motion";
import { ChevronDown, ChevronUp } from "@lucide/vue";
import { Tooltip } from "@/components/ui/tooltip";
import type { BasisComponent } from "@/lib/types";
import { formatNumber } from "@/lib/format";

const props = withDefaults(
    defineProps<{
        components: BasisComponent[];
        /** Copy shown when there are no components to plot. */
        emptyText?: string;
        /**
         * Canon F8: a real series' c₋ₙ is cₙ's mirror, so its rows came in
         * identical pairs. Paired, the list is one row per ±n.
         */
        paired?: boolean;
    }>(),
    {
        emptyText: "Compute to see coefficients",
    },
);

/** The longer list, kept by the panel: the readout is only mounted while its layer is open. */
const expanded = defineModel<boolean>("expanded", { default: false });

const rows = computed(() =>
    props.paired ? props.components.filter((c) => c.index >= 0) : props.components,
);

const topComponents = computed(() =>
    rows.value.slice(0, expanded.value ? 40 : 12),
);

const totalComponents = computed(() => rows.value.length);

/** The row's index: `±n` for a pair, signed `n` otherwise (true minus). */
function indexLabel(n: number): string {
    if (props.paired) return n === 0 ? "0" : `\u00b1${n}`;
    return n < 0 ? `\u2212${-n}` : `+${n}`;
}

const maxAmplitude = computed(() =>
    topComponents.value.length ? topComponents.value[0].amplitude : 1,
);

function spectrumColor(i: number, total: number): string {
    const hue = (1 - i / Math.max(total - 1, 1)) * 300;
    return `hsl(${hue}, 85%, 55%)`;
}

function formatPhase(phase: number): string {
    return `${formatNumber((phase * 180) / Math.PI)}°`;
}

function formatPercent(amplitude: number): string {
    if (!maxAmplitude.value) return "0%";
    return `${formatNumber((amplitude / maxAmplitude.value) * 100)}%`;
}

function fmtAmplitude(v: number): string {
    return formatNumber(v);
}

/**
 * The per-row damped amplitude readout (B-4's hand-wire). One `useAnimatedNumber`
 * per row, owned by the row, because the smoother is a per-value scope and the
 * rows live in a `v-for`.
 */
const AmplitudeReadout = defineComponent({
    name: "AmplitudeReadout",
    props: {
        value: { type: Number, required: true },
        format: { type: Function as unknown as () => (v: number) => string, required: true },
    },
    setup(props) {
        const { current } = useAnimatedNumber(toRef(props, "value"), {
            initial: props.value,
        });
        return () =>
            h(
                "span",
                { class: "flex-none min-w-[6.5ch] text-right fira-code text-muted-foreground tabular-nums" },
                props.format(current.value),
            );
    },
});
</script>

<template>
    <!-- X-DS pass 3 · DS-F3-C15: the unlabelled "12 / 41" readout is deleted.
         Canon F8: the list's one label is its column head, n and |cₙ|. -->
    <div class="pt-1">
        <div v-if="topComponents.length">
            <div class="flex items-center gap-2 pe-1 pb-1 text-caption text-muted-foreground" aria-hidden="true">
                <span class="w-8 text-right font-serif-math italic">n</span>
                <span class="flex-1" />
                <span class="flex-none min-w-[6.5ch] text-right font-serif-math italic">|c<sub>n</sub>|</span>
            </div>
            <!-- X.F.W3 `.d` — `fr-CoefficientsSpectrum M-6`, THE FadingScroll
                 ADOPTION FAMILY. This was an unnamed 300px scroll port with no
                 `tabindex`, no `role` and no name, and the consequence is the
                 row's own sentence: a keyboard user presses "Show more", the
                 list grows from 12 rows to 40, and they reach nothing — the
                 port that now overflows is not in the tab order and announces
                 itself to nobody. The producer's own note is the same finding
                 from the other side: "Unnamed ports remain ordinary focusable
                 scroll containers."

                 `./fading-scroll` ships at the pin and IS the port: one div
                 carrying `role="region"`, the name, `tabindex="0"` and
                 state-aware edge feathering. The `max-h` rung and the row
                 spacing stay here — they are this readout's, not the port's.

                 "Show more" is deliberately OUTSIDE the port: it is the control
                 that changes what the port holds, so it may not scroll out of
                 reach of the person operating it.

                 ⊘ `overscroll-behavior` on the port is SS-13's, not this
                 edit's, and is carried named rather than smuggled in. -->
            <FadingScroll
                axis="y"
                aria-label="Fourier coefficient spectrum"
                class="max-h-[300px]"
            >
                <!-- X.F.W14V.u4 — UIA-F-146: the TransitionGroup's children were the
                     Tooltips themselves (a fragment root, so nothing could animate
                     and every load warned), and each tooltip wrapped a row no
                     keyboard could reach. Each row is now a list item the group
                     animates, and the row the tooltip describes takes focus. -->
                <TransitionGroup name="coeff-list" tag="ul" class="space-y-1">
                    <li
                        v-for="(comp, i) in topComponents"
                        :key="`${comp.index}-${i}`"
                    >
                    <Tooltip side="bottom">
                        <!-- X-DS pass 2 · DS-F2-C2: the row is on the caption rung,
                             below the layer's labels, and the readout column is
                             sized in ch from its widest value ("103.19"), never clipped. -->
                        <div class="coeff-row flex items-center gap-2 pe-1 text-caption" tabindex="0">
                            <span class="w-8 text-right fira-code text-muted-foreground tabular-nums">
                                {{ indexLabel(comp.index) }}
                            </span>
                            <!-- X-DS pass 3 · DS-F3-C15: the bars grow from a square
                                 baseline with near-square ends, so a short bar reads
                                 as a bar and the smallest is a 1 px hairline on the
                                 axis, not a rounded cap that reads as a stray glyph. -->
                            <!-- LAST-TEN F-26: the bar is the track's full width,
                                 scaled to its share (`transform`, on the dock
                                 spring): a new spectrum moves no layout. It was
                                 `transition-all` over `width` for 500 ms. -->
                            <div class="flex-1 h-3 rounded-e-xs bg-muted/50 overflow-hidden">
                                <div
                                    class="coeff-bar h-full rounded-e-xs"
                                    :style="{
                                        '--bar-share': comp.amplitude / maxAmplitude,
                                        backgroundColor: spectrumColor(i, topComponents.length),
                                    }"
                                />
                            </div>
                            <AmplitudeReadout :value="comp.amplitude" :format="fmtAmplitude" />
                        </div>
                        <template #content>
                            <div class="flex items-center gap-1.5 mb-1">
                                <span class="inline-block w-2 h-2 rounded-full" :style="{ backgroundColor: spectrumColor(i, topComponents.length) }" />
                                <span>n = {{ indexLabel(comp.index) }}</span>
                            </div>
                            <div class="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-caption">
                                <span class="text-muted-foreground">Amplitude</span>
                                <span class="fira-code">{{ formatNumber(comp.amplitude) }}</span>
                                <span class="text-muted-foreground">Phase</span>
                                <span class="fira-code">{{ formatPhase(comp.phase) }}</span>
                                <span class="text-muted-foreground">Relative</span>
                                <span class="fira-code">{{ formatPercent(comp.amplitude) }}</span>
                                <span class="text-muted-foreground">Re / Im</span>
                                <span class="fira-code">{{ formatNumber(comp.coefficient[0]) }} / {{ formatNumber(comp.coefficient[1]) }}</span>
                            </div>
                        </template>
                    </Tooltip>
                    </li>
                </TransitionGroup>
            </FadingScroll>

            <!-- UIA-F-146: the condition sits on the Tooltip, so its trigger is always
                 the Button and never an empty comment node. -->
            <Tooltip v-if="totalComponents > 12" :text="expanded ? 'Collapse to top 12 coefficients' : `Show top 40 of ${totalComponents} coefficients`">
                <Button
                    emphasis="quiet"
                    size="sm"
                    class="mt-2 w-full gap-1 text-muted-foreground"
                    @click="expanded = !expanded"
                >
                    <span class="chevron-pair" :data-turned="expanded" aria-hidden="true">
                        <ChevronDown class="h-3.5 w-3.5" />
                        <ChevronUp class="chevron-pair-turned h-3.5 w-3.5" />
                    </span>
                    {{ expanded ? "Show less" : "Show more" }}
                </Button>
            </Tooltip>
        </div>

        <p v-else class="text-caption text-muted-foreground py-3 text-center">
            {{ emptyText }}
        </p>
    </div>
</template>

<style scoped>
@reference "tailwindcss";
/* LAST-TEN F-26: the bar's share is a scale from the axis (a 1 px floor
   against a ~240 px track keeps the smallest a hairline), travelling on the
   dock spring; the hue steps on the control clock. */
.coeff-bar {
    transform-origin: left center;
    transform: scaleX(max(var(--bar-share), 0.004));
    transition:
        transform var(--spring-dock-duration) var(--spring-dock),
        background-color var(--duration-control) var(--ease-standard);
}
/* A.W3.d — named properties + canonical tokens, no `transition: all`.
   LAST-TEN F-26: rows enter on the presentation spring and leave on the
   ease-out exit clock (they were 300 / 200 ms on the standard bezier). */
.coeff-list-enter-active {
    transition: opacity var(--duration-fast) var(--ease-out), transform var(--spring-present-duration) var(--spring-present);
}
.coeff-list-leave-active {
    transition: opacity var(--spring-present-exit-duration) var(--ease-out), transform var(--spring-present-exit-duration) var(--ease-out);
}
.coeff-list-enter-from {
    opacity: 0;
    transform: translateX(-8px);
}
.coeff-list-leave-to {
    opacity: 0;
    transform: translateX(8px);
}
.coeff-list-move {
    transition: transform var(--spring-dock-duration) var(--spring-dock);
}
/* Reduced motion: rows fade in and out where they stand, and a bar's new
   share and a row's new place arrive on the short eased clock the site's
   other resizes take under reduced motion, never the spring. */
@media (prefers-reduced-motion: reduce) {
    .coeff-list-enter-from,
    .coeff-list-leave-to {
        transform: none;
    }
    .coeff-bar,
    .coeff-list-move {
        transition-duration: var(--duration-fast);
        transition-timing-function: var(--ease-standard);
    }
}

.coeff-row {
    cursor: default;
}
</style>
