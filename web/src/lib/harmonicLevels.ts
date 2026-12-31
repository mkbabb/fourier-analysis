/** The most levels a drawing steps through. */
const STEPS = 50;

/** The partial-sum levels of an N-harmonic drawing: at most 50 even steps from about N / 50 to N. */
export function harmonicLevels(n: number): number[] {
    const steps = Math.min(n, STEPS);
    return Array.from({ length: steps }, (_, i) => Math.max(1, Math.round(((i + 1) * n) / steps)));
}
