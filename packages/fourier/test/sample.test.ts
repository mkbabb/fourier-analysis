/** The whole curve at once equals its points, and writes into what it is handed. */
import { describe, expect, it, vi } from "vitest";
import { evaluateAt, sampleCurve, type Spectrum } from "../src/index";

/** A curve whose coefficients fall as 1/k, up to ±top. */
function curve(top: number): Spectrum {
    const c = new Float64Array(2 * (2 * top + 1));
    for (let j = 0; 2 * j + 1 < c.length; j++) {
        const r = 1 / (1 + Math.ceil(j / 2));
        c[2 * j] = r * Math.cos(j * 1.7);
        c[2 * j + 1] = r * Math.sin(j * 1.7);
    }
    return { c };
}

describe("sampleCurve", () => {
    const s = curve(200);
    const size = s.c.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

    // 7 points for a band of ±200: k wraps past n many times, and both signs of it.
    for (const [n, terms] of [[1200, undefined], [800, 57], [7, undefined], [1, undefined], [401, 1]] as const) {
        it(`is evaluateAt at each of ${n} points, ${terms ?? "all"} terms`, () => {
            const got = sampleCurve(s, n, terms);
            expect(got.length).toBe(2 * n);
            let worst = 0;
            for (let i = 0; i < n; i++) {
                const [x, y] = evaluateAt(s, i / n, terms);
                worst = Math.max(worst, Math.abs(got[2 * i]! - x), Math.abs(got[2 * i + 1]! - y));
            }
            expect(worst / size).toBeLessThanOrEqual(1e-11);
        });
    }

    it("writes into out, over what was there, and leaves the rest of it", () => {
        const out = new Float64Array(2 * 300 + 2).fill(5);
        expect(sampleCurve(s, 300, 20, out)).toBe(out);
        expect(out.subarray(0, 600)).toEqual(sampleCurve(s, 300, 20));
        expect([...out.subarray(600)]).toEqual([5, 5]);
    });

    it("calls no sine or cosine once a size has been used", () => {
        sampleCurve(s, 640);
        const sin = vi.spyOn(Math, "sin");
        const cos = vi.spyOn(Math, "cos");
        sampleCurve(s, 640, 100);
        expect(sin.mock.calls.length + cos.mock.calls.length).toBe(0);
        vi.restoreAllMocks();
    });

    it("refuses a count that is not whole, and a buffer too short", () => {
        for (const n of [0, -4, 2.5, NaN]) expect(() => sampleCurve(s, n)).toThrow(RangeError);
        expect(() => sampleCurve(s, 8, 4, new Float64Array(15))).toThrow(RangeError);
    });
});
