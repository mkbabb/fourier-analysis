<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from "vue";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAnimationStore } from "@/stores/animation";
import { chainAt, fromComponents, partialSum, samplesFor, type Spectrum } from "@mkbabb/fourier";
import { VIZ_COLORS } from "@/lib/colors";
import { basisDisplay } from "./lib/basis-display";
import { normalizeBasisKey } from "@/lib/basis";
import type { BasisComponent } from "@/lib/types";
import {
    type ViewTransform,
    type EpicycleBbox,
    type EpicycleFit,
    drawGrid,
    drawGhostPath,
    drawPlaceholder,
    drawTipDot,
    drawEpicycleCircles,
    drawConnectingLine,
    drawBasisLabels,
    legendBottom,
    type StageInks,
    TrailManager,
    BASE_EPICYCLE_SCALE,
    HOVER_EPICYCLE_SCALE,
    computeStableEpicycleBbox,
    computeEpicycleFit,
    isMouseInEpicycleBounds,
    epicycleAlphaFromScale,
} from "./lib/canvas-drawing";
import { useCanvasSetup, type CanvasSurface } from "@/components/shared/canvas/useCanvasSetup";
import { useCanvasHover } from "./composables/useCanvasHover";
import { PICTURE_WASH, useImageOverlay } from "./composables/useImageOverlay";
import { fitBox, fitTransform, useViewTransform, type FitInset, type PictureFrame } from "./composables/useViewTransform";
import { useStageGestures } from "./composables/useStageGestures";
import { useFoundLines } from "./composables/useFoundLines";
import { prefersReducedMotion } from "@/lib/reducedMotion";
import { LAYER_FADE_MS, LAYER_FADE_REDUCED_MS, useLayerFade } from "./composables/useLayerFade";
import { composeView, IDENTITY_VIEW, linkOfView, viewOfLink, type StageLink, type StageView } from "./lib/stage-view";
import { formatWorkspaceQuery, WASH_DEFAULT } from "./lib/workspace-query";

const props = withDefaults(
    defineProps<{
        activeBases?: string[];
        /** The four layers (`lib/layers.ts`): the dashed outline, the picture, the line, the circles. */
        showGhost?: boolean;
        showImageOverlay?: boolean;
        showLine?: boolean;
        showCircles?: boolean;
        /** The view a link names (zoom and centre), or null for the fit. */
        linkView?: StageLink | null;
        /** The stage's foot the dock covers (px): the drawing is fitted to the box above it. */
        fitInsetBottom?: number;
        /** The stage's trailing edge a landscape strip covers (px): the drawing is fitted to the box beside it. */
        fitInsetEnd?: number;
        /** The picture's strength under a drawing, in percent (`wash`). */
        wash?: number;
        /** The strength is in the hand: the stage follows it 1:1, with no tween. */
        washLive?: boolean;
    }>(),
    {
        activeBases: () => ["fourier-epicycles"],
        showGhost: false,
        showImageOverlay: true,
        showLine: true,
        showCircles: true,
        linkView: null,
        fitInsetBottom: 0,
        fitInsetEnd: 0,
        wash: WASH_DEFAULT,
        washLive: false,
    },
);
const emit = defineEmits<{
    /** A gesture came to rest: the view as a link carries it (null at the fit). */
    "update:linkView": [link: StageLink | null];
}>();

const store = useWorkspaceStore();
// The chain as a spectrum, once per result. The API sends its components in
// descending amplitude, the order `chainAt` walks, so `components[i]` is the
// i-th vector of the chain.
const epicycleSpectrum = computed(() =>
    store.epicycleData ? fromComponents(store.epicycleData.components) : null,
);
const anim = useAnimationStore();
const canvasRef = ref<HTMLCanvasElement>();
const containerRef = ref<HTMLDivElement>();

const maxCircles = ref(80);

// ── Cached epicycle state ──
let stableEpicycleBbox: EpicycleBbox | null = null;
let baseFitCenter: { cx: number; cy: number; baseFitScale: number } | null = null;
let epicycleBounds = { x: 0, y: 0, w: 0, h: 0 };

// ── Trail ──
const trail = new TrailManager();

/** A drawing that has landed applies its link (`z`, `c`) once the stage is sized. */
let linkPending = false;

// ── Canvas setup ──
/*
 * X.F.W14V.u4 — UIA-F-239: where the legend's first row sits, read from the
 * stage's `--legend-inset-top` (registered as a <length> in style.css, so the
 * computed value is resolved px). Below `sm` the expanded canvas dock spans
 * the stage and the stage sets the inset under it; elsewhere it is 16 px.
 * Read on every (re)size, the one moment the stage's width class can change,
 * and when the stage's dock expands or collapses (X-DS DS-F7-C6, `readInsets`).
 */
let legendTop = 16;
/* X-DS pass 4 · DS-F4-C8: the epicycle inset's bottom pad, read from the
   stage's `--epicycle-inset-bottom` (registered like `--legend-inset-top`):
   the bottom dock's reserved block, so the chain's tip is never under it. */
let epicycleBottom = 12;
/** The inset's own gap over the dock. */
const INSET_GAP = 12;
/**
 * The inset stands on the dock's measured foot when there is one (the plate,
 * two rows at a desk since the scrub took its own row: the stylesheet's
 * reserve is one dock row, and the chain could pass under the plate's top),
 * else on the stylesheet's reserve.
 */
