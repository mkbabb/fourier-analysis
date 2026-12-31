import { describe, expect, it } from "vitest";
import type { FlatPaperSection } from "@mkbabb/latex-paper/vue";
import { GROUP_CHARS, createStagedMounts, sectionGroups } from "./stagedMounts";

const VIEW = 800;

function paper(n: number, blocks = 10, height = 2000): FlatPaperSection[] {
    return Array.from({ length: n }, (_, index) => {
        const section = {
            id: `s${index}`,
            number: `${index}`,
            title: `S ${index}`,
            content: Array.from({ length: blocks }, (_, b) => `${index}.${b} `.padEnd(GROUP_CHARS, "x")),
            callout: { text: "Try it", link: "/visualize" },
        };
        return { id: section.id, index, depth: 0, section, estimatedHeight: height } as unknown as FlatPaperSection;
    });
}

/** A layout of 2,000 px sections (`measured` gives some a read height), a scroller, and slices run by hand. */
function stage(items: FlatPaperSection[], { top = 0, measured = {} as Record<string, number> } = {}) {
    const heightOf = (i: FlatPaperSection) => measured[i.id] ?? i.estimatedHeight;
    const s = { top, clock: 0, slices: [] as { work: () => void; soon: boolean }[] };
    const mounts = createStagedMounts(
        {
            heightOf,
            topOf: (item) => items.slice(0, item.index).reduce((y, i) => y + heightOf(i), 0),
            view: () => ({ top: s.top, bottom: s.top + VIEW }),
        },
        (work, soon) => {
            const entry = { work, soon };
            s.slices.push(entry);
            return () => void s.slices.splice(s.slices.indexOf(entry), 1);
        },
        () => s.clock,
    );
    /** Mounts `item` as PaperWindowSection does; the count of its groups mounted. */
    const mount = (item: FlatPaperSection) => {
        const total = sectionGroups(item.section).length;
        const state = { mounted: mounts.first(item, total), total };
        if (state.mounted < total) mounts.add(item, () => ++state.mounted >= total);
        return state;
    };
    const tick = () => s.slices.shift()!.work();
    return { s, mounts, mount, tick };
}

describe("a section's groups", () => {
    it("are its blocks, in order, each once, with its callout after the last", () => {
        const { section } = paper(1, 7)[0]!;
        const groups = sectionGroups(section);
        expect(groups.length).toBeGreaterThan(1);
        expect(groups.flatMap((g) => g.content)).toEqual(section.content);
        expect(groups.map((g) => g.callout !== undefined)).toEqual(groups.map((_, i) => i === groups.length - 1));
        expect(sectionGroups(section)).toBe(groups);
    });

    it("are one for a short section, and for one with no blocks", () => {
        const short = { ...paper(1)[0]!.section, content: ["a", "b"] };
        expect(sectionGroups(short)).toHaveLength(1);
        expect(sectionGroups({ ...short, content: [] })).toHaveLength(1);
    });
});

describe("mounting ahead of the reader", () => {
    it("mounts at once what the reader sees, and one group of a section below", () => {
        const items = paper(3);
        const { mount } = stage(items);
        const onScreen = mount(items[0]!);
        // 800 of 2,000 px are in view.
        expect(onScreen.mounted).toBe(4);
        expect(onScreen.total).toBe(10);
        expect(mount(items[1]!).mounted).toBe(1);
    });

    it("mounts one group to a slice, the nearest section first", () => {
        const items = paper(4);
        const { s, mount, tick } = stage(items, { top: 400 });
        const far = mount(items[2]!);
        const near = mount(items[1]!);
        for (let i = 0; i < 9; i++) {
            expect(s.slices).toHaveLength(1);
            tick();
        }
        expect([near.mounted, far.mounted]).toEqual([10, 1]);
        while (s.slices.length) tick();
        expect(far.mounted).toBe(10);
    });

    it("takes the next frame, not an idle slice, once the reader is near", () => {
        const items = paper(3);
        const { s, mount, tick } = stage(items);
        mount(items[1]!);
        expect(s.slices[0]!.soon).toBe(false);
        s.top = 900;
        tick();
        expect(s.slices[0]!.soon).toBe(true);
    });

    it("above the reader, stages a section whose height is known and mounts whole one whose height is a guess", () => {
        const items = paper(4);
        const { mount } = stage(items, { top: 6000, measured: { s1: 2600 } });
        expect(mount(items[1]!).mounted).toBe(1);
        expect(mount(items[0]!).mounted).toBe(10);
    });

    it("above the reader, a height read from a section that left half filled is still a guess", () => {
        const items = paper(4);
        const measured: Record<string, number> = {};
        const { s, mounts, mount } = stage(items, { measured });
        mount(items[1]!);
        mounts.remove(items[1]!);
        measured.s1 = 2300;
        s.top = 6500;
        expect(mount(items[1]!).mounted).toBe(10);
    });

    it("a jump finishes what is filling and mounts its sections whole; later ones are staged again", () => {
        const items = paper(5);
        const { s, mounts, mount } = stage(items);
        const filling = mount(items[1]!);
        mounts.whole();
        expect(filling.mounted).toBe(10);
        expect(mount(items[2]!).mounted).toBe(10);
        s.clock = 5_000;
        expect(mount(items[3]!).mounted).toBe(1);
    });

    it("above the reader, a height read from a section a jump left behind is still a guess", () => {
        const items = paper(4);
        const measured: Record<string, number> = {};
        const { s, mounts, mount } = stage(items, { measured });
        mount(items[1]!);
        mounts.whole();
        mounts.remove(items[1]!);
        measured.s1 = 2300;
        s.top = 6500;
        s.clock = 5_000;
        expect(mount(items[1]!).mounted).toBe(10);
        // Read whole now, its height is known.
        expect(mount(items[1]!).mounted).toBe(1);
    });

    it("a section that leaves takes no more groups", () => {
        const items = paper(3);
        const { s, mounts, mount, tick } = stage(items);
        const gone = mount(items[1]!);
        mounts.remove(items[1]!);
        while (s.slices.length) tick();
        expect(gone.mounted).toBe(1);
    });
});
