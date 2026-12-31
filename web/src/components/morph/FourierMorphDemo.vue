<template>
    <div class="demo-page">
        <!-- The dock already names the page (Morph); its heading is for
             assistive technology only, so the stage leads the page. -->
        <h1 class="demo-title sr-only">Fourier Morph</h1>

        <!-- X.F.W14U.misc — UIA-F-115: the morph is the page's dominant
             content. At >=1024px the stage takes the wider column (about 55%)
             and stays in view while the controls beside it scroll; below, the
             stage band is sticky at the top of the scroller, so tuning a
             control never scrolls the thing it tunes away. UIA-F-254: Export
             and Reset sit under the stage they act on, at secondary weight. -->
        <div class="demo-layout">
            <!-- X-DS fourier pass 5 · DS-F5-C1: below 1024px only the plate and
                 its readings pin (`.stage-column`); Export and Reset are one-off
                 actions and scroll with the page (`.stage-rail` is
                 `display: contents` there). Beside the controls the rail is the
                 sticky column, actions under the plate as before. -->
            <div class="stage-rail">
                <section class="stage-column paper-texture" aria-label="Morph stage">
                    <div class="band-grid paper-grid" aria-hidden="true" />
                    <MorphShapePreview
                        :current-path="morph.currentPath.value"
                        :phase="morph.phase.value"
                        :harmonic-level="Math.round(morph.harmonicLevel.value)"
                        :shape-name="currentShapeName"
                        :total-ms="morphConfig.totalMs.value"
                        :disabled="isAnimating"
                        @toggle="handleToggle"
                    />
                </section>
                <div class="stage-actions">
                    <Button emphasis="secondary" size="sm" @click="morphConfig.copyToClipboard()">
                        <component :is="morphConfig.status.value === 'success' ? Check : ClipboardCopy" />
                        {{ morphConfig.status.value === 'success' ? 'Copied' : 'Export' }}
                    </Button>
                    <!-- Enabled, it reads as enabled: Export's emphasis, not
                         glass's quiet ink, which dims by design. -->
                    <Button emphasis="secondary" size="sm" :disabled="isAnimating" @click="handleReset">
                        <RotateCcw />
                        Reset
                    </Button>
                </div>
            </div>

            <div class="controls-column">
                <MorphPhaseConfig
                    title="Settle Out"
                    :duration="morphConfig.config.settleOutMs"
                    :easing="morphConfig.config.settleOutEasing"
                    slider-color="var(--accent-red)"
                    @update:duration="morphConfig.config.settleOutMs = $event"
                    @update:easing="morphConfig.config.settleOutEasing = $event"
                />

                <MorphPhaseConfig
                    title="Morph"
                    :duration="morphConfig.config.morphMs"
                    :easing="morphConfig.config.morphEasing"
                    slider-color="var(--accent-pink)"
                    @update:duration="morphConfig.config.morphMs = $event"
                    @update:easing="morphConfig.config.morphEasing = $event"
                />

                <MorphPhaseConfig
                    title="Settle In"
                    :duration="morphConfig.config.settleInMs"
                    :easing="morphConfig.config.settleInEasing"
                    slider-color="var(--accent-red)"
                    @update:duration="morphConfig.config.settleInMs = $event"
                    @update:easing="morphConfig.config.settleInEasing = $event"
                />

                <!-- UIA-F-208: mid-morph the tiles are disabled (they were
                     silently dropped); UIA-F-210: a tile previews its level and
                     never rewrites the Low/High range. -->
                <HarmonicLevelGrid
                    :shape="currentShape"
                    :levels="morphConfig.previewLevels.value"
                    :active-level="nearestActiveLevel"
                    :low-level="morphConfig.config.lowLevel"
                    :high-level="morphConfig.config.highLevel"
                    :max-level="morphConfig.maxLevel.value"
                    :disabled="isAnimating"
                    @update:low-level="morphConfig.config.lowLevel = $event"
                    @update:high-level="morphConfig.config.highLevel = $event"
                    @select="handlePreviewClick"
                />
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Button } from "@mkbabb/glass-ui/button";
import { ClipboardCopy, Check, RotateCcw } from "@lucide/vue";
import MorphShapePreview from "@/components/morph/MorphShapePreview.vue";
import MorphPhaseConfig from "@/components/morph/MorphPhaseConfig.vue";
import HarmonicLevelGrid from "@/components/morph/HarmonicLevelGrid.vue";
import { useFourierMorph, DEFAULT_MORPH_CONFIG } from "@/composables/useFourierMorph";
import { useMorphConfig } from "@/composables/useMorphConfig";
import { useAtRest } from "@/composables/useAtRest";
import { nearestLevel } from "@/lib/svg-fourier";
// ── Shapes ───────────────────────────────────────────────────────
// X·OD19 ALL — the header toggle's own two shapes, from their one home.
import { moonShape, sunShape } from "@/lib/sun-moon-shapes";
import { isOwnWrite, pageOf, writeParams } from "@/lib/urlState";
import { formatMorphConfig, formatMorphView, parseMorphQuery } from "./morph-query";