function insetBottom(): number {
    return props.fitInsetBottom > 0 ? props.fitInsetBottom + INSET_GAP : epicycleBottom;
}
/* X-DS pass 8 · DS-F10-C2: the stage's inline-start inset (`--stage-inset-inline`),
   one edge for the legend and the epicycle inset. */
let insetInline = 16;
/* LAST-TEN F-04: the stage's inks and title face, read here (on a resize, a
   dock change and a theme change), never per frame. */
let inks: StageInks = { foreground: "", muted: "", textFace: "" };
function readLegendTop(): void {
    const el = containerRef.value;
    const cs = el ? getComputedStyle(el) : null;
    inks = {
        foreground: cs?.getPropertyValue("--foreground").trim() ?? "",
        muted: cs?.getPropertyValue("--muted-foreground").trim() ?? "",
        textFace: cs?.getPropertyValue("--font-text").trim() ?? "",
    };
    const px = cs ? parseFloat(cs.getPropertyValue("--legend-inset-top")) : NaN;
    legendTop = Number.isFinite(px) ? px : 16;
    const pb = cs ? parseFloat(cs.getPropertyValue("--epicycle-inset-bottom")) : NaN;
    epicycleBottom = Number.isFinite(pb) ? pb : 12;
    const pi = cs ? parseFloat(cs.getPropertyValue("--stage-inset-inline")) : NaN;
    insetInline = Number.isFinite(pi) ? pi : 16;
}

const { surface, setupCanvas } = useCanvasSetup(canvasRef, () => {
    readLegendTop();
    stableEpicycleBbox = null;
    baseFitCenter = null;
    if (linkPending && (store.epicycleData || store.basesData)) applyLink(props.linkView);
    drawFrame();
});

// ── Hover ──
const hover = useCanvasHover({
    baseScale: BASE_EPICYCLE_SCALE,
    hoverScale: HOVER_EPICYCLE_SCALE,
    isInEpicycleRegion: () => {
        const [mx, my] = hover.getMousePos();
        return isMouseInEpicycleBounds(mx, my, epicycleBounds);
    },
    getContainerEl: () => containerRef.value,
    onRedraw: () => { if (surface.value) drawFrame(); },
});

// ── View transform (extracted composable) ──
const { getViewTransform, extent } = useViewTransform();
/**
 * What the drawing keeps clear of: the dock's foot (a row or a plate) or its
 * trailing edge (a landscape strip). Beside a strip the stage is short and the
 * drawing is bound by its height, so its top would cross the legend: there the
 * box starts under the legend's rows (one for the epicycles, one a basis), shown
 * or not, so hiding the circles never moves the drawing.
 */
function fitInset(): FitInset {
    const rows = isOnlyEpicycles() ? 1 : Math.max(1, props.activeBases.length);
    return { bottom: props.fitInsetBottom, end: props.fitInsetEnd, top: props.fitInsetEnd > 0 ? legendBottom(legendTop, rows) : 0 };
}
function isOnlyEpicycles(): boolean {
    return props.activeBases.length === 1 && props.activeBases[0] === "fourier-epicycles";
}

// ── The stage's own gestures (LAST-TEN F-01) ──
// Pinch, wheel and drag zoom and pan the drawing (the page never zooms under
// the stage); a double-click or double-tap returns to the fit.
const gestures = useStageGestures({
    el: containerRef,
    fadeEl: () => canvasRef.value,
    size: () => (surface.value ? { w: surface.value.width, h: surface.value.height } : { w: 1, h: 1 }),
    onChange: () => { if (surface.value) drawFrame(); },
    onSettle: () => emit("update:linkView", currentLink()),
});

// ── The view in the link (`z`, `c`) ──
/** The current view as a link carries it, on this stage. */
function currentLink(): StageLink | null {
    const s = surface.value;
    if (!s) return null;
    const base = getViewTransform(s, fitInset(), pictureFrame());
    return linkOfView(gestures.getView(), base.toScreen(base.cx, base.cy), base.scale * extent());
}
const linkKey = (link: StageLink | null) => JSON.stringify(formatWorkspaceQuery({ z: link?.z ?? null, c: link?.c ?? null }));
/** Put the stage at the view a link names (the fit for none), unless it is already there as written. */
function applyLink(link: StageLink | null): void {
    const s = surface.value;
    if (!s) return;
    linkPending = false;
    if (linkKey(link) === linkKey(currentLink())) return;
    const base = getViewTransform(s, fitInset(), pictureFrame());
    if (!link) gestures.reset();
    else gestures.setView(viewOfLink(link, base.toScreen(base.cx, base.cy), base.scale * extent()));
}
// What the drawing keeps clear of changed (a form change): refit it.
watch(() => Object.values(fitInset()).join(" "), () => {
    stableEpicycleBbox = null;
    baseFitCenter = null;
    if (surface.value) drawFrame();
});
watch(() => props.linkView, (link) => {
    if (store.epicycleData || store.basesData) applyLink(link);
});

/**
 * The fitted transform, the one the stage draws with (zoom and pan applied),
 * and the outline's own fit, which the desk's epicycle inset is fitted from
 * (the inset is refitted to its corner, so the picture's share of the stage's
 * box never moves or rescales it).
 */
