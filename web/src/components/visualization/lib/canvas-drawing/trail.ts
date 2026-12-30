import { sampleCurve, type Spectrum } from "@mkbabb/fourier";
import type { CanvasSurface } from "@/components/shared/canvas/useCanvasSetup";
import type { ViewTransform } from "./types";

export const TRAIL_RESOLUTION = 1200;
/** A prefix of the line is kept at every this many samples. */
export const TRAIL_STEP = 40;
/** A view that has moved counts as held again after this many draws without a change. */
export const TRAIL_SETTLE = 15;

/**
 * A view's screen mapping as four numbers (where 0 and 1 land on each axis):
 * what is cached in screen space is valid while it holds. Read every frame, it
 * compares numbers and builds nothing; a key is written only on a rebuild.
 */
export type ViewKey = [number, number, number, number];
export function viewKeyOf(view: ViewTransform): ViewKey {
    return [view.screenX(0), view.screenY(0), view.screenX(1), view.screenY(1)];
}
export function holdsView(key: ViewKey | null, view: ViewTransform): boolean {
    return !!key && key[0] === view.screenX(0) && key[1] === view.screenY(0) && key[2] === view.screenX(1) && key[3] === view.screenY(1);
}

/**
 * The line the tip has drawn: the curve from 0 to t. The whole curve is sampled
 * once per spectrum, and the line is a prefix of those samples closed by the
 * tip, so it writes itself on the forward leg, un-writes on the reverse one and
 * follows a scrub or a seek alike. A path cannot be shortened, so the prefixes
 * at every TRAIL_STEP samples are kept while the view holds: a frame extends a
 * copy of the nearest one by fewer than TRAIL_STEP samples, forward or back.
 * A drag, a zoom or a glide changes the view on every draw and would throw them
 * all away each time, so while the view moves the line is one path, traced anew
 * for each view and extended while it stands.
 * (One path, closed by the tip: a second stroke would double the line's alpha
 * where the two meet.)
 */
export class TrailManager {
    private of: Spectrum | null = null;
    /** The curve at i / TRAIL_RESOLUTION, in its own units. */
    private readonly points = new Float64Array(2 * TRAIL_RESOLUTION);
    /** prefixes[k]: the samples 0 to k · TRAIL_STEP on the screen, made as the line first reaches them. */
    private prefixes: Path2D[] = [];
    /** While the view moves: the samples 0 to `reached` on the screen. */
    private moving: Path2D | null = null;
    private reached = 0;
    /** The view last drawn, and the draws it has stood for since it changed. */
    private key: ViewKey | null = null;
    private stood = 0;
    /** The sample at or before t, and the tip, the line's last point. */
    private hi = -1;
    private tipX = 0;
    private tipY = 0;

    /** The last sample the drawn line reaches. */
    get end(): number {
        return this.hi;
    }

    /** The line up to `t`, whose tip stands at (`tipX`, `tipY`). */
    update(t: number, tipX: number, tipY: number, spectrum: Spectrum): void {
        if (this.of !== spectrum) {
            sampleCurve(spectrum, TRAIL_RESOLUTION, undefined, this.points);
            this.of = spectrum;
            this.key = null;
        }
        this.hi = Math.min(Math.floor(t * TRAIL_RESOLUTION), TRAIL_RESOLUTION);
        this.tipX = tipX;
        this.tipY = tipY;
    }

    private extend(path: Path2D, view: ViewTransform, from: number, to: number): Path2D {
        const { points } = this;
        for (let i = from; i <= to; i++) path.lineTo(view.screenX(points[2 * i]), view.screenY(points[2 * i + 1]));
        return path;
    }

    private start(view: ViewTransform): Path2D {
        const path = new Path2D();
        path.moveTo(view.screenX(this.points[0]), view.screenY(this.points[1]));
        return path;
    }

    /** Whether the view holds: the first one a line is drawn in does, one that has just changed does not. */
    private holds(view: ViewTransform): boolean {
        if (holdsView(this.key, view)) {
            if (this.stood < TRAIL_SETTLE) this.stood++;
        } else {
            this.stood = this.key ? 0 : TRAIL_SETTLE;
            this.key = viewKeyOf(view);
            this.prefixes = [];
            this.moving = null;
        }
        return this.stood === TRAIL_SETTLE;
    }

    /** The samples from 0 to `last`, from the kept prefix nearest below it. */
    private fromPrefix(view: ViewTransform, last: number): Path2D {
        const { prefixes } = this;
        this.moving = null;
        if (!prefixes.length) prefixes.push(this.start(view));
        const k = Math.floor(last / TRAIL_STEP);
        while (prefixes.length <= k) {
            const from = (prefixes.length - 1) * TRAIL_STEP;
            prefixes.push(this.extend(new Path2D(prefixes[prefixes.length - 1]), view, from + 1, from + TRAIL_STEP));
        }
        return this.extend(new Path2D(prefixes[k]), view, k * TRAIL_STEP + 1, last);
    }

    /** The samples from 0 to `last`, on the one path of a moving view. */
    private fromMoving(view: ViewTransform, last: number): Path2D {
        if (!this.moving || last < this.reached) {
            this.moving = this.start(view);
            this.reached = 0;
        }
        this.extend(this.moving, view, this.reached + 1, last);
        this.reached = last;
        return new Path2D(this.moving);
    }

    /** Stroke the line at `alpha` (0..1, the layer's fade). */
    draw(surface: CanvasSurface, view: ViewTransform, color: string, alpha = 1): void {
        if (alpha <= 0 || this.hi < 0) return;
        const { ctx } = surface;
        // At t = 1 the tip is the curve's first point again, so it closes the line.
        const last = Math.min(this.hi, TRAIL_RESOLUTION - 1);
        const path = this.holds(view) ? this.fromPrefix(view, last) : this.fromMoving(view, last);
        path.lineTo(view.screenX(this.tipX), view.screenY(this.tipY));

        ctx.strokeStyle = color;
        ctx.lineWidth = 3.5;
        ctx.globalAlpha = 0.9 * Math.min(1, alpha);
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.stroke(path);
        ctx.globalAlpha = 1;
    }
}
