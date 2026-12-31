import { expect, test, type Page } from "@playwright/test";
import { openAppDock } from "./fixtures/app-dock";

/**
 * What a press or a drag makes the page do, held by count: writes on <html>,
 * URL writes, rows rendered out of sight, tiles moved under a held slider.
 * Milliseconds are the machine's; these are the page's own.
 */

const DESK = { width: 1440, height: 900 };
const LOAD = 60_000;

/** Count the page's own history writes from here on. */
async function countUrlWrites(page: Page): Promise<() => Promise<number>> {
    await page.evaluate(() => {
        const w = window as unknown as { __writes: number };
        w.__writes = 0;
        const was = history.replaceState.bind(history);
        history.replaceState = (...a: Parameters<History["replaceState"]>) => {
            w.__writes++;
            was(...a);
        };
    });
    return () => page.evaluate(() => (window as unknown as { __writes: number }).__writes);
}

/** Take a slider's thumb and move it by `dx` in `steps` moves; the button stays down. */
async function hold(page: Page, name: string | RegExp, dx: number, steps: number): Promise<void> {
    const thumb = page.getByRole("slider", { name }).first();
    await thumb.scrollIntoViewIfNeeded();
    const box = (await thumb.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
        await page.mouse.move(x + (dx * i) / steps, y);
        await page.waitForTimeout(16);
    }
}

test.describe("a theme press", () => {
    test.use({ viewport: DESK });
    test("reads the palette without writing a colour on <html>", async ({ page }) => {
        await page.goto("/paper");
        await expect(page.locator(".paper-window-section").first()).toBeVisible({ timeout: LOAD });
        await openAppDock(page);
        await page.evaluate(() => {
            const seen: string[] = [];
            (window as unknown as { __probes: string[] }).__probes = seen;
            new MutationObserver((list) => {
                for (const m of list) if (m.oldValue?.includes("var(--")) seen.push(m.oldValue);
            }).observe(document.documentElement, { attributes: true, attributeFilter: ["style"], attributeOldValue: true });
        });
        const meta = () => page.locator('meta[name="theme-color"]').getAttribute("content");
        const before = await meta();
        await page.getByRole("button", { name: /^(Dark|Light) mode/ }).first().click();
        await expect.poll(meta, { message: "the browser's chrome follows the theme" }).not.toBe(before);
        expect(await page.evaluate(() => (window as unknown as { __probes: string[] }).__probes)).toEqual([]);
    });
});

test.describe("/morph's Low slider", () => {
    test.use({ viewport: DESK });
    test("held, no tile moves and the URL is left alone; let go, one write, and the new tile's grid glides", async ({ page }) => {
        await page.goto("/morph");
        const tiles = page.locator(".levels-card .grid-cell");
        await expect(tiles.first()).toBeVisible({ timeout: LOAD });
        await page.waitForTimeout(800);
        const boxes = () => tiles.evaluateAll((els) => els.map((e) => {
            const r = e.getBoundingClientRect();
            return [e.textContent!.trim(), Math.round(r.left), Math.round(r.top), Math.round(r.width)].join(" ");
        }));
        const low = page.getByRole("slider", { name: "Low harmonic level" });
        await low.scrollIntoViewIfNeeded();
        const rest = await boxes();
        const writes = await countUrlWrites(page);
        await hold(page, "Low harmonic level", 60, 30);
        const value = Number(await low.getAttribute("aria-valuenow"));
        expect(value, "the drag moved the range").toBeGreaterThan(1);
        expect(await boxes(), "the tiles under a held slider").toEqual(rest);
        expect(await writes(), "URL writes under a held slider").toBe(0);

        await page.evaluate(() => {
            const heights: number[] = [];
            (window as unknown as { __heights: number[] }).__heights = heights;
            const grid = document.querySelector(".levels-card .grid")!;
            const t0 = performance.now();
            const tick = () => {
                heights.push(Math.round(grid.getBoundingClientRect().height));
                if (performance.now() - t0 < 700) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });
        await page.mouse.up();
        await expect(page.locator(`.levels-card .grid-cell[data-level="${value}"]`)).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`[?&]lo=${value}\\b`));
        await page.waitForTimeout(800);
        expect(await writes(), "URL writes for the whole drag").toBe(1);
        if ((await tiles.count()) !== rest.length) {
            const heights = await page.evaluate(() => (window as unknown as { __heights: number[] }).__heights);
            expect(new Set(heights).size, `the grid's height glides (${heights.join(" ")})`).toBeGreaterThanOrEqual(5);
        }
        await expect(tiles.locator("svg")).toHaveCount(await tiles.count());
    });
});

