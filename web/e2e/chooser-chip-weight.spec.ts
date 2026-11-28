import { expect, test } from "@playwright/test";

/**
 * A chooser chip says "chosen" by its hue and tint, never by its weight, so
 * choosing one moves none of its neighbours. Glass 11.1.1 keeps a
 * ToggleGroupItem at one weight in both states; the site's own counter-rule to
 * glass's old bold selection (`font-weight: inherit` on `.hue-chip[data-state=on]`)
 * is gone with it. Read on /equation's preset chips, the widest run of them.
 */
test.use({ viewport: { width: 1440, height: 900 } });

test("choosing a preset chip moves none of its neighbours", async ({ page }) => {
    await page.goto("/equation");
    const chips = page.locator(".preset-group [data-slot='toggle-group-item']");
    await expect(chips.first()).toBeVisible({ timeout: 60_000 });
    const read = () =>
        chips.evaluateAll((els) =>
            els.map((e) => {
                const r = e.getBoundingClientRect();
                return {
                    name: e.textContent!.trim(),
                    on: e.getAttribute("data-state") === "on",
                    x: Math.round(r.x * 2) / 2,
                    w: Math.round(r.width * 2) / 2,
                    weight: getComputedStyle(e).fontWeight,
                };
            }),
        );
    const before = await read();
    expect(before.length, "the preset run").toBeGreaterThanOrEqual(3);
    const target = before.find((c) => !c.on)!;
    await chips.filter({ hasText: target.name }).first().click();
    await expect(chips.filter({ hasText: target.name }).first()).toHaveAttribute("data-state", "on");
    const after = await read();
    expect(new Set(after.map((c) => c.weight)).size, `one weight in both states: ${JSON.stringify(after)}`).toBe(1);
    expect(
        after.map(({ name, x, w }) => ({ name, x, w })),
        "every chip stands where it stood",
    ).toEqual(before.map(({ name, x, w }) => ({ name, x, w })));
});
