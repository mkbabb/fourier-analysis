import { describe, expect, it } from "vitest";
import moon from "@/assets/fourier-paths/moon.json";
import sun from "@/assets/fourier-paths/sun.json";
import { moonShape, sunShape } from "./sun-moon-shapes";

/** The drawings' own curves, as they were made: every level the site sums is the same curve. */
describe("the sun and the moon summed from their series", () => {
    it.each([
        ["sun", sunShape, sun],
        ["moon", moonShape, moon],
    ] as const)("the %s's levels are its drawing's, point for point", (_name, shape, drawing) => {
        const curves = drawing.partial_sums as Record<string, { x: number[]; y: number[] }>;
        expect(shape.levels.map(String)).toEqual(Object.keys(curves));
        for (const [level, { x, y }] of Object.entries(curves)) {
            const points = shape.pointsByLevel.get(Number(level))!;
            expect(points).toHaveLength(x.length);
            const off = Math.max(...points.map(([px, py], i) => Math.hypot(px - x[i], py - y[i])));
            // Units of the 200-unit box the glyph is drawn in, at ~24 px.
            expect(off, `level ${level}`).toBeLessThan(0.005);
        }
    });
});