function views(s: CanvasSurface): { base: ViewTransform; view: ViewTransform; chain: ViewTransform } {
    const base = getViewTransform(s, fitInset(), pictureFrame());
    return {
        base,
        view: composeView(base, introView(s, base) ?? gestures.getView(), s.width, s.height),
        chain: getViewTransform(s, fitInset()),
    };
}

// ── Image overlay (extracted composable) ──
const { drawImageOverlay, pictureBounds, hasPicture } = useImageOverlay(() => {
    if (surface.value) drawFrame();
});

/**
 * FORTY-SIXTH H: the picture's frame and its share of the stage's box
 * (`stageBox`): the layer's fade, so a toggle glides the fit between the
 * whole picture and the outline alone. Under reduced motion nothing zooms:
 * the fit keeps the picture's frame whatever the toggle.
 */
function pictureFrame(): PictureFrame {
    return { bounds: pictureBounds(), weight: prefersReducedMotion() ? 1 : pictureFade.strength() };
}

// ── The picture before the drawing (FORTY-FIRST F) ──
// While the first compute runs the stage shows the picture, whole, fitted to
// the box above the dock: it is already in the browser, so the stage is never
// an empty plate while the outline is found. When the drawing lands the view
// travels from the picture's fit to the drawing's, the picture recedes to its
// wash and the drawing's layers come in (280 ms, cubic-out). Under reduced
// motion nothing travels: the two frames cross by a 120 ms fade.
interface Intro {
    /** The intro's first painted frame (NaN until then). */
    t0: number;
    reduce: boolean;
    /** The picture's fit, as it stood when the drawing landed. */
    picture: ViewTransform;
    /** The stage view that puts the drawing's fit where the picture's was (set on the first frame). */
    from: StageView | null;
}
let intro: Intro | null = null;
let introRaf = 0;
function pictureFit(s: CanvasSurface): ViewTransform | null {
    const bounds = pictureBounds();
    return bounds ? fitTransform(bounds, s, fitInset()) : null;
}
/** How far the intro has come, eased (1 when there is none). */
function introProgress(): number {
    if (!intro) return 1;
    if (Number.isNaN(intro.t0)) return 0;
    const k = Math.min(1, (performance.now() - intro.t0) / (intro.reduce ? LAYER_FADE_REDUCED_MS : LAYER_FADE_MS));
    return 1 - (1 - k) ** 3;
}
/** The intro's stage view: from where the picture stood to the drawing's fit. */
function introView(s: CanvasSurface, base: ViewTransform): StageView | null {
    if (!intro || intro.reduce) return null;
    if (!intro.from) {
        // Both fits are a scale about the stage's centre and a shift; the view
        // that maps the drawing's screen points onto the picture's is exact.
        const p = intro.picture;
        const k = p.scale / base.scale;
        const { w, h, top } = fitBox(s, fitInset());
        intro.from = {
            k,
            x: (w / 2) * (1 - k) + (base.cx - p.cx) * p.scale,
            y: (top + h / 2) * (1 - k) - (base.cy - p.cy) * p.scale,
        };
    }
    const e = introProgress();
    const f = intro.from;
    return { k: f.k + (IDENTITY_VIEW.k - f.k) * e, x: f.x * (1 - e), y: f.y * (1 - e) };
}
function startIntro(): void {
    const s = surface.value;
    const picture = s ? pictureFit(s) : null;
    if (!s || !picture) return;
    const reduce = prefersReducedMotion() || !!props.linkView;
    // The clock starts on the intro's first painted frame, read in that
    // frame's callback. The drawing lands inside a long task (the result's
    // arrival, about 100 ms), so a clock started at the landing, or at the
    // frame's own timestamp (the frame's start, before that task), had run on
    // before the intro was first seen: its first frame stood the picture 15
    // to 85 % washed, in one step.
    intro = { t0: NaN, reduce, picture, from: null };
    cancelAnimationFrame(introRaf);
    const step = () => {
        if (intro && Number.isNaN(intro.t0)) intro.t0 = performance.now();
        const done = introProgress() >= 1;
        if (done) intro = null;
        if (surface.value) drawFrame();
        if (!done) introRaf = requestAnimationFrame(step);
    };
    introRaf = requestAnimationFrame(step);
}
// The first drawing lands while the picture stands alone: travel from it.
// (Sync, so the frame the data's own watchers draw is already the intro's.)
watch(() => store.epicycleData, (data, before) => {
    if (data && !before && firstPictureFade.strength() > 0) startIntro();
}, { flush: "sync" });

// ── Draw placeholder ──
function drawPlaceholderFrame(s: CanvasSurface) {
    drawPlaceholder(s, !!store.imageMeta);
}

/** The first compute's frame: the picture whole, at its own fit. False when there is no picture to show. */
function drawFirstPicture(s: CanvasSurface): boolean {
    const k = firstPictureFade.strength() * pictureFade.strength();
    const fit = k > 0 ? pictureFit(s) : null;
    if (!fit) return false;
    const now = performance.now();
    s.ctx.clearRect(0, 0, s.width, s.height);
    drawImageOverlay(s, fit, k, 0, PICTURE_WASH, pictureGive(now));
    drawFoundLines(s, fit, now);
    return true;
}

