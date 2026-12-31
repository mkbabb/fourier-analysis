/**
 * Centralized color palette for the visualization UI.
 *
 * Primary viz colors are derived from CSS custom properties (--viz-*)
 * so they automatically adapt to light/dark mode via section-color aliases.
 *
 * glass-ui authors those properties as `oklch()`, as
 * `light-dark(oklch(), oklch())` and as `var(--section-color-N)` aliases. None
 * of those survive a `getPropertyValue()` read plus a regex, so the palette is
 * resolved THROUGH the cascade instead: glass-ui's own `/dom` `resolveTokenColor`
 * paints `var(--token)` onto a real CSS property and reads the USED value back,
 * which is the only way the `light-dark()` arm and the alias chain are picked by
 * the engine rather than guessed by a string match. value.js then converts that
 * used value — whatever CSS Color 4 form the engine serialises — to hex, which
 * is what the Canvas2D consumers speak (`./color` parses the used value and
 * clips it into sRGB; both report failure as a Result, never a throw).
 */

// X·F F-D11: both from `./color`. At 4.2.0 `./css` is the whole CSS grammar
// (its chunk alone is ~249 KB unpacked) and it rode every route's cold load
// (od19: cold JS 1 606 KB over the 1 550 bar); `./color` carries the same
// `parseCssColor` over the color grammar only.
import { parseCssColor, toRgba8 } from "@mkbabb/value.js/color";
import { reactive } from "vue";

/** Static accent colors (not section-derived) */
const STATIC = {
    golden: "#f0b632",
    rainbow: [
        "#f87171", "#fbbf24", "#34d399",
        "#60a5fa", "#c084fc", "#f472b6",
    ] as const,
    pink: "#f472b6",
    emerald: "#34d399",
};

/** The four CSS hex forms: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`. */
const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Split a CSS hex color into its 0-255 RGB channels.
 *
 * The callers feed `ctx.strokeStyle` / `ctx.shadowColor`, and Canvas2D drops an
 * `rgba(…, NaN, …)` on the floor without a word — so a malformed hex is raised
 * at the boundary instead of travelling as a channel that silently paints
 * nothing.
 *
 * THE DECLARED HEX RESIDUAL (W.L5 ACT(2) · RD-6/RD-7), with this file and
 * `withAlpha` below its only two lines of hand-rolled color math. It is not a
 * missing value.js verb: `parseCssColor` + `toRgba8` read this same hex, but
 * the callers below run inside a rAF frame callback and a full CSS parse per
 * tick is the wrong instrument for a string this file authored itself. It is
 * declared rather than kept: DELETION DATE = fourier's 4.1 adoption of
 * value.js, at which point the palette hands its consumers a resolved color
 * object and the hex hop disappears with it.
 */
function hexChannels(hex: string): [number, number, number] {
    if (!HEX_COLOR.test(hex)) {
        throw new TypeError(`not a CSS hex color: ${JSON.stringify(hex)}`);
    }
    const body = hex.slice(1);
    const short = body.length <= 4;
    const channel = (i: number) =>
        short
            ? parseInt(body.charAt(i) + body.charAt(i), 16)
            : parseInt(body.substring(i * 2, i * 2 + 2), 16);
    return [channel(0), channel(1), channel(2)];
}

/** `#rrggbb` from 0-1 channels, clamped into the sRGB gamut. */
function toHex(r: number, g: number, b: number): string {
    const channel = (v: number) =>
        Math.round(255 * Math.min(1, Math.max(0, v)))
            .toString(16)
            .padStart(2, "0");
    return `#${channel(r)}${channel(g)}${channel(b)}`;
}

/**
 * Convert one resolved CSS color to hex, or `null` when the parser does not
 * recognise it.
 *
 * F.W1 — value.js 4.0.0 retires `parseCSSColor` / `colorUnit2` / `ValueUnit`
 * (and their throw-on-unreadable contract) for a Result-shaped pipeline:
 * `parseCssColor` on `./css` reports an unreadable form as `ok: false` with
 * diagnostics, and `toRgba8` on `./color` clips into the sRGB gamut and hands
 * back 0-255 channels. Both failure branches leave the palette entry alone
 * rather than replacing a brand color with a placeholder — the same contract
 * the throw carried, now stated in the type instead of in a `catch`.
 */
function cssColorToHex(css: string): string | null {
    const parsed = parseCssColor(css);
    if (!parsed.ok) return null;
    const rgba = toRgba8(parsed.value, { gamut: "clip" });
    if (!rgba.ok) return null;
    const [r, g, b] = rgba.value;
    return toHex(r / 255, g / 255, b / 255);
}

/**
 * One hidden element per token, its `color` the token, all under one host the
 * page never draws. Reading them back is one style pass for the lot, however
 * many there are, and none of it is the page's. Writing the token onto <html>
 * and reading it back, one token at a time, restyled the whole document each
 * time: five passes in the frame of a theme press.
 */
let probeHost: HTMLElement | null = null;
const probes = new Map<string, HTMLElement>();