/*
 * Owner, 2026-11-15: "Each page should have state defined in the URL". The
 * morph's view is its query (`morph-query.ts`): the picture showing, a
 * previewed level, and the morph's tuning. The link is read before the
 * composables are made, so a cold link opens on its picture and config.
 */
const route = useRoute();
const router = useRouter();
const ownPage = pageOf(route);
const linked = parseMorphQuery(route.query);

const isMoon = ref(linked.shape === "moon");
const currentShapeName = computed(() => (isMoon.value ? "Moon" : "Sun"));
const currentShape = computed(() => (isMoon.value ? moonShape : sunShape));

// ── Config + morph composables ───────────────────────────────────
/* FM-20 — the source-of-truth shape is named HERE, at the only place that knows
   which shape the strip is previewing, rather than guessed inside the config. */
const shapeMaxLevel = computed(() => {
    const levels = currentShape.value.levels;
    return levels[levels.length - 1] ?? DEFAULT_MORPH_CONFIG.highLevel;
});
const morphConfig = useMorphConfig(linked.config, shapeMaxLevel);
const morph = useFourierMorph({ config: { ...morphConfig.config } });

// Sync live config changes into the morph composable
morphConfig.syncWith(morph);

const isAnimating = computed(() => morph.phase.value !== "idle");

const nearestActiveLevel = computed(() =>
    nearestLevel(
        currentShape.value.levels,
        Math.round(morph.harmonicLevel.value),
    ),
);

/** The level a tile previews on the stage; null shows the High level. */
const previewLevel = ref<number | null>(null);

/** The stage at the current picture: its previewed level, or High. */
function showStill(n: number | null) {
    const level = n !== null && morphConfig.previewLevels.value.includes(n) ? n : null;
    previewLevel.value = level;
    if (level === null) morph.setShape(currentShape.value);
    else morph.setLevel(currentShape.value, level);
}

// ── URL ──────────────────────────────────────────────────────────
const writeView = (push: boolean) =>
    writeParams(router, formatMorphView(isMoon.value ? "moon" : "sun", previewLevel.value), push, ownPage);
// The tunings move continuously (sliders): a replace, once the hand lets go. Each
// write is a navigation (the guards, the title, the meta tags), too much per move.
const tuned = useAtRest(() => writeParams(router, formatMorphConfig({ ...morphConfig.config }), false, ownPage));
watch(() => ({ ...morphConfig.config }), tuned.changed);

/*
 * Back and Forward apply the URL they reach: the tunings at once, and the
 * picture by playing the morph to it (a change of picture is never a cut).
 * A URL that arrives mid-morph is applied when the morph lands.
 */
let urlWaiting = false;
function applyUrl() {
    if (isAnimating.value) {
        urlWaiting = true;
        return;
    }
    const v = parseMorphQuery(route.query);
    Object.assign(morphConfig.config, v.config);
    if ((v.shape === "moon") !== isMoon.value) void toggle(false);
    else showStill(v.n);
}
watch(
    () => route.fullPath,
    () => {
        if (isOwnWrite(route.fullPath) || pageOf(route) !== ownPage) return;
        applyUrl();
    },
);
watch(isAnimating, (animating) => {
    if (animating || !urlWaiting) return;
    urlWaiting = false;
    applyUrl();
});

// ── Handlers ─────────────────────────────────────────────────────
onMounted(() => showStill(linked.n));

function handleToggle() {
    void toggle(true);
}

/** Morph to the other picture; `write` pushes the new picture (a reader's press, not Back). */
async function toggle(write: boolean) {
    if (isAnimating.value) return;

    const from = isMoon.value ? moonShape : sunShape;
    const to = isMoon.value ? sunShape : moonShape;
    isMoon.value = !isMoon.value;
    previewLevel.value = null;
    if (write) writeView(true);

    try {
        await morph.morphTo(from, to);
    } catch (err) {
        /* FMD-9's consumer half — see DarkModeToggle for the reasoning. The
           shape state has already advanced, so the destination IS the truthful
           frame; the failure is reported, not swallowed. */
        morph.setShape(to);
        console.error("[FourierMorphDemo] morph engine unavailable; snapped to the destination shape", err);
    }
}

/* X.F.W14U.misc — UIA-F-210: a preview tile PREVIEWS. It used to snap the
   nearer of Low/High to the clicked level, silently rewriting the morph's
   range; the range is the two sliders' alone now. */