// ── The drawing as it is found, and its landing (FORTY-SIXTH G) ──
const { drawFoundLines, drawGuide, pictureGive, wholeShare, giveAtLanding, growthOf, grownEnd } = useFoundLines({
    repaint: () => { if (surface.value) drawFrame(); },
    introProgress: () => introProgress(),
    outlineShown: () => ghostFade.strength(),
});

// ── Main draw frame ──
function drawFrame() {
    const s = surface.value;
    if (!s) return;
    const data = store.epicycleData;
    const basesData = store.basesData;
    if (!data && !basesData) {
        if (!drawFirstPicture(s)) drawPlaceholderFrame(s);
        return;
    }

    s.ctx.clearRect(0, 0, s.width, s.height);
    const { view, chain } = views(s);
    const layers = liveLayers();

    // The grid and its axes belong to the drawing: they fade out with the
    // last drawn layer, and with none on the picture is drawn whole.
    const drawn = Math.max(layers.ghost, layers.trail, layers.epicycles);
    if (drawn > 0) {
        s.ctx.save();
        s.ctx.globalAlpha = drawn;
        drawGrid(s, view);
        s.ctx.restore();
    }

    // The picture (behind the curves), at its fade: a wash under a drawing,
    // the whole picture alone. Under reduced motion the intro crosses the
    // picture's own frame out as the drawing's comes in.
    const crossing = intro?.reduce ? introProgress() : 1;
    const whole = wholeShare();
    drawImageOverlay(s, view, pictureFade.strength() * crossing, drawn, washNow, whole);
    if (intro?.reduce && crossing < 1) drawImageOverlay(s, intro.picture, pictureFade.strength() * (1 - crossing), 0, PICTURE_WASH, giveAtLanding());
    drawGuide(s, view);

    const hasEpicycles = props.activeBases.includes("fourier-epicycles");
    const onlyEpicycles = hasEpicycles && props.activeBases.length === 1;

    if (onlyEpicycles && data) {
        drawEpicycleFrame(s, data, view, chain, layers);
    } else {
        drawMultiBasesFrame(s, view, chain, layers);
    }
}

// ── Single epicycle mode ──
// X.F.W14.u — UIA-F-17: the export dialog's "Epicycles" and "Trace path"
// switches were read by nobody (exportFrame destructured only grid and labels),
// so a PNG exported with every layer off still held the chain and the trace.
// Both frame painters take the layer set; the live draw paints every layer.
//
// X.F.W14U.vdock — UIA-F-243 ⊕ F-182: every exported layer has a switch. The
// grey reference contour (the view's trace) was painted into every export with
// no switch, and "Labels" off was a `clearRect(0, 0, 200, 100)` that erased a
// fixed corner — grid included — whatever the labels' real extent. Both are
// layers now: `ghost` (the live draw follows the view's trace toggle) and
// `labels` (skipped, never erased).
// O16 [52]: each layer is a strength, 0..1 (an export's is 0 or 1; the live
// draw follows each layer's fade). `epicycles` is the circles layer (the
// chain, its tip, the desktop inset), `trail` the line, `ghost` the outline;
// the legend rides the layer it names (`labels`).
interface FrameLayers {
    epicycles: number;
    trail: number;
    ghost: number;
    labels: number;
}
function liveLayers(): FrameLayers {
    // The drawing's layers come in with the intro (FORTY-FIRST F).
    const arriving = introProgress();
    const circles = circlesFade.strength() * arriving;
    const line = lineFade.strength() * arriving;
    // The epicycle legend counts circles; the bases' legend names the curves.
    const onlyEpicycles = isOnlyEpicycles();
    return {
        epicycles: circles,
        trail: line,
        ghost: ghostFade.strength() * arriving,
        labels: onlyEpicycles ? circles : Math.max(circles, line),
    };
}

// ── The layers' fades (O16 [52]) ──
// A toggled layer tweens in and out over the stage's standard duration;
// reduced motion keeps the fade, shorter. The stage repaints each step, so the
// change reads even while the animation clock is parked.
const repaint = () => { if (surface.value) drawFrame(); };
const ghostFade = useLayerFade(() => props.showGhost, repaint);
const pictureFade = useLayerFade(() => props.showImageOverlay, repaint);
/*
 * FORTY-SIXTH D: the picture's strength under a drawing. Under the hand it
 * follows 1:1; from a link, Back or Forward it travels on the layer's own
 * fade (280 ms, 120 under reduced motion), never in one frame.
 */
let washNow = props.wash / 100;
let washRaf = 0;
watch(() => props.wash, (percent) => {
    cancelAnimationFrame(washRaf);
    const to = percent / 100;
    if (props.washLive) {
        washNow = to;
        repaint();
        return;
    }
    const from = washNow;
    const dur = prefersReducedMotion() ? LAYER_FADE_REDUCED_MS : LAYER_FADE_MS;
    const t0 = performance.now();
    const step = (now: number) => {
        const k = Math.min(1, Math.max(0, (now - t0) / dur));
        washNow = from + (to - from) * (1 - (1 - k) ** 3);
        repaint();
        if (k < 1) washRaf = requestAnimationFrame(step);
    };
    washRaf = requestAnimationFrame(step);
});
onUnmounted(() => cancelAnimationFrame(washRaf));
const lineFade = useLayerFade(() => props.showLine, repaint);
const circlesFade = useLayerFade(() => props.showCircles, repaint);
/** The first compute's picture: shown from the drop (the file's own, while it uploads) until the first drawing lands, and only once it is in hand. */
const firstPictureFade = useLayerFade(
    () => (store.uploading || store.computing) && !store.epicycleData && !store.basesData && hasPicture(),
    repaint,
);

