import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Owner law: reduced motion is a fade, never a cut. The site's own
 * reduced-motion rules no longer cut: the tab panel fades in without its
 * travel, the slide-down pair keeps its fade, the editor handles keep theirs,
 * the like heart fades into its pressed ink, the paper rail and the
 * visualizer's column take short clocks, and every chevron cross-fades its two
 * states (the last test below).
 *
 * Until glass 11.1.1 its reduced-motion guard (`a11y-overrides.css`) zeroed
 * every transition and animation on the page, a consumer's own fades included
 * (O-308), so these read RED on the guard. From 11.1.1 the guard sits in its
 * own cascade layer and the site's rules keep their clocks. Read from probe
 * elements carrying the site's own classes, so it reads the rules, not a state.
 */
test.use({ viewport: { width: 1440, height: 900 } });

test("reduced motion: the site's own rules fade, never cut (REDUCED-MOTION-CUT)", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/gallery");
    await expect(page.locator(".app-dock")).toBeVisible({ timeout: 30_000 });
    const read = await page.evaluate(() => {
        const probe = (html: string, pick: (root: HTMLElement) => HTMLElement) => {
            const host = document.createElement("div");
            host.innerHTML = html;
            document.body.append(host);
            const s = getComputedStyle(pick(host));
            const out = {
                transition: `${s.transitionProperty} ${s.transitionDuration}`,
                animation: `${s.animationName} ${s.animationDuration}`,
            };
            host.remove();
            return out;
        };
        return {
            slideDown: probe('<div class="slide-down-enter-active"></div>', (h) => h.firstElementChild as HTMLElement),
            tabPanel: probe('<div role="tabpanel" data-state="active"></div>', (h) => h.firstElementChild as HTMLElement),
        };
    });
    const ms = (v: string) => parseFloat(v) * (v.endsWith("ms") ? 1 : 1000);
    const [slideProp, slideDur] = read.slideDown.transition.split(" ");
    const [tabName, tabDur] = read.tabPanel.animation.split(" ");
    expect(
        { slideProp, slideFades: ms(slideDur) >= 100, tabName, tabFades: ms(tabDur) >= 100 },
        `REDUCED-MOTION-CUT: ${JSON.stringify(read)}`,
    ).toEqual({ slideProp: "opacity", slideFades: true, tabName: "tab-fade-in", tabFades: true });
});

/**
 * Glass 11.1.1 no longer stills a site's own unlayered transitions under
 * reduced motion, travel included, so every component's own `<Transition>`
 * classes need their own reduced-motion arm. Each scoped `*-enter-from` and
 * `*-leave-to` rule the routes load that moves its element (a transform, a
 * translate or a scale) is probed under reduced motion: it must not move, and
 * it must still fade (opacity below 1), so the surface arrives and leaves
 * where it stands, by a fade. Read from the stylesheets each route loads.
 */
test("reduced motion: no component's own transition travels", async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const seen = new Map<string, { transform: string; translate: string; scale: string; opacity: string }>();
    const readRoute = async (p: Page) =>
        p.evaluate(() => {
            const moves = (s: CSSStyleDeclaration) =>
                ["transform", "translate", "scale"].some((k) => {
                    const v = s.getPropertyValue(k).trim();
                    return v !== "" && v !== "none";
                });
            const found: string[] = [];
            const walk = (rules: CSSRuleList) => {
                for (const r of Array.from(rules)) {
                    if (r instanceof CSSStyleRule) {
                        if (!moves(r.style)) continue;
                        for (const sel of r.selectorText.split(",").map((x) => x.trim())) {
                            if (/^\.[\w-]+-(enter-from|leave-to)\[data-v-[\w-]+\]$/.test(sel)) found.push(sel);
                        }
                    } else if ("cssRules" in r) {
                        walk((r as CSSGroupingRule).cssRules);
                    }
                }
            };
            for (const sheet of Array.from(document.styleSheets)) {
                try {
                    walk(sheet.cssRules);
                } catch {
                    // A cross-origin sheet (none here) cannot be read.
                }
            }
            const out: Record<string, { transform: string; translate: string; scale: string; opacity: string }> = {};
            for (const sel of new Set(found)) {
                const m = /^\.([\w-]+)\[(data-v-[\w-]+)\]$/.exec(sel)!;
                const el = document.createElement("div");
                el.className = m[1]!;
                el.setAttribute(m[2]!, "");
                document.body.append(el);
                const s = getComputedStyle(el);
                out[sel] = { transform: s.transform, translate: s.translate, scale: s.scale, opacity: s.opacity };
                el.remove();
            }
            return out;
        });
    for (const route of ["/gallery", "/equation", "/visualize", "/paper", "/morph"]) {
        await page.goto(route);
        await expect(page.locator(".app-dock")).toBeVisible({ timeout: 60_000 });
        await page.waitForLoadState("networkidle").catch(() => {});
        for (const [sel, v] of Object.entries(await readRoute(page))) seen.set(sel, v);
    }
    // The routes carry the components' own transitions (icon swaps, panel
    // swaps, the coefficient rows, the paper's bar and back button).
    expect(seen.size, "the routes' own transition rules were read").toBeGreaterThanOrEqual(8);
    const moving = [...seen].filter(([, v]) => v.transform !== "none" || v.translate !== "none" || v.scale !== "none");
    const cut = [...seen].filter(([, v]) => Number(v.opacity) >= 1);
    expect(moving, "under reduced motion no transition class moves its element").toEqual([]);
    expect(cut, "under reduced motion every transition class still fades").toEqual([]);
});

