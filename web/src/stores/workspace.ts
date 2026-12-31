import { defineStore } from "pinia";
import { ref, shallowRef, computed, watch, toRaw, markRaw, onScopeDispose } from "vue";
import { useRouter } from "vue-router";
import type {
    ImageMeta,
    ContourAsset,
    EpicycleData,
    AnimationData,
    ContourSettings,
    AnimationSettings,
    WorkspaceDraft,
} from "@/lib/types";
import * as api from "@/lib/api";
import { CARRIED_VIEW_KEYS } from "@/components/visualization/lib/workspace-query";
import { ApiProblem, isOwnerRequired, problemMessage } from "@/lib/api-problem";
import { saveDraft, loadDraft, listDrafts } from "@/lib/draftStorage";
import { harmonicLevels } from "@/lib/harmonicLevels";
import { takeImage, takeVisualization } from "@/lib/shareHandoff";
import {
    defaultContourSettings,
    defaultAnimationSettings,
    coerceContourSettings,
    coerceAnimationSettings,
} from "@/lib/defaults";

// B.W4 — the workspace's save/publish actions write to the converged
// `/visualizations` entity (CRUD-CONTRACT §1). Navigation identity is the
// 4-word `visualizationSlug`; the pre-save working session stays keyed by the
// `imageSlug` asset (the `/w/:imageSlug` route). The image/contour asset
// loading (`image_slug` / `contour_hash`) is KEPT unchanged. The PATCH/DELETE
// round-trips send `If-Match: <etag>`, the validator captured on the prior GET.

/**
 * The save result the visualization-view publish path consumes. The `slug` is
 * the converged single-slug identity (CRUD-CONTRACT §1) — the one handle that
 * addresses the saved entity.
 */
export interface SavedVisualizationRef {
    slug: string;
}

/** The drawing so far, while a job finds it: lines of points `[x0, y0, x1, y1, ...]` in the contour's frame. */
export interface Sketch {
    lines: Float64Array[];
}

/** A compute job's answer: the outline an image job found, and the series it was asked for. */
interface SeriesResult {
    contour?: ContourAsset;
    epicycles?: EpicycleData;
    bases?: AnimationData;
}

/**
 * The two loaders' fallback messages, for a failure that carries no detail of
 * its own. X-DS fourier pass 11 · DS-F11X-T1: exported so the stage can tell a
 * real server diagnosis from this restatement of its own heading.
 */
export const LOAD_FALLBACK = {
    workspace: "Failed to load workspace",
    visualization: "Failed to load visualization",
} as const;