/**
 * The chain's cumulative positions at the clock's `t`, written into one buffer
 * the frames share (`chainAt` built a new array of every position each frame).
 * It is exactly the chain's length, so its last pair is the tip.
 */
let chainBuf = new Float64Array(0);
function chainNow(spectrum: Spectrum, terms: number): Float64Array {
    const len = 2 * (terms + 1);
    if (chainBuf.length !== len) chainBuf = new Float64Array(len);
    return chainAt(spectrum, anim.t, terms, { out: chainBuf });
}

/*
 * `view` is the stage's transform (zoom and pan included) for everything drawn
 * on the drawing itself; `base` is the outline's own fit, which the desktop
 * epicycle inset keeps, so the inset stays put while the drawing is zoomed or
 * the fit takes in the picture (FORTY-SIXTH H).
 */
function drawEpicycleFrame(
    s: CanvasSurface,
    data: typeof store.epicycleData & {},
    view: ViewTransform,
    base: ViewTransform,
    layers: FrameLayers = liveLayers(),
) {
    const hoveredBasis = hover.getHoveredBasis();
    const epicycleHovered = hoveredBasis === "fourier-epicycles";
    const trailColor = VIZ_COLORS.fourier;

    const components: BasisComponent[] = data.components;
    const spectrum = epicycleSpectrum.value;
    if (!spectrum) return;
    const nVis = Math.min(maxCircles.value, components.length);

    // Single pass over the full chain: the tip is the last cumulative
    // position; the visible-circles overlay is the same array sliced.
    // (Prior implementation traversed N components twice per frame.)
    const allPositions = chainNow(spectrum, components.length);
    const tipX = allPositions[allPositions.length - 2];
    const tipY = allPositions[allPositions.length - 1];

    // Trail: the fourier identity hue, at rest and on hover (the golden
    // hover re-ink was deleted at X-DS pass 1, F1-05).
    trail.update(anim.t, tipX, tipY, anim.scrubbing, spectrum);
    trail.draw(s, view, trailColor, layers.trail);

    // The original outline, over the trail (O16 [52]).
    drawGhostPath(s, view, data.path.x, data.path.y, true, layers.ghost, inks.foreground);

    // Epicycle circles — prefix of the cumulative-position array
    const visPositions = nVis === components.length
        ? allPositions
        : allPositions.subarray(0, 2 * (nVis + 1));
    const isDesktop = s.width >= 768;
    const currentScale = hover.getScale();
    const eAlpha = epicycleAlphaFromScale(currentScale);

    if (!stableEpicycleBbox) {
        stableEpicycleBbox = computeStableEpicycleBbox(spectrum, components, nVis, base.toScreen, base.scale);
    }

    let fit: EpicycleFit | null = null;
    if (isDesktop && nVis > 0) {
        const result = computeEpicycleFit(stableEpicycleBbox, s, currentScale, baseFitCenter, insetBottom(), insetInline);
        if (result) {
            fit = result.fit;
            baseFitCenter = result.baseFitCenter;
        }
    }

    // X-DS pass 1 · F1-05 — a hovered chain keeps its spectrum hues and steps
    // its stroke once; no gold re-ink, no time-based alpha.
    const growth = growthOf(nVis);
    if (layers.epicycles > 0) {
        drawEpicycleCircles(s, fit ? base : view, visPositions, components, nVis, fit, eAlpha * layers.epicycles, epicycleHovered ? { circle: 5, arm: 4.5 } : { circle: 4, arm: 3.5 }, growth);
    }

    // Update epicycle bounds for hover detection (none while the circles are hidden)
    if (fit && layers.epicycles > 0) {
        epicycleBounds = {
            x: fit.targetCX - fit.scaledW / 2,
            y: fit.targetCY - fit.scaledH / 2,
            w: fit.scaledW,
            h: fit.scaledH,
        };
    } else {
        epicycleBounds = { x: 0, y: 0, w: 0, h: 0 };
    }

    if (layers.epicycles > 0) {
        // Connecting line
        if (fit) {
            drawConnectingLine(s, view, base, grownEnd(visPositions, growth, nVis), tipX, tipY, fit, eAlpha * layers.epicycles);
        }

        // Tip dot
        drawTipDot(s, view, tipX, tipY, layers.epicycles);
    }

    // Label with hit regions for hover detection (none while it is hidden)
    hover.setLabelHitRegions([]);
    if (layers.labels > 0) {
        const level = Math.max(1, Math.ceil(anim.easedT * components.length));
        // X.F.W14V.u4 — UIA-F-170 (legend limb): this count is CIRCLES drawn
        // (every ±k term of the series is its own circle, 2N + 1 of them), not
        // the Harmonics N beside it in the pane, so it says what it counts.
        const { hitRegions } = drawBasisLabels(
            s, ["fourier-epicycles"], `${level} of ${components.length} circles`, hoveredBasis, legendTop, insetInline, inks, layers.labels,
        );
        hover.setLabelHitRegions(hitRegions);
    }
}

