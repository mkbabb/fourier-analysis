import { effectScope } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REST_MS, useAtRest } from "./useAtRest";

/** What the sliders' writes cost is their number: a drag is one act, not one a move. */
describe("useAtRest", () => {
    let win: EventTarget;
    beforeEach(() => {
        vi.useFakeTimers();
        win = new EventTarget();
        vi.stubGlobal("window", win);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
    const fire = (type: string) => win.dispatchEvent(new Event(type));

    function open() {
        const act = vi.fn();
        const scope = effectScope();
        const { changed } = scope.run(() => useAtRest(act))!;
        return { act, changed, scope };
    }

    it("a drag of sixty moves acts once, as the pointer lets go", () => {
        const { act, changed } = open();
        fire("pointerdown");
        for (let i = 0; i < 60; i++) {
            changed();
            vi.advanceTimersByTime(16);
        }
        vi.advanceTimersByTime(2000); // held still, still held
        expect(act).toHaveBeenCalledTimes(0);
        fire("pointerup");
        expect(act).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(2000);
        expect(act).toHaveBeenCalledTimes(1);
    });

    it("with no pointer down, a run of keys acts once, after the last", () => {
        const { act, changed } = open();
        for (let i = 0; i < 5; i++) {
            changed();
            vi.advanceTimersByTime(REST_MS - 1);
        }
        expect(act).toHaveBeenCalledTimes(0);
        vi.advanceTimersByTime(1);
        expect(act).toHaveBeenCalledTimes(1);
    });

    it("a press that changes nothing acts on nothing; a page being hidden loses nothing", () => {
        const { act, changed } = open();
        fire("pointerdown");
        fire("pointerup");
        expect(act).toHaveBeenCalledTimes(0);
        changed();
        fire("pagehide");
        expect(act).toHaveBeenCalledTimes(1);
    });

    it("a scope that has ended writes nothing", () => {
        const { act, changed, scope } = open();
        changed();
        scope.stop();
        fire("pointerup");
        vi.advanceTimersByTime(2000);
        expect(act).toHaveBeenCalledTimes(0);
    });
});
