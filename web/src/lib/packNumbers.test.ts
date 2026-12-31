import { describe, expect, it } from "vitest";
import { packNumbers, unpackNumbers } from "./packNumbers";

const list = (n: number) => Array.from({ length: n }, (_, i) => Math.sin(i) * 1e3 + i / 7);

describe("packNumbers", () => {
    const draft = {
        imageSlug: "a-b-c-d",
        contour: { contour_hash: "h", points: { x: list(1024), y: list(1024) }, image_bounds: null },
        basesData: { levels: [1, 2, 3], partial_sums: { fourier: { 1: { x: list(1024), y: list(1024) } } } },
        epicycleData: { components: [{ index: 0, coefficient: [1, -0.5] }] },
        savedSnapshots: ["s"],
        empty: [],
        mixed: [...list(100), "x"],
    };

    it("comes back exactly as it went in", () => {
        expect(unpackNumbers(structuredClone(packNumbers(draft)))).toEqual(draft);
    });

    it("leaves no long list of numbers for the write to copy one by one", () => {
        const plain: number[] = [];
        const walk = (v: unknown): void => {
            if (Array.isArray(v) && v.length > 64 && typeof v[v.length - 1] === "number") plain.push(v.length);
            if (v && typeof v === "object" && !ArrayBuffer.isView(v)) Object.values(v).forEach(walk);
        };
        walk(draft);
        expect(plain.length).toBe(4);
        plain.length = 0;
        walk(packNumbers(draft));
        expect(plain).toEqual([]);
    });

    it("is a copy: a change after the call is not in it", () => {
        const live = { settings: { n: 1 } };
        const kept = packNumbers(live);
        live.settings.n = 2;
        expect(kept).toEqual({ settings: { n: 1 } });
    });

    it("reads a draft saved before, with its plain lists", () => {
        expect(unpackNumbers(draft)).toEqual(draft);
    });
});