type GlyphFrame = { angle: number; opacity: number }[];

/** Press `trigger` and read its chevron's drawn glyphs every frame for 450 ms: each one's turn and opacity. */
async function pressAndRead(page: Page, trigger: Locator, glyphs: string, press: () => Promise<void>): Promise<GlyphFrame[]> {
    const sampling = trigger.evaluate(
        (el, sel) =>
            new Promise<GlyphFrame[]>((resolve) => {
                const frames: GlyphFrame[] = [];
                const angle = (s: CSSStyleDeclaration) => {
                    let a = s.rotate && s.rotate !== "none" ? parseFloat(s.rotate) : 0;
                    const m = /matrix\(([^)]+)\)/.exec(s.transform);
                    if (m) {
                        const [x, y] = m[1]!.split(",").map(Number);
                        a += (Math.atan2(y!, x!) * 180) / Math.PI;
                    }
                    return Math.round(a);
                };
                const t0 = performance.now();
                const step = () => {
                    frames.push(
                        [...el.querySelectorAll<SVGElement>(sel)]
                            .filter((g) => getComputedStyle(g).display !== "none" && g.getBoundingClientRect().width > 0)
                            .map((g) => {
                                const s = getComputedStyle(g);
                                return { angle: angle(s), opacity: Number(s.opacity) };
                            }),
                    );
                    if (performance.now() - t0 < 450) requestAnimationFrame(step);
                    else resolve(frames);
                };
                requestAnimationFrame(step);
            }),
        glyphs,
    );
    await page.waitForTimeout(20);
    await press();
    return sampling;
}

/** One press under reduced motion: nothing turns, and the shown glyph hands over to the other by a cross-fade. */
function expectCrossFade(name: string, frames: GlyphFrame[]): void {
    const turned = frames.flat().filter((g) => g.angle !== 0);
    expect(turned, `${name}: under reduced motion no glyph of the chevron turns`).toEqual([]);
    const first = frames[0]!;
    const last = frames.at(-1)!;
    expect([first.length, last.length], `${name}: the chevron's two glyphs share its place`).toEqual([2, 2]);
    const shown = (f: GlyphFrame) => f.map((g) => g.opacity > 0.01);
    expect(shown(last), `${name}: the press hands the chevron to its other glyph`).toEqual(shown(first).map((s) => !s));
    const between = frames.filter((f) => f.length === 2 && f.every((g) => g.opacity > 0.02)).length;
    expect(between, `${name}: the two glyphs cross-fade over several frames (never a cut)`).toBeGreaterThanOrEqual(3);
}

/**
 * Owner law: under reduced motion a chevron never turns (a fade, never
 * movement). Each disclosure chevron is a pair of glyphs (`.chevron-pair`,
 * style.css): at normal motion the first turns; under reduced motion the two
 * share one place and cross-fade. Read every frame from each press, opening
 * and closing: the dock's Sections chevron, the paper tree's disclosure and
 * the contents drawer's chevron. Fails on a chevron that turns on a short
 * clock (glass 11.1.1 no longer zeroes the site's own clocks) or swaps in one
 * frame.
 */
test("reduced motion: a chevron cross-fades its two states, never turns", async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });

    await page.goto("/gallery");
    const dock = page.locator(".app-dock");
    await expect(dock).toHaveClass(/(^|\s)collapsed(\s|$)/, { timeout: 30_000 });
    await page.waitForTimeout(400);
    // glass's dock opens on a hover the pointer moves into.
    await page.mouse.move(5, 5);
    await dock.getByRole("button", { name: "Expand dock" }).hover();
    await expect(dock).toHaveClass(/(^|\s)expanded(\s|$)/);
    await expect(dock).not.toHaveAttribute("data-morphing", /.*/, { timeout: 5_000 });
    const nav = dock.locator(".nav-trigger");
    expectCrossFade("dock Sections, open", await pressAndRead(page, nav, ".nav-trigger-chevron", () => nav.click()));
    await page.waitForTimeout(500);
    expectCrossFade("dock Sections, close", await pressAndRead(page, nav, ".nav-trigger-chevron", () => page.keyboard.press("Escape")));

    await page.goto("/paper");
    const disclosure = page.getByRole("button", { name: /^Subsections of / }).first();
    await expect(disclosure).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(500);
    for (const step of ["open", "close"]) {
        expectCrossFade(`paper disclosure, ${step}`, await pressAndRead(page, disclosure, ".toc-disclosure-icon", () => disclosure.click()));
        await page.waitForTimeout(500);
    }
    const contents = page.locator(".sidebar-contents-toggle");
    await expect(contents).toBeVisible();
    for (const step of ["collapse", "expand"]) {
        expectCrossFade(`contents drawer, ${step}`, await pressAndRead(page, contents, ".contents-chevron", () => contents.click()));
        await page.waitForTimeout(500);
    }
});
