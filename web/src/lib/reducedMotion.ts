/**
 * The reduced-motion preference, for code that reads it on every frame (the
 * stage's draws). One media query list is held for the page: reading its
 * `matches` is a field read, and it follows the preference when it changes
 * mid-session. A `matchMedia` call per read builds a new list and evaluates the
 * query each time, several times a frame on the stage.
 */
let query: MediaQueryList | null | undefined;

export function prefersReducedMotion(): boolean {
    if (query === undefined) {
        query = typeof window !== "undefined" && typeof window.matchMedia === "function"
            ? window.matchMedia("(prefers-reduced-motion: reduce)")
            : null;
    }
    return query?.matches === true;
}
