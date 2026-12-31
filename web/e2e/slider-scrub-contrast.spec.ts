import { test, expect } from "@playwright/test";
import { ARMS, openArm, resolveStack, type Arm } from "./resolve-stack";
import { fmtRatio, ratioOf } from "../scripts/contrast";

/**
 * X·F F.W3 `.a` — `g2`'s CONTRAST LEG (`MPC-10`, the cure-rider on `B-2`).
 *
 * `g2` retires a token family, and its own GREEN check refuses to be a grep
 * alone: *"`grep -rn -- "--slider-scrub" web/src | wc -l` → 0, **with MPC-10's
 * contrast leg asserted** (≥4.00:1 light / ≥3.71:1 dark) — absence alone
 * regresses 11.51:1 → 1.51:1 under a green sweep."*
 *
 * That is the whole reason this file exists: a wrapper that dilutes the row's
 * hue passes the grep and drops the fill from 11.51:1 to 1.51:1 against its
 * own track. The hue reaches the fill at full strength.
 *
 * ── WHAT IS ASSERTED, AND WHERE THE NUMBERS COME FROM ──
 * The stacks below are the values that PAINT, resolved in a live page: the
 * track is the site's `--glass-slider-track-background` over the page, and the
 * fill is the row's hue (`--slider-range-bg`), which glass 11.4 paints as it is.
 *
 * ⊘ The MPC-10 floors are NOT WCAG's. 1.4.11 asks 3:1 of a graphical object,
 * and every pair here clears that; the 4.00 / 3.71 pair is the CORRECTED CURE'S
 * OWN measured result, asserted in the breaking direction so that a later edit
 * which re-introduces a dilution wrapper — the exact regression this row
 * exists to prevent — fails here instead of shipping.
 */

/** The track the fill sits on, over the page it sits on. */
const TRACK_PLATE = ["var(--background)", "var(--glass-slider-track-background)"];

interface ScrubPair {
    /** Banked row id — original for life. */
    id: string;
    /** The consumer whose `--track-color` this is. */
    what: string;
    /** The expression the consumer now writes into `--slider-range-bg`. */
    tint: string;
    /** Floor per arm. `MPC-10`'s own pair carries its measured figures. */
    floor: Record<Arm, number>;
    /** The registry's figures, for drift disclosure only — never asserted. */
    banked?: Partial<Record<Arm, number>>;
}

/** 1.4.11: a graphical object needs 3:1 of its surround. */
const NON_TEXT: Record<Arm, number> = { light: 3, dark: 3 };

const SCRUB_PAIRS: ScrubPair[] = [
    // ── MPC-10, the row this gate leg belongs to ──
    // Two of the three Morph cards (`Settle Out`, `Settle In`) are byte-identically
    // `var(--accent-red)`, so this is the pair whose figures the row states.
    {
        id: "MPC-10[morph-accent-red]",
        what: "MorphPhaseConfig duration fill against its own track",
        tint: "var(--accent-red)",
        floor: { light: 4.0, dark: 3.71 },
        banked: { light: 4.004 },
    },
    // ── MPC-31's discrimination point ──
    // The pink card carries the grid's ENTIRE phase-discrimination content, and
    // the row prices it at 3.327:1 — above 1.4.11, below the red. It is asserted
    // at the graphical-object floor and its figure disclosed, because the row's
    // open question (whether 1.203:1 hue-only reads as phase coding at all) is
    // an SS-13 item and not something a floor can answer.
    {
        id: "MPC-31[morph-accent-pink]",
        what: "MorphPhaseConfig Morph-card fill against its own track",
        tint: "var(--accent-pink)",
        floor: NON_TEXT,
        banked: { light: 3.327 },
    },
    // ── B-2's own two sliders, the row's headline surface ──
    {
        id: "B-2[basis-fourier]",
        what: "BasisSelector Fourier slider fill against its own track",
        tint: "var(--viz-fourier)",
        floor: NON_TEXT,
    },
    {
        id: "B-2[basis-chebyshev]",
        what: "BasisSelector Chebyshev slider fill against its own track",
        tint: "var(--viz-chebyshev)",
        floor: NON_TEXT,
    },
    // ── glass's own fill: a row that names no hue.
    {
        id: "R-1[no-hue]",
        what: "glass's accent, the fill of a row with no hue",
        tint: "var(--accent-color)",
        floor: NON_TEXT,
    },
];

test.describe("X·F F.W3 — g2 contrast leg (MPC-10)", () => {
    for (const arm of ARMS) {
        test(`every scrub fill clears its floor against its own track — ${arm} arm`, async ({
            page,
        }) => {
            await openArm(page, arm);

            const failures: string[] = [];
            const readings: string[] = [];

            for (const pair of SCRUB_PAIRS) {
                const floor = pair.floor[arm];
                let ratio: number;
                try {
                    const { plate, ink } = await resolveStack(page, [
                        ...TRACK_PLATE,
                        pair.tint,
                    ]);
                    ratio = ratioOf(ink, plate);
                } catch (e) {
                    failures.push(`  ✗ ${pair.id} [${arm}] — ${(e as Error).message}`);
                    continue;
                }

                const banked = pair.banked?.[arm];
                const drift =
                    banked === undefined
                        ? ""
                        : Math.abs(banked - ratio) <= 0.05
                          ? ` (banked ${banked}, reproduced)`
                          : ` (banked ${banked} — DRIFT, the live reading governs)`;

                const line = `${pair.id} [${arm}] ${fmtRatio(ratio)}:1 (floor ${floor}:1)${drift}`;
                readings.push(line);
                if (ratio < floor) {
                    failures.push(`  ✗ ${line} — ${pair.what}`);
                }
            }

            // The whole table is attached pass or fail: a gate that only speaks
            // when it fails leaves the passing rows unproven.
            await test.info().attach(`slider-scrub-contrast-${arm}.txt`, {
                body: readings.join("\n"),
                contentType: "text/plain",
            });

            expect(
                failures,
                `scrub-fill contrast below floor in the ${arm} arm, ` +
                    `${failures.length} of ${SCRUB_PAIRS.length} pairs:\n` +
                    failures.join("\n"),
            ).toEqual([]);
        });
    }
});