export const useWorkspaceStore = defineStore("workspace", () => {
    const router = useRouter();

    // State
    const imageSlug = ref<string | null>(null);
    // The saved-entity identity for the current session (null until first save).
    const visualizationSlug = ref<string | null>(null);
    // The strong validator for `visualizationSlug`, replayed as `If-Match`.
    const visualizationETag = ref<string | null>(null);
    // SP-16 — `AA-36`'s shape, store-side. Both members below are SERVER- or
    // IndexedDB-owned records that are only ever assigned WHOLESALE (`imageMeta`
    // from `api.getImageMeta`, `drafts` from `listDrafts()`); nothing anywhere
    // mutates a field of either in place. A deep `ref` therefore buys nothing
    // and pays for a recursive proxy over every nested container the record
    // carries — for `drafts` that is each draft's contour point arrays, its
    // epicycle trace/path and its `partial_sums` map, re-wrapped on every
    // `refreshDrafts()`.
    const imageMeta = shallowRef<ImageMeta | null>(null);
    const contour = shallowRef<ContourAsset | null>(null);
    const epicycleData = shallowRef<EpicycleData | null>(null);
    const basesData = shallowRef<AnimationData | null>(null);
    const contourSettings = ref<ContourSettings>(defaultContourSettings());
    const animationSettings = ref<AnimationSettings>(defaultAnimationSettings());
    const drafts = shallowRef<WorkspaceDraft[]>([]);
    const loading = ref(false);
    // X.F.W13.c — an upload is not a workspace load. `loading` drives the view's
    // "Loading workspace…" plate, which REPLACES the whole workspace; raised by an
    // upload it tore the drop target and the Configurator down mid-upload, so the
    // sidebar could never arrive — it could only remount. The upload's busy
    // signal is its own flag, read by the drop target that started it.
    const uploading = ref(false);
    /*
     * The dropped file's own picture (an object URL), shown on the stage from
     * the drop while the file uploads and until the server's overlay lands. It
     * is already in the browser: waiting for the upload's round trip and the
     * overlay's fetch held the stage on "Uploading…" for a second or more.
     */
    const localPicture = shallowRef<string | null>(null);
    function setLocalPicture(url: string | null) {
        if (localPicture.value) URL.revokeObjectURL(localPicture.value);
        localPicture.value = url;
    }
    /**
     * Let the dropped file go: the server's overlay has taken its place (the
     * object URL held the whole file until the next load), or the browser
     * cannot draw it (HEIC in a desk's Chrome), so the stage keeps the drop
     * target, busy, until the upload lands.
     */
    function releaseLocalPicture() {
        setLocalPicture(null);
    }
    // X.F.W14U.vstage — UIA-F-167: an upload failure is the drop target's to
    // show. Written into the shared `error`, it read as a failed WORKSPACE load
    // ("Could not load this workspace") on a route that had loaded nothing.
    const uploadError = ref<string | null>(null);
    const computing = ref(false);
    const error = ref<string | null>(null);
    /*
     * X-DS fourier pass 5 · DS-F5C-C1: a background compute's failure is the
     * aside's to show, not a toast's. The contour, epicycle and basis computes
     * start on their own (an image landing, a settings change), so their
     * failure was a transient alarm that left the Basis and Coefficients
     * sections unmounted with no word on why. It is recorded here, apart from
     * `error` (the toast and the stage card's channel, for acts the person
     * started), and the Basis layer keeps its place and says so in one line.
     */
    const computeError = ref<string | null>(null);
    /*
     * FORTY-SIXTH G: the drawing so far while the job's extraction runs (its
     * `sketch` partials: the subject's outline, then the strokes found), each
     * superseding the last, in the contour's frame. The stage traces it in over
     * the picture until the drawing lands. Cleared by a new job, a load or a reset.
     */
    const sketch = shallowRef<Sketch | null>(null);
    const revision = ref(0);
    // The current compute job's generation: a later job, a load or an
    // invalidation bumps it, so a superseded job's partials and answer are dropped.
    let jobRevision = 0;
    let jobsRunning = 0;

    // Depth counter so `computing` stays true across sequential async steps
    let _computeDepth = 0;
    function beginCompute() {
        _computeDepth++;
        computing.value = true;
    }
    function endCompute() {
        _computeDepth = Math.max(0, _computeDepth - 1);
        computing.value = _computeDepth > 0;
    }
    /** A rate limit or an overloaded server is "busy", not a broken compute. */
    function computeFailure(e: unknown, fallback: string): string {
        if (e instanceof ApiProblem && (e.status === 429 || e.status === 503)) return "Server busy, not computed yet";
        return problemMessage(e, fallback);
    }

    // Draft auto-save (debounced)
    let draftTimer: ReturnType<typeof setTimeout> | null = null;

    onScopeDispose(() => {
        if (draftTimer) clearTimeout(draftTimer);
    });

    function scheduleDraftSave() {
        if (!imageSlug.value) return;
        if (draftTimer) clearTimeout(draftTimer);
        draftTimer = setTimeout(() => {
            _saveDraftNow();
        }, 1000);
    }

    function invalidateInFlightComputation() {
        revision.value++;
        jobRevision++;
        api.abortInflight(["computeJob", "getContour"]);
    }

    // UIA-F-47: the published slugs the loaded draft carries. Every draft save
    // rewrites the whole record, so it carries them forward instead of writing
    // `[]` and returning a published draft to the Drafts list on reopen.
    let draftSnapshots: string[] = [];

    async function _saveDraftNow() {
        if (!imageSlug.value) return;
        // `saveDraft` copies the record as it stands here: no second copy is made for it.
        const draft: WorkspaceDraft = {
            imageSlug: imageSlug.value,
            contour: contour.value,
            contourSettings: toRaw(contourSettings.value),
            animationSettings: toRaw(animationSettings.value),
            epicycleData: epicycleData.value,
            basesData: basesData.value,
            savedSnapshots: [...draftSnapshots],
            lastOpenedAt: new Date().toISOString(),
        };
        await saveDraft(draft).catch((e) => { console.warn("[draft] save failed:", e); });
    }

    watch([contourSettings, animationSettings], scheduleDraftSave, { deep: true });

    // Methods
    async function uploadImage(file: File) {
        // UIA-F-19: an upload in flight suppresses a second one (one drop,
        // one upload; loading suppresses activation).
        if (uploading.value) return;
        uploading.value = true;
        setLocalPicture(URL.createObjectURL(file));
        draftSnapshots = [];
        error.value = null;
        computeError.value = null;
        uploadError.value = null;
        try {
            invalidateInFlightComputation();
            contour.value = null;
            epicycleData.value = null;
            basesData.value = null;
            sketch.value = null;
            // Always upload: store_image_asset deduplicates by sha256 and
            // regenerates the thumbnail with current processing (EXIF transpose).
            // Skipping the upload on hash match would leave stale thumbnails.
            const meta = await api.uploadImage(file);
            imageSlug.value = meta.image_slug;
            imageMeta.value = meta;
            // A new picture keeps how the reader looks at drawings (the view
            // layers, `CARRIED_VIEW_KEYS`), not where the last one stood.
            const { query } = router.currentRoute.value;
            const carried = Object.fromEntries(CARRIED_VIEW_KEYS.filter((k) => k in query).map((k) => [k, query[k]]));
            router.push({ path: `/w/${meta.image_slug}`, query: carried });
            await _saveDraftNow();
        } catch (e: unknown) {
            // Recorded, not rethrown: the diagnosis is `uploadError`, which the
            // drop target shows. A rethrow reached no handler (the drop and
            // file-pick listeners do not await), so it surfaced as an
            // unhandled rejection beside the message.
            if (!api.isAbortError(e)) uploadError.value = problemMessage(e, "Upload failed");
            setLocalPicture(null);
        } finally {
            uploading.value = false;
        }
    }

    /*
     * X.F.W14U.vstage — UIA-F-167: the two loads record their failure in
     * `error` (the stage's not-found card reads it) and no longer rethrow it:
     * the loader calls them from `onMounted` and a route watcher, neither of
     * which awaits, so an unknown slug threw an unhandled "Not Found" beside
     * the card that already said so.
     */
    async function loadWorkspace(slug: string) {
        setLocalPicture(null);
        loading.value = true;
        error.value = null;
        computeError.value = null;
        jobRevision++;
        sketch.value = null;
        api.abortInflight(["computeJob", "getContour"]);
        const rev = ++revision.value;
        try {
            const [meta, draft] = await Promise.all([
                takeImage(slug) ?? api.getImageMeta(slug),
                loadDraft(slug),
            ]);
            if (revision.value !== rev) return;
            imageSlug.value = slug;
            imageMeta.value = meta;
            draftSnapshots = draft?.savedSnapshots ?? [];
            if (draft) {
                let draftContour = draft.contour;
                // Re-fetch contour from API if draft is missing image_bounds
                // (triggers lazy backfill on the backend).
                if (draftContour && !draftContour.image_bounds) {
                    try {
                        draftContour = await api.getContour(draftContour.contour_hash);
                    } catch {
                        // keep stale draft contour if API fetch fails
                    }
                    if (revision.value !== rev) return;
                }
                contour.value = draftContour ? markRaw(draftContour) : null;
                // SP-13 — the restore seam. An IndexedDB record is not typed at
                // runtime by anything: the prior spread put whatever had been
                // persisted straight onto the live settings, which is how an
                // off-catalog `speed` reached a control that could not show it
                // and an off-catalog `easing` reached two consumers that
                // degraded in opposite directions (`AC-L-11 + M-10`).
                contourSettings.value = coerceContourSettings(draft.contourSettings);
                animationSettings.value = coerceAnimationSettings(draft.animationSettings);
                epicycleData.value = draft.epicycleData ? markRaw(draft.epicycleData) : null;
                basesData.value = draft.basesData ? markRaw(draft.basesData) : null;
            } else {
                contour.value = null;
                contourSettings.value = defaultContourSettings();
                animationSettings.value = defaultAnimationSettings();
                epicycleData.value = null;
                basesData.value = null;
            }
            // A draft may hold the drawing without the sums its bases ask for.
            ensurePolynomials();
            // Save draft immediately so gallery shows this workspace
            await _saveDraftNow();
        } catch (e: unknown) {
            if (!api.isAbortError(e))
                error.value = problemMessage(e, LOAD_FALLBACK.workspace);
        } finally {
            loading.value = false;
        }
    }

    /**
     * Load a saved visualization by its converged `slug` (CRUD-CONTRACT §1).
     * Captures the entity's ETag for later `If-Match` mutation; resolves the
     * source image (`image_slug`) and contour (`contour_hash`) assets — the
     * asset FKs are KEPT under the convergence.
     */
    async function loadVisualization(slug: string) {
        setLocalPicture(null);
        loading.value = true;
        error.value = null;
        computeError.value = null;
        jobRevision++;
        sketch.value = null;
        api.abortInflight(["computeJob", "getContour"]);
        const rev = ++revision.value;
        try {
            const { data: viz, etag } = takeVisualization(slug) ?? (await api.getVisualization(slug));
            if (revision.value !== rev) return;
            api.recordView(viz.slug); // X·F F-D5: the open counts; the GET never writes
            visualizationSlug.value = viz.slug;
            visualizationETag.value = etag;
            // The picture's details and the outline are asked for together. The
            // outline is in hand before the picture is announced (`imageMeta`),
            // so the series are computed on the outline that was saved, never on
            // a fresh extraction (`ContourSettings`).
            const [meta, contourAsset] = await Promise.all([
                api.getImageMeta(viz.image_slug),
                api.getContour(viz.contour_hash),
            ]);
            if (revision.value !== rev) return;
            if (contour.value?.contour_hash !== contourAsset.contour_hash) {
                epicycleData.value = null;
                basesData.value = null;
            }
            contour.value = markRaw(contourAsset);
            imageSlug.value = viz.image_slug;
            imageMeta.value = meta;
            // SP-13 — the same seam on the server path. `Visualization` is a
            // declared TypeScript shape, not a checked one, so a drifted or
            // hand-written row arrives here with exactly the same authority an
            // IndexedDB draft has: none.
            contourSettings.value = coerceContourSettings(viz.contour_settings);
            animationSettings.value = coerceAnimationSettings(viz.animation_settings);
        } catch (e: unknown) {
            if (!api.isAbortError(e))
                error.value = problemMessage(e, LOAD_FALLBACK.visualization);
        } finally {
            loading.value = false;
        }
    }

    // Compatibility shim for the workspace-loader composable: the saved entity
    // is addressed by a single slug under the converged identity, so the former
    // `(imageSlug, vizSlug)` pair degenerates to the slug.
    async function loadSnapshot(_imageSlug: string, vizSlug: string) {
        return loadVisualization(vizSlug);
    }

    /*
     * O16 (owner frame 50: "this should be async and provide realtime updates
     * as progress completes ... and see if we can visualize it too"). The
     * computes are compute jobs (docs/api/compute-jobs.md): an image job
     * extracts the outline and computes its series; a contour job computes the
     * series of a contour already in hand. Their partials land on the stage as
     * they arrive (the outline first, then the epicycles), and `job` carries the stage and fraction the
     * progress line reads. One abort key: a later job, a new load or an
     * unmount closes the stream and cancels the job on the server.
     */
    const job = shallowRef<api.JobStage | null>(null);

    function epicycleParams() {
        return {
            n_harmonics: contourSettings.value.n_harmonics,
            n_points: contourSettings.value.n_points,
        };
    }

    /**
     * The polynomial sums' request. One family serves both: the least-squares
     * polynomial of a degree is one curve, whichever basis spells it. The
     * Fourier sums are the stage's own, from the spectrum (`BasisCanvas`).
     */
    function basesParams() {
        const n = contourSettings.value.n_harmonics;
        return {
            max_degree: n,
            n_points: contourSettings.value.n_points,
            levels: harmonicLevels(n),
            n_eval: contourSettings.value.n_points,
            families: ["chebyshev"],
        };
    }

    /** The levels the drawing steps through, 1 to its own N. */
    const levels = computed(() =>
        epicycleData.value ? harmonicLevels(Math.max(...epicycleData.value.components.map((c) => Math.abs(c.index)))) : [],
    );

    /** A `sketch` partial's lines, each a flat `[x0, y0, x1, y1, ...]`, as typed arrays. */
    function sketchOf(d: api.JobPartial): Sketch {
        const lines = Array.isArray(d.lines) ? (d.lines as number[][]) : [];
        return { lines: lines.map((l) => Float64Array.from(l)) };
    }

    /** A partial without its `stage` key: the payload the sync route returned. */
    function payload<T>(d: api.JobPartial): T {
        const { stage: _stage, ...rest } = d;
        return rest as T;
    }

    function jobHandlers(rev: number): api.JobHandlers {
        return {
            stage: (d) => {
                if (rev === jobRevision) job.value = d;
            },
            partial: (d) => {
                if (rev !== jobRevision) return;
                if (d.stage === "sketch") sketch.value = markRaw(sketchOf(d));
                else if (d.stage === "contour") contour.value = markRaw(payload<ContourAsset>(d));
                else if (d.stage === "epicycles") epicycleData.value = markRaw(payload<EpicycleData>(d));
            },
        };
    }

    async function runJob(
        path: string,
        body: Record<string, unknown>,
        apply: (res: SeriesResult) => void,
        fallback: string,
    ): Promise<boolean> {
        beginCompute();
        jobsRunning++;
        computeError.value = null;
        const rev = ++jobRevision;
        job.value = null;
        sketch.value = null;
        try {
            const res = await api.runJob<SeriesResult>(
                path,
                body,
                "computeJob",
                jobHandlers(rev),
            );
            if (rev !== jobRevision) return false;
            apply(res);
            scheduleDraftSave();
            return true;
        } catch (e: unknown) {
            if (!api.isAbortError(e) && rev === jobRevision) computeError.value = computeFailure(e, fallback);
            return false;
        } finally {
            if (rev === jobRevision) job.value = null;
            endCompute();
            jobsRunning--;
        }
    }

    /**
     * The polynomial sums are a third of a million bytes that an epicycle
     * drawing never reads, so they are asked for when a polynomial basis is on
     * the stage: with the job, if it is on already; else on its own, over the
     * drawing that stands (its measure is the top dock's rim, as a recompute's
     * is). A job in flight is let finish, and asks again as it lands.
     */
    let polynomialsShown = false;
    function showPolynomials(shown: boolean) {
        polynomialsShown = shown;
        ensurePolynomials();
    }
    function ensurePolynomials() {
        if (!polynomialsShown || basesData.value || jobsRunning || !contour.value || !epicycleData.value) return;
        void runJob(
            `/api/contours/${contour.value.contour_hash}/jobs`,
            { bases: basesParams() },
            (res) => {
                basesData.value = res.bases ? markRaw(res.bases) : null;
            },
            "Computation failed",
        );
    }

    /** The series a drawing's job computes: the epicycles, and the polynomial sums when they are shown. */
    function seriesParams() {
        return { epicycles: epicycleParams(), ...(polynomialsShown ? { bases: basesParams() } : {}) };
    }

    /** A drawing's job landed: sums of an earlier contour or budget go with it. */
    function applySeries(res: SeriesResult) {
        if (res.contour) contour.value = markRaw(res.contour);
        if (res.epicycles) epicycleData.value = markRaw(res.epicycles);
        basesData.value = res.bases ? markRaw(res.bases) : null;
    }

    /** Extract the outline with the current settings and compute its series (one image job). */
    async function computeImage(): Promise<boolean> {
        if (!imageSlug.value) return false;
        const done = await runJob(
            `/api/images/${imageSlug.value}/jobs`,
            { contour_settings: { ...contourSettings.value }, ...seriesParams() },
            applySeries,
            "Computation failed",
        );
        if (done) ensurePolynomials();
        return done;
    }

    /** Compute the series for the contour in hand (one contour job). */
    async function computeContour(): Promise<boolean> {
        if (!contour.value) return false;
        const done = await runJob(
            `/api/contours/${contour.value.contour_hash}/jobs`,
            seriesParams(),
            applySeries,
            "Computation failed",
        );
        if (done) ensurePolynomials();
        return done;
    }

    /** The status line's Retry: the contour if there is none yet, then its series. */
    async function retryCompute() {
        // Each job records its own failure in `computeError`, which the status line shows.
        if (!contour.value) await computeImage();
        else await computeContour();
    }

    async function saveContourPoints(points: { x: number[]; y: number[] }) {
        if (!imageSlug.value) return;
        beginCompute();
        error.value = null;
        try {
            jobRevision++;
            api.abortInflight(["computeJob"]);
            const result = await api.saveContour(imageSlug.value, points, contour.value?.contour_hash ?? null);
            contour.value = markRaw(result);
            scheduleDraftSave();
            // X.F.W10S.b — `G-F9-8` (Invariant 19, the `save_contour_then_recompute`
            // keystone). The save used to NULL `epicycleData`/`basesData` and launch
            // nothing, and no watcher keys on `contour` — so every saved edit left
            // the canvas on its placeholder until the user nudged an unrelated
            // setting. The saved contour is recomputed here, once, inside this
            // action's own `computing` bracket; the previous frame stays on screen
            // until each result lands (the revision guards above already discard
            // any answer for the pre-save contour), exactly as a settings
            // recompute in `ContourSettings.runCompute` behaves.
            //
            // X·F UIA-F-15 (COHESION §0hs.3): the action resolves when the
            // contour is SAVED, and the recompute runs on inside its own
            // `computing` brackets (each run opens its bracket before its first
            // await, so `computing` never drops between the two). A caller that
            // awaited the save used to wait out compute/bases too: the leave
            // dialog's Save held edit mode open for the whole recompute, then
            // swapped the panel under the reader, and a field edited meanwhile
            // came back as a fresh element at its default. Each run records its
            // own failure in `computeError`; `allSettled` never rejects.
            void computeContour();
        } catch (e: unknown) {
            if (!api.isAbortError(e))
                error.value = problemMessage(e, "Failed to save contour");
            throw e;
        } finally {
            endCompute();
        }
    }

    /**
     * Persist the current working session as a `draft` visualization on the
     * converged entity (CRUD-CONTRACT §1, §4) and return its slug. The publish
     * path then lifts `draft → public` via an ETag-guarded PATCH.
     */
    /** The working session as the visualization body it would save (no visibility). */
    function visualizationBody() {
        if (!imageSlug.value || !contour.value) return null;
        return {
            image_slug: imageSlug.value,
            contour_hash: contour.value.contour_hash,
            active_bases: animationSettings.value.active_bases?.length
                ? animationSettings.value.active_bases
                : ["fourier-epicycles"],
            n_harmonics: contourSettings.value.n_harmonics,
            contour_settings: toRaw(contourSettings.value),
            animation_settings: toRaw(animationSettings.value),
        };
    }

    /**
     * X.F.W14V.u3 — UIA-F-183: every Publish created another public copy of
     * the same piece, because the session never knew it had been published.
     * The session now records what it published (the slug and the body it
     * was published from). While the working session still IS that body,
     * `publishedSlug` names the piece: the control shows the published state
     * and opens it, and no second copy is made. An edit to anything the body
     * carries is a new piece, and Publish is offered for it again.
     */
    const published = shallowRef<{ slug: string; body: string } | null>(null);
    const publishedSlug = computed(() => {
        const at = published.value;
        const body = visualizationBody();
        return at && body && JSON.stringify(body) === at.body ? at.slug : null;
    });
    function markPublished(slug: string) {
        const body = visualizationBody();
        published.value = body ? { slug, body: JSON.stringify(body) } : null;
    }

    /**
     * X.F.W14V.p — the typed `urn:contract:owner-required` (401: the save was
     * sent with no session) is not a workspace diagnosis. It is rethrown to the
     * caller, which asks for the sign-in and resumes; written into `error` it
     * surfaced through the loader's channel as the raw "A session is required
     * to publish." toast over the pane (the owner frame, 2026-09-24).
     */
    async function saveVisualization(): Promise<SavedVisualizationRef | null> {
        const body = visualizationBody();
        if (!body) return null;
        error.value = null;
        try {
            const { data, etag } = await api.createVisualization({ visibility: "draft", ...body });
            visualizationSlug.value = data.slug;
            visualizationETag.value = etag;
            return { slug: data.slug };
        } catch (e: unknown) {
            if (isOwnerRequired(e)) throw e;
            if (api.isAbortError(e)) return null;
            error.value = problemMessage(e, "Failed to save visualization");
            return null;
        }
    }

    /**
     * Transition the saved visualization's visibility (`draft → unlisted |
     * public`, §4) via an ETag-guarded PATCH. Sends `If-Match: <etag>` — the
     * validator captured on the prior GET / create (§0 SOTA-2). A stale ETag
     * yields 412 `urn:contract:etag-mismatch`.
     */
    async function setVisibility(visibility: "draft" | "unlisted" | "public") {
        const slug = visualizationSlug.value;
        if (!slug) return;
        try {
            // If-Match replay: the captured strong validator gates the update.
            const { data, etag } = await api.updateVisualization(
                slug,
                { visibility },
                visualizationETag.value,
            );
            visualizationETag.value = etag;
            visualizationSlug.value = data.slug;
        } catch (e: unknown) {
            if (!api.isAbortError(e))
                error.value = problemMessage(e, "Failed to update visibility");
            throw e;
        }
    }

    /**
     * Soft-delete the saved visualization (§5). Sends `If-Match: <etag>`; the
     * row is restorable within the grace window via the gallery store.
     */
    async function deleteVisualization() {
        const slug = visualizationSlug.value;
        if (!slug) return;
        try {
            await api.deleteVisualization(slug, visualizationETag.value);
            visualizationSlug.value = null;
            visualizationETag.value = null;
        } catch (e: unknown) {
            if (!api.isAbortError(e))
                error.value = problemMessage(e, "Failed to delete visualization");
            throw e;
        }
    }

    async function refreshDrafts() {
        drafts.value = await listDrafts().catch(() => []);
    }

    function reset() {
        // A reset drops whatever was on its way: a load or a job that lands
        // after it would put the last picture back on an empty stage (a bare
        // `/visualize` reached by Back while a picture was still loading).
        invalidateInFlightComputation();
        published.value = null;
        imageSlug.value = null;
        visualizationSlug.value = null;
        visualizationETag.value = null;
        imageMeta.value = null;
        setLocalPicture(null);
        contour.value = null;
        epicycleData.value = null;
        basesData.value = null;
        sketch.value = null;
        contourSettings.value = defaultContourSettings();
        animationSettings.value = defaultAnimationSettings();
        error.value = null;
        computeError.value = null;
        uploadError.value = null;
        loading.value = false;
        uploading.value = false;
        _computeDepth = 0;
        computing.value = false;
    }

    return {
        // State
        imageSlug,
        visualizationSlug,
        visualizationETag,
        publishedSlug,
        imageMeta,
        contour,
        epicycleData,
        basesData,
        contourSettings,
        animationSettings,
        drafts,
        loading,
        uploading,
        localPicture,
        uploadError,
        computing,
        error,
        computeError,
        revision,
        // Methods
        uploadImage,
        releaseLocalPicture,
        loadWorkspace,
        loadVisualization,
        // `loadSnapshot` is a compatibility alias over `loadVisualization`
        // (the converged entity is slug-addressed; the former two-key load
        // pair degenerated to the single slug).
        loadSnapshot,
        saveContourPoints,
        computeImage,
        computeContour,
        showPolynomials,
        levels,
        retryCompute,
        job,
        sketch,
        saveVisualization,
        markPublished,
        // `createSnapshot` is retained as an alias for the (unmigrated)
        // visualization-view publish call site; it now creates a `draft`
        // visualization on the converged entity rather than a snapshot row.
        createSnapshot: saveVisualization,
        setVisibility,
        deleteVisualization,
        refreshDrafts,
        reset,
        beginCompute,
        endCompute,
        invalidateInFlightComputation,
        defaultContourSettings,
        defaultAnimationSettings,
    };
});
