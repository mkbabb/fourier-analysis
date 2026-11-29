/** The stage's frames read the reduced-motion preference from one held media query. */
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
    vi.resetModules();
    delete (globalThis as Record<string, unknown>).window;
});

describe("prefersReducedMotion", () => {
    it("builds one media query list however many frames read it, and follows the preference when it changes", async () => {
        const list = { matches: false };
        const matchMedia = vi.fn(() => list);
        (globalThis as Record<string, unknown>).window = { matchMedia };
        const { prefersReducedMotion } = await import("./reducedMotion");
        for (let frame = 0; frame < 120; frame++) expect(prefersReducedMotion()).toBe(false);
        list.matches = true;
        expect(prefersReducedMotion()).toBe(true);
        expect(matchMedia).toHaveBeenCalledTimes(1);
        expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
    });

    it("answers no motion preference where there is no window", async () => {
        const { prefersReducedMotion } = await import("./reducedMotion");
        expect(prefersReducedMotion()).toBe(false);
    });
});
