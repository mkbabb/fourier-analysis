<script setup lang="ts">
/**
 * The stage's one dock: the transport, the layers, the canvas's tools and the
 * door to the editor (owner, 19 Nov: "the visualize area should take up more
 * of the screen and not have two docks of controls"). Every seat is there
 * from the first frame, disabled until there is a drawing to act on.
 *
 * One plate in every form, never folded: the scrub alone on its row, the
 * seats under it in groups told apart by a gap. Three forms, chosen by the
 * host from the stage's own box:
 *  · `row` (a desk, the rail): the plate at the stage's foot, the scrub's run
 *    as long as the stage allows up to 52rem (a one-row dock left it under
 *    half that once the seats had their room). Under it Play | the four
 *    layers | the rate, the easing, More (Just the picture, Reset view,
 *    Fullscreen, Export frame) | Edit.
 *  · `plate` (a phone held upright): the plate inside the gutter. The scrub,
 *    then seven seats: Play | Picture, Outline, More | the rate, the easing |
 *    Edit. More holds rows only, in four groups: the picture's strength; the
 *    drawn layers; what the stage shows; what leaves the page. The strength's
 *    slider has a seat of its own on a phone (below).
 *  · `strip` (a short landscape stage, a phone held sideways): the plate's
 *    scrub and seats in a card standing on the stage's trailing edge. There
 *    the drawing is bound by the stage's height, so the box beside the card
 *    costs it nothing (STUDY 2.10: "landscape is designed, not inherited").
 *
 * In the fullscreen takeover the way out is a seat in every form (one press;
 * Back and Escape leave it too): on a desk beside Edit, on a phone in Edit's
 * place, Edit becoming a row of More there.
 *
 * The page's own acts (Publish, the series panel, Copy link) are the app
 * dock's on a desk. On a phone they are rows of More; in the takeover, which
 * covers the app dock, a desk shows them as seats here. The host renders them
 * through the `page-tools` slot (`WorkspaceTools`).
 */
import { computed, h, ref, useTemplateRef } from "vue";
import { createReusableTemplate } from "@vueuse/core";
import {
    CircleDashed,
    Download,
    Ellipsis,
    Focus,
    ImageIcon,
    Maximize2,
    Minimize2,
    Orbit,
    Pause,
    Pencil,
    Play,
    ScanSearch,
    Spline,
} from "@lucide/vue";
import { useAnimationStore } from "@/stores/animation";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useJobMeasure } from "@/composables/useJobMeasure";
import { jobStageLabel } from "@/lib/jobProgress";
import { Tooltip } from "@/components/ui/tooltip";
import { GlassDock, DockControl } from "@mkbabb/glass-ui/dock";
import { DockTrigger } from "@mkbabb/glass-ui/dock-trigger";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
} from "@mkbabb/glass-ui/menu";
import { EasingCurve } from "@mkbabb/glass-ui/easing";
import { Popover, PopoverContent, type PopoverVirtualElement } from "@mkbabb/glass-ui/popover";
import { Progress } from "@mkbabb/glass-ui/progress";
import { Slider } from "@mkbabb/glass-ui/slider";
import { WASH_DEFAULT, WASH_MAX, WASH_MIN } from "./lib/workspace-query";
import { getEasingSVGPath } from "@/lib/easings";
import FourierTimeline from "@/components/shared/FourierTimeline.vue";
import EasingPicker from "./EasingPicker.vue";
import SpeedSelect from "./SpeedSelect.vue";
import type { Layers } from "./lib/layers";
import type { PageToolsForm } from "@/composables/usePageTools";
import type { PageAct } from "./WorkspaceTools.vue";


const props = withDefaults(
    defineProps<{
        activeBases?: string[];
        /** The dock's form (see above): a desk's plate, a phone's plate, or a landscape stage's strip. */
        form?: "row" | "plate" | "strip";
        layers: Layers;
        justThePicture: boolean;
        hasContour: boolean;
        /** The stage is in the fullscreen takeover. */
        isFullscreen: boolean;
        /** The drawing is zoomed or panned off its fit (Reset view is live). */
        viewMoved: boolean;
        /** The picture's strength under a drawing, in percent (`wash`). */
        wash?: number;
    }>(),
    { activeBases: () => ["fourier-epicycles"], form: "row", wash: WASH_DEFAULT },
);