function probeFor(property: string): HTMLElement {
    let probe = probes.get(property);
    if (!probe) {
        if (!probeHost) {
            probeHost = document.createElement("div");
            probeHost.style.display = "none";
            document.body.append(probeHost);
        }
        probe = document.createElement("i");
        probe.style.color = `var(${property})`;
        probeHost.append(probe);
        probes.set(property, probe);
    }
    return probe;
}

/**
 * The `--viz-*` custom properties this palette tracks, by `VIZ_COLORS` key.
 *
 * X.F.W4 / `fr-ConvergencePlot D-1`, the `golden` limb (the finding is unit
 * `.b`'s; this resolver is `.f`'s file). `golden` was absent from this list —
 * theme-blind BY ENUMERATION — so the one entry the sum curve, the hover trail
 * and the shimmer all paint with stayed frozen at the authored `#f0b632` in
 * both arms. In the light arm that hex reads **1.766:1** against
 * `--background`: not a near miss on the 3:1 graphical-object floor, roughly
 * half of it, on the curve the instrument exists to show.
 *
 * ⊘ The token it resolves to is `--viz-amber`, and NOT a newly minted
 * `--viz-golden`. Both were offered by the declaring unit, and this one claims
 * no colour authority: `--viz-amber` is already forked by this app in BOTH arms
 * for exactly this reason (`style.css`, D.W4.d), and it measures **4.709:1**
 * against `--background` / **4.532:1** against `--card` in light and
 * **10.940:1** in dark. Minting a second gold would be this seat inventing a
 * brand colour, which is a design decision no row grants it. ⊘ The tree already
 * treats the two as one ink where it has to — `useCoeffHover.ts:75` reads
 * `VIZ_COLORS.amber || VIZ_COLORS.golden` — so the alias makes an existing
 * fallback honest rather than introducing a collision.
 */
const VIZ_TOKENS = [
    ["fourier", "--viz-fourier"],
    ["chebyshev", "--viz-chebyshev"],
    ["legendre", "--viz-legendre"],
    ["amber", "--viz-amber"],
    ["golden", "--viz-amber"],
] as const;

/** Reactive VIZ_COLORS — same API as before (VIZ_COLORS.fourier etc.) */
export const VIZ_COLORS = reactive({
    fourier: "#bf4040",
    chebyshev: "#3d72b8",
    legendre: "#9545b8",
    amber: "#b37a2d",
    golden: STATIC.golden,
    rainbow: STATIC.rainbow,
    pink: STATIC.pink,
    emerald: STATIC.emerald,
});

/**
 * Read the `--viz-*` CSS properties and update VIZ_COLORS.
 *
 * A property that is unset, or whose used value the parser cannot read, leaves
 * its VIZ_COLORS entry untouched: the authored brand hex is a better answer
 * than a placeholder, and overwriting the brand hexes on mount and on every
 * root-class flip was half of the original defect.
 */
export function resolveVizColors(): void {
    if (typeof document === "undefined") return;

    // Every probe is in place before the first is read, so the reads share one pass.
    const read = VIZ_TOKENS.map(([key, property]) => [key, property, probeFor(property)] as const);
    const root = getComputedStyle(document.documentElement);
    for (const [key, property, probe] of read) {
        // `var(--unset)` is guaranteed-invalid at computed-value time, so probing
        // an unset property reads back the inherited `color` — a wrong answer
        // rather than a miss.
        if (!root.getPropertyValue(property).trim()) continue;
        const hex = cssColorToHex(getComputedStyle(probe).color);
        if (hex) VIZ_COLORS[key] = hex;
    }
}

/**
 * A theme token's used colour as hex (the page ground for the browser's
 * `theme-color`, which reads no tokens), or null when it cannot be read.
 */
export function tokenHex(property: string): string | null {
    if (typeof document === "undefined") return null;
    return cssColorToHex(getComputedStyle(probeFor(property)).color);
}

/**
 * Resolve the palette once, before the app mounts.
 *
 * Called from `main.ts` BEFORE `app.mount()`: a root `onMounted` fires after
 * every child's, so a child that reads the palette while it mounts would win
 * the race and keep the authored fallback for the session.
 *
 * `.dark` class flips are observed by the app root (`onFlipSettled`). Since
 * glass 11.1.0 the class alone decides the scheme (`:root` pins `light`, `.dark`
 * pins `dark`), so an OS-level change that leaves the class alone changes no
 * token, and the `prefers-color-scheme` listener that stood here is gone.
 */
export function installVizColors(): void {
    resolveVizColors();
}

/**
 * A palette entry at a given alpha, as a Canvas2D paint string.
 *
 * The one surviving arm of the hex residual above: a canvas context takes a CSS
 * color STRING and has no cascade to resolve `var(--token)` against, so this is
 * the single place the palette's hex is composited with an alpha. Every canvas
 * consumer routes through here rather than composing its own — `alpha` is the
 * caller's, the color is the palette's, and neither is re-authored downstream.
 *
 * Dies with `hexChannels` at fourier's 4.1 adoption (RD-6/RD-7).
 */
export function withAlpha(hex: string, alpha: number): string {
    const [r, g, b] = hexChannels(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
