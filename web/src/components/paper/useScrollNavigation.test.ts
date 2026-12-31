import { effectScope, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REACH_STEPS, useScrollNavigation } from "./useScrollNavigation";

const VIEW = 800;
const START = 200;
/** Where each section begins, below the paper's title. */
const TOPS: Record<string, number> = { near: 300, far: 40_000 };

/** The order of what a jump asks the page for. */
let log: string[];
let place: { top: number };

function open() {
    const scroller = {
        clientHeight: VIEW,
        get scrollTop() {
            return place.top;
        },
        getBoundingClientRect: () => ({ top: 0 }),
        querySelector: () => ({ style: {} }),
        scrollTo: ({ top }: { top: number }) => {
            place.top = top;
            log.push(`scroll ${top}`);
        },
    } as unknown as HTMLElement;
    const at = (top: number) => ({ getBoundingClientRect: () => ({ top: START + top - place.top }) });
    vi.stubGlobal("document", {
        querySelector: () => null,
        getElementById: (id: string) => {
            if (id === "eq") return { ...at(TOPS.far! + 500), closest: () => null };
            return id in TOPS ? { ...at(TOPS[id]! + 60), closest: () => at(TOPS[id]!) } : null;
        },
    });
    const scope = effectScope();
    return scope.run(() =>
        useScrollNavigation({
            scrollContainer: ref(scroller),
            contentStartOffsetPx: ref(START),
            activeId: ref("near"),
            ensureTargetWindow: (id) => void log.push(`mount ${id}`),
            getOffsetFor: (id) => TOPS[id] ?? null,
            recalculate: () => {},
            setReach: (step) => void log.push(`reach ${step}`),
            resolveOwningSection: (id) => (id === "eq" ? "far" : null),
        }),
    )!;
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.stubGlobal("window", {});
    vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 16));
    vi.stubGlobal("cancelAnimationFrame", (h: number) => clearTimeout(h));
    log = [];
    place = { top: 0 };
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("a far jump in the paper", () => {
    it("a cross-reference mounts nothing in the press: the page moves first, then one ring of sections a frame", () => {
        const nav = open();
        nav.navigateTo("eq");
        expect(log, "the press itself asks for nothing").toEqual([]);
        vi.advanceTimersByTime(1000);
        const first = log.indexOf("mount far");
        expect(log.slice(0, first + 1)).toEqual([`scroll ${START + TOPS.far! - 40}`, "reach 0", "mount far"]);
        const grown = log.slice(first + 1);
        for (let step = 1; step <= REACH_STEPS; step++)
            expect(grown.slice((step - 1) * 2, step * 2)).toEqual([`reach ${step}`, "mount far"]);
        // The target is measured only once the window has its full reach.
        expect(grown[REACH_STEPS * 2]).toBe(`scroll ${START + TOPS.far! + 500 - 40}`);
        expect(place.top).toBe(START + TOPS.far! + 500 - 40);
    });

    it("coming back stands on the line that was read, from the section's own box", () => {
        const nav = open();
        nav.restorePlace("far", 1800);
        vi.advanceTimersByTime(1000);
        expect(place.top).toBe(START + TOPS.far! + 1800);
    });

    it("a jump overtaken by another leaves the window at its full reach", () => {
        const nav = open();
        nav.navigateTo("far");
        vi.advanceTimersByTime(110);
        nav.dispose();
        expect(log.at(-1)).toBe(`reach ${REACH_STEPS}`);
    });
});
