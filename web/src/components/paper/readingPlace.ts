/**
 * Where the reader last stood in the paper: the section being read, and how
 * far into it the top of the view was. A section's own start is stable while
 * the heights above it are still estimates, so the pair finds the same line
 * again where a scroll position would not.
 *
 * It is held for the life of the page and in the tab's session (a reload).
 */
export interface ReadingPlace {
    id: string;
    /** Pixels from the section's top to the view's; null lands on its heading. */
    into: number | null;
}

const KEY = "paper-reading-place";

let here: ReadingPlace | null = null;

/** Note the place; null (the very top of the paper) forgets it. */
export function rememberPlace(place: ReadingPlace | null): void {
    here = place;
    try {
        if (place) sessionStorage.setItem(KEY, JSON.stringify(place));
        else sessionStorage.removeItem(KEY);
    } catch {}
}

function stored(): ReadingPlace | null {
    try {
        const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Partial<ReadingPlace> | null;
        if (typeof v?.id !== "string") return null;
        return { id: v.id, into: typeof v.into === "number" && Number.isFinite(v.into) ? v.into : null };
    } catch {
        return null;
    }
}

/** Whether this page load came back to an entry the tab already had (a reload, or Back from another site). */
function cameBack(): boolean {
    const [nav] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    return nav?.type === "reload" || nav?.type === "back_forward";
}

/**
 * The place to open the paper at. `linked` is the section the URL names, if it
 * names one. The URL follows the reading, so coming back (Back, the dock, a
 * reload) names the section last read, and the line in it is restored; a link
 * opened afresh lands on the heading it names. The plain path opens where the
 * tab last read.
 */
export function placeToOpen(linked: string | null): ReadingPlace | null {
    const last = here ?? stored();
    if (linked === null) return last;
    if (last?.id === linked && (here !== null || cameBack())) return last;
    return { id: linked, into: null };
}