const emit = defineEmits<{
    toggleLayer: [layer: keyof Layers];
    justThePicture: [];
    resetView: [];
    exportFrame: [];
    /** The control sets the state it shows (idempotent under a replayed click). */
    "update:isFullscreen": [value: boolean];
    toggleEdit: [];
    /** The strength row moves (the stage follows 1:1). */
    holdWash: [percent: number];
    /** The strength row is let go, or stepped by a key: written once. */
    commitWash: [percent: number];
}>();

defineSlots<{
    "page-tools"(props: { form: PageToolsForm; acts: readonly PageAct[]; tooltipSide: "top" }): unknown;
}>();

const anim = useAnimationStore();
const store = useWorkspaceStore();
const auth = useAuthStore();

/**
 * A row of the phone's More whose act asked for a sign-in (a signed-out
 * Publish) has opened the "i" card with its field focused: the closing menu
 * leaves the focus there rather than handing it back to its trigger, which
 * would take it out of the card.
 */
function keepFocusForSignIn(e: Event) {
    if (auth.signInRequested) e.preventDefault();
}

/*
 * The picture's strength on a phone (O48 follow-up G-1: the menu that held its
 * slider covered most of the stage the slider previews, 517 of 750 px at
 * 390x844). More keeps rows only; its first row names the strength with its
 * value, and choosing it opens the slider's own seat: a glass popover one row
 * tall standing on the plate's top edge, so the stage above stays in
 * view while the hand tunes it. The menu leaves before the popover arrives
 * (the popover opens on the menu's close, which keeps the focus for it), and
 * the popover gives the focus back to More when it closes.
 */
const strengthOpen = ref(false);
let strengthAsked = false;
const layersTrigger = useTemplateRef<{ $el: HTMLElement }>("layersTrigger");
const plate = useTemplateRef<HTMLElement>("plate");
/**
 * The plate's top edge, across the plate: the popover stands on it, its end
 * at the plate's end, so it never reaches past the stage (sideways, the plate
 * is a card at the stage's trailing edge).
 */
const strengthAnchor: PopoverVirtualElement = {
    getBoundingClientRect() {
        const r = plate.value?.getBoundingClientRect();
        const x = r?.left ?? 0;
        const y = r?.top ?? 0;
        const width = r?.width ?? 0;
        return { x, y, width, height: 0, top: y, bottom: y, left: x, right: x + width };
    },
};
function askStrength() {
    strengthAsked = true;
}
function onMenuClosed(e: Event) {
    keepFocusForSignIn(e);
    if (!strengthAsked) return;
    strengthAsked = false;
    e.preventDefault();
    strengthOpen.value = true;
}
function onStrengthClosed(e: Event) {
    e.preventDefault();
    layersTrigger.value?.$el?.focus({ preventScroll: true });
}

/** There is a drawing to act on: until then every seat is present and disabled. */
const ready = computed(() => !!store.epicycleData || !!store.basesData);

/**
 * A first compute: the plate stands from the drop under the file's own picture
 * (the host's `stageDock`), and until there is a drawing the scrub's row holds
 * the compute's one measure, glass's bar on the track's own line, with no
 * words (FORTY-SIXTH G, FORTY-EIGHTH: the timeline stood empty at its start).
 * It is indeterminate while the file uploads and the job waits for a worker,
 * then the job's fraction (`useJobMeasure`: eased to each report, creeping
 * between them). When the drawing lands the bar runs on to full and then gives
 * the row back to the scrub, which plays from its start. It is the job's one
 * measure: the top dock's rim no longer carries it.
 */
const firstCompute = computed(() => !ready.value && (store.uploading || store.computing));
const measure = useJobMeasure(() => store.job, () => firstCompute.value && !store.uploading, () => ready.value);
/** The row holds the measure until it has run on to full (a leaving bar is frozen: it must fill while it stands). */
const measuring = computed(() => firstCompute.value || (measure.value !== null && measure.value < 1));
const measureName = computed(() => (store.uploading ? "Uploading the image" : jobStageLabel(store.job)));