test.describe("/equation's Harmonics slider", () => {
    test.use({ viewport: DESK });
    test("renders no coefficient row behind the closed layer, and writes the URL once", async ({ page }) => {
        await page.goto("/equation");
        const layer = page.locator('[data-slot="configurator-layer"]', { hasText: "Coefficients" });
        await expect(layer).toBeAttached({ timeout: LOAD });
        await expect(page.locator(".convergence-timeline").first()).toBeVisible({ timeout: LOAD });
        const rows = layer.locator(".coeff-row");
        const writes = await countUrlWrites(page);
        await hold(page, "Harmonics", 60, 30);
        expect(await rows.count(), "rows behind the closed layer").toBe(0);
        expect(await writes(), "URL writes under a held slider").toBe(0);
        await page.mouse.up();
        await expect(page).toHaveURL(/[?&]n=\d+/);

        const trigger = layer.locator('[data-slot="configurator-layer-trigger"]');
        await trigger.click();
        await expect(rows.first()).toBeVisible();
        await page.waitForTimeout(700);
        const full = await rows.count();
        await trigger.click();
        await page.waitForTimeout(60);
        expect(await rows.count(), "the rows are there while the layer closes over them").toBe(full);
        await expect(rows).toHaveCount(0);
    });
});

test.describe("the paper", () => {
    test.use({ viewport: DESK });
    test("coming back by the browser's Back stands on the line that was read", async ({ page }) => {
        await page.goto("/paper");
        const scroller = page.locator(".paper-scroll");
        await expect.poll(() => scroller.evaluate((el) => el.scrollHeight), { timeout: LOAD }).toBeGreaterThan(20_000);
        await scroller.evaluate((el) => el.scrollTo({ top: 9000, behavior: "instant" }));
        await page.waitForTimeout(1200); // the section settles and names itself in the URL
        const line = () => scroller.evaluate((el) => {
            const top = el.getBoundingClientRect().top;
            const s = [...el.querySelectorAll<HTMLElement>(".paper-window-section")].find((e) => e.getBoundingClientRect().bottom > top + 1)!;
            return { id: s.dataset.paperWindowId, at: Math.round(s.getBoundingClientRect().top - top) };
        });
        const read = await line();
        await openAppDock(page);
        await page.locator(".nav-trigger").click();
        await page.getByRole("menuitem", { name: "Morph" }).click();
        await expect(page).toHaveURL(/\/morph/);
        await page.waitForTimeout(600);
        await page.goBack();
        await expect(page).toHaveURL(/\/paper/);
        await expect.poll(line, { timeout: 10_000, message: `the line read was ${JSON.stringify(read)}` }).toMatchObject({ id: read.id });
        await page.waitForTimeout(1000);
        expect(Math.abs((await line()).at - read.at), "px from the line that was read").toBeLessThanOrEqual(4);
    });
});

test.describe("the gallery's failure on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
    test("is said once, by the page, and the dock stays in reach", async ({ page }) => {
        await page.route(/\/api\/visualizations(\?|$)/, (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
        await page.goto("/gallery");
        await expect(page.getByRole("alert").filter({ hasText: "could not be loaded" })).toBeVisible({ timeout: LOAD });
        await page.waitForTimeout(500);
        await expect(page.locator('[data-slot="toast"]')).toHaveCount(0);
        const onDock = await page.locator(".app-dock").evaluate((dock) => {
            const r = dock.getBoundingClientRect();
            return [0.2, 0.5, 0.8].map((f) => !!document.elementFromPoint(r.left + r.width * f, r.top + r.height / 2)?.closest(".app-dock"));
        });
        expect(onDock).toEqual([true, true, true]);
    });
});

test.describe("a control on a solid plate", () => {
    test.use({ viewport: DESK });
    test("blurs nothing behind it, at rest or under the pointer", async ({ page }) => {
        await page.goto("/equation");
        const aside = page.locator(".eq-configurator .configurator-aside");
        await expect(aside.getByRole("slider").first()).toBeVisible({ timeout: LOAD });
        const blurred = () => aside.evaluate((el) =>
            [...el.querySelectorAll("button, input, textarea, .field-control, [role=tablist], [role=combobox]")]
                .filter((e) => /blur/.test(getComputedStyle(e).backdropFilter))
                .map((e) => `${e.tagName}.${e.className}`),
        );
        expect(await blurred()).toEqual([]);
        await aside.locator("input, textarea").first().hover();
        expect(await blurred()).toEqual([]);
    });
});
