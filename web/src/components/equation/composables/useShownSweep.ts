import { readonly, ref } from "vue";

/**
 * The sweep's position as the timeline shows it.
 *
 * The plot draws every frame, but the timeline under it does not need a new
 * value every frame: glass's slider glides on the compositor from one value to
 * the next, for as long as its values are apart. So the running sweep gives it
 * one value each `SHOWN_EVERY_MS`, and the row is rendered, styled and laid
 * out ten times a second, not at the display's rate. The two ends of the sweep
 * are always given, so the thumb turns where the curves do. A pause, a scrub
 * or a link's point is given at once.
 */
export const SHOWN_EVERY_MS = 100;

export function createShownSweep() {
    const at = ref(0);
    let shownAt = Number.NEGATIVE_INFINITY;
    let shownLeg = 0;

    /** A frame of the running sweep: `t` on its `leg`-th crossing (even legs rise from 0, odd ones fall from 1). */
    function frame(now: number, t: number, leg: number): void {
        const turned = leg !== shownLeg;
        if (!turned && now - shownAt < SHOWN_EVERY_MS) return;
        at.value = turned ? leg % 2 : t;
        shownAt = now;
        shownLeg = leg;
    }

    /** The sweep is at rest, or in the reader's hand, at `t`. */
    function rest(t: number): void {
        at.value = t;
        shownAt = Number.NEGATIVE_INFINITY;
        shownLeg = 0;
    }

    return { at: readonly(at), frame, rest };
}