const isEpicycleOnly = computed(() =>
    props.activeBases.includes("fourier-epicycles") && props.activeBases.length === 1,
);

const currentLevel = computed(() => {
    const basesData = store.basesData;
    const epicycleData = store.epicycleData;
    if (basesData && basesData.levels.length > 0) {
        const levels = basesData.levels;
        const pos = anim.easedT * (levels.length - 1);
        return levels[Math.round(pos)];
    } else if (epicycleData) {
        return Math.max(1, Math.ceil(anim.easedT * epicycleData.components.length));
    }
    return 1;
});

const caretLabel = computed(() =>
    isEpicycleOnly.value ? `t = ${anim.t.toFixed(2)}` : `N = ${currentLevel.value}`,
);

/**
 * X.F.W4 · SP-4 / `fr-AnimationControls M-12` — the 60Hz readout renders in a
 * scope of its own, so the clock re-renders the node that displays it and not
 * the dock's whole tree. The scrub (X.F.W3 `.a`): `t` is continuous, one arrow
 * key moves 1 %.
 *
 * The scrub shows the clock at its step (the timeline rounds to it), so it is
 * handed the clock at that step: the readout renders when what it shows moves,
 * about five times a second on a 20 s drawing, not on every frame. The canvas
 * keeps the continuous `t`. Its props are the same functions every render, so
 * the slider under it is not rebuilt between steps.
 */
const TIMELINE_STEP = 0.01;
const timelineT = computed(() => Math.round(anim.t / TIMELINE_STEP) * TIMELINE_STEP);
const timelineValueText = () => caretLabel.value;
const onTimelineSeek = (next: number) => anim.seek(next);
const onTimelineScrubStart = () => anim.startScrub();
const onTimelineScrubEnd = () => anim.endScrub();
const TimelineReadout = () =>
    h(FourierTimeline, {
        modelValue: timelineT.value,
        accessibleName: "Timeline",
        label: caretLabel.value,
        step: TIMELINE_STEP,
        disabled: !ready.value,
        valueText: timelineValueText,
        "onUpdate:modelValue": onTimelineSeek,
        onScrubStart: onTimelineScrubStart,
        onScrubEnd: onTimelineScrubEnd,
    });

const LAYER_SEATS = [
    { key: "picture", label: "Picture", icon: ImageIcon },
    { key: "outline", label: "Outline", icon: CircleDashed },
    { key: "line", label: "Line", icon: Spline },
    { key: "circles", label: "Circles", icon: Orbit },
] as const;

/** A row toggles its layer and keeps the menu open. */
function keepOpen(e: Event) {
    e.preventDefault();
}

/* Each seat once, placed by each form. */
const [DefinePlay, ReusePlay] = createReusableTemplate();
const [DefineLayer, ReuseLayer] = createReusableTemplate<{ seat: (typeof LAYER_SEATS)[number] }>();
const [DefineSpeed, ReuseSpeed] = createReusableTemplate();
const [DefineEasing, ReuseEasing] = createReusableTemplate();
const [DefineEdit, ReuseEdit] = createReusableTemplate();
const [DefineExit, ReuseExit] = createReusableTemplate();
const [DefineStrength, ReuseStrength] = createReusableTemplate();

/** The strength row's readout for a screen reader. */
const washText = (v: number) => `${v} percent`;
function onWash(v: number[] | undefined) {
    if (v?.length) emit("holdWash", Math.round(v[0]));
}
function onWashCommit(v: number[]) {
    if (v.length) emit("commitWash", Math.round(v[0]));
}
</script>