function handlePreviewClick(level: number) {
    if (isAnimating.value) return;
    showStill(level === morphConfig.config.highLevel ? null : level);
    writeView(true);
}

function handleReset() {
    /* FMD-5 — Reset was UNGUARDED: pressed mid-morph it called `setShape`,
       whose `stopAnim` resolved the pending `play()` and so ADVANCED the very
       coroutine it meant to kill. The epoch token now makes that resumption a
       no-op, and the guard keeps the config from moving under a live morph in
       the first place. */
    if (isAnimating.value) return;
    morphConfig.reset();
    showStill(null);
    writeView(true);
}
</script>

<style scoped>
@reference "tailwindcss";
/* X.F.W14U.misc — UIA-F-254: `.demo-page` was its own scroll container
   (`overflow-x: hidden` computes `overflow-y: auto`), a second scroller with a
   rail mid-page inside `<main>`, the app's one scroller. `clip` keeps the
   horizontal guard without minting a scroll container, which is also what
   lets the stage stick to `<main>` (UIA-F-115). */
/* FORTY-FIRST A: on a phone the page's cards take glass's room radius, the
   one the stage routes' cards take (`styles/workspace.css`), so the site
   keeps one set of radii. */
@media (width < 40rem) {
    .demo-page {
        --radius-card: var(--radius-3xl);
    }
}

.demo-page {
    width: 100%;
    max-width: 72rem;
    min-width: 0;
    margin: 0 auto;
    /* X-DS pass 2 · DS-F2-C5: the side gutter is the app's `--page-gutter`
       at every width (the page sat on an 8 px gutter at 390, where the dock,
       /paper and /gallery hold 16 px). */
    padding: var(--space-body) var(--page-gutter) var(--space-section);
    font-family: var(--font-serif);
    overflow-x: clip;
    box-sizing: border-box;
}

/* X.F.W14.h · OA-45 — the page title and lede on glass's type scale
   (`--type-display-1`, fluid; `--type-body` for the lede). Below them every
   card title sits on `--type-subheading` (MorphPhaseConfig, HarmonicLevelGrid;
   X-DS pass 14 · DS-F16-C1: display-1's floor is `--type-heading`, so a card
   title on that rung matched the page title at narrow widths). */
.demo-title {
    font-family: var(--font-serif);
    font-size: var(--type-display-1);
    line-height: var(--type-leading-display);
    font-weight: 400;
    margin-bottom: var(--space-atom);
    color: var(--foreground);
}

/* ── Layout (UIA-F-115) ─────────────────────── */

.demo-layout {
    display: flex;
    flex-direction: column;
    gap: var(--space-family);
}

/* Below 1024px the stage band sticks to the top of `<main>` on the page's own
   ground, so the controls scroll beneath it. X-DS DS-F-C6: that ground is the
   paper grid, not a flat --background slab. X-DS pass 4 · DS-F4-C2: the band
   carries the shell's layers exactly (App.vue): the page tone with the
   `.paper-texture` ground, and glass's `.paper-grid` as its own layer above
   it, both fixed to the viewport, so band and page are one tone and the lines
   run through unbroken. It spans the scroller's full inline size (out over
   `.demo-page`'s gutter), so nothing scrolling under it shows beside it.
   X-DS DS-F5-C4 (folds DS-F4-C2's hunk): it ends on one hairline, so content
   scrolls under a rule, not under a cut. X-DS pass 15 · DS-F15X-T1: the rule
   is --border, not --border-soft, which all but vanished on the dark paper
   ground at 1px, so the rule reads in both themes. X-DS fourier pass 8
   (critic F8C) · DS-F8C-C3: /paper's band recipe (DS-F7C-C1) — the rule is
   transparent at rest and turns --border only once `<main>` has scrolled
   (App.vue's `data-scrolled`), so at scrollTop 0 no line crosses the grid.
   X-DS fourier pass 10 (critic F10C) · DS-F10C-L1: the rule is the cards'
   measure, not the band's: the band runs out over the gutter so nothing shows
   beside it, and a border on it stood 16px past the cards on each side. It is
   hung under the band's foot (`::after`, inset by the gutter it spans), as
   /paper's band rule (DS-F7C-C1), so it adds nothing to the band's height. */
/* X §0hm D-21: below 1024px the stage is the page's hero, a full-width 1:1
   plate (MorphShapePreview), so it no longer pins: a sticky band that size
   would hold half the phone over the controls, and the 120 px strip it shrank
   to (DS-F5-C1) read as a thumbnail. It scrolls with the page, on the band's
   own ground. */
.stage-column {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-atom);
    margin-inline: calc(-1 * var(--page-gutter));
    padding: var(--space-atom) var(--page-gutter);
    background-color: var(--background);
    background-attachment: fixed;
}

main[data-scrolled] .demo-page::before {
    background: var(--border);
}

