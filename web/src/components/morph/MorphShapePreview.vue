<template>
    <!-- X·F F-D14b: the stage is ONE card, the plate over its readout. The
         readout hung between the plate and the controls on the page grid; it is
         now the card's foot, under a hairline, as /equation's N = 8/8 sits in
         its stage. The plate keeps its square and its press; the card carries
         the hover tone step the plate's own plate carried. -->
    <Surface surface="opaque" class="demo-stage morph-card">
        <div class="stage-row">
            <!-- SP-7 · FM-1 (= FMD-2), the HOST half. The route's primary and
                 only control had an empty accessible name: a bare `<button>`
                 whose sole child was a bare `<svg>`.
                 ⊘ FR-MSP-10's NAME-CURE LOCK is honoured — the name is derived
                 from TRANSACTION-STABLE state, not from the current shape. A
                 name built from `shapeName` INVERTS the instant the control is
                 activated, which is worse than no name for a screen-reader user
                 mid-gesture. What this button does never changes: it morphs
                 between the two shapes.
                 FMD-6 — `aria-busy` is the state channel the guard already had
                 and never announced: `disabled` alone reads as "broken" during
                 the 350 ms the input is swallowed. -->
            <!-- X.F.W14V.au3 — A2-FO-L1-13: the control's plate is glass's
                 Surface (the local `.cartoon-card` stamp retires app-wide). -->
            <button
                type="button"
                class="morph-button"
                aria-label="Morph between the sun and moon shapes"
                :aria-busy="disabled || undefined"
                @click="$emit('toggle')"
                :disabled="disabled"
            >
                <!-- X-DS fourier pass 14 · DS-F14X-P1: the line is held in
                     SCREEN space (non-scaling-stroke, below), so this width is
                     css px: PRE-DOCK's rendered ~3 px at every plate size. -->
                <FourierMorphSvg
                    :path="currentPath"
                    :stroke-width="3"
                    view-box="0 0 200 200"
                />
            </button>

            <!-- X.F.W3 `.d` — `fr-FourierMorphDemo FMD-12`, the info-chip
                 limb, with `fr-MorphShapePreview D-11`’s mapping rider taken as
                 banked: 3 × `Metric` + 1 × `Chip` with a tone.

                 Eight hand-rolled `.info-chip`s (four desktop, four mobile)
                 restated, in scoped CSS, a readout the design system ships. The
                 mapping is not cosmetic — it is the row's own point: THREE of
                 these are labelled readings (`n=` a harmonic level, a shape
                 name, a duration in ms) and ONE is a STATE with a tone
                 (`phase`). `Metric` is the labelled reading; `Chip` with a
                 `tone` is the toned state. The hand-roll spelled all four the
                 same and then re-toned one of them by class, which is why the
                 phase chip and the duration chip were indistinguishable in
                 structure.

                 ▲ THE BANKED TARGET MOVED AND IS RE-SEATED AT THE PIN:
                 `FM-14` warns `./metric-badge` is GONE at 8.0.0 and the census
                 line says target `./chip`. Measured here: the 8.0.0 export map
                 has `./metric` and `./chip`, and neither `./metric-badge` nor
                 `./toggle-chip`. `Metric` comes from `./metric`, `Chip` from
                 `./chip`.

                 ⊘ `L-06`’s API re-shape belongs to the re-basing decision and
                 is NOT taken: KISS. The four readings keep the words they had. -->
        </div>

        <!-- X.F.W14U.misc — UIA-F-117 ⊕ UIA-F-254: ONE readout row (the
             desktop and mobile copies were the same four readings twice). It
             never re-flows (one line; two fixed rows at phone width, X-DS
             F1-14), and the phase chip reserves the measure of its
             longest word ("settle-out"), so a reading that changes at animation
             rate cannot move the controls below it. -->
        <div class="demo-info">
            <!-- X-DS pass 3 · DS-F3-C13: the phase is a reading, not an action.
                 As a filled Chip it wore the Export button's plate, height and
                 width; it is an inline Metric like its neighbours now, with
                 its tone on the value's ink (the hue-chip ink recipe). -->
            <Metric label="phase" :value="phase" size="sm" posture="inline">
                <template #value>
                    <span class="phase-value" :style="phaseTone ? { '--phase-tone': phaseTone } : undefined">{{ phase }}</span>
                </template>
            </Metric>
            <Metric label="n" :value="harmonicLevel" size="sm" posture="inline" />
            <!-- X-DS pass 12 · DS-F14-C2: the shape reading reserves its longest
                 word, as the phase does, so "total" holds when Sun turns Moon.
                 X-DS pass 13 · DS-F15-C1: both slot-form readings pass their
                 :value too, so glass Metric does not mark them data-empty (and
                 mute the value to the label's ink). -->
            <Metric label="shape" :value="shapeName" size="sm" posture="inline">
                <template #value>
                    <span class="shape-value">{{ shapeName }}</span>
                </template>
            </Metric>
            <!-- The unit rides the value at the value's size, in quieter ink
                 (glass's unit slot sits on the caption step, under the floor). -->
            <Metric label="total" :value="totalMs" size="sm" posture="inline">
                <template #value>{{ totalMs }}<span class="reading-unit"> ms</span></template>
            </Metric>
        </div>
    </Surface>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { Surface } from "@mkbabb/glass-ui/surface";
import { Metric } from "@mkbabb/glass-ui/metric";
import FourierMorphSvg from "@/components/decorative/FourierMorphSvg.vue";

const props = defineProps<{
    currentPath: string;
    phase: string;
    harmonicLevel: number;
    shapeName: string;
    totalMs: number;
    disabled: boolean;
}>();

/**
 * The phase tone the hand-rolled `.info-chip.<phase>` class selectors carried.
 * It is a MAP rather than three class names, because the tone is one fact about
 * the phase and a class per phase is that fact spelled once per rule.
 */
const PHASE_TONE: Record<string, string> = {
    "settle-out": "var(--accent-red)",
    "settle-in": "var(--accent-red)",
    morph: "var(--accent-pink)",
};

const phaseTone = computed(() => PHASE_TONE[props.phase]);

defineEmits<{
    toggle: [];
}>();
</script>

<style scoped>
@reference "tailwindcss";

/* ── Preview stage ──────────────────────────── */

.demo-stage {
    /* A plate's corner is glass's context radius, resolved at the root from
       the card radius; the stage plate resolves it here instead, as glass's
       Card does for itself, so the page's phone radius (FORTY-FIRST A) reaches
       it as it reaches the cards beside it. */
    --radius-ctx: var(--radius-card);
    display: flex;
    flex-direction: column;
    align-items: stretch;
    width: 100%;
    overflow: clip;
    transition: border-color var(--duration-fast) var(--ease-standard),
        transform var(--duration-fast) var(--ease-standard);
}

.stage-row {
    display: flex;
    justify-content: center;
    width: 100%;
}

/* X §0hm D-21: below 1024px the plate is the stage at the column's full
   width, 1:1, with the readings under it (DS-F4R-C4's 7.5rem strip beside a
   column of readings read as a ~120 px thumbnail at 390). It is bounded by the
   plate's desktop measure (26rem) and, in short landscape, by the viewport's
   height, so it stays a square that fits the screen. */
@media (max-width: 1023.98px) {
    .demo-stage {
        width: min(100%, 26rem, 70svh);
        margin-inline: auto;
    }
}

/* X.F.W14U.misc — UIA-F-115: the stage is the page's dominant content. It was
   a fixed 120/180px square; it now takes its column up to a bound — the
   phone band's 7.5rem row below 1024px (DS-F5-C1), 26rem beside the
   controls. */
/* X·F F-D14a: in short landscape the card stands beside the controls
   (FourierMorphDemo's rule) and fits the viewport's height: the plate takes
   what the shell's header, the page's top padding and the readout foot leave. */
@media (orientation: landscape) and (max-height: 500px) {
    .demo-stage {
        /* The plate keeps the square the height allows; the card is as wide
           as its readings, so at the 14 px labels "total 350 ms" still ends
           inside it (the plate's ~230 px measure no longer holds the four). */
        --plate-measure: min(26rem, calc(100svh - 10rem));
        width: max-content;
        min-width: var(--plate-measure);
        margin-inline: 0;
    }
    /* The square itself (two classes: it holds over the plate's own
       `width: 100%`, which comes later in this file). */
    .demo-stage .morph-button {
        width: var(--plate-measure);
    }
}

.morph-button {
    width: 100%;
    aspect-ratio: 1;
    cursor: pointer;
    padding: var(--space-body);
    flex-shrink: 0;
    background: none;
    border: 0;
    border-radius: inherit;
    color: inherit;
    font: inherit;
}

@media (min-width: 1024px) {
    .demo-stage {
        width: min(100%, 26rem);
    }
    .morph-button {
        padding: var(--space-family);
    }
}

.morph-button :deep(svg) {
    width: 100%;
    height: 100%;
}

/* X-DS fourier pass 14 · DS-F14X-P1: UIA-F-115 grew the plate from 180px to
   26rem but the stroke stayed 4.5 user units, so the line scaled with the box
   (~7.9 px at 1440 against the levels tiles' hairline). The line weight is
   held in screen space instead, one line-drawn weight at 7.5rem and at 26rem.
   Hue and morph motion are unchanged (§0dm). */
.morph-button :deep(path) {
    vector-effect: non-scaling-stroke;
}

/* X.F.W4 / SP-6 · FMD-N3 (⊕ FMD-27) — the shadow COMPOSES, it does not replace.
   `box-shadow` is a single property: the halo alone DELETED `cartoon-surface`'s
   signature offset stamp for the whole hover, on the route's primary control.
   The stamp is restated first and grows md→lg, which is the design the two
   sibling `.cartoon-card` hosts read as.
   ⊘ MECHANISM CORRECTED AT THE ADOPTED PIN (recorded, not smoothed): both rows
   were banked against glass-ui 4.0.0's `cards.css:33-49`, which shipped a
   `:hover` arm carrying the md→lg growth and a `-1px` lift. At 8.0.0 the whole
   recipe is `@utility cartoon-surface{position:relative;border-width:2px;
   box-shadow:var(--shadow-cartoon-md)}` — no hover arm, no lift. So FMD-27's
   "the cartoon lift snaps" premise is DEAD (there is no producer lift to snap)
   and FMD-N3's replaced-stamp is the BASE stamp, not a hover stamp. The defect
   and its cure survive on the base stamp; the grade is unmoved.
   SP-15 / DMT N-16 — hover is gated on a real hover pointer, so touch UAs stop
   latching the state after a tap. */
/* X.F.W14V.au3 — A2-FO-L1-13: the cartoon stamp this block composed is retired
   with `.cartoon-card`; the plate and its elevation are glass Surface's, so the
   hover keeps only the app's state vocabulary below (the border tone step). */
/* X.F.W3 `.d` — `fr-MorphShapePreview FR-MSP-11`: ONE RING VOCABULARY, chosen
   at the re-basing, which is what the row demands (“the re-basing chooses ONE
   ring vocabulary across both files or the row is not discharged”).

   THE COLLISION, measured at both files: this control’s HOVER was
   `--accent-red` + a flat `0 0 0 3px` 15 %-mix ring; `HarmonicLevelGrid`’s
   `.grid-cell.active` — its SELECTED state — was `--accent-red` + a flat
   `0 0 0 2px` 15 %-mix ring (since X-DS pass 13 · DS-F13X-T1 it is one solid
   accent pixel, `0 0 0 1px var(--accent-red)`). One pixel of ring apart, on
   screen simultaneously:
   “the pointer is here” and “this is the current level” wearing one costume.
   The grid itself already distinguishes the two — its `:hover` is a 50 %
   border-mix, no ring — which proves the vocabulary existed and was simply
   never reconciled across components.

   THE CHOICE: A FLAT ACCENT RING MEANS SELECTED. Hover is the border tone
   step alone, as on the harmonic tiles (X-DS pass 9 · DS-F11-C2: the plate's
   `scale(1.02)` hover swell is deleted, as DS-F9-C1 deleted the tiles'
   `scale(1.04)`); `:active` keeps the `scale(0.98)` press, as the tiles do.
   This control is not selectable, so it takes the hover vocabulary and
   surrenders the ring. `HarmonicLevelGrid.vue` needed no edit under this choice
   — it was already the vocabulary’s exemplar — which is why the row discharged
   from one file without a bounds expansion. (Its ring is now the 1px solid
   accent edge of DS-F13X-T1; the vocabulary, a flat ring = selected, holds.)

   ⊘ `FMD-N3`’s md→lg stamp growth is NOT part of the collision and stays: it
   is elevation, not state. */
/* F-D14b: the plate is the card's top, so the hover tone and the press read
   on the card, as they read on the plate when the plate was the card. */
@media (hover: hover) {
    .morph-card:has(.morph-button:hover:not(:disabled)) {
        border-color: color-mix(in srgb, var(--accent-red) 50%, transparent);
    }
}

@media (prefers-reduced-motion: no-preference) {
    .morph-card:has(.morph-button:active:not(:disabled)) {
        transform: scale(0.98);
    }
}
/* Reduced motion: the press shows by colour, a step past the hover tone, and
   the card keeps its size. */
@media (prefers-reduced-motion: reduce) {
    .morph-card:has(.morph-button:active:not(:disabled)) {
        border-color: color-mix(in srgb, var(--accent-red) 75%, transparent);
    }
}

/* The shape is the page's one control, and it says so before it is pressed:
   at rest it breathes (a scale of under 2 %, slow), and a hovering pointer
   draws it a step nearer (intent, inside the plate, moving no other box).
   Mid-morph the breath holds where it stands, so nothing snaps; under reduced
   motion the shape is still, the hover's step included. The breath is
   `transform`, the intent `scale`, so the two compose. */
@media (prefers-reduced-motion: no-preference) {
    .morph-button :deep(svg) {
        animation: morph-breath 4.8s var(--ease-standard) infinite;
    }
    .morph-button:disabled :deep(svg) {
        animation-play-state: paused;
    }
}
.morph-button :deep(svg) {
    transition: scale var(--duration-normal) var(--ease-standard);
}
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
    .morph-button:hover:not(:disabled) :deep(svg) {
        scale: 1.03;
    }
}
@keyframes morph-breath {
    0%,
    100% {
        transform: scale(1);
    }
    50% {
        transform: scale(1.018);
    }
}

.morph-button:disabled {
    cursor: wait;
}

/* ── Readouts (UIA-F-117) ───────────────────── */

/* X-DS pass 1 · F1-14 — at phone width the four readings overflowed the
   viewport on one line. They take two fixed rows, so the row still never
   re-flows as a reading changes and the controls below hold. X-DS DS-F-C7: the
   state has the first row to itself and the three readings share the second,
   so no reading floats alone beside it. X-DS pass 3 · DS-F3-C13: with the
   phase a labelled reading too, the four no longer fit the 26rem measure on
   one line at any width, so the two rows are the form everywhere. */
/* X-DS fourier pass 11 · DS-F11X-T2: the four readings are ONE family on one
   grid, the live phase first: phase · n over shape · total, two even rows
   whose columns align. The phase's row of its own split the family 1 + 3.
   One line does not fit: the column is the plate's ruled 26rem (416 px) at
   every desktop width, and the four readings with their longest-word
   reservations need 483 px, so a wrapping row would strand "total" alone.
   The phase and shape values keep their reservations, so a reading that
   changes at animation rate still cannot re-flow the grid. */
.demo-info {
    /* X §0hm D-21: glass Metric labels at `--control-label`, the coarse
       control rung, which out-sized the `sm` value (18.6 px over 16). A
       reading's label is read, so it takes the small step (14 px on a phone,
       the floor), the value's own size; it stays quieter by its ink, case and
       tracking, not by a smaller size (the caption step was 12.2 px at 390). */
    --control-label: var(--type-small);
    display: grid;
    grid-template-columns: repeat(2, auto);
    justify-content: center;
    justify-items: start;
    align-items: center;
    column-gap: var(--space-body, 0.75rem);
    row-gap: var(--space-atom);
    padding: var(--space-atom) var(--space-body);
    border-block-start: 1px solid var(--border);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}

/* The phase reading reserves the measure of its longest word ("settle-out"),
   so the row never moves at animation rate. Its tone is ink only: the hue a
   quarter toward `--foreground`, which clears AA on the page in both arms. */
.phase-value {
    display: inline-block;
    min-inline-size: 10ch;
    color: color-mix(in oklab, var(--phase-tone, var(--foreground)) 75%, var(--foreground));
}
/* The total's unit: the value's size and face, the label's quieter ink and weight. */
.reading-unit {
    color: var(--muted-foreground);
    font-weight: 400;
}
/* X-DS pass 12 · DS-F14-C2: the shape value's guard, its longest word ("Moon"). */
.shape-value {
    display: inline-block;
    min-inline-size: 4.5ch;
}

/* X-DS pass 2 · DS-F2-C4: beside the controls the readouts start on the
   plate's edge, as the actions under them do (one axis in the column). */
@media (min-width: 1024px) {
    .demo-info {
        justify-content: start;
    }
}

/* `FMD-12` — the eight `.info-chip` rules are DELETED with the divs they
   painted: the mono face, the two type rungs, the two pads, the radius, the
   muted plate and the three phase re-tints are all `Metric`’s and `Chip`’s at
   the pin. What survives is the LAYOUT of the two responsive groups, which is
   this stage’s composition and not the readouts’ chrome. */
/* F-D14a: the foot of the short-landscape card (its measure is the plate's,
   ~230 px) takes the atom gaps, so "total 350 ms" ends inside the card. */
@media (orientation: landscape) and (max-height: 500px) {
    .demo-info {
        column-gap: var(--space-atom);
        padding-inline: var(--space-atom);
    }
}
</style>
