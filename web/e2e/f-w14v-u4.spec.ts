// SERVED MODEL: claude-opus-5-5
import { expect, test, type Page } from "@playwright/test";
import { openCanvasDock } from "./fixtures/canvas-dock";
import { slider, sliderValue } from "./fixtures/slider";
import { seededViz } from "./fixtures/seed";
import { SAMPLE_IMAGE } from "./fixtures/sample";
import { showView } from "./fixtures/workspace";
import { IMAGE_JOB } from "./fixtures/jobs";

/**
 * X.F.W14V `.u4` — the stage surface and its readouts (F-W14V.md addendum (c)
 * ⊕ F-W14U.md addendum (h): `.vstage` E-1 and E-3, and the PARTIAL limbs of
 * F-71, F-146, F-172, F-238 and F-239).
 *
 * u68  UIA-F-68 ⊕ F-168 (stage limb) — no cartoon-card stamp inside the glass
 *      stage: the canvas root has no border and no offset shadow; the stage
 *      cell is the surface.
 * u170 UIA-F-170 (legend limb) — the readouts agree: the Epicycles legend
 *      counts circles by name, and no legend "N = k" exceeds the Harmonics N.
 * u74  UIA-F-74 — at 390, a finished upload shows the canvas, not the sheet.
 * u71  UIA-F-71 — the first upload shows one busy mark, and it is in view.
 * u146 UIA-F-146 — no tooltip wraps a non-focusable target, and no Tooltip is
 *      a TransitionGroup child (no guard or non-element-root warning on load).
 * u172 UIA-F-172 (non-colour limb) — the magnet's on/off state reads in text,
 *      never by hue alone.
 * u238 UIA-F-238 — reserved compute row (no jump), role=status, the tab strip
 *      off an opaque fill, the reset in the layer header, no 2+1 orphan.
 * u239 UIA-F-239 — no local `GlassTimeline`; the caret readout is glass's
 *      floating plate on the panel radius; at 390 the legend is clear of the
 *      expanded dock.
 *
 * Served from :3100 (BASE_URL) against the API on :8000; data = the e2e global
 * seed; uploads use `SAMPLE_IMAGE` (`fixtures/sample.ts`). `FW14V_PHASE`
 * names the frames (before/after).
 */

const PHASE = process.env.FW14V_PHASE ?? "after";
const FRAMES = "e2e/screenshots/f-w14v/u4";
async function frame(page: Page, name: string): Promise<void> {
    const w = page.viewportSize()!.width;
    await page.screenshot({ path: `${FRAMES}/${PHASE}-${name}-${w}.png` });
}

/** Record every string the canvas draws (text, x, y in CSS px). */
async function recordCanvasText(page: Page): Promise<void> {
    await page.addInitScript(() => {
        const seen: [string, number, number][] = [];
        (window as unknown as { __texts: typeof seen }).__texts = seen;
        const fill = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (t: string, x: number, y: number, m?: number) {
            if (this.canvas.classList.contains("canvas-el")) seen.push([String(t), x, y]);
            if (seen.length > 4000) seen.splice(0, 2000);
            return m === undefined ? fill.call(this, t, x, y) : fill.call(this, t, x, y, m);
        };
    });
}

async function canvasTexts(page: Page, since = 0): Promise<[string, number, number][]> {
    return page.evaluate((s) => (window as unknown as { __texts: [string, number, number][] }).__texts.slice(s), since);
}

async function openViz(page: Page): Promise<void> {
    await page.goto(`/v/${seededViz().slug}`);
    if (page.viewportSize()!.width < 640) await showView(page, "Canvas");
    await expect(page.locator(".animation-dock")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
}

/** Park the playback at its end: pause, then End on the timeline's thumb. */
async function toEnd(page: Page): Promise<void> {
    const pause = page.getByRole("button", { name: "Pause animation" });
    if (await pause.isVisible()) await pause.click();
    const thumb = page.locator(".animation-dock [role=slider]").first();
    await thumb.focus();
    await page.keyboard.press("End");
    await page.waitForTimeout(500);
}

async function startUpload(page: Page, delayMs: number): Promise<void> {
    await page.route("**/api/images", async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        await new Promise((r) => setTimeout(r, delayMs));
        await route.fallback();
    });
    await page.goto("/visualize");
    await expect(page.locator(".drop-target")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("image-file-input").setInputFiles(SAMPLE_IMAGE);
}

/** Busy marks a person can see: glass's dot ring and indeterminate bars. */
async function visibleBusyMarks(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const seen = (el: Element) => {
            const r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) return false;
            if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return false;
            for (let e: Element | null = el; e; e = e.parentElement) {
                const s = getComputedStyle(e);
                if (s.display === "none" || s.visibility === "hidden" || +s.opacity === 0) return false;
                if (e.classList.contains("panel-inactive")) return false;
            }
            return true;
        };
        const marks = [...document.querySelectorAll("[data-slot=dot-ring], [role=progressbar]:not([aria-valuenow])")];
        return marks.filter(seen).map((m) => m.getAttribute("aria-label") ?? m.closest("button")?.textContent?.trim() ?? m.className.toString());
    });
}