/* X-DS fourier pass 5 · DS-F5-C1: the rail is no box below 1024px, so the
   band (plate and readings) is the only sticky thing and Export/Reset are an
   ordinary flex item of `.demo-layout` that scrolls with the controls. */
.stage-rail {
    display: contents;
}

.band-grid {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    background-attachment: fixed;
}

.controls-column {
    display: flex;
    flex-direction: column;
    gap: var(--space-body);
    min-width: 0;
}

/* X-DS pass 16 · DS-F16X-C1: one label column for every control row in the
   column (the phase cards' Duration and Easing, the levels card's Low and
   High), at SliderControl's one-line gate. Stacked at 1024, the four cards'
   fields then start on one x. */
@media (min-width: 1024px) and (pointer: fine) {
    .controls-column {
        --row-label-col: 3.75rem;
    }
}

@media (min-width: 1024px) {
    .demo-layout {
        display: grid;
        /* X-DS pass 2 · DS-F2-C4: the stage column is the plate's own
           measure and the cards take the rest; an 11fr column around a 26rem
           plate left ~200 px of dead grid before the cards. */
        grid-template-columns: 26rem minmax(0, 1fr);
        align-items: start;
    }

    /* X-DS DS-F-C6: the stage starts on the title's axis (one left edge); its
       plate, readouts and actions share the plate's measure (26rem, the
       MorphShapePreview bound). DS-F2-C4: the readouts and the actions both
       start on the plate's edge (one axis, as the title above). */
    /* DS-F5-C1: beside the controls the rail is the sticky column (plate,
       readings, then the actions under them, UIA-F-254); the band itself is
       an ordinary block here. */
    .stage-rail {
        position: sticky;
        top: var(--space-family);
        display: flex;
        flex-direction: column;
        align-items: start;
        gap: var(--space-atom);
    }

    .stage-column {
        position: static;
        margin-inline: 0;
        padding: 0;
        align-items: start;
        background: none;
    }

    /* DS-F10C-L1: beside the controls nothing bands the top, so the cut is
       the page's own: a 1px sticky line in `.demo-page`'s content box (the
       title's and the cards' measure), pulled up through the page's top
       padding to sit on `<main>`'s edge and giving that pixel back, so no
       route moves. The shell draws no rule here (`meta.ownsCut`). */
    .demo-page::before {
        content: "";
        display: block;
        position: sticky;
        top: 0;
        z-index: 1;
        block-size: 1px;
        margin-block: calc(-1 * var(--space-body)) calc(var(--space-body) - 1px);
        pointer-events: none;
    }

    .band-grid {
        display: none;
    }

    .stage-rail > *,
    .stage-column > * {
        width: min(100%, 26rem);
    }
}

/* X-DS DS-F4R-C3: where the controls column has the measure for it (from
   1280 px it is ~43 rem, the page's 72 rem cap less the stage), the three
   phases sit side by side as PRE-DOCK set them, one row of peers, and the
   levels card spans the row beneath, so every phase is above the fold. */
@media (min-width: 1280px) {
    .controls-column {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .controls-column > :last-child {
        grid-column: 1 / -1;
    }
}

/* X·F F-D14a — short landscape (844×390): the stage beside the controls.
   Stacked, the title, a square cut by the fold and every control below it
   meant the instrument was never wholly in view. This is /equation's D-8 query
   (EquationView.vue, `(orientation: landscape) and (max-height: 500px)`) and
   its form: the stage on the left, fitted to the viewport's height and held
   there, the title and the controls on the right. The query is stated once per
   route because the two routes' grids are their own (glass Configurator's on
   /equation, this page's on /morph); the breakpoint is the one shared fact. */
@media (orientation: landscape) and (max-height: 500px) {
    .demo-page {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-rows: auto auto 1fr;
        column-gap: var(--space-family);
        align-items: start;
    }
    .demo-layout,
    .stage-rail {
        display: contents;
    }
    .stage-column {
        grid-column: 1;
        grid-row: 1 / span 3;
        position: sticky;
        top: var(--space-family);
        margin-inline: 0;
        padding: 0;
        background: none;
    }
    .band-grid {
        display: none;
    }
    .demo-header {
        grid-column: 2;
        grid-row: 1;
    }
    .stage-actions {
        grid-column: 2;
        grid-row: 2;
        margin-block-end: var(--space-family);
    }
    .controls-column {
        grid-column: 2;
        grid-row: 3;
    }
}

/* X-DS DS-F5-C5: the actions start on the plate's edge at every width; in
   the phone band the plate now starts on the content box's edge (the row is
   bounded by it), so centred actions sat off the plate's axis. */
.stage-actions {
    display: flex;
    gap: var(--space-atom);
    justify-content: flex-start;
}
</style>
