import type { BasisComponent } from "@/lib/types";
import type { CanvasSurface } from "@/components/shared/canvas/useCanvasSetup";
import type { ViewTransform } from "./types";
import { spectrumColor } from "./transforms";
import { chainAt, type Spectrum } from "@mkbabb/fourier";
import { VIZ_COLORS, withAlpha } from "@/lib/colors";

export const BASE_EPICYCLE_SCALE = 0.38;
export const HOVER_EPICYCLE_SCALE = 0.55;

export interface EpicycleFit {
    fitScale: number;
    bboxCX: number;
    bboxCY: number;
    targetCX: number;
    targetCY: number;
    scaledW: number;
    scaledH: number;
}

export interface EpicycleBbox {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/**
 * Compute a stable (time-invariant) bounding box for the epicycle chain
 * by sampling positions across the full animation cycle and taking the union
 * of all circle extents. This gives a tight but stable bound.
 *
 * The cycle is sampled finely enough for its fastest visible circle: 16
 * samples a turn of the highest frequency shown, at least 64 in all. At a
 * fixed 33 the samples stepped past the chain's lowest moments, and the inset
 * stood about 9 px lower than its fit (at 1440 the lowest ink came 3.2 px over
 * the plate, against the 12 px the fit keeps).
 */
const SAMPLES_PER_TURN = 16;
const MIN_SAMPLES = 64;
const MAX_SAMPLES = 2048;
export function computeStableEpicycleBbox(
    spectrum: Spectrum,
    components: BasisComponent[],
    nVis: number,
    toScreen: (x: number, y: number) => [number, number],
    scale: number,
): EpicycleBbox {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let fastest = 0;
    for (let i = 0; i < nVis; i++) fastest = Math.max(fastest, Math.abs(components[i].index));
    const nSamples = Math.min(MAX_SAMPLES, Math.max(MIN_SAMPLES, SAMPLES_PER_TURN * fastest));
    for (let s = 0; s <= nSamples; s++) {
        const t = s / nSamples;
        const positions = chainAt(spectrum, t, nVis);
        for (let i = 0; i < nVis; i++) {
            const [ccx, ccy] = toScreen(positions[2 * i], positions[2 * i + 1]);
            const r = components[i].amplitude * scale;
            minX = Math.min(minX, ccx - r);
            minY = Math.min(minY, ccy - r);
            maxX = Math.max(maxX, ccx + r);
            maxY = Math.max(maxY, ccy + r);
        }
    }
    return { minX, minY, maxX, maxY };
}

/**
 * Compute a transform that fits a raw-coordinate bounding box into
 * the bottom-left corner of the canvas. Uses baseFitCenter for positioning
 * if provided (cached between calls), then applies currentEpicycleScale
 * as a multiplier so hover grows from center.
 */
export function computeEpicycleFit(
    bbox: EpicycleBbox,
    surface: CanvasSurface,
    currentScale: number,
    baseFitCenter: { cx: number; cy: number; baseFitScale: number } | null,
    /** X-DS pass 4 · DS-F4-C8: the stage's bottom reserve (the bottom dock's
     *  block), so the inset and its tether sit above the dock, not under it. */
    padBottom = 12,
    /** X-DS pass 8 · DS-F10-C2: the stage's inline-start inset, the legend's
     *  edge (`--stage-inset-inline`), not a private 12 px. */
    padStart = 16,
): { fit: EpicycleFit; baseFitCenter: { cx: number; cy: number; baseFitScale: number } } | null {
    const { width, height } = surface;
    const bboxW = bbox.maxX - bbox.minX;
    const bboxH = bbox.maxY - bbox.minY;
    if (bboxW <= 0 || bboxH <= 0) return null;

    // Compute the base fit (at BASE_EPICYCLE_SCALE) — this determines the fixed center
    if (!baseFitCenter) {
        const baseRegionW = width * BASE_EPICYCLE_SCALE;
        const baseRegionH = height * BASE_EPICYCLE_SCALE;
        const bfs = Math.min(baseRegionW / bboxW, baseRegionH / bboxH);
        const baseScaledW = bboxW * bfs;
        const baseScaledH = bboxH * bfs;
        baseFitCenter = {
            cx: padStart + baseScaledW / 2,
            cy: height - padBottom - baseScaledH / 2,
            baseFitScale: bfs,
        };
    }

    // Apply hover multiplier: scale around the cached center
    const hoverMul = currentScale / BASE_EPICYCLE_SCALE;
    const fitScale = baseFitCenter.baseFitScale * hoverMul;
    const scaledW = bboxW * fitScale;
    const scaledH = bboxH * fitScale;

    return {
        fit: {
            fitScale,
            bboxCX: (bbox.minX + bbox.maxX) / 2,
            bboxCY: (bbox.minY + bbox.maxY) / 2,
            // DS-F10-C2: hover grows from the cached center, but never past the
            // stage's insets: the grown chain keeps the legend's edge and the
            // bottom reserve rather than crowding the frame.
            targetCX: Math.max(baseFitCenter.cx, padStart + scaledW / 2),
            targetCY: Math.min(baseFitCenter.cy, height - padBottom - scaledH / 2),
            scaledW,
            scaledH,
        },
        baseFitCenter,
    };
}

/** Check if mouse is within the actual rendered epicycle bounding box. */
export function isMouseInEpicycleBounds(
    mouseX: number,
    mouseY: number,
    bounds: { x: number; y: number; w: number; h: number },
): boolean {
    if (mouseX < 0 || mouseY < 0) return false;
    const pad = 16;
    return mouseX >= bounds.x - pad &&
           mouseX <= bounds.x + bounds.w + pad &&
           mouseY >= bounds.y - pad &&
           mouseY <= bounds.y + bounds.h + pad;
}

/** Get epicycle alpha from current scale for hover effect. */
export function epicycleAlphaFromScale(currentScale: number): number {
    const hoverT = (currentScale - BASE_EPICYCLE_SCALE) / (HOVER_EPICYCLE_SCALE - BASE_EPICYCLE_SCALE);
    return 0.65 + 0.35 * Math.max(0, Math.min(1, hoverT));
}

/**
 * FORTY-SIXTH G: how many circles a landing chain shows `k` (0..1) of the way
 * through its growth, fractional (the newest circle is that share grown). The
 * count runs on a log scale, `(n + 1)^k - 1`: the largest circles arrive one
 * by one (the first alone for the first sixth of the growth at 80), the small
 * ones in a rush at the end.
 */
export function grownCircles(n: number, k: number): number {
    const at = Math.min(1, Math.max(0, k));
    return Math.min(n, Math.max(0, (n + 1) ** at - 1));
}

/** The first `drawn` circles of a chain, the last of them `share` grown (radius and arm). */
export interface ChainGrowth {
    drawn: number;
    share: number;
}

/** A fractional circle count as the circles drawn and the last one's share. */
export function chainGrowth(count: number): ChainGrowth {
    const drawn = Math.ceil(count);
    return { drawn, share: drawn > 0 ? count - (drawn - 1) : 0 };
}

/** The chain's hues for `n` circles, built once per count (a frame drew a new string per circle). */
let chainHues: { n: number; colors: string[] } = { n: -1, colors: [] };
function chainColors(n: number): string[] {
    if (chainHues.n !== n) chainHues = { n, colors: Array.from({ length: n }, (_, i) => spectrumColor(i, n)) };
    return chainHues.colors;
}

/** The connecting line's dash, one array for every frame. */
const CONNECT_DASH = [4, 4];
const NO_DASH: number[] = [];

/**
 * Draw epicycle circles, arms, center dots, and endpoint dots.
 * Uses bbox-fitting transform when fit is provided (desktop). `growth` draws
 * only the chain's first circles, the last partly grown (FORTY-SIXTH G); the
 * hues and the tail's cut stay the whole chain's, so nothing recolours as it grows.
 */
export function drawEpicycleCircles(
    surface: CanvasSurface,
    view: ViewTransform,
    /** The chain's cumulative positions `[x0, y0, x1, y1, ...]` (`chainAt`). */
    visPositions: Float64Array,
    components: BasisComponent[],
    nVis: number,
    fit: EpicycleFit | null,
    epicycleAlpha: number,
    lineWidths: { circle: number; arm: number },
    growth: ChainGrowth | null = null,
): void {
    const { ctx } = surface;
    const { screenX, screenY, scale } = view;
    const end = growth ? Math.min(nVis, growth.drawn) : nVis;
    const colors = chainColors(nVis);

    // Guard: an empty visible-circle count has nothing to draw.
    if (end <= 0) {
        return;
    }

    ctx.save();
    if (fit) {
        ctx.translate(fit.targetCX, fit.targetCY);
        ctx.scale(fit.fitScale, fit.fitScale);
        ctx.translate(-fit.bboxCX, -fit.bboxCY);
    }
    // OA-44 — strokes are CSS pixels. Under the fit scale a `lineWidth` is
    // multiplied by `fitScale`, so a shrunk figure drew its circles and arms
    // at sub-pixel widths (at a fit of 0.3 a 4-px circle strokes 1.2 px at
    // alpha 0.5) and grew them past their weight on hover. Divide it back out.
    const strokeScale = fit ? fit.fitScale : 1;
    const circleWidth = lineWidths.circle / strokeScale;
    const armWidth = lineWidths.arm / strokeScale;

    // X-DS DS-F4R-C8 — the chain's tail: below ~6 px on-screen radius the
    // circles, their dots and their full-weight arms piled into a lumpy
    // rainbow blob at the tip that hid where the pen is. There the remaining
    // arms are ONE thin polyline in the tail's hue (where the tail starts),
    // with no circle and no dot; the hues are kept (identity), only the
    // overdraw goes. A run is flushed if a larger circle interrupts it.
    // X-DS F3 · DS-F3-C1 — a fixed 6 px cut left dozens of 6–15 px circles,
    // each with two dots, stacked in a ~40 px fuzz at the tip. The cut is
    // relative to the chain: under max(12 px, 4 % of its largest on-screen
    // radius) a link is tail. Every drawn circle is then >= 12 px, so no dot
    // is ever drawn on a circle under ~10 px.
    let rMax = 0;
    for (let i = 0; i < nVis; i++) {
        if (components[i].index !== 0) rMax = Math.max(rMax, components[i].amplitude);
    }
    const TAIL_R = Math.max(12, 0.04 * rMax * scale * strokeScale);
    let tailOpen = false;
    // X-DS pass 4 · DS-F4-C5 — the tail drew at 0.6, above the circles' own
    // 0.5, so its hundreds of folded sub-cut vectors read as a bright knot at
    // the tip. It is the quietest stroke in the chain now (below the circles),
    // one thin thread in its hue (§0dm), the pen's lead-in rather than noise.
    const flushTail = () => {
        if (!tailOpen) return;
        ctx.globalAlpha = 0.35 * epicycleAlpha;
        ctx.lineWidth = 1 / strokeScale;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.globalAlpha = 1;
        tailOpen = false;
    };

    for (let i = 0; i < end; i++) {
        const ccx = screenX(visPositions[2 * i]), ccy = screenY(visPositions[2 * i + 1]);
        const ex = screenX(visPositions[2 * i + 2]), ey = screenY(visPositions[2 * i + 3]);
        // The growing circle: its radius and its arm at their share.
        const grown = growth && i === end - 1 ? Math.min(1, Math.max(0, growth.share)) : 1;
        const tx = ccx + (ex - ccx) * grown;
        const ty = ccy + (ey - ccy) * grown;
        const r = components[i].amplitude * scale * grown;
        const color = colors[i]!;
        // X-DS DS-F-C2 — the chain's tail is hundreds of circles a pixel or
        // two across. At the full 4–5 px stroke each one paints a filled disc,
        // and they pile into a saturated bloom at the tip. Strokes and dots
        // scale with the circle's on-screen radius (full weight from ~10 px),
        // over a 1 px floor; widths are on screen, divided back out of the fit
        // scale as below (OA-44).
        // The circle's whole on-screen radius (a growing circle keeps its
        // weights and its place in or out of the tail while it grows).
        const rScreen = components[i].amplitude * scale * strokeScale;
        const thin = Math.max(1, rScreen * 0.5);
        // X-DS pass 2 · DS-F2-C19 — the 1 px floor still stacked dozens of
        // 2–5 px circles into a translucent fuzz at the tip, and the large
        // circles stroked 3–4 px. Circles under ~2 px on-screen radius are
        // skipped (their arms still draw the chain), and the circle stroke's
        // ceiling is half its given weight (2 px at rest, 2.5 px hovered).
        const circleCeil = circleWidth / 2;

        // DC-term suppression (W2.8): the chain is amplitude-sorted, so the
        // `index === 0` (frequency 0) component lands first and would render as
        // a stationary disc of radius |c_0| — potentially the size of the whole
        // figure, visually dominating the animation.  Instead of the full
        // circle + arm we drop a small centre-marker at the offset; the arm
        // (which links to the next epicycle) still renders below.
        if (components[i].index === 0) {
            flushTail();
            ctx.beginPath();
            ctx.arc(ccx, ccy, Math.max(5.5, lineWidths.circle * 1.5), 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.globalAlpha = 0.75 * epicycleAlpha;
            ctx.fill();
            ctx.globalAlpha = 1;

            // Arm to the next epicycle (the DC offset is a fixed translation).
            ctx.beginPath();
            ctx.moveTo(ccx, ccy);
            ctx.lineTo(tx, ty);
            ctx.strokeStyle = color;
            ctx.globalAlpha = 0.75 * epicycleAlpha;
            ctx.lineWidth = armWidth;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.stroke();
            ctx.globalAlpha = 1;
            continue;
        }

        if (rScreen < TAIL_R) {
            if (!tailOpen) {
                ctx.beginPath();
                ctx.moveTo(ccx, ccy);
                ctx.strokeStyle = color;
                tailOpen = true;
            }
            ctx.lineTo(tx, ty);
            continue;
        }
        flushTail();

        // Circle (every circle here is at least TAIL_R (>= 12 px) on screen; DS-F2-C19's
        // ~2 px skip is subsumed by the tail run above).
        ctx.beginPath();
        ctx.arc(ccx, ccy, r, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.5 * epicycleAlpha;
        ctx.lineWidth = Math.min(circleCeil, thin / strokeScale);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Arm
        ctx.beginPath();
        ctx.moveTo(ccx, ccy);
        ctx.lineTo(tx, ty);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.75 * epicycleAlpha;
        ctx.lineWidth = Math.min(armWidth, thin / strokeScale);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Centre and endpoint dots: scaled with the circle over a small
        // floor (they were fixed 5.5 / 4.5 px); none in the tail run.

        ctx.beginPath();
        ctx.arc(ccx, ccy, Math.max(rScreen * 0.1, 1.5) / strokeScale, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.75 * epicycleAlpha;
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(rScreen * 0.08, 1.25) / strokeScale, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.6 * epicycleAlpha;
        ctx.fill();
        ctx.globalAlpha = 1;
    }
    flushTail();

    ctx.restore();
}

/**
 * Draw the dashed connecting line from the epicycle tip to the trace position.
 * The inset's tip is placed through `insetView` (the fitted transform the
 * inset is drawn in); the trace's through `view` (the stage's, zoom included).
 */
export function drawConnectingLine(
    surface: CanvasSurface,
    view: ViewTransform,
    insetView: ViewTransform,
    visPositions: Float64Array,
    tipX: number,
    tipY: number,
    fit: EpicycleFit,
    epicycleAlpha: number,
): void {
    const { ctx } = surface;
    const { toScreen } = view;

    const n = visPositions.length;
    const [rawX, rawY] = insetView.toScreen(visPositions[n - 2], visPositions[n - 1]);

    const tipSx = fit.targetCX + (rawX - fit.bboxCX) * fit.fitScale;
    const tipSy = fit.targetCY + (rawY - fit.bboxCY) * fit.fitScale;
    const [traceSx, traceSy] = toScreen(tipX, tipY);

    ctx.beginPath();
    ctx.moveTo(tipSx, tipSy);
    ctx.lineTo(traceSx, traceSy);
    ctx.strokeStyle = withAlpha(VIZ_COLORS.fourier, 0.25);
    ctx.globalAlpha = epicycleAlpha;
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    ctx.setLineDash(CONNECT_DASH);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    ctx.globalAlpha = 1;
}

/**
 * Draw the tip dot at the trace position.
 *
 * X-DS pass 1 · F1-03 — one flat dot in the Fourier identity hue. The pulsing
 * halo (an idle `sin(t)` alpha), the white specular disc and the literal
 * `#ff3b3b` outside the viz tokens are DELETED.
 */
export function drawTipDot(
    surface: CanvasSurface,
    view: ViewTransform,
    tipX: number,
    tipY: number,
    /** The circles layer's fade, 0..1. */
    alpha = 1,
): void {
    const { ctx } = surface;
    const [sx, sy] = view.toScreen(tipX, tipY);
    ctx.beginPath();
    ctx.arc(sx, sy, 9, 0, Math.PI * 2);
    ctx.fillStyle = VIZ_COLORS.fourier;
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fill();
    ctx.globalAlpha = 1;
}