test.describe("X.F.W14V.u4 — the stage surface and its readouts", () => {
    test.setTimeout(90_000);

    for (const width of [1440, 390]) {
        test(`u68 · UIA-F-68 ⊕ F-168 — no cartoon-card stamp inside the stage (${width})`, async ({ page }) => {
            await page.setViewportSize({ width, height: width < 640 ? 844 : 900 });
            await openViz(page);
            const m = await page.evaluate(() => {
                const root = document.querySelector(".canvas-stage canvas.canvas-el")!.parentElement!;
                const s = getComputedStyle(root);
                return {
                    stamps: document.querySelectorAll(".canvas-stage .cartoon-card").length,
                    border: s.borderTopWidth,
                    shadow: s.boxShadow,
                    bg: s.backgroundColor,
                };
            });
            await frame(page, "u68-stage");
            expect(m.stamps, "no cartoon-card inside the stage").toBe(0);
            expect(m.border, "the canvas root draws no border").toBe("0px");
            expect(m.shadow, "the canvas root casts no offset stamp").toBe("none");
            expect(m.bg, "the stage cell is the surface; the canvas root paints none").toBe("rgba(0, 0, 0, 0)");
        });
    }

    test("u170 · UIA-F-170 — the legend and the Harmonics readout agree", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await recordCanvasText(page);
        await openViz(page);
        const harmonics = await sliderValue(slider(page, "Harmonics"));
        expect(harmonics).toBeGreaterThan(0);
        const mark = (await canvasTexts(page)).length;
        await toEnd(page);
        const texts = (await canvasTexts(page, mark)).map(([t]) => t.trim());
        await frame(page, "u170-legend-end");
        const ns = texts.map((t) => /^N = (\d+)$/.exec(t)).filter(Boolean).map((m) => Number(m![1]));
        for (const n of ns) expect(n, `a legend "N = ${n}" is not the Harmonics N (${harmonics})`).toBeLessThanOrEqual(harmonics);
        const circles = texts.filter((t) => /^\d+ of \d+ circles$/.test(t)).at(-1);
        expect(circles, "the Epicycles legend names what it counts (circles)").toBeTruthy();
        const [drawn, total] = /^(\d+) of (\d+) circles$/.exec(circles!)!.slice(1).map(Number);
        expect(drawn, "at the end every circle is drawn").toBe(total);
    });

    test("u74 · UIA-F-74 — at 390 a finished upload shows the canvas", async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto("/visualize");
        await expect(page.locator(".drop-target")).toBeVisible({ timeout: 60_000 });
        await page.getByTestId("image-file-input").setInputFiles(SAMPLE_IMAGE);
        await page.waitForURL(/\/w\//, { timeout: 20_000 });
        // FORTY-SECOND D: the pane switch is the top dock's Controls seat; the
        // pane out of view is inert (the old `.panel-inactive` is gone with the strip).
        await expect(page.locator(".app-dock .pane-seat")).toHaveAttribute("aria-pressed", "false", { timeout: 30_000 });
        await expect(page.locator(".canvas-stage")).toBeInViewport({ ratio: 0.9 });
        await expect(page.locator(".viz-panel-left-wrap")).toHaveAttribute("inert", "");
        await expect(page.locator(".viz-panel-left-wrap")).not.toBeInViewport();
        await page.waitForTimeout(800);
        await frame(page, "u74-after-upload");
    });

    for (const width of [1440, 390]) {
        test(`u71 · UIA-F-71 — the first upload shows one busy mark, in view (${width})`, async ({ page }) => {
            await page.setViewportSize({ width, height: width < 640 ? 844 : 900 });
            await startUpload(page, 3000);
            await page.waitForTimeout(900);
            const marks = await visibleBusyMarks(page);
            await frame(page, "u71-uploading");
            expect(marks, `one visible busy mark while uploading (saw: ${JSON.stringify(marks)})`).toHaveLength(1);
            expect(await page.locator(".animate-spin").count(), "no retired ring").toBe(0);
        });
    }

    test("u146 · UIA-F-146 — no tooltip on a non-focusable target; no Tooltip as a TransitionGroup child", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const warns: string[] = [];
        page.on("console", (m) => {
            if (m.type() === "warning" || m.type() === "error") warns.push(m.text());
        });
        await openViz(page);
        await page.waitForTimeout(1500);
        const guard = warns.filter((w) => w.startsWith("[Tooltip]"));
        const fragment = warns.filter((w) => w.includes("renders non-element root node"));
        expect(guard, "Tooltip guard: every trigger is a focusable element").toEqual([]);
        expect(fragment, "no fragment root inside a Transition").toEqual([]);
        // Each coefficient row that carries a tooltip is reachable by keyboard.
        // (The rows are mounted while their layer is open.)
        await page.locator('[data-slot="configurator-layer-trigger"]', { hasText: "Coefficients" }).click();
        const rows = page.locator(".coeff-row");
        await expect(rows.first()).toBeVisible();
        for (const tab of await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).tabIndex)))
            expect(tab, "a coefficient row is focusable").toBeGreaterThanOrEqual(0);
    });

    test("u172 · UIA-F-172 (non-colour limb) — the magnet's state reads in text", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await openViz(page);
        const edit = page.getByRole("button", { name: "Edit contour" }).first();
        await edit.hover();
        await page.waitForTimeout(600);
        await edit.click();
        await expect(page.locator(".canvas-stage > .editor-shell:not(.is-hidden) svg.editor-svg")).toBeVisible();
        const dock = page.locator(".controls-overlay").last();
        const summary = dock.getByRole("button", { name: "Expand dock" });
        if (await summary.isVisible()) {
            await summary.click();
            await page.waitForTimeout(700);
        }
        await dock.getByRole("button", { name: "More editor tools" }).click();
        const menu = page.getByRole("menu");
        const slider = menu.getByRole("slider").first();
        const field = menu.locator("[data-control-row]", { has: page.getByRole("slider") }).locator("[data-row-readout]").first();
        const shown = async () => ((await field.textContent()) ?? "").trim();
        await slider.focus();
        await page.keyboard.press("Home");
        await page.waitForTimeout(200);
        await frame(page, "u172-magnet-off");
        expect(await shown(), "radius 0 reads Off").toBe("Off");
        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(200);
        // FORTY-FIRST L: the Magnet is a reach along the curve, read in screen
        // pixels (16 px a step).
        expect(await shown(), "radius 1 reads its reach").toBe("16 px");
        await frame(page, "u172-magnet-on");
        await page.keyboard.press("Home");
    });

    test("u238 · UIA-F-238 — reserved compute row, role=status, the pane seat, the header reset, no orphan", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.route(IMAGE_JOB, async (route) => {
            await new Promise((r) => setTimeout(r, 6000));
            await route.fallback();
        });
        await page.goto("/visualize");
        await expect(page.locator(".drop-target")).toBeVisible({ timeout: 60_000 });
        await page.getByTestId("image-file-input").setInputFiles(SAMPLE_IMAGE);
        // The stage's busy mark, named by the job's stage (FORTY-FIRST F: no caption).
        const status = page.locator(".canvas-stage").getByRole("status", { name: "Computing" });
        await expect(status).toBeVisible({ timeout: 30_000 });
        const layer = page.locator("[data-slot=configurator-layer]").filter({ has: page.locator("[data-slot=configurator-layer-trigger]", { hasText: /^Basis/ }) }).first();
        // Read once the sidebar's entrance (the glass panel spring) has settled,
        // while the stage still computes.
        await page.waitForTimeout(2500);
        await expect(status).toBeVisible();
        const during = (await layer.boundingBox())!.y;
        expect(await page.locator(".viz-panel-left-wrap [role=progressbar]").count(), "the aside holds no busy bar while the stage computes (its unmount jumped the layers)").toBe(0);
        await expect(status).toBeHidden({ timeout: 60_000 });
        await page.waitForTimeout(800);
        const after = (await layer.boundingBox())!.y;
        expect(Math.abs(after - during), "Basis does not jump when computing ends").toBeLessThanOrEqual(1);
        await expect(layer.getByRole("button", { name: "Reset to defaults" }).first()).toBeVisible();
        const tops = await layer.locator("[role=radio], [role=group] button").evaluateAll((els) =>
            [...new Set(els.filter((e) => (e as HTMLElement).offsetParent).map((e) => Math.round(e.getBoundingClientRect().top)))],
        );
        expect(tops.length, "the basis choosers wrap no orphan").toBeLessThanOrEqual(2);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(600);
        // FORTY-SECOND D: no strip row; the pane switch is a seat of the top
        // dock, on the dock's own glass and no opaque fill of its own.
        await expect(page.locator(".workspace-tabs")).toHaveCount(0);
        const seat = page.locator(".app-dock .pane-seat");
        await expect(seat).toBeVisible();
        const own = await seat.evaluate((e) => getComputedStyle(e).backgroundColor);
        expect(own === "rgba(0, 0, 0, 0)" || own.endsWith(", 0)"), `the seat sits on no fill of its own (${own})`).toBe(true);
    });

    test("u239 · UIA-F-239 — no local GlassTimeline; the caret is glass's floating plate", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await openViz(page);
        // X·OD19-F8: the caret is glass's portaled Tooltip, open while the rail is hovered.
        await page.locator(".animation-dock").hover();
        await page.waitForTimeout(900);
        await page.locator(".animation-dock .timeline-row").hover();
        await expect(page.locator(".timeline-caret")).toBeVisible();
        // One plate says the value: glass's slider has a readout of its own while held.
        const rail = (await page.locator(".animation-dock .timeline-row").boundingBox())!;
        await page.mouse.down();
        await page.mouse.move(rail.x + rail.width * 0.4, rail.y + rail.height / 2, { steps: 4 });
        await expect(page.locator(".timeline-caret")).toBeVisible();
        await expect(page.locator(".animation-dock .slider-readout"), "the held timeline says its value once").toHaveCount(0);
        await page.mouse.up();
        const m = await page.evaluate(() => {
            const row = document.querySelector(".animation-dock .timeline-row") as HTMLElement & {
                __vueParentComponent?: { type: { __name?: string; name?: string } };
            };
            const plate = document.querySelector(".timeline-caret") as HTMLElement;
            const probe = document.createElement("div");
            probe.style.borderRadius = "var(--radius-panel)";
            row.appendChild(probe);
            const panel = getComputedStyle(probe).borderTopLeftRadius;
            probe.remove();
            const t = row.__vueParentComponent?.type;
            return {
                name: t?.__name ?? t?.name ?? null,
                floating: plate.classList.contains("glass-floating"),
                radius: getComputedStyle(plate).borderTopLeftRadius,
                panel,
            };
        });
        expect(m.name, "the fourier timeline does not shadow glass's namespace").toBe("FourierTimeline");
        expect(m.floating, "the caret readout is glass's floating plate").toBe(true);
        expect(m.radius, "on the panel radius (the popover canon)").toBe(m.panel);
    });

    test("u239b · UIA-F-239 — at 390 the legend is clear of the expanded dock", async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await recordCanvasText(page);
        await openViz(page);
        await openCanvasDock(page);
        await page.waitForTimeout(400);
        const mark = (await canvasTexts(page)).length;
        await page.waitForTimeout(400);
        const legend = (await canvasTexts(page, mark)).filter(([t, x]) => x < 120 && /Epicycles|circles|^N = /.test(t.trim()));
        expect(legend.length, "the legend draws").toBeGreaterThan(0);
        const geo = await page.evaluate(() => {
            const dock = document.querySelector(".controls-overlay .glass-dock")!.getBoundingClientRect();
            const el = document.querySelector<HTMLCanvasElement>(".canvas-stage canvas.canvas-el")!;
            const canvas = el.getBoundingClientRect();
            // fillText's y is in the context's units; the canvas maps them to css px
            // by the context's own transform (its device-pixel scale).
            const t = el.getContext("2d")!.getTransform();
            const cssPerUnit = (t.d || 1) / (el.height / canvas.height);
            return { dockTop: dock.top, dockBottom: dock.bottom, dockLeft: dock.left, dockW: dock.width, dockH: dock.height, canvasTop: canvas.top, canvasLeft: canvas.left, cssPerUnit };
        });
        await frame(page, "u239-dock-expanded");
        // FORTY-FIRST H: on a phone the stage's one dock is a plate at the
        // stage's foot, so it stands below every line of the legend.
        const legendBottom = Math.max(...legend.map(([, , y]) => y)) * geo.cssPerUnit + geo.canvasTop;
        expect(geo.dockTop, `the plate stands below the legend (${legendBottom.toFixed(0)})`).toBeGreaterThan(legendBottom + 8);
    });
});
