import { effect } from "vue";
import { describe, expect, it } from "vitest";
import { createShownSweep, SHOWN_EVERY_MS } from "./useShownSweep";

/** `ms` of a sweep of `leg` ms a crossing, on a display of `hz`; every value the timeline is given. */
function run(ms: number, leg: number, hz: number): number[] {
    const shown = createShownSweep();
    const given: number[] = [];
    effect(() => given.push(shown.at.value));
    for (let now = 0; now <= ms; now += 1000 / hz) {
        const n = Math.floor(now / leg);
        const k = (now % leg) / leg;
        shown.frame(now, n % 2 ? 1 - k : k, n);
    }
    return given;
}

describe("the sweep as the timeline shows it", () => {
    it("gives at most one value each interval, whatever the display's rate", () => {
        for (const hz of [60, 120]) {
            // One leg of 5 s: a value an interval, and none beside them.
            const given = run(4_900, 5_000, hz);
            expect(given.length).toBeLessThanOrEqual(4_900 / SHOWN_EVERY_MS + 1);
            expect(given.length).toBeGreaterThan(35);
        }
    });

    it("rises and falls with the sweep, and gives both of its ends", () => {
        const given = run(6_100, 3_000, 120);
        expect(Math.max(...given)).toBe(1);
        const top = given.indexOf(1);
        for (let i = 1; i <= top; i++) expect(given[i]!).toBeGreaterThan(given[i - 1]!);
        // The second turn, at 6 s: back to the start exactly.
        expect(given.lastIndexOf(0)).toBeGreaterThan(top);
    });

    it("a pause, a scrub or a link's point is given at once", () => {
        const shown = createShownSweep();
        shown.frame(0, 0, 0);
        shown.frame(8, 0.01, 0);
        expect(shown.at.value).toBe(0);
        shown.rest(0.01);
        expect(shown.at.value).toBe(0.01);
        shown.rest(0.5);
        expect(shown.at.value).toBe(0.5);
        // Play again: the first frame is given, not held back by the last interval.
        shown.frame(16, 0.502, 0);
        expect(shown.at.value).toBe(0.502);
    });
});
