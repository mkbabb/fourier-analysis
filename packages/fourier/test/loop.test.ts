/** The frame loop keeps exactly one callback per frame, whatever its tick does. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { frameLoop } from "../src/index";

/** A fake frame clock: callbacks queued in a frame all run at the next `flush`, with one timestamp. */
let queue = new Map<number, FrameRequestCallback>();
let nextId = 1;
let now = 0;
function flush(ms = 16) {
    now += ms;
    const due = queue;
    queue = new Map();
    for (const cb of due.values()) cb(now);
    return due.size;
}

beforeEach(() => {
    queue = new Map();
    nextId = 1;
    now = 0;
    const g = globalThis as Record<string, unknown>;
    g.requestAnimationFrame = (cb: FrameRequestCallback) => {
        const id = nextId++;
        queue.set(id, cb);
        return id;
    };
    g.cancelAnimationFrame = (id: number) => {
        queue.delete(id);
    };
    g.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
});
afterEach(() => {
    const g = globalThis as Record<string, unknown>;
    delete g.requestAnimationFrame;
    delete g.cancelAnimationFrame;
    delete g.document;
});

describe("frameLoop", () => {
    it("holds one callback per frame when the tick starts the loop again (a new shape dealt mid-frame)", () => {
        let loop: ReturnType<typeof frameLoop> | null = null;
        let ticks = 0;
        loop = frameLoop({} as Element, () => {
            ticks++;
            // RestDrawing deals the next shape from inside its tick, and dealing calls start().
            if (ticks % 3 === 0) loop!.start();
            return true;
        });
        loop.start();
        const perFrame: number[] = [];
        for (let f = 0; f < 30; f++) perFrame.push(flush());
        expect(Math.max(...perFrame)).toBe(1);
        expect(ticks).toBe(30);
        loop.dispose();
        expect(flush()).toBe(0);
    });

    it("stops with zero callbacks after a tick that returns false, and resumes on start", () => {
        let go = true;
        const loop = frameLoop({} as Element, () => go);
        loop.start();
        expect(flush()).toBe(1);
        go = false;
        expect(flush()).toBe(1);
        expect(flush()).toBe(0);
        go = true;
        loop.start();
        expect(flush()).toBe(1);
        expect(flush()).toBe(1);
        loop.dispose();
    });

    it("caps a step at maxStepMs and starts from a zero step", () => {
        const steps: number[] = [];
        const loop = frameLoop({} as Element, (dt) => {
            steps.push(dt);
            return true;
        }, { maxStepMs: 50 });
        loop.start();
        flush(16);
        flush(16);
        flush(400);
        expect(steps).toEqual([0, 16, 50]);
        loop.dispose();
    });
});