<template>
    <DefinePlay>
        <Tooltip :text="anim.playing ? 'Pause animation' : 'Play animation'" side="top">
            <DockControl
                class="play-control"
                :active="anim.playing"
                :disabled="!ready"
                :aria-label="anim.playing ? 'Pause animation' : 'Play animation'"
                @click.stop="anim.toggle"
            >
                <!-- X-DS pass 2 · DS-F2-C10: the app's one play/pause glyph set,
                     lucide filled, on the dock's one glyph size. -->
                <Transition name="icon-swap" mode="out-in">
                    <Pause v-if="anim.playing" fill="currentColor" aria-hidden="true" />
                    <Play v-else fill="currentColor" aria-hidden="true" />
                </Transition>
            </DockControl>
        </Tooltip>
    </DefinePlay>

    <DefineLayer v-slot="{ seat }">
        <Tooltip :text="seat.label" side="top">
            <DockControl
                :aria-label="seat.label"
                :active="layers[seat.key]"
                :disabled="!ready"
                @click="emit('toggleLayer', seat.key)"
            >
                <component :is="seat.icon" />
            </DockControl>
        </Tooltip>
    </DefineLayer>

    <!-- X-OD19 · F3: Speed and Easing are each their own seat and menu; the
         trigger names the control, its face shows the value. -->
    <DefineSpeed>
        <DropdownMenu :modal="false">
            <DockTrigger for="dropdown" class="speed-trigger" aria-label="Playback speed" :disabled="!ready">
                {{ anim.speed }}&times;
            </DockTrigger>
            <DropdownMenuContent class="menu-popup" :side-offset="8" align="end">
                <div class="menu-sections">
                    <SpeedSelect />
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    </DefineSpeed>

    <DefineEasing>
        <DropdownMenu :modal="false">
            <DockTrigger for="dropdown" aria-label="Easing" :disabled="!ready">
                <EasingCurve
                    :strokes="[{ d: getEasingSVGPath(anim.easing) }]"
                    class="easing-glyph"
                    aria-hidden="true"
                />
            </DockTrigger>
            <DropdownMenuContent class="menu-popup" :side-offset="8" align="end">
                <div class="menu-sections">
                    <EasingPicker />
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    </DefineEasing>

    <!-- X.F.W11 R-close-1 (kept): Edit contour is the editor's door, never folded. -->
    <DefineEdit>
        <Tooltip text="Edit contour" side="top">
            <DockControl aria-label="Edit contour" :active="false" :disabled="!hasContour" @click="emit('toggleEdit')">
                <Pencil />
            </DockControl>
        </Tooltip>
    </DefineEdit>

    <!-- FORTY-SIXTH D (owner: "we should be able to tune the background
         layer's transparency"): the picture's strength, the first row of More
         in every form, beside the picture's other act, Just the picture. The
         stage under the open menu is its preview; a drag on a hidden picture
         shows it. glass's slider, its fill's end the handle, the value set into
         the row, a tick at today's 22 %. It is the site's one slider form
         (CONVERGE amendment 1, STUDY 8 check 7): glass's scrubber at the `md`
         rung every row uses, no thumb of its own, the fill the accent. -->
    <DefineStrength>
        <div class="strength-row" data-strength>
            <ImageIcon class="strength-glyph" aria-hidden="true" />
            <Slider
                class="strength-slider"
                variant="scrubber"
                size="md"
                :model-value="[wash]"
                :min="WASH_MIN"
                :max="WASH_MAX"
                :step="1"
                :marks="[WASH_DEFAULT]"
                :value-text="washText"
                aria-label="Picture strength"
                @update:model-value="onWash"
                @value-commit="onWashCommit"
            />
            <span class="strength-value" aria-hidden="true">{{ wash }}%</span>
        </div>
    </DefineStrength>

    <!-- The takeover's way out, a seat in every form while it is up. -->
    <DefineExit>
        <Tooltip text="Exit fullscreen" side="top">
            <DockControl aria-label="Exit fullscreen" @click="emit('update:isFullscreen', false)">
                <Minimize2 />
            </DockControl>
        </Tooltip>
    </DefineExit>

    <!-- ═══ One plate, never folded: the scrub on its own row, the seats under it
         (a phone's two rows upright, a card on the trailing edge sideways, a
         desk's long bar) ═══ -->
    <GlassDock
        class="animation-dock animation-dock--card"
        :class="{ 'animation-dock--strip': form === 'strip', 'animation-dock--bar': form === 'row' }"
        shape="card"
        :collapse="false"
        fit-content
        aria-label="Stage controls"
    >
        <div ref="plate" class="card-face">
            <div class="card-scrub" :data-busy="measuring || undefined">
                <TimelineReadout />
                <Transition name="scrub-busy">
                    <div v-if="measuring" class="scrub-busy" data-job-measure>
                        <Progress :model-value="measure" :max="1" size="sm" :aria-label="measureName" />
                    </div>
                </Transition>
            </div>
            <div class="card-seats">
                <div class="seat-group">
                    <ReusePlay />
                </div>
                <!-- A desk has room for the four layers as seats, and its More
                     holds the stage's own acts; a phone keeps Picture and
                     Outline as seats and the rest of the layers in More. -->
                <div v-if="form === 'row'" class="seat-group">
                    <ReuseLayer v-for="seat in LAYER_SEATS" :key="seat.key" :seat="seat" />
                </div>
                <div v-else class="seat-group">
                    <ReuseLayer :seat="LAYER_SEATS[0]" />
                    <ReuseLayer :seat="LAYER_SEATS[1]" />
                    <DropdownMenu :modal="false">
                        <DockTrigger ref="layersTrigger" for="dropdown" aria-label="Layers and more" :disabled="!ready">
                            <Ellipsis class="stage-glyph" aria-hidden="true" />
                        </DockTrigger>
                        <DropdownMenuContent class="menu-popup" side="top" :side-offset="8" align="end" @close-auto-focus="onMenuClosed">
                            <div class="menu-sections">
                                <DropdownMenuItem class="strength-item" @select="askStrength">
                                    <ImageIcon aria-hidden="true" />
                                    <span>Picture strength</span>
                                    <span class="strength-item-value">{{ wash }}%</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuCheckboxItem :model-value="layers.line" @select="keepOpen" @update:model-value="emit('toggleLayer', 'line')">
                                    <Spline aria-hidden="true" />
                                    <span>Line</span>
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuCheckboxItem :model-value="layers.circles" @select="keepOpen" @update:model-value="emit('toggleLayer', 'circles')">
                                    <Orbit aria-hidden="true" />
                                    <span>Circles</span>
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuCheckboxItem :model-value="justThePicture" @select="keepOpen" @update:model-value="emit('justThePicture')">
                                    <Focus aria-hidden="true" />
                                    <span>Just the picture</span>
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuSeparator />
                                <slot name="page-tools" form="items" :acts="['series']" tooltip-side="top" />
                                <DropdownMenuItem :disabled="!viewMoved" @select="emit('resetView')">
                                    <ScanSearch aria-hidden="true" />
                                    <span>Reset view</span>
                                </DropdownMenuItem>
                                <!-- In the takeover its way out is a seat, and Edit is this row. -->
                                <DropdownMenuItem v-if="isFullscreen" :disabled="!hasContour" @select="emit('toggleEdit')">
                                    <Pencil aria-hidden="true" />
                                    <span>Edit contour</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem v-else @select="emit('update:isFullscreen', true)">
                                    <Maximize2 aria-hidden="true" />
                                    <span>Fullscreen</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <slot name="page-tools" form="items" :acts="['link']" tooltip-side="top" />
                                <DropdownMenuItem @select="emit('exportFrame')">
                                    <Download aria-hidden="true" />
                                    <span>Export frame</span>
                                </DropdownMenuItem>
                                <slot name="page-tools" form="items" :acts="['publish']" tooltip-side="top" />
                            </div>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Popover v-model:open="strengthOpen">
                        <PopoverContent
                            :reference="strengthAnchor"
                            side="top"
                            align="end"
                            :side-offset="8"
                            class="strength-popover"
                            aria-label="Picture strength"
                            @close-auto-focus="onStrengthClosed"
                        >
                            <ReuseStrength />
                        </PopoverContent>
                    </Popover>
                </div>
                <div class="seat-group">
                    <ReuseSpeed />
                    <ReuseEasing />
                    <DropdownMenu v-if="form === 'row'" :modal="false">
                        <DockTrigger for="dropdown" aria-label="More" :disabled="!ready">
                            <Ellipsis class="stage-glyph" aria-hidden="true" />
                        </DockTrigger>
                        <DropdownMenuContent class="menu-popup" side="top" :side-offset="8" align="end">
                            <div class="menu-sections">
                                <ReuseStrength />
                                <DropdownMenuSeparator />
                                <DropdownMenuCheckboxItem :model-value="justThePicture" @select="keepOpen" @update:model-value="emit('justThePicture')">
                                    <Focus aria-hidden="true" />
                                    <span>Just the picture</span>
                                </DropdownMenuCheckboxItem>
                                <DropdownMenuItem :disabled="!viewMoved" @select="emit('resetView')">
                                    <ScanSearch aria-hidden="true" />
                                    <span>Reset view</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem v-if="!isFullscreen" @select="emit('update:isFullscreen', true)">
                                    <Maximize2 aria-hidden="true" />
                                    <span>Fullscreen</span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem @select="emit('exportFrame')">
                                    <Download aria-hidden="true" />
                                    <span>Export frame</span>
                                </DropdownMenuItem>
                            </div>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
                <div class="seat-group">
                    <!-- At a desk the takeover covers the app dock: the page's acts stand here, and its way out. -->
                    <template v-if="form === 'row' && isFullscreen">
                        <slot name="page-tools" form="seats" :acts="['publish', 'series', 'link']" tooltip-side="top" />
                        <ReuseExit />
                        <ReuseEdit />
                    </template>
                    <ReuseExit v-else-if="isFullscreen" />
                    <ReuseEdit v-else />
                </div>
            </div>
        </div>
    </GlassDock>
</template>

<style scoped>
@reference "tailwindcss";

/* One glyph size and one cell height in this dock: every trigger takes the
   control cell's height through glass's documented hook. A trigger's width is
   glass's to bring to the cell (STUDY G4, booked for glass 11.1.2); until
   then a glyph trigger is 40 px wide beside 44 px seats on touch. */
.animation-dock {
    --dock-trigger-min-height: var(--dock-control-size);
    /* Groups are told apart by a gap, never a rule. */
    --stage-group-gap: 0.5rem;
}
/* The site's own trigger glyphs on the dock's glyph size (DockControl seats take it from glass). */
.stage-glyph {
    inline-size: var(--dock-icon-glyph);
    block-size: var(--dock-icon-glyph);
}

/* ── One plate ──
   The scrub runs the plate's width; under it the seats in four groups. On a
   phone the plate pads 6 px, so seven 44 px seats and their gaps stay inside
   358 px. */
.animation-dock--card {
    --dock-padding-inline: 0.375rem;
    --dock-padding-block: 0.375rem;
}
.card-face {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.125rem;
}
.card-scrub {
    display: flex;
    position: relative;
}
/* A first compute's measure lies on the track's line (the timeline row's own
   inline padding), and the scrub stands back under it until the drawing lands.
   Neither changes the row's height, so the plate never moves the picture. On
   the landing the bar runs on to full (`useJobMeasure`), then it and the scrub
   cross. */
.card-scrub :deep(.timeline-row) {
    transition: opacity 160ms var(--ease-standard);
}
.card-scrub[data-busy] :deep(.timeline-row) {
    opacity: 0;
    transition: opacity 120ms var(--ease-standard);
}
.scrub-busy {
    position: absolute;
    inset-block: 0;
    inset-inline: 0.25rem;
    display: flex;
    align-items: center;
    pointer-events: none;
    /* The measure fills in the timeline's own amber (`FourierTimeline`), on
       the line where the drawing will play: one fill, one hue. */
    --progress-fill: var(--viz-amber);
}
.scrub-busy-enter-active {
    transition: opacity 160ms var(--ease-standard);
}
.scrub-busy-leave-active {
    transition: opacity 160ms var(--ease-standard);
}
.scrub-busy-enter-from,
.scrub-busy-leave-to {
    opacity: 0;
}
.card-seats {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--stage-group-gap);
}
.seat-group {
    display: flex;
    align-items: center;
    gap: 0.125rem;
}
/* Sideways, the same plate is a card on the stage's trailing edge, four
   seats wide: the scrub on top (182 px), then Play | Picture, Outline, More,
   then the rate and the easing | Edit, each row's groups at its two ends. */
.animation-dock--strip .card-face {
    inline-size: calc(4 * var(--dock-control-size) + 2 * 0.125rem + var(--stage-group-gap));
}
.animation-dock--strip .card-seats {
    flex-wrap: wrap;
    row-gap: 0.125rem;
}
/* At a desk the plate takes the stage's foot up to 52rem, less its own
   paddings and its layer's edges. `100cqi` is the controls overlay
   (VisualizationView `.controls-overlay`, an inline-size container). */
.animation-dock--bar .card-face {
    inline-size: calc(
        min(52rem, 100cqi)
        - 2 * var(--dock-padding-inline)
        - 2 * (var(--dock-layer-gap, 0.375rem) + var(--dock-ring-reserve, 0px))
    );
}
/* Its seats gather at the plate's two ends, as a media bar's do: Play and the
   layers at the start, the rate, the easing, More and Edit at the end. Spread
   across ~800 px, four groups read as islands (three gaps of ~145 px). */
.animation-dock--bar .card-seats > .seat-group:nth-child(2) {
    margin-inline-end: auto;
}

/* ── Speed + easing seats ── */
/* The rate reads as numerals in the mono family (the menu's rates do the same). */
.speed-trigger { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
.easing-glyph { inline-size: var(--dock-icon-glyph, 1.25rem); }

/* ── Transitions ── */
.icon-swap-enter-active, .icon-swap-leave-active { transition: opacity 0.15s var(--ease-standard), transform 0.15s var(--ease-standard); }
.icon-swap-enter-from, .icon-swap-leave-to { opacity: 0; transform: scale(0.7); }
/* Reduced motion: the glyphs cross-fade at their size. */
@media (prefers-reduced-motion: reduce) {
    .icon-swap-enter-from, .icon-swap-leave-to { transform: none; }
}


/* FORTY-SIXTH D: the picture's strength row, the first of More. The glyph,
   glass's slider taking the rest, the value set in; a coarse pointer's 44 px
   floor is the row's (the whole row the slider's target). */
.strength-row {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-block-size: var(--dock-control-size, 2.75rem);
    min-inline-size: 14rem;
    padding-inline: 0.5rem;
}
.strength-glyph {
    inline-size: 1rem;
    block-size: 1rem;
    flex: none;
    opacity: 0.7;
}
/* The fill is the site's amber through glass's own `--slider-range-bg`, and
   the thumb wears the fill's colour (glass's documented `--slider-thumb-bg`),
   so the fill's rounded end is the handle, as on the timeline and every
   control row; it was glass's default `lg` slider, a black or white disc on a
   fill that read grey in dark. On touch its band is the 44 px cell. */
.strength-slider {
    flex: 1;
    min-inline-size: 0;
    --slider-range-bg: var(--viz-amber);
    --slider-thumb-bg: var(--slider-range-bg);
}
@media (pointer: coarse) {
    .strength-slider {
        --slider-touch-target: 2.75rem;
    }
}
.strength-value {
    flex: none;
    min-inline-size: 2.75rem;
    text-align: end;
    font-variant-numeric: tabular-nums;
    font-size: var(--type-small, 0.9375rem);
}
/* The phone's strength row in More: the value set in at the row's end. */
.strength-item-value {
    margin-inline-start: auto;
    padding-inline-start: 1rem;
    font-variant-numeric: tabular-nums;
}
</style>

<!-- Global style for the portaled glass-ui DropdownMenuContent: the column
     layout and the scrolling sections only; the plate is glass's. -->
<style>
@reference "tailwindcss";

.menu-popup {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    min-width: 9rem;
    /* X.F.W14U.vdock — UIA-F-9: the plate never outgrows the space reka
       measures on the side it opens, and it never scrolls itself — its
       sections do (below). */
    max-block-size: var(--reka-dropdown-menu-content-available-height);
    overflow: hidden;
}

.menu-popup .menu-sections {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    min-block-size: 0;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
}
</style>
