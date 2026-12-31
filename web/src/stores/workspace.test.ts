import { createPinia, setActivePinia } from "pinia";
import { watch } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "@/lib/api";
import { handImage, handVisualization } from "@/lib/shareHandoff";
import type { ContourAsset, ImageMeta, Visualization } from "@/lib/types";
import { useWorkspaceStore } from "./workspace";

vi.mock("vue-router", () => ({ useRouter: () => ({}) }));
vi.mock("@/lib/draftStorage", () => ({
    saveDraft: vi.fn(async () => {}),
    loadDraft: vi.fn(async () => undefined),
    listDrafts: vi.fn(async () => []),
}));
vi.mock("@/lib/api", () => ({
    abortInflight: vi.fn(),
    isAbortError: () => false,
    recordView: vi.fn(),
    runJob: vi.fn(),
    getVisualization: vi.fn(),
    getImageMeta: vi.fn(),
    getContour: vi.fn(),
}));

const contour = { contour_hash: "c0", points: { x: [0, 1], y: [0, 1] } } as unknown as ContourAsset;
const epicycles = { n_components: 3, components: [{ index: 0 }, { index: 2 }, { index: -2 }], trace: {}, path: {} };
const bases = { levels: [1, 2], partial_sums: { chebyshev: {} } };
const viz = { slug: "a-piece", image_slug: "a-picture", contour_hash: "c0" } as unknown as Visualization;

/** Every job answers with exactly the series it was asked for. */
const asked: Record<string, unknown>[] = [];
beforeEach(() => {
    vi.clearAllMocks();
    asked.length = 0;
    setActivePinia(createPinia());
    vi.mocked(api.runJob).mockImplementation(async (_path, body) => {
        const b = body as Record<string, unknown>;
        asked.push(b);
        return { ...("epicycles" in b ? { epicycles } : {}), ...("bases" in b ? { bases } : {}) };
    });
});

const settle = () => new Promise((r) => setTimeout(r));

describe("a drawing's series", () => {
    it("are the epicycles alone until a polynomial basis is shown, then its sums alone", async () => {
        const store = useWorkspaceStore();
        store.contour = contour;
        await store.computeContour();
        expect(asked.map((b) => Object.keys(b))).toEqual([["epicycles"]]);
        expect(store.basesData).toBeNull();
        // The Fourier levels need nothing fetched.
        expect(store.levels).toEqual([1, 2]);

        store.showPolynomials(true);
        await settle();
        expect(asked.map((b) => Object.keys(b))).toEqual([["epicycles"], ["bases"]]);
        expect((asked[1]!.bases as { families: string[] }).families).toEqual(["chebyshev"]);
        expect(store.basesData).toEqual(bases);

        // Shown again with the sums in hand: nothing to ask.
        store.showPolynomials(false);
        store.showPolynomials(true);
        await settle();
        expect(asked).toHaveLength(2);
    });

    it("come in one job when a polynomial basis is already shown", async () => {
        const store = useWorkspaceStore();
        store.contour = contour;
        store.showPolynomials(true);
        await store.computeContour();
        await settle();
        expect(asked.map((b) => Object.keys(b))).toEqual([["epicycles", "bases"]]);
    });

    it("never keep the sums of an earlier budget", async () => {
        const store = useWorkspaceStore();
        store.contour = contour;
        store.showPolynomials(true);
        await store.computeContour();
        store.showPolynomials(false);
        await store.computeContour();
        expect(store.basesData).toBeNull();
    });

    it("are asked for once a job in flight has landed", async () => {
        const store = useWorkspaceStore();
        store.contour = contour;
        const first = store.computeContour();
        store.showPolynomials(true);
        await first;
        await settle();
        expect(asked.map((b) => Object.keys(b))).toEqual([["epicycles"], ["bases"]]);
    });
});

describe("opening a saved piece", () => {
    it("asks for the picture's details and the outline together, and holds the outline before it announces the picture", async () => {
        const store = useWorkspaceStore();
        vi.mocked(api.getVisualization).mockResolvedValue({ data: viz, etag: '"1"' });
        let answerMeta: (meta: ImageMeta) => void = () => {};
        vi.mocked(api.getImageMeta).mockReturnValue(new Promise((r) => (answerMeta = r)));
        vi.mocked(api.getContour).mockResolvedValue(contour);
        const announced: unknown[] = [];
        watch(() => store.imageMeta, () => announced.push(store.contour?.contour_hash), { flush: "sync" });

        const loaded = store.loadVisualization("a-piece");
        await settle();
        // The details have not answered, and the outline is already asked for.
        expect(api.getContour).toHaveBeenCalledWith("c0");
        answerMeta({ image_slug: "a-picture" } as ImageMeta);
        await loaded;
        expect(announced).toEqual(["c0"]);
    });

    it("from a shared link reads the piece, or the picture, once", async () => {
        const store = useWorkspaceStore();
        vi.mocked(api.getVisualization).mockResolvedValue({ data: viz, etag: '"2"' });
        vi.mocked(api.getImageMeta).mockResolvedValue({ image_slug: "a-picture" } as ImageMeta);
        vi.mocked(api.getContour).mockResolvedValue(contour);

        handVisualization("a-piece", { data: viz, etag: '"1"' });
        await store.loadVisualization("a-piece");
        expect(api.getVisualization).not.toHaveBeenCalled();
        expect(store.visualizationETag).toBe('"1"');
        // Taken once: opened again, the piece is read fresh.
        await store.loadVisualization("a-piece");
        expect(api.getVisualization).toHaveBeenCalledTimes(1);

        vi.mocked(api.getImageMeta).mockClear();
        handImage("a-picture", { image_slug: "a-picture" } as ImageMeta);
        await store.loadWorkspace("a-picture");
        expect(api.getImageMeta).not.toHaveBeenCalled();
    });
});
