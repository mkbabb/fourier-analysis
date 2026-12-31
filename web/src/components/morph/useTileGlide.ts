import { nextTick, shallowRef, watch, type Ref } from "vue";
import { useAtRest } from "@/composables/useAtRest";
import { prefersReducedMotion } from "@/lib/reducedMotion";

/** A box that changes size: leaves rest at no speed and reaches its end exactly. */
const GLIDE = { duration: 320, easing: "cubic-bezier(0.4, 0, 0.2, 1)" } as const;
const FADE_IN = { duration: 180, easing: "ease-out" } as const;
const FADE_OUT = { duration: 110, easing: "ease-out" } as const;

/**
 * The tiles a grid shows for `levels`, held still while the hand is on the
 * control that chooses them. The grid's columns follow its count, so a level
 * that comes or goes moves and resizes every tile: following a drag, they
 * jumped under the eye at each step. The set is taken once, as the hand lets
 * go: the tiles that stay glide to their places and sizes, the grid's height
 * with them, a new one fades in at its place, and one that is gone fades where
 * it stood. Reduced motion fades the settled grid in instead.
 */
export function useTileGlide(grid: Readonly<Ref<HTMLElement | null>>, levels: () => number[]) {
    const shown = shallowRef(levels());

    const tiles = (el: HTMLElement) =>
        new Map([...el.querySelectorAll<HTMLElement>("[data-level]")].map((t) => [t.dataset.level!, t]));

    async function take(): Promise<void> {
        const next = levels();
        if (next.join() === shown.value.join()) return;
        const el = grid.value;
        if (!el || typeof el.animate !== "function") {
            shown.value = next;
            return;
        }
        const frame = el.getBoundingClientRect();
        const before = new Map([...tiles(el)].map(([level, t]) => [level, { t, box: t.getBoundingClientRect() }]));
        shown.value = next;
        await nextTick();
        const now = tiles(el);
        if (prefersReducedMotion()) {
            el.animate([{ opacity: 0 }, { opacity: 1 }], FADE_IN);
            return;
        }
        // Every read comes before the first animation: one layout for the lot.
        const to = el.getBoundingClientRect();
        const after = [...now].map(([level, t]) => ({ t, was: before.get(level)?.box, is: t.getBoundingClientRect() }));
        for (const { t, was, is } of after) {
            if (!was) {
                t.animate([{ opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1 }], FADE_IN);
                continue;
            }
            const x = was.left - frame.left - (is.left - to.left);
            const y = was.top - frame.top - (is.top - to.top);
            t.animate(
                [
                    { transformOrigin: "0 0", transform: `translate(${x}px, ${y}px) scale(${was.width / is.width})` },
                    { transformOrigin: "0 0", transform: "none" },
                ],
                GLIDE,
            );
        }
        for (const [level, { t, box }] of before) if (!now.has(level)) fadeAway(el, t, box, frame);
        el.animate([{ blockSize: `${frame.height}px` }, { blockSize: `${to.height}px` }], GLIDE);
    }

    /** A picture of a tile that is gone, fading where it stood. */
    function fadeAway(el: HTMLElement, tile: HTMLElement, box: DOMRect, frame: DOMRect): void {
        const ghost = tile.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("data-level");
        ghost.setAttribute("aria-hidden", "true");
        ghost.inert = true;
        Object.assign(ghost.style, {
            position: "absolute",
            left: `${box.left - frame.left}px`,
            top: `${box.top - frame.top}px`,
            width: `${box.width}px`,
            height: `${box.height}px`,
        });
        el.append(ghost);
        const gone = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { ...FADE_OUT, fill: "forwards" });
        void gone.finished.catch(() => undefined).then(() => ghost.remove());
    }

    const rest = useAtRest(() => void take());
    watch(() => levels().join(), rest.changed);
    return { shown };
}