// ── Multi-basis mode ──
/** A curve's points at one level, in the contour's frame. */
interface Sum {
    x: ArrayLike<number>;
    y: ArrayLike<number>;
}
/** The two levels the Fourier curve stands between, summed once each (one inverse FFT). */
let fourierSums = new Map<number, Sum>();
let fourierSumsOf: Spectrum | null = null;
function fourierSum(level: number): Sum | undefined {
    const spectrum = epicycleSpectrum.value;
    if (!spectrum) return undefined;
    if (fourierSumsOf !== spectrum) {
        fourierSumsOf = spectrum;
        fourierSums = new Map();
    }
    const held = fourierSums.get(level);
    if (held) return held;
    const m = Math.max(1024, samplesFor(spectrum));
    const xy = partialSum(spectrum, level, m);
    const x = new Float64Array(m);
    const y = new Float64Array(m);
    for (let i = 0; i < m; i++) {
        x[i] = xy[2 * i]!;
        y[i] = xy[2 * i + 1]!;
    }
    const sum = { x, y };
    if (fourierSums.size >= 2) fourierSums.delete(fourierSums.keys().next().value!);
    fourierSums.set(level, sum);
    return sum;
}
/** A polynomial curve comes in as its sums land, never in one frame. */
const polynomialFades: Record<string, { strength: () => number }> = Object.fromEntries(
    (["chebyshev", "legendre"] as const).map((basis) => [
        basis,
        useLayerFade(() => props.activeBases.includes(basis) && !!store.basesData, repaint),
    ]),
);

function drawMultiBasesFrame(
    s: CanvasSurface,
    view: ViewTransform,
    base: ViewTransform,
    layers: FrameLayers = liveLayers(),
) {
    const { ctx, width, height } = s;
    const basesData = store.basesData;
    const epicycleData = store.epicycleData;
    const hoveredBasis = hover.getHoveredBasis();

    // The original outline, drawn over the curves (O16 [52]).
    const drawOutline = () => {
        if (!layers.ghost) return;
        if (epicycleData) {
            drawGhostPath(s, view, epicycleData.path.x, epicycleData.path.y, false, layers.ghost, inks.foreground);
        }
    };

    // Current level — global easing drives one continuous flow,
    // linear interpolation between adjacent levels.
    const levels = store.levels;
    const pos = anim.easedT * (levels.length - 1);
    const lo = Math.floor(pos);
    const levelFrac = pos - lo;  // linear — global easing already shaped the curve
    const level = levels[lo] ?? 1;
    const levelNext = levels[Math.min(lo + 1, levels.length - 1)] ?? level;

    const clipMinX = -width;
    const clipMaxX = 2 * width;
    const clipMinY = -height;
    const clipMaxY = 2 * height;

    // Draw each active basis curve
    for (const basisKey of props.activeBases) {
        const basisName = normalizeBasisKey(basisKey);
        const cfg = basisDisplay[basisName];
        if (!cfg) continue;

        // X-DS pass 1 · F1-05 — hover is a steady state: the curve in its own
        // hue at full strength and one width step, against dimmed siblings.
        // No glow, no gold re-ink, no time-based alpha.
        const isHovered = hoveredBasis === basisKey;
        const strength = layers.trail * (basisName === "fourier" ? 1 : (polynomialFades[basisName]?.strength() ?? 0));
        if (strength <= 0) continue;
        ctx.beginPath();
        ctx.strokeStyle = cfg.color;
        ctx.lineWidth = isHovered ? 4 : 3;
        ctx.globalAlpha = (isHovered ? 1 : hoveredBasis ? 0.4 : 0.85) * strength;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";

        // The Fourier sums are summed here, from the spectrum in hand; the
        // polynomial ones are fetched (`store.showPolynomials`), one curve for
        // both bases: the least-squares polynomial of a degree is unique.
        const sumAt = basisName === "fourier" ? fourierSum : (n: number) => basesData?.partial_sums.chebyshev?.[n];
        const sumLo = sumAt(level);
        const sumHi = levelFrac > 0.001 ? sumAt(levelNext) : null;

        if (sumLo) {
            const doInterp = sumHi && sumHi.x.length === sumLo.x.length && levelFrac > 0.001;
            const isPolynomial = basisName !== "fourier";
            let needsMove = true;
            for (let i = 0; i < sumLo.x.length; i++) {
                let px = sumLo.x[i];
                let py = sumLo.y[i];
                if (doInterp) {
                    px += levelFrac * (sumHi.x[i] - px);
                    py += levelFrac * (sumHi.y[i] - py);
                }
                const sx = view.screenX(px), sy = view.screenY(py);
                if (isPolynomial && (sx < clipMinX || sx > clipMaxX || sy < clipMinY || sy > clipMaxY)) {
                    needsMove = true;
                    continue;
                }
                if (needsMove || i === 0) {
                    ctx.moveTo(sx, sy);
                    needsMove = false;
                } else {
                    ctx.lineTo(sx, sy);
                }
            }
        }
        ctx.stroke();
        ctx.globalAlpha = 1;
    }
    drawOutline();

    // Epicycle trail + tip + hover overlay when fourier-epicycles is active
    const hasEpicyclesMode = props.activeBases.includes("fourier-epicycles");
    const spectrum = epicycleSpectrum.value;
    if (hasEpicyclesMode && epicycleData && spectrum) {
        const components: BasisComponent[] = epicycleData.components;
        const nVis = Math.min(maxCircles.value, components.length);
        const allPositions = chainNow(spectrum, components.length);
        const tipX = allPositions[allPositions.length - 2];
        const tipY = allPositions[allPositions.length - 1];

        const epicycleHovered = hoveredBasis === "fourier-epicycles";
        const epicycleColor = VIZ_COLORS.fourier;

        // Trail
        trail.update(anim.t, tipX, tipY, anim.scrubbing, spectrum);
        trail.draw(s, view, epicycleColor, layers.trail);

        // Tip dot
        if (layers.epicycles > 0) drawTipDot(s, view, tipX, tipY, layers.epicycles);

        // Epicycle overlay — prefix slice, no recomputation
        const visPositions = nVis === components.length
            ? allPositions
            : allPositions.subarray(0, 2 * (nVis + 1));
        const isDesktop = width >= 768;
        const currentScale = hover.getScale();
        const eAlpha = epicycleAlphaFromScale(currentScale);

        if (!stableEpicycleBbox) {
            stableEpicycleBbox = computeStableEpicycleBbox(spectrum, components, nVis, base.toScreen, base.scale);
        }

        let fit: EpicycleFit | null = null;
        if (isDesktop && nVis > 0) {
            const result = computeEpicycleFit(stableEpicycleBbox, s, currentScale, baseFitCenter, insetBottom(), insetInline);
            if (result) {
                fit = result.fit;
                baseFitCenter = result.baseFitCenter;
            }
        }

        const growth = growthOf(nVis);
        if (layers.epicycles > 0) {
            drawEpicycleCircles(s, fit ? base : view, visPositions, components, nVis, fit, eAlpha * layers.epicycles, epicycleHovered ? { circle: 6, arm: 5.5 } : { circle: 5, arm: 4.5 }, growth);
        }

        if (fit && layers.epicycles > 0) {
            epicycleBounds = {
                x: fit.targetCX - fit.scaledW / 2,
                y: fit.targetCY - fit.scaledH / 2,
                w: fit.scaledW,
                h: fit.scaledH,
            };
            drawConnectingLine(s, view, base, grownEnd(visPositions, growth, nVis), tipX, tipY, fit, eAlpha * layers.epicycles);
        } else {
            epicycleBounds = { x: 0, y: 0, w: 0, h: 0 };
        }
    }

    // Labels (no hit regions while the legend is hidden)
    hover.setLabelHitRegions([]);
    if (layers.labels > 0) {
        // The partial-sum level IS the Harmonics N (the levels run 1…N), so it
        // keeps the pane's own name for it.
        const { hitRegions } = drawBasisLabels(s, props.activeBases, `N = ${level}`, hoveredBasis, legendTop, insetInline, inks, layers.labels);
        hover.setLabelHitRegions(hitRegions);
    }
}

