/**
 * The drawn line is the curve up to t, in both directions of the ping-pong.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateAt, fromComponents } from "@mkbabb/fourier";

import type { CanvasSurface } from "@/components/shared/canvas/useCanvasSetup";
import type { ViewTransform } from "./canvas-drawing";
import { TRAIL_RESOLUTION, TRAIL_STEP, TrailManager } from "./canvas-drawing/trail";

const spectrum = fromComponents([
    { index: 1, coefficient: [1, 0], amplitude: 1, phase: 0 },
    { index: -2, coefficient: [0.3, 0.1], amplitude: Math.hypot(0.3, 0.1), phase: 0 },
    { index: 3, coefficient: [0.1, -0.05], amplitude: Math.hypot(0.1, 0.05), phase: 0 },
]);

/** Played ticks from `from` to `to` in steps of `step`, ending exactly at `to`. */
function play(trail: TrailManager, from: number, to: number, step: number): void {
    const dir = Math.sign(to - from);
    for (let t = from; dir * (to - t) > 1e-12; t += dir * step) {
        const [x, y] = evaluateAt(spectrum, t);
        trail.update(t, x, y, spectrum);
    }
    const [x, y] = evaluateAt(spectrum, to);
    trail.update(to, x, y, spectrum);
}

/** A path that keeps its points, and counts every point traced and every path made. */
let traced = 0;
let made = 0;
class Path {
    points: [number, number][];
    constructor(from?: Path) {
        made++;
        this.points = from ? [...from.points] : [];
    }
    moveTo(x: number, y: number) { traced++; this.points.push([x, y]); }
    lineTo(x: number, y: number) { traced++; this.points.push([x, y]); }
}
/** The paths the trail strokes on its surface. */
function recorder() {
    const strokes: Path[] = [];
    const ctx = { stroke: (path: Path) => strokes.push(path) };
    return { strokes, surface: { ctx, width: 400, height: 300 } as unknown as CanvasSurface };
}
const viewAt = (scale: number): ViewTransform => ({
    cx: 0,
    cy: 0,
    scale,
    screenX: (x) => 200 + x * scale,
    screenY: (y) => 150 - y * scale,
    toScreen: (x, y) => [200 + x * scale, 150 - y * scale],
});

describe("TrailManager", () => {
    beforeEach(() => vi.stubGlobal("Path2D", Path));
    afterEach(() => vi.unstubAllGlobals());

    it("writes the line forward", () => {
        const trail = new TrailManager();
        play(trail, 0, 0.3, 0.003);
        expect(trail.end).toBe(Math.floor(0.3 * TRAIL_RESOLUTION));
    });

    it("un-writes the line on the reverse leg", () => {
        const trail = new TrailManager();
        play(trail, 0, 1, 0.003);
        expect(trail.end).toBe(TRAIL_RESOLUTION);
        play(trail, 1, 0.5, 0.003);
        expect(trail.end).toBe(Math.floor(0.5 * TRAIL_RESOLUTION));
    });

    it("follows t through a long frame and on, never sticking at a stale prefix", () => {
        const trail = new TrailManager();
        play(trail, 0, 1, 0.003);
        play(trail, 0.6, 0.4, 0.003);
        expect(trail.end).toBe(Math.floor(0.4 * TRAIL_RESOLUTION));
        play(trail, 0.4, 0.45, 0.003);
        expect(trail.end).toBe(Math.floor(0.45 * TRAIL_RESOLUTION));
    });

    // The line drawn is the curve on [0, t] and nothing past it, whichever way t came.
    for (const [name, from] of [["forward", 0], ["on the reverse leg", 1]] as const) {
        it(`strokes the curve up to t ${name}`, () => {
            const trail = new TrailManager();
            play(trail, from, 0.5, 0.003);
            const { strokes, surface } = recorder();
            const view = viewAt(100);
            trail.draw(surface, view, "red");
            expect(strokes).toHaveLength(1);
            const { points } = strokes[0]!;
            expect(points).toHaveLength(Math.floor(0.5 * TRAIL_RESOLUTION) + 2);
            points.forEach(([x, y], i) => {
                const [ex, ey] = evaluateAt(spectrum, Math.min(0.5, i / TRAIL_RESOLUTION));
                expect(x).toBeCloseTo(view.screenX(ex), 9);
                expect(y).toBeCloseTo(view.screenY(ey), 9);
            });
        });
    }

    it("closes on the curve's first point at t = 1", () => {
        const trail = new TrailManager();
        play(trail, 0, 1, 0.003);
        const { strokes, surface } = recorder();
        trail.draw(surface, viewAt(100), "red");
        const { points } = strokes[0]!;
        expect(points.at(-1)![0]).toBeCloseTo(points[0]![0], 9);
        expect(points.at(-1)![1]).toBeCloseTo(points[0]![1], 9);
    });

    it("follows a new view and a new spectrum", () => {
        const trail = new TrailManager();
        const startX = (view: ViewTransform) => {
            const { strokes, surface } = recorder();
            trail.draw(surface, view, "red");
            return strokes[0]!.points[0]![0];
        };
        play(trail, 0, 0.2, 0.003);
        const [x0] = evaluateAt(spectrum, 0);
        expect(startX(viewAt(100))).toBeCloseTo(200 + 100 * x0, 9);
        expect(startX(viewAt(140))).toBeCloseTo(200 + 140 * x0, 9);
        const other = fromComponents([{ index: 1, coefficient: [0.5, 0], amplitude: 0.5, phase: 0 }]);
        trail.update(0.2, 0, 0, other);
        expect(startX(viewAt(140))).toBeCloseTo(200 + 140 * 0.5, 9);
    });

    it("traces less than a step of samples a frame on the reverse leg, on one path", () => {
        const trail = new TrailManager();
        const { surface } = recorder();
        const view = viewAt(100);
        const frame = (t: number) => {
            const [x, y] = evaluateAt(spectrum, t);
            trail.update(t, x, y, spectrum);
            traced = made = 0;
            trail.draw(surface, view, "red");
        };
        frame(1);
        for (let t = 0.997; t > 0; t -= 0.003) {
            frame(t);
            expect(traced).toBeLessThanOrEqual(TRAIL_STEP);
            expect(made).toBe(1);
        }
    });
});
