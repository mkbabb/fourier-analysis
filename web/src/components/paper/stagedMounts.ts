import type { FlatPaperSection } from "@mkbabb/latex-paper/vue";
import type { InjectionKey } from "vue";

/**
 * How a section of the paper is mounted ahead of the reader.
 *
 * A long section is several thousand elements (its maths), and mounted whole
 * it is built, styled and laid out inside one frame. So a section that comes
 * into the window ahead of the reader is mounted in groups of blocks, a group
 * to an idle slice, the section nearest the reader first. What the reader can
 * already see is never staged, and a jump mounts its sections whole: its
 * landing is measured from them.
 */

type Section = FlatPaperSection["section"];

/** A group is closed once its blocks' source passes this many characters: about 500 rendered elements. */
export const GROUP_CHARS = 600;

const groupsOf = new WeakMap<Section, Section[]>();

/** The section as consecutive runs of its blocks. Rendered one after another they are the section. */
export function sectionGroups(section: Section): Section[] {
    const known = groupsOf.get(section);
    if (known) return known;
    const runs: Section["content"][] = [[]];
    let chars = 0;
    for (const block of section.content) {
        if (chars >= GROUP_CHARS) {
            runs.push([]);
            chars = 0;
        }
        runs.at(-1)!.push(block);
        chars += JSON.stringify(block).length;
    }
    // The callout stands after the last block.
    const groups = runs.map((content, i) => ({
        ...section,
        content,
        callout: i === runs.length - 1 ? section.callout : undefined,
    }));
    groupsOf.set(section, groups);
    return groups;
}

export interface MountView {
    /** The section's place in the scroller, from the window's layout; null when unknown. */
    topOf: (item: FlatPaperSection) => number | null;
    /** The height the window's layout gives it: measured once it has been read, else its estimate. */
    heightOf: (item: FlatPaperSection) => number;
    /** What the reader sees of the scroller. */
    view: () => { top: number; bottom: number };
}

/** Runs `work` in a slice of its own: the next frame's when `soon`, else when the page is idle. Returns its cancel. */
export type Slice = (work: () => void, soon: boolean) => () => void;

export const browserSlice: Slice = (work, soon) => {
    if (soon) {
        const id = requestAnimationFrame(work);
        return () => cancelAnimationFrame(id);
    }
    if (typeof requestIdleCallback === "function") {
        const id = requestIdleCallback(work, { timeout: 250 });
        return () => cancelIdleCallback(id);
    }
    const id = setTimeout(work, 32);
    return () => clearTimeout(id);
};

/** A jump's own time: sections that mount within it are mounted whole. */
const JUMP_MS = 600;

export interface StagedMounts {
    /** How many of the section's groups to mount at once. */
    first: (item: FlatPaperSection, groups: number) => number;
    heightOf: MountView["heightOf"];
    /** `step` mounts the next part and returns true once the section is done. */
    add: (item: FlatPaperSection, step: () => boolean) => void;
    remove: (item: FlatPaperSection) => void;
    /** Finish every section now, and mount whole what mounts next: a jump is under way. */
    whole: () => void;
    dispose: () => void;
}

export function createStagedMounts(layout: MountView, slice: Slice = browserSlice, now = () => performance.now()): StagedMounts {
    const pending = new Map<FlatPaperSection, () => boolean>();
    /** Sections that left before they were whole: the height read from them is a part's, not theirs. */
    const partRead = new Set<string>();
    let cancel: (() => void) | null = null;
    let wholeUntil = Number.NEGATIVE_INFINITY;

    function first(item: FlatPaperSection, groups: number): number {
        const top = layout.topOf(item);
        if (groups <= 1 || top === null || now() < wholeUntil) return groups;
        const { top: viewTop, bottom: viewBottom } = layout.view();
        const height = layout.heightOf(item);
        if (top + height <= viewTop) {
            // Above the reader: its height is held while it fills, so it is
            // staged only when that height is a measured one. Growing past an
            // estimate there would push the text under the reader's eye.
            // Mounted whole, it is read again, so a part's height is forgotten.
            return height === item.estimatedHeight || partRead.delete(item.id) ? groups : 1;
        }
        // The part down to the foot of the view is on screen as it mounts.
        return Math.min(groups, Math.max(1, Math.ceil((groups * (viewBottom - top)) / height)));
    }

    /** The pending section nearest the reader, and whether the reader is about to reach it. */
    function nearest(): { item: FlatPaperSection; soon: boolean } | null {
        const { top, bottom } = layout.view();
        const reach = (bottom - top) / 2;
        let best: { item: FlatPaperSection; gap: number } | null = null;
        for (const item of pending.keys()) {
            const start = layout.topOf(item) ?? top;
            const gap = Math.max(0, start - bottom, top - (start + layout.heightOf(item)));
            if (!best || gap < best.gap) best = { item, gap };
        }
        return best && { item: best.item, soon: best.gap < reach };
    }

    function arm(): void {
        if (cancel) return;
        const next = nearest();
        if (next) cancel = slice(run, next.soon);
    }

    function done(item: FlatPaperSection): void {
        pending.delete(item);
        partRead.delete(item.id);
    }

    function run(): void {
        cancel = null;
        const next = nearest();
        if (!next) return;
        if (pending.get(next.item)!()) done(next.item);
        arm();
    }

    return {
        first,
        heightOf: layout.heightOf,
        add(item, step) {
            pending.set(item, step);
            arm();
        },
        remove(item) {
            if (pending.delete(item)) partRead.add(item.id);
        },
        whole() {
            wholeUntil = now() + JUMP_MS;
            for (const [item, step] of pending) {
                while (!step());
                pending.delete(item);
                // A far jump leaves it before it is drawn whole, and then the
                // height read from it is still a part's.
                partRead.add(item.id);
            }
        },
        dispose() {
            cancel?.();
            cancel = null;
            pending.clear();
        },
    };
}

export const STAGED_MOUNTS: InjectionKey<StagedMounts> = Symbol("paper-staged-mounts");
