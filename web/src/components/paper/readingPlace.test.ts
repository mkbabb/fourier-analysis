import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("the reader's place in the paper", () => {
    let type: string;
    beforeEach(() => {
        type = "navigate";
        const kept = new Map<string, string>();
        vi.stubGlobal("sessionStorage", {
            getItem: (k: string) => kept.get(k) ?? null,
            setItem: (k: string, v: string) => void kept.set(k, v),
            removeItem: (k: string) => void kept.delete(k),
        });
        vi.spyOn(performance, "getEntriesByType").mockImplementation(() => [{ type }] as unknown as PerformanceEntryList);
        vi.resetModules();
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });
    /** The module as a page load finds it: nothing in memory, the tab's session kept. */
    const load = () => {
        vi.resetModules();
        return import("./readingPlace");
    };

    it("coming back finds the line, not only the section", async () => {
        const place = await load();
        place.rememberPlace({ id: "b", into: 1800 });
        expect(place.placeToOpen("b")).toEqual({ id: "b", into: 1800 });
        expect(place.placeToOpen(null)).toEqual({ id: "b", into: 1800 });
    });

    it("a reload finds it too; a link opened afresh lands on its heading", async () => {
        (await load()).rememberPlace({ id: "b", into: 1800 });
        type = "reload";
        expect((await load()).placeToOpen("b")).toEqual({ id: "b", into: 1800 });
        type = "navigate";
        expect((await load()).placeToOpen("b")).toEqual({ id: "b", into: null });
        expect((await load()).placeToOpen(null)).toEqual({ id: "b", into: 1800 });
    });

    it("another section's link is that section's heading; the top forgets", async () => {
        const place = await load();
        place.rememberPlace({ id: "b", into: 1800 });
        expect(place.placeToOpen("c")).toEqual({ id: "c", into: null });
        place.rememberPlace(null);
        expect(place.placeToOpen(null)).toBeNull();
    });
});
