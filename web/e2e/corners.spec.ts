import { expect, test, type Locator } from "@playwright/test";
import { openAppDock } from "./fixtures/app-dock";
import { ENTRY, stubGallery } from "./fixtures/gallery";

/**
 * The site's corners, in absolute values (`src/style.css`, the root tokens).
 * The other corner specs compare an element with the token it reads, so they
 * hold whatever that token says; glass's own defaults since 11.4 (6 px on a
 * control, 10 px on a card, dialog or picture, 4 px on a badge) fail here.
 */

test.use({ viewport: { width: 1440, height: 900 } });

const CORNERS = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"] as const;

/** The element's four corners in px; they must agree. */
async function cornerOf(el: Locator): Promise<number> {
    const all = await el.evaluate((node, corners) => {
        const cs = getComputedStyle(node);
        return corners.map((c) => parseFloat(cs[`border${c}Radius`]));
    }, CORNERS);
    expect(new Set(all).size, `four equal corners ${JSON.stringify(all)}`).toBe(1);
    return all[0]!;
}

test("a card is 20 px, and the picture in it 10 px", async ({ page }) => {
    await stubGallery(page, [ENTRY]);
    await page.goto("/gallery");
    const card = page.locator("article.gallery-card").first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    expect(await cornerOf(card)).toBe(20);
    expect(await cornerOf(card.locator(".card-media"))).toBe(10);
});

test("the search palette's dialog is 24 px, its panel the same, and a button in it has round ends", async ({ page }) => {
    await page.goto("/paper");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press("ControlOrMeta+k");
    const dialog = page.getByRole("dialog", { name: "Search the paper" });
    await expect(dialog).toBeVisible();
    expect(await cornerOf(dialog)).toBe(24);
    expect(await cornerOf(dialog.locator(".search-palette"))).toBe(24);

    await dialog.getByRole("combobox").fill("parseval");
    const clear = dialog.getByRole("button", { name: "Clear" });
    await expect(clear).toBeVisible();
    const height = await clear.evaluate((el) => (el as HTMLElement).offsetHeight);
    expect(height).toBeGreaterThan(0);
    expect(await cornerOf(clear)).toBeGreaterThanOrEqual(height / 2);
});

test("a badge is 16 px", async ({ page }) => {
    await page.goto("/equation");
    await (await openAppDock(page)).getByRole("button", { name: "About this approximation" }).hover();
    const badge = page.locator('[data-slot="badge"]').filter({ hasText: /Exact|Conjectured|Approximate/ }).first();
    await expect(badge).toBeVisible({ timeout: 10_000 });
    expect(await cornerOf(badge)).toBe(16);
});