// ── Watchers (split: epicycle vs bases) ──
// Watcher A — epicycle identity + epicycle-mode visibility.
// Trail is only cleared when the epicycle data itself changes or the
// epicycle layer is toggled, NOT when basesData arrives.
watch(
    [() => store.epicycleData, () => props.activeBases.includes("fourier-epicycles")],
    () => {
        trail.clearTrail();
        stableEpicycleBbox = null;
        baseFitCenter = null;

        if (epicycleSpectrum.value) {
            trail.precompute(epicycleSpectrum.value);
        } else {
            trail.reset();
        }

        if (!surface.value) {
            setupCanvas();
        } else {
            drawFrame();
        }
    },
);

// Watcher B — bases data + full activeBases list.
// Only invalidates the basis fit center (layout may have changed);
// does NOT touch trail so epicycle animation stays continuous.
watch(
    [() => store.basesData, () => props.activeBases],
    () => {
        baseFitCenter = null;

        if (!surface.value) {
            setupCanvas();
        } else {
            drawFrame();
        }
    },
);

// Render watcher: fires at 60 fps while animating.  Keep it to the bare
// minimum: animation clock ticks and the two display-toggle props.
// basesData is intentionally NOT here — it belongs in the data watcher above.
watch(
    [() => anim.t, () => anim.easedT],
    () => {
        if (surface.value) drawFrame();
    },
);

// ── Off-screen rAF gating (I.γ) ──
// Park the shared animation clock when this canvas is scrolled out of the
// viewport or hidden behind the fullscreen layer — a 60fps loop drawing to a
// surface nobody can see is pure waste. The store reference-counts visibility
// across all mounted canvases, so the loop keeps running as long as ANY canvas
// (inline or fullscreen) is on-screen. IntersectionObserver is Baseline Widely
// Available; the prior always-on loop is the implicit floor where it is absent.
let visibilityObserver: IntersectionObserver | null = null;
let lastVisible = false;

onMounted(() => {
    if (typeof IntersectionObserver === "undefined" || !containerRef.value) {
        // No IO support → register as permanently visible (floor: always-on loop).
        anim.setCanvasVisible(true);
        lastVisible = true;
        return;
    }
    visibilityObserver = new IntersectionObserver(
        (entries) => {
            const visible = entries.some((e) => e.isIntersecting);
            if (visible === lastVisible) return;
            lastVisible = visible;
            anim.setCanvasVisible(visible);
        },
        { threshold: 0 },
    );
    visibilityObserver.observe(containerRef.value);
});

