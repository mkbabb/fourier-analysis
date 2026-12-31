import { onScopeDispose } from "vue";

/** How long after the last change a hand that holds nothing counts as at rest. */
export const REST_MS = 250;

/**
 * Runs `act` once a run of changes has come to rest: when the pointer that
 * drives them lets go, or, with none down (keys, typing, a wheel),
 * `REST_MS` after the last of them. A slider changes its value on every
 * pointer move; what only has to be right once the hand is done (the page's
 * URL, the set of tiles the range shows) waits here instead of being redone
 * on every move.
 *
 * `changed()` reports a change. `act` reads the state as it is when it runs,
 * so it is always the latest. A page being hidden runs what is waiting; a
 * scope that ends drops it.
 */
export function useAtRest(act: () => void): { changed: () => void } {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waiting = false;
    let held = false;

    function settle(): void {
        clearTimeout(timer);
        if (!waiting) return;
        waiting = false;
        act();
    }
    function changed(): void {
        waiting = true;
        clearTimeout(timer);
        if (!held) timer = setTimeout(settle, REST_MS);
    }
    const down = () => {
        held = true;
    };
    const up = () => {
        held = false;
        settle();
    };

    if (typeof window !== "undefined") {
        // Capture: a slider that captures its pointer or stops the event is still heard.
        const on = { capture: true, passive: true } as const;
        window.addEventListener("pointerdown", down, on);
        window.addEventListener("pointerup", up, on);
        window.addEventListener("pointercancel", up, on);
        window.addEventListener("pagehide", settle);
        onScopeDispose(() => {
            clearTimeout(timer);
            waiting = false;
            window.removeEventListener("pointerdown", down, on);
            window.removeEventListener("pointerup", up, on);
            window.removeEventListener("pointercancel", up, on);
            window.removeEventListener("pagehide", settle);
        });
    }
    return { changed };
}