// A new drawing opens at its fit (LAST-TEN F-01), or at the view its link names.
watch(() => store.epicycleData, (data) => {
    gestures.reset(false);
    linkPending = !!data;
    if (data && surface.value) applyLink(props.linkView);
});

/* LAST-TEN F-04: the inks are read once per theme, not per frame. A theme
   change rewrites the root's class (or its colour-scheme style); re-read the
   inks then and repaint a parked frame. */
let themeObserver: MutationObserver | null = null;
onMounted(() => {
    themeObserver = new MutationObserver(() => {
        readLegendTop();
        if (surface.value && store.epicycleData) drawFrame();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
});

onUnmounted(() => {
    cancelAnimationFrame(introRaf);
    themeObserver?.disconnect();
    visibilityObserver?.disconnect();
    visibilityObserver = null;
    // Release this canvas's visibility credit so the count never leaks.
    if (lastVisible) anim.setCanvasVisible(false);
});

// ── Export ──
/** The first OPAQUE background up the canvas's ancestry, as the engine resolves it. */
function groundColor(el: HTMLElement): string {
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
        const bg = getComputedStyle(node).backgroundColor;
        const alpha = /(?:\/\s*|rgba\([^)]*,\s*)([\d.]+%?)\)$/.exec(bg)?.[1];
        const a = alpha === undefined ? 1 : alpha.endsWith("%") ? parseFloat(alpha) / 100 : parseFloat(alpha);
        if (bg !== "transparent" && a >= 1) return bg;
    }
    // The page's own ground (the loop starts at the canvas, whose ancestry ends at <html>).
    return getComputedStyle(document.body).backgroundColor;
}

function exportFrame(options: Record<string, boolean> = {}) {
    if (!canvasRef.value || !surface.value) return;
    const s = surface.value;

    const {
        withGrid: showGrid = true,
        withLabels: showLabels = true,
        withEpicycles = true,
        withTrail = true,
        withReference = true,
        withBackground = false,
    } = options;
    const layers: FrameLayers = {
        epicycles: withEpicycles ? 1 : 0,
        trail: withTrail ? 1 : 0,
        ghost: withReference ? 1 : 0,
        labels: showLabels ? 1 : 0,
    };

    // Create an offscreen canvas at the same resolution
    const offCanvas = document.createElement("canvas");
    offCanvas.width = canvasRef.value.width;
    offCanvas.height = canvasRef.value.height;
    const offCtx = offCanvas.getContext("2d")!;
    offCtx.setTransform(s.ctx.getTransform());

    // Swap surface ctx temporarily
    const origCtx = s.ctx;
    s.ctx = offCtx;

    const data = store.epicycleData;
    const basesData = store.basesData;
    if (data || basesData) {
        offCtx.clearRect(0, 0, s.width, s.height);
        // UIA-F-243: an opaque ground on request — the ground the canvas is
        // seen on (its nearest painted ancestor), so a dark export is a dark
        // plate, not a light grid on nothing.
        if (withBackground) {
            offCtx.fillStyle = groundColor(canvasRef.value);
            offCtx.fillRect(0, 0, s.width, s.height);
        }
        // The export is the frame on screen, zoom and pan included.
        const { view, chain } = views(s);
        if (showGrid) drawGrid(s, view);

        const hasEpic = props.activeBases.includes("fourier-epicycles");
        const onlyEpic = hasEpic && props.activeBases.length === 1;

        if (onlyEpic && data) {
            drawEpicycleFrame(s, data, view, chain, layers);
        } else {
            drawMultiBasesFrame(s, view, chain, layers);
        }

    }

    // Restore
    s.ctx = origCtx;

    const dataUrl = offCanvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `fourier-frame-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

/** Re-read the stage's insets and repaint (the dock expanded or collapsed). */
function readInsets(): void {
    readLegendTop();
    if (surface.value) drawFrame();
}

/** The view is zoomed or panned off the fit; `resetView` returns it (as a double-tap does). */
const viewMoved = gestures.moved;
function resetView(): void {
    gestures.reset();
}

defineExpose({ anim, exportFrame, drawImageOverlay, readInsets, viewMoved, resetView });
</script>

<template>
    <!-- X.F.W14V.u4 — UIA-F-68 ⊕ F-168 (stage limb): the canvas mounts only in
         the Configurator's stage, and the stage cell is the surface. The
         `cartoon-card` stamp it wore (a 16px corner, a 2px border and a
         three-layer offset shadow at 0 inset inside the stage's own corner) is
         gone; the canvas paints on the stage's card. -->
    <div
        ref="containerRef"
        class="canvas-container"
        @mousemove="hover.onMouseMove"
        @mouseleave="hover.onMouseLeave"
        @click="hover.onClick"
    >
        <canvas ref="canvasRef" class="canvas-el" />
    </div>
</template>

<style scoped>
.canvas-container {
    position: relative;
    overflow: hidden;
    flex: 1;
    min-height: 0;
    user-select: none;
    -webkit-user-select: none;
    /* LAST-TEN F-01: the stage owns every gesture over it (useStageGestures);
       the page never pans or zooms under it. */
    touch-action: none;
    overscroll-behavior: contain;
}
/* A zoomed drawing can be dragged. */
.canvas-container[data-zoomed] {
    cursor: grab;
}
.canvas-container[data-zoomed]:active {
    cursor: grabbing;
}

.canvas-el {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    image-rendering: crisp-edges;
}
</style>
