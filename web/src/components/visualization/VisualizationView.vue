<script setup lang="ts">
import type { EditorState } from "./lib/editor-state";
import { ref, shallowRef, computed, watch, nextTick, onScopeDispose, useTemplateRef, provide, h } from "vue";
import { watchDebounced, useElementSize, useEventListener } from "@vueuse/core";
import { useWorkspaceForm } from "@/composables/useWorkspaceForm";
import { useWorkspacePane, PANE_KEY } from "@/composables/useWorkspacePane";
import { useRoute, useRouter } from "vue-router";
import { LOAD_FALLBACK, useWorkspaceStore } from "@/stores/workspace";
import { useAnimationStore } from "@/stores/animation";
import { useImageUpload, IMAGE_UPLOAD_KEY } from "./composables/useImageUpload";
import { useViewState } from "./composables/useViewState";
import { useWorkspaceLoader } from "./composables/useWorkspaceLoader";
import { useWorkspaceUrl } from "./composables/useWorkspaceUrl";
import { providePageTools } from "@/composables/usePageTools";
import { provideDockProgress } from "@/composables/useDockProgress";
import { pageOf, useQueryParam, writeParams } from "@/lib/urlState";
import { formatWorkspaceQuery, WORKSPACE_QUERY } from "./lib/workspace-query";
import type { StageLink } from "./lib/stage-view";
import WorkspaceTools from "./WorkspaceTools.vue";
import { Upload } from "@lucide/vue";
import { useGalleryStore } from "@/stores/gallery";
import { isOwnerRequired } from "@/lib/api-problem";
import { useAuthStore } from "@/stores/auth";
import ImageUpload from "./ImageUpload.vue";
import ContourSettings from "./ContourSettings.vue";
import BasisCanvas from "./BasisCanvas.vue";
import BasisSelector from "./BasisSelector.vue";
import AnimationControls from "./AnimationControls.vue";
import ContourEditorCanvas from "./ContourEditorCanvas.vue";
import EditorControlsDock from "./EditorControlsDock.vue";
import RestDrawing from "./RestDrawing.vue";
import CoefficientsPanel from "@/components/shared/CoefficientsPanel.vue";
import ExportModal from "./ExportModal.vue";
import FullscreenViewer from "./FullscreenViewer.vue";
import EquationPanel from "./EquationPanel.vue";
import { Configurator } from "@mkbabb/glass-ui/configurator";
import { Button } from "@mkbabb/glass-ui/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
} from "@mkbabb/glass-ui/dialog";
import { normalizeBasisKey } from "@/lib/basis";
import { jobProgressValue, jobStageLabel } from "@/lib/jobProgress";
import { Skeleton } from "@mkbabb/glass-ui/skeleton";

const router = useRouter();
const route = useRoute();
/** `/v/:visualizationSlug` (a saved entity) vs `/w/:imageSlug?` (a working session). */
const isSavedRoute = computed(() => route.name === "visualization");
const store = useWorkspaceStore();
const anim = useAnimationStore();
const gallery = useGalleryStore();
const auth = useAuthStore();

// ── View state (editing, the four layers, the series panel, fullscreen — in the URL) ──
const {
    isEditing, showGhost, showImageOverlay, showLine, showCircles, showEquation, showFullscreen,
    layers, justThePicture, toggleJustPicture, wash, washDragging, holdWash, commitWash,
} = useViewState();
const LAYER_REFS = { picture: showImageOverlay, outline: showGhost, line: showLine, circles: showCircles };

// ── The view (zoom and centre) in the URL, by replace, written as a gesture ends ──
const ownPage = pageOf(route);
const linkZ = useQueryParam("z", WORKSPACE_QUERY.z);
const linkC = useQueryParam("c", WORKSPACE_QUERY.c);
const linkView = computed<StageLink | null>(() =>
    linkZ.value !== null && linkC.value !== null ? { z: linkZ.value, c: linkC.value } : null,
);
function writeLinkView(link: StageLink | null): void {
    writeParams(router, formatWorkspaceQuery({ z: link?.z ?? null, c: link?.c ?? null }), false, ownPage);
}
function toggleLayer(layer: keyof typeof LAYER_REFS): void {
    LAYER_REFS[layer].value = !LAYER_REFS[layer].value;
}

// ── Image drag-and-drop ──
const { isDragging: globalDragging, rejection: dropRejection, handleDrop: globalDrop, handleDragOver: globalDragOver, handleDragEnter: globalDragEnter, handleDragLeave: globalDragLeave, handleFileSelect: globalFileSelect, preview: uploadPreview, clearPreview: clearUploadPreview } =
    useImageUpload((file: File) => store.uploadImage(file));

/*
 * X.F.W14U.vstage — UIA-F-166: a file dropped outside this view (the header
 * band) fell through to the browser, which navigated away to the file. While
 * the studio is mounted the window takes every file drag it does not route,
 * so a stray drop is a no-op instead of a lost session.
 */
useEventListener(window, "dragover", (e: DragEvent) => e.preventDefault());
useEventListener(window, "drop", (e: DragEvent) => e.preventDefault());

/** The drop target's one message line: a rejected file, else a failed upload
 *  (UIA-F-166 ⊕ F-167 — shown where the file was dropped, never as a failed
 *  workspace load). */
const dropMessage = computed(() =>
    dropRejection.value ?? (store.uploadError ? `The upload failed: ${store.uploadError}` : null),
);

/* UIA-F-237: "Drop or click" is wrong on touch; the primary action names the
   act, which is pointer-neutral. X-DS pass 2 · DS-F2-C13: one label at every
   width — "Tap to choose an image" wrapped to two lines in its pill at 390,
   stranding the glyph. The upload says nothing here: from the drop the stage
   shows the file's own picture (`store.localPicture`), and the drop target
   has left. A file the browser cannot draw (HEIC in a desk's Chrome) has no
   picture: the drop target stays, its button busy until the upload lands. */

// ── Active bases ──
const activeBases = ref<string[]>(
    store.animationSettings?.active_bases ?? ["fourier-epicycles"],
);

// ── Workspace loading, contour settings, auto-play ──
// The budget, rate, easing, bases and paused moment a link names (owner, 2026-11-15).
const urlLink = { time: (): number | null => null, bases: (): string[] | null => null };
const { nHarmonics, nPoints } = useWorkspaceLoader(activeBases, {
    time: () => urlLink.time(),
    bases: () => urlLink.bases(),
});
Object.assign(urlLink, useWorkspaceUrl(nHarmonics, activeBases).link);

// The polynomial sums are fetched for the stage that draws them (a link's bases
// count from the start: they open with the first drawing).
watch(
    () => (store.epicycleData ? activeBases.value : (urlLink.bases() ?? activeBases.value)).some((b) => normalizeBasisKey(b) !== "fourier"),
    (shown) => store.showPolynomials(shown),
    { immediate: true },
);
onScopeDispose(() => store.showPolynomials(false));

// ── Persist animation settings to workspace on change ──
watchDebounced(
    () => [activeBases.value, anim.easing, anim.speed] as const,
    () => {
        if (!store.imageSlug) return;
        store.animationSettings = {
            ...store.animationSettings,
            active_bases: [...activeBases.value],
            easing: anim.easing,
            speed: anim.speed,
        };
    },
    { debounce: 500, deep: true },
);

// ── Canvas + modals ──
const canvasComponent = ref<InstanceType<typeof BasisCanvas>>();
/*
 * X.F.W14V.au1 — A2-FO-X-1 ⊕ L2-4: the workspace's form is read from glass's
 * Configurator shell at glass's own split threshold (`useWorkspaceForm`), not
 * from a viewport width that disagreed with it at 1024×768. `sheet` is the
 * tabbed portrait form; `rail` (short and tablet landscape) and `split` show
 * both regions, so no region is ever inactive there.
 */
const workspace = useTemplateRef<HTMLElement>("workspace");
const form = useWorkspaceForm(computed(() => workspace.value?.querySelector<HTMLElement>(".viz-configurator") ?? null));
const tabbed = computed(() => form.value === "sheet");
/* FORTY-SECOND D: on a phone the pane is the top dock's Controls seat, in the
   URL (`tab=controls`); the two regions slide on one track
   (`styles/workspace.css`). The seat stands only while there are controls. */
const { pane } = useWorkspacePane(computed(() => tabbed.value && hasSidebar.value));
const showExport = ref(false);
/*
 * X.F.W14V.u1 — UIA-F-14 (BROKEN) ⊕ F-93: the takeover's stage host. While the
 * takeover is open the ONE live stage below is teleported into it (never a
 * second stage), and it returns here when the takeover closes.
 */
const fsHost = shallowRef<HTMLElement | null>(null);
const stageInTakeover = computed(() => showFullscreen.value && fsHost.value !== null);

// ── Editor state ──
const editorState = ref<EditorState>({ canUndo: false, canRedo: false, canDelete: false, pointCount: 0 });
const editorRef = ref<InstanceType<typeof ContourEditorCanvas> | null>(null);
const editorSaved = ref(false);
const magnetRadius = computed({
    get: () => editorRef.value?.magnetRadius ?? 0,
    set: (v: number) => { if (editorRef.value) editorRef.value.magnetRadius = v; },
});

function onEditorStateChange(state: EditorState) {
    editorState.value = state;
    editorSaved.value = false;
}

async function onEditorSave() {
    if (!editorRef.value) return;
    await store.saveContourPoints(editorRef.value.getPoints());
    editorSaved.value = true;
}

/*
 * X.F.W14U.vedit — UIA-F-180: leaving edit mode had no exit or dirty
 * affordance — unsaved edits stayed behind in the hidden editor. The editor's
 * history is the dirty flag (a step to undo is an unsaved edit: a save
 * re-seeds the history from the saved contour), and leaving with one asks:
 * save, discard, or keep editing. Leaving always clears the selection
 * (UIA-F-15's rider), so no hidden point stays picked.
 */
const leaveAsk = ref(false);

function leaveEditor() {
    editorRef.value?.clearSelection();
    isEditing.value = false;
}

function toggleEdit() {
    if (!isEditing.value) {
        isEditing.value = true;
        return;
    }
    if (editorState.value.canUndo) {
        leaveAsk.value = true;
        return;
    }
    leaveEditor();
}

async function saveAndLeave() {
    leaveAsk.value = false;
    await onEditorSave();
    leaveEditor();
}

function discardAndLeave() {
    leaveAsk.value = false;
    editorRef.value?.discardEdits();
    leaveEditor();
}

function handleExportFrame() { showExport.value = true; }
function doExport(options: Record<string, boolean>) {
    canvasComponent.value?.exportFrame(options);
    showExport.value = false;
}

// ── Publish to gallery ──
const publishing = ref(false);

/**
 * X.F.W3 `.e` / `fr-VisualizationView MAJ-7` — ONE ERROR CHANNEL PER ACTION,
 * and the diagnostic this component already holds is the one it shows.
 *
 * THE FALSE NOUN. `store.createSnapshot` is an ALIAS the store keeps for this
 * one unmigrated call site; its own comment says so, and says that it creates a
 * DRAFT VISUALIZATION rather than a snapshot row. The failure message
 * ("Could not create snapshot") therefore named an entity the system stopped
 * having. The call site adopts the real verb, `saveVisualization`, which is
 * exported beside the alias — so the noun is corrected at THIS end, without
 * reaching into a store this unit does not own. The alias is left with no
 * caller and is named as residue for the store's owner.
 *
 * THE DUPLICATE CHANNEL. Two toasts served one failed save. `gallery.publish`
 * catches and toasts every failure of its own and never rethrows, and
 * `saveVisualization` catches everything and returns `null` — so the `catch`
 * arm here could only ever fire a SECOND message about a failure something
 * else had already reported, and at the settled bytes it is unreachable
 * besides. It is deleted; `finally` keeps the busy flag, which is the only work
 * it was actually doing.
 *
 * THE DISCARDED DIAGNOSTIC. `saveVisualization` writes `problemMessage(e, …)`
 * into `store.error` — the real reason, from the real response — and this
 * function threw it away to volunteer a constant. It is read here, with the
 * constant demoted to the fallback it always should have been.
 */
//
// X.F.W14.u — UIA-F-18: a second activation while the first was in flight
// started a second POST, which aborted the first (the api's per-key inflight
// abort); the aborted save returned `null` and fell through to the fallback
// "Could not save" toast beside the second save's "Published!". One action is
// one outcome: a publish in flight suppresses activation (DESIGN.md: loading
// suppresses activation), and an aborted save is not a failure — only a real
// diagnosis (`store.error`, cleared at the save's start) is reported.
//
// X.F.W14U.vstage — UIA-F-95 ⊕ F-245: logged out, Publish made the round trip
// the api refuses, and the one refusal arrived as two error toasts (this
// function's, and the loader's `store.error` channel, which reports every
// workspace diagnosis while an image is open). The gate is before the round
// trip — a session is a precondition, said once with the way to meet it — and a
// failed save is reported by the loader's channel alone.
//
// X.F.W14V.u3 — UIA-F-183: publishing is not a dead end and does not
// duplicate. A publish that lands is recorded on the session; while the session
// is still what was published, the control shows Published and opens the piece
// (no second public copy). An edit re-arms Publish for the new piece.
//
// X.F.W14V.p — a signed-out Publish never ends in a toast (the owner frame: the
// raw "A session is required to publish." over the pane). It opens the shell's
// own inline sign-in and RESUMES once the person signs in; dismissing the
// sign-in stands the publish down. The same holds when the client believed it
// was signed in and the server's typed 401 `owner-required` says the save
// carried no session: the stale local sign-in is ended and the sign-in asked
// for. The sign-in lives in the app dock, so an open takeover is closed first.
async function signInToPublish(): Promise<boolean> {
    if (showFullscreen.value) {
        showFullscreen.value = false;
        await nextTick();
    }
    return auth.requestSignIn();
}

async function saveSignedIn() {
    try {
        return await store.saveVisualization();
    } catch (e: unknown) {
        if (!isOwnerRequired(e)) throw e;
        auth.forgetUser();
        return (await signInToPublish()) ? store.saveVisualization() : null;
    }
}

async function handlePublish() {
    if (store.publishedSlug) {
        await router.push(`/v/${store.publishedSlug}`);
        return;
    }
    if (publishing.value || !store.imageSlug || !store.contour) return;
    if (!auth.isLoggedIn && !(await signInToPublish())) return;
    publishing.value = true;
    try {
        const saved = await saveSignedIn();
        if (!saved) return;
        if (await gallery.publish(saved.slug, store.imageSlug)) store.markPublished(saved.slug);
    } finally {
        publishing.value = false;
    }
}

// ── Derived state ──
const hasData = computed(() => store.epicycleData || store.basesData || store.computing);

// The page's tool set in the app dock (owner, 2026-11-15: "Each page should
// have a tool set in the main dock"): Publish and the series panel.
/**
 * FORTY-FIRST H (owner, 19 Nov: "the visualize area should take up more of
 * the screen and not have two docks of controls"): the stage has one dock, at
 * its foot (`AnimationControls`). It is there from the first frame of a route
 * that names an image, its seats disabled until there is a drawing. The
 * drawing is fitted to the box above it (`fitInsetBottom`).
 *
 * A first upload stands it from the drop, under the file's own picture
 * (`store.localPicture`): the picture is first fitted above the plate, so the
 * plate's arrival when the upload lands no longer lifts it in one frame.
 */
const stageDock = computed(
    () => !isEditing.value && (!!hasData.value || hasImage.value || routeNamesImage.value || !!store.localPicture),
);
const controlsOverlay = useTemplateRef<HTMLElement>("controlsOverlay");
const { height: overlayHeight } = useElementSize(controlsOverlay, undefined, { box: "border-box" });
/** The dock itself (the overlay spans the stage's width; the dock is as wide as it needs). Re-read
 *  after each render that can swap it (the editor's dock takes its place). */
const stageDockEl = shallowRef<HTMLElement | null>(null);
const { width: stageDockWidth } = useElementSize(stageDockEl, undefined, { box: "border-box" });
/*
 * FORTY-FIRST H: the stage dock's form follows the stage, not the viewport.
 * The desk's plate has nine seats under its scrub, so a stage under 40rem (a
 * tablet's split, 768 px wide, leaves the stage 445 px) cannot hold them: they
 * ran under the controls card. Such a stage takes the phone's plate, which
 * holds everything in 358 px. The
 * phone's own sheet form keeps it at every width.
 *
 * A short landscape stage (a phone held sideways: 526x320 at 844x390) takes
 * the strip: the plate's seats in a card on the stage's trailing edge. There
 * the drawing is bound by the stage's height, so a plate across the foot cost
 * it a third of its size (152x186 -> 101x128 px) and the box beside the strip
 * costs it nothing (STUDY 2.10, F-26: "controls take a side strip").
 */
const stageEl = useTemplateRef<HTMLElement>("stageEl");
const { width: stageWidth, height: stageHeight } = useElementSize(stageEl);
const STAGE_ROW_MIN = 640;
/** A stage shorter than this and wider than tall is a landscape phone's. */
const STAGE_STRIP_MAX_HEIGHT = 480;
const dockForm = computed<"row" | "plate" | "strip">(() => {
    if (tabbed.value) return "plate";
    const w = stageWidth.value;
    const h = stageHeight.value;
    if (!(w > 0) || w >= STAGE_ROW_MIN) return "row";
    return h > 0 && h < STAGE_STRIP_MAX_HEIGHT && w > h ? "strip" : "plate";
});
/** The stage's foot the dock covers (a row or a plate): its height and its offset from the foot. */
const fitInsetBottom = computed(() => {
    const el = controlsOverlay.value;
    if (dockForm.value === "strip" || !el || !overlayHeight.value) return 0;
    return overlayHeight.value + parseFloat(getComputedStyle(el).bottom || "0");
});
watch(
    [controlsOverlay, dockForm],
    ([overlay]) => {
        stageDockEl.value = (overlay?.firstElementChild as HTMLElement | null | undefined) ?? null;
    },
    { flush: "post", immediate: true },
);
/** The stage's trailing edge the strip covers: its width and its offset from the edge. */
const fitInsetEnd = computed(() => {
    const el = controlsOverlay.value;
    if (dockForm.value !== "strip" || !el || !stageDockWidth.value) return 0;
    return stageDockWidth.value + parseFloat(getComputedStyle(el).right || "0");
});

/** The page's tools' state and acts, one record for both hosts (the app dock, and the takeover's stage dock). */
const workspaceTools = computed(() => ({
    hasData: !!hasData.value,
    hasContour: !!store.contour,
    publishing: publishing.value,
    published: !!store.publishedSlug,
    showEquation: showEquation.value,
    onPublish: handlePublish,
    onToggleEquation: () => (showEquation.value = !showEquation.value),
}));
providePageTools(
    "Visualize tools",
    ({ form }) => h(WorkspaceTools, { form, ...workspaceTools.value }),
);
const hasEpicycles = computed(() => activeBases.value.includes("fourier-epicycles"));
const hasImage = computed(() => !!store.imageMeta);

// ── Mobile canvas click-to-upload ──
/**
 * X.F.W13.c — owner frame 4 (2026-09-23, OA-16): "we should just display the
 * main area with no right sidebar when nothing is there, and then smoothly
 * animate in the right sidebar when something is dragged over and dropped."
 *
 * The sidebar exists only with an image. `sidebarPresent` holds the
 * Configurator's aside column open for as long as the sidebar's content is in
 * the DOM — it opens the moment an image lands (the column's width and the
 * content's translate enter together, on the glass `--spring-panel` pair) and
 * closes only after the content's leave has run, so the leave is seen instead
 * of being cut off by the column collapsing under it.
 */
/*
 * X.F.W14.r — F.W13 `.c` residual (r1): the spec's words are "on drop (or
 * file pick) the sidebar enters", and it entered only when the upload
 * response LANDED (`imageMeta`). The upload in flight is the drop's own
 * state, so the sidebar enters with it — its Image layer carrying the
 * upload's busy signal — and the landed image fills it. An upload that fails
 * clears the flight with no image, which is the leave path (r2).
 */
const hasSidebar = computed(() => hasImage.value || store.uploading);
/*
 * LAST-TEN F-10: a cold load of `/w/<slug>` or `/v/<slug>` mounted the stage
 * at the full row (1406 px), then the aside column opened when the image's
 * metadata landed and the canvas shrank to 970 px under it, 308 px of it in
 * one frame (CLS 0.078). A route that names an image will have the sidebar,
 * so its column is RESERVED from the first frame: the stage is laid out at
 * its final width, and the aside's content fades in at its place. A load
 * that fails with nothing to show releases the column.
 */
const routeNamesImage = computed(
    () => route.name === "visualization" || (route.name === "workspace" && !!route.params.imageSlug),
);
const sidebarReserved = computed(() => routeNamesImage.value && !store.error && !hasSidebar.value);
const sidebarPresent = ref(hasSidebar.value || sidebarReserved.value);
watch(hasSidebar, (present) => {
    if (present) sidebarPresent.value = true;
});
watch(sidebarReserved, (reserved) => {
    if (reserved) sidebarPresent.value = true;
    else if (!hasSidebar.value) sidebarPresent.value = false;
});

/*
 * X.F.W14V.u4 — below lg the two panes are tabs, and an upload decides which
 * one is in front.
 *  · UIA-F-74 (the `.vstage` cure, re-landed under addendum (h) E-3): when an
 *    upload finishes, the canvas, where its result appears, is in front. The
 *    user never lands on a thumbnail and a rail instead of the decomposition.
 *  · UIA-F-71: the FIRST upload (no image yet) starts at the stage's drop
 *    target, and its one busy mark is that button's. The sidebar enters on the
 *    drop (F.W13 `.c`), so without this the tab strip put the Controls sheet
 *    in front and hid the mark the person had just started.
 */
function canvasInFront(): void {
    // A side effect, not a press: it replaces (Back does not return to it).
    if (pane.value !== "canvas") writeParams(router, { [PANE_KEY]: undefined }, false, ownPage);
}
watch(() => store.uploading, (now, was) => {
    if (now && !hasImage.value) canvasInFront();
    else if (was && !now && store.imageMeta) canvasInFront();
});

/*
 * X.F.W14U.vstage — the band's `onConfiguratorUnmounted` re-read retired: a
 * failed upload no longer swaps the Configurator for the not-found card (the
 * card and the busy mark render inside the stage, UIA-F-70 ⊕ F-167), so the
 * sidebar's `@after-leave` always runs and closes the band itself.
 */
/** The stage's two whole-route states (UIA-F-70): a cold load, and a load that
 *  failed with nothing on screen. Both keep the Configurator chassis. */
const stageLoading = computed(() => store.loading && !store.imageSlug);
const stageError = computed(() => !!store.error && !store.imageSlug);
/** X-DS DS-F-C5: the server's detail, unless it only restates the
 * description (a not-found detail names the same slug the description does).
 * X-DS pass 13 · DS-F15-C5: a bare not-found title ("Image not found") restates
 * it too, so the diagnosis line is left to a real server diagnosis.
 * X-DS fourier pass 11 · DS-F11X-T1: and so does the loaders' own fallback
 * ("Failed to load visualization"), which a failure with no detail of its own
 * leaves: the line renders only for a problem that carries one. */
const loadFallbacks: readonly string[] = Object.values(LOAD_FALLBACK);
const stageErrorDetail = computed(() => {
    const slug = String(route.params.visualizationSlug ?? route.params.imageSlug ?? "");
    const error = store.error;
    if (!error || loadFallbacks.includes(error)) return null;
    if ((slug && error.includes(slug)) || /\bnot found\.?$/i.test(error.trim())) return null;
    return error;
});
/*
 * O16 (owner frame 50), FORTY-FIRST F and FORTY-SIXTH G: progress is drawn,
 * not described. While the first compute runs the stage shows the picture
 * itself and the drawing as it is found (the canvas, BasisCanvas), and the
 * job's measure is the stage dock's timeline row (`AnimationControls`), where
 * the drawing will play. A job over a drawing already standing (a recompute)
 * leaves the timeline to that drawing, and its measure is the top dock's rim.
 * Each job has one measure; the stage keeps one status, named by the job's
 * stage, with no caption.
 */
const jobLabel = computed(() => jobStageLabel(store.job));
/** The running job began over a standing drawing. */
const overDrawing = ref(false);
watch(
    () => store.computing,
    (computing) => {
        if (computing) overDrawing.value = !!(store.epicycleData || store.basesData);
    },
    { immediate: true },
);
provideDockProgress(computed(() => (store.computing && overDrawing.value && store.job ? jobProgressValue(store.job) : null)));
/** X-DS fourier pass 6 · DS-F6C-C1: a background compute failed with nothing
 *  drawn. The stage, the primary surface, carries the same one line the Basis
 *  layer does (one channel: `store.computeError`), not a void plate. */
const stageComputeFailed = computed(
    () => !!store.computeError && !store.computing && !store.epicycleData && !store.basesData,
);

// The ONE upload affordance with no image: the main area's drop target (a
// glass Button + the format line). The canvas itself is no longer a
// pointer-only click target.
// X.F.W14V.au2 — A2-FO-L1-11: this view is the ONE upload owner. Its
// `useImageUpload` instance and its file input serve the empty stage's button
// and the Image layer's Replace alike (the layer injects them); the input sits
// outside every `v-if`, so it is live in both states.
const fileInput = ref<HTMLInputElement>();
function openFilePicker() {
    fileInput.value?.click();
}
/* A picked file takes the drop's path (the same image check and rejection
   message, UIA-F-166); the input is cleared so the same file can be picked
   again. */
function onFileSelect(e: Event) {
    globalFileSelect(e);
    if (fileInput.value) fileInput.value.value = "";
}
// The local preview is the upload's own; a new workspace image supersedes it.
watch(() => store.imageSlug, () => clearUploadPreview());
provide(IMAGE_UPLOAD_KEY, { openPicker: openFilePicker, isDragging: globalDragging, preview: uploadPreview });
</script>

<template>
    <div class="flex flex-col flex-1 min-h-0"
        @drop="globalDrop" @dragover="globalDragOver"
        @dragenter="globalDragEnter" @dragleave="globalDragLeave"
    >
        <!-- X.F.W14V.au2 — A2-FO-L1-11: the view's one file input (the empty
             stage's button and the Image layer's Replace both summon it). It is
             never inside a `v-if` or an `inert` region, so the programmatic
             `.click()` always reaches it. -->
        <input ref="fileInput" data-testid="image-file-input" type="file" accept="image/*" class="hidden" @change="onFileSelect" />
        <!-- Main workspace. X.F.W14U.vstage — UIA-F-70: the cold load and the
             load error used to REPLACE this chassis (a bare ring, or a card
             floating on the page, then the frame popping in). They render inside
             the Configurator's stage now, as /gallery and /equation do; the
             page-covering drag overlay retired for the stage's own signal
             (UIA-F-166 ⊕ F-237). -->
        <div
            ref="workspace"
            class="viz-workspace workspace-host flex flex-col flex-1 min-h-0"
            :data-form="form"
            :data-pane="tabbed && hasSidebar ? pane : undefined"
        >

            <!-- B.W2.a — the visualization-route left-panel stack adopts the
                 glass-ui `Configurator` chassis: `BasisCanvas` + its overlaid
                 docks lift into the `#stage` slot; the control panels (each now
                 a `ConfiguratorLayer`) stack in the controls aside (default
                 slot). The bespoke `cartoon-card` panel backgrounds retire for
                 the substrate's layered chassis.

                 X.F.W3 repair 1 (g14 leg 3) — THE SCOPE OF THAT RETIREMENT,
                 STATED, because the sentence above read as a tree-wide claim
                 and one `cartoon-card` still paints in this very file. It is
                 `:191`, the no-workspace ERROR card, and it is not a panel: the
                 retirement is of the CONTROL-PANEL stack's backgrounds, which
                 the `ConfiguratorLayer`s below now carry, and the error card
                 stands outside the `Configurator` in the `v-else-if` branch
                 above it. It keeps the shim deliberately — it is a lone
                 bordered card on an empty route, with no layered chassis around
                 it to belong to. The census that governs the shim is re-measured
                 at `style.css`'s own declaration. -->
            <!-- X.F.W14.g — OA-43 ("why is the controls items, these sidebars and
                 elements, so gray and grayed out?"). The producer's shell is a
                 `glass-floating` plate: its light veil is `oklch(0.28 0.035 70 / 0.18)`
                 smoke over the paper, measured rgb(215 212 207). The stage covers it
                 with its own `--card` card, but the controls aside had nothing over it,
                 so the controls sat on the smoke beside a cream stage, and the
                 muted ink read 4.44:1. No opacity, filter or inert was on any
                 ancestor. The studio is an opaque instrument on paper, so it takes
                 glass's named OPAQUE escape (`.glass-opaque` = `--glass-level: 0` →
                 solid `--card` + `blur(0)`, docs/canon/glass-system.md). Its veil
                 then resolves to the same `--card` the stage and every other fourier
                 pane paint. -->
            <!-- X.F.W14V.s2 (glass half, adopted early) — O-75 CONFIGURATOR-DETACHED
                 (glass 10.1.0, COHESION §0dd). The owner's frame
                 (`owner-2026-09-24-configurator-shell-band.png`) showed the shell
                 plate in the gutter between the stage and the controls pane, so
                 the two did not read as two surfaces. `layout="detached"` paints
                 no shell plate: the stage and the aside are each glass's own card
                 over the `--configurator-detached-gap`, and the page ground shows
                 between them. `.glass-opaque` stays: its `--glass-level: 0`
                 inherits into both cards, so each is the solid `--card` of OA-43,
                 and the shell it sits on paints nothing. -->
            <Configurator scroll-mode="auto" layout="detached" class="viz-configurator glass-opaque" :data-sidebar="!sidebarPresent ? 'none' : sidebarReserved ? 'reserved' : undefined">
                <!-- ── Stage: canvas + overlaid controls ── -->
                <template #stage>
                    <!-- Error (no workspace). X.F.W14.u — UIA-F-4: route-aware copy
                         naming the slug that failed; UIA-F-49: the button's own label
                         carries the meaning. Inside the stage (UIA-F-70). -->
                    <!-- X-DS pass 12 · DS-F14-C1: the stage is the one frame. The
                         message is composed on it directly, on the empty stage's
                         type roles (the route's h1, the body lede, the caption
                         diagnosis, one centred action row). NotFoundCard keeps its
                         Card for the catch-all route only, where it sits on the page
                         ground; here it was a resting plate inside a resting plate. -->
                    <div v-if="stageError && !stageLoading" class="stage-state stage-error" data-testid="not-found">
                        <h1 class="stage-error-title font-serif-math">
                            {{ isSavedRoute ? "Could not open this visualization" : "Could not load this workspace" }}
                        </h1>
                        <!-- Canon F7: the title says it; the line that restated it
                             with the slug from the address bar is gone. -->
                        <!-- X-DS pass 13 · DS-F15-C2: glass's own mono rung (fira-code lost
                             to text-caption's font-family in the utility order). -->
                        <p v-if="stageErrorDetail" class="stage-error-lede text-mono-small break-all text-muted-foreground">{{ stageErrorDetail }}</p>
                        <div class="stage-error-actions">
                            <!-- X-DS F3 · DS-F3-C4: the same action, the same glyph as the empty stage's primary. -->
                            <Button emphasis="primary" size="md" @click="store.reset(); router.push('/visualize')">
                                <Upload />
                                Upload a new image
                            </Button>
                            <!-- FORTY-FIRST D: the error keeps its one primary. -->
                        </div>
                    </div>
                    <!-- X.F.W14V.u1 — UIA-F-14 ⊕ F-93 ⊕ F-182 ⊕ F-244: this stage (the
                         canvas, the editor with its ref and listeners, both docks,
                         the equation panel) is the ONE live stage. Fullscreen moves
                         it into the takeover's host rather than mounting a copy, so
                         an edit, a view toggle or an Export there is this stage's. -->
                    <Teleport v-else :to="fsHost" :disabled="!stageInTakeover">
                    <div ref="stageEl" class="viz-panel-right canvas-stage" :data-dragging="globalDragging || undefined"
                        :inert="hasSidebar && tabbed && pane !== 'canvas'">
                        <div class="canvas-container" :class="{ 'is-hidden': isEditing && store.contour }">
                            <BasisCanvas ref="canvasComponent" :active-bases="activeBases"
                                :show-ghost="showGhost" :show-image-overlay="showImageOverlay"
                                :show-line="showLine" :show-circles="showCircles"
                                :link-view="linkView" :fit-inset-bottom="fitInsetBottom" :fit-inset-end="fitInsetEnd"
                                :wash="wash" :wash-live="washDragging"
                                @update:link-view="writeLinkView" />
                        </div>
                        <!-- X.F.W13.c — the ONE upload affordance (owner frame 4). The
                             sidebar's "Drop or click to upload — PNG/JPG/SVG ≤ 10 MB" card
                             retired; click-to-browse (a glass Button) and the format/size
                             line (the producer's caption type) live here, and the drop
                             target signals while a file is dragged over the page. -->
                        <!-- X.F.W14U.vstage — UIA-F-69 ⊕ F-165 ⊕ F-237: the empty stage had no
                             hierarchy (one secondary 240×44 button in a blank stage, no
                             heading, nothing saying what the tool does). It is composed on
                             glass's type roles: the route's one h1, a lede, the primary
                             action (primary emphasis, copy per pointer), the format line, a
                             secondary path to the gallery; a rejected file or a failed
                             upload is said here, where it was dropped (UIA-F-166 ⊕ F-167). -->
                        <!-- Canon F14 (restraint, C-21): one grid, the page's. The
                             plate's own second grid is gone. -->
                        <Transition name="stage-fade">
                        <div v-if="!hasImage && !store.localPicture && !hasData && !stageLoading" class="drop-target" :data-dragging="globalDragging || undefined">
                            <!-- The stage at rest is alive (critique V1): an outline
                                 drawn in circles, the invitation under it. -->
                            <RestDrawing />
                            <!-- X-DS DS-F4R-C1: the zone draws no frame of its own.
                                 The stage's hairline is the frame, and the stage's
                                 ring is the one drop signal. -->
                            <div class="drop-zone">
                                <h1 class="drop-target-title font-serif-math">Draw any outline in circles</h1>
                                <Button emphasis="primary" size="md" class="drop-target-button" :loading="store.uploading && !store.localPicture" @click="openFilePicker">
                                    <Upload />
                                    Choose an image
                                </Button>
                                <p v-if="dropMessage" role="alert" class="drop-target-message text-caption">{{ dropMessage }}</p>
                                <!-- FORTY-FIRST D: "Browse the gallery" is gone from the
                                     stage; the gallery is a place in the top dock. -->
                            </div>
                        </div>
                        </Transition>
                        <!-- UIA-F-73 ⊕ F-71 and FORTY-FIRST F: the stage's one busy mark,
                             in the DOM and named by the job's stage. It paints nothing:
                             the picture is on the canvas and the measure on the dock's rim. -->
                        <div v-if="store.computing" class="stage-status" role="status" :aria-label="jobLabel" />
                        <!-- A first upload's one busy mark is in the stage dock's scrub
                             row (`AnimationControls`): the dock stands from the drop under
                             the file's own picture. A replace's mark is the Image layer's bar. -->
                        <!-- UIA-F-70 ⊕ F-71 ⊕ F-238: the cold load's one busy mark, announced
                             as a status. X·OD19 ALL (owner: "the loading text should be
                             removed in favor of a skeleton shimmer"): glass's `Skeleton shimmer` (10.1.1) in
                             the stage's own shape (the canvas it stands in for), the region
                             `aria-busy`; the status keeps its name for AT, with no text.
                             FORTY-FIRST H: it stands over the stage rather than in its
                             place, so the stage's dock is there from the first frame,
                             its seats disabled until there is a drawing. -->
                        <div v-if="stageLoading" class="stage-state stage-state--over stage-state--skeleton" role="status" aria-busy="true"
                            :aria-label="isSavedRoute ? 'Loading the visualization' : 'Loading the workspace'">
                            <Skeleton shimmer class="stage-skeleton" />
                        </div>
                        <!-- X-DS fourier pass 6 · DS-F6C-C1: a failed background compute
                             with nothing drawn says so where the outline would be, in the
                             first compute's slot: the shared `.compute-status` line (the
                             aside's own, which stays the live region). X-DS fourier pass 12 ·
                             DS-F12C-C1: one line per visible surface. In the rail and split
                             forms the stage and aside show together, so the aside drops its
                             copy and this line is the live region; in the tabbed sheet each
                             tab keeps its own line, the aside's still the live one. -->
                        <div v-if="stageComputeFailed" class="stage-state stage-state--over">
                            <p class="compute-status text-caption" :role="tabbed ? undefined : 'status'">
                                <span class="compute-status-msg">{{ store.computeError }}</span>
                                <Button emphasis="text" size="sm" @click="store.retryCompute()">Retry</Button>
                            </p>
                        </div>
                        <!-- UIA-F-15: out of edit mode the editor is opacity-hidden but
                             mounted; `inert` keeps it out of the tab order and the
                             pointer, so a hidden surface can never hold focus. -->
                        <div v-if="store.contour" class="editor-shell" :class="{ 'is-hidden': !isEditing }" :inert="!isEditing">
                            <ContourEditorCanvas ref="editorRef" :contour="store.contour"
                                :image-slug="store.imageSlug" :show-image-overlay="showImageOverlay"
                                :show-ghost="showGhost"
                                @state-change="onEditorStateChange" />
                        </div>

                        <!-- Equation overlay panel -->
                        <Transition name="fade">
                            <EquationPanel v-if="showEquation && store.epicycleData && !isEditing" @close="showEquation = false" />
                        </Transition>

                        <!-- The stage's one dock (FORTY-FIRST H): the transport, the
                             layers, the canvas's tools and the door to the editor. -->
                        <!-- The transport and the editor change places at the foot: the
                             one leaves, then the other arrives (120 ms, 160 ms). -->
                        <Transition name="dock-swap" mode="out-in">
                        <div v-if="stageDock" ref="controlsOverlay" key="stage" class="controls-overlay" :data-form="dockForm">
                            <AnimationControls
                                :active-bases="activeBases"
                                :form="dockForm"
                                v-model:is-fullscreen="showFullscreen"
                                :layers="layers"
                                :just-the-picture="justThePicture"
                                :has-contour="!!store.contour"
                                :view-moved="!!canvasComponent?.viewMoved"
                                :wash="wash"
                                @hold-wash="holdWash"
                                @commit-wash="commitWash"
                                @toggle-edit="toggleEdit"
                                @export-frame="handleExportFrame"
                                @reset-view="canvasComponent?.resetView()"
                                @toggle-layer="toggleLayer"
                                @just-the-picture="toggleJustPicture"
                            >
                                <!-- The page's acts: More's rows on a phone; seats here
                                     in the takeover, which covers the app dock. -->
                                <template #page-tools="{ form: toolsForm, acts, tooltipSide }">
                                    <WorkspaceTools :form="toolsForm" :acts="acts" :tooltip-side="tooltipSide" v-bind="workspaceTools" />
                                </template>
                            </AnimationControls>
                        </div>
                        <div v-else-if="isEditing && store.contour" key="editor" class="controls-overlay">
                            <EditorControlsDock :can-undo="editorState.canUndo" :can-redo="editorState.canRedo"
                                :can-delete="editorState.canDelete" :point-count="editorState.pointCount"
                                :magnet-radius="magnetRadius" :is-saved="editorSaved"
                                :picture="layers.picture" :outline="layers.outline"
                                :view-moved="!!editorRef?.viewMoved" :is-fullscreen="showFullscreen"
                                @toggle-layer="toggleLayer"
                                @undo="editorRef?.undo()" @redo="editorRef?.redo()" @smooth="editorRef?.applySmooth()"
                                @simplify="editorRef?.applySimplify()" @delete="editorRef?.deleteSelected()"
                                @update:magnet-radius="magnetRadius = $event"
                                @reset="editorRef?.resetToExtraction()" @save="onEditorSave"
                                @done="toggleEdit" @reset-view="editorRef?.resetView()"
                                @toggle-fullscreen="showFullscreen = !showFullscreen" />
                        </div>
                        </Transition>
                    </div>
                    </Teleport>
                </template>

                <!-- ── Controls aside: the left-panel layer stack ── -->
                <!-- X.F.W13.c — the sidebar renders only with an image, and arrives
                     with it (`viz-sidebar`, glass `--spring-panel`, PRM-honoured). -->
                <Transition name="viz-sidebar" @after-leave="sidebarPresent = false">
                <!-- X.F.W14U.s (OA-59) placed a consumer `Card` inside the aside; the
                     shell plate still showed around it (the §0cz frame). With
                     O-75 (X.F.W14V.s2) the aside IS glass's detached card, so the
                     wrap is a plain column again at every width. Below lg the
                     mobile sheet keeps its own form. -->
                <div v-if="hasSidebar"
                    class="viz-panel-left-wrap" :inert="tabbed && pane !== 'controls'">
                    <Transition name="panel-swap" mode="out-in">
                        <div v-if="isEditing" key="editor-panel" class="viz-panel-left">
                            <!-- X.F.W14U.vstage — UIA-F-169: the Preview layer repeated the
                                 stage (the editor it previews is on screen beside it) at
                                 160 px of the aside's height; it is not mounted. -->
                            <!-- Editor tools live in the floating EditorControlsDock (B.W2.4);
                                 the static EditorToolsPanel was retired. -->
                            <!-- X.F.W3 `.e` / `fr-VisualizationView MAJ-5` FOLD -> `fr-ContourSettings
                                 M-16`, the HOST half of section-5a split (4). `.d` declared the
                                 panel's contract INBOUND-ONLY at `be623d9` after
                                 measuring that every use of the pair inside it is a
                                 READ; these two mounts advertised a writeback the
                                 panel structurally could not perform, and the
                                 reader could not tell from either end which child
                                 owned the two scalars. Nothing regresses: the
                                 writeback never worked. -->
                            <!-- X-DS pass 2 · DS-F2-C20: the only layer here, so it
                                 mounts open (collapsed, it left ~730 px of empty plate). -->
                            <ContourSettings v-if="hasImage" default-open :n-harmonics="nHarmonics" :n-points="nPoints" />
                        </div>
                        <div v-else key="viz-panel" class="viz-panel-left">
                            <ImageUpload />
                            <Transition name="slide-down">
                                <!-- MAJ-5's second limb: the SAME TAG spelled one
                                     two-way binding two ways — `v-model:` for the
                                     scalars and a hand-written prop+listener pair
                                     for the bases. `BasisSelector` declares
                                     `update:activeBases` like the other two, so
                                     the third binding is written like the other
                                     two. -->
                                <!-- X-DS fourier pass 5 · DS-F5C-C1: a failed compute keeps the
                                     layer, which holds the failure's status line. -->
                                <BasisSelector v-if="hasData || store.computeError"
                                    :stage-says-failed="stageComputeFailed && !tabbed"
                                    v-model:active-bases="activeBases"
                                    v-model:n-harmonics="nHarmonics" v-model:n-points="nPoints" />
                            </Transition>
                            <Transition name="slide-down">
                                <ContourSettings v-if="hasImage" :n-harmonics="nHarmonics" :n-points="nPoints" />
                            </Transition>
                            <Transition name="slide-down">
                                <!-- UIA-F-169: the spectrum rows are the one amplitude view (no
                                     bar chart above them). A2-FO-L1-6: the one panel /equation mounts. -->
                                <CoefficientsPanel
                                    v-if="store.epicycleData || store.computing"
                                    :components="store.epicycleData?.components ?? []"
                                    empty-text="Compute epicycles to see coefficients"
                                />
                            </Transition>
                        </div>
                    </Transition>
                </div>
                </Transition>
            </Configurator>
        </div>

        <Dialog :open="leaveAsk" @update:open="leaveAsk = $event">
            <DialogContent class="max-w-sm">
                <DialogHeader>
                    <DialogTitle>Leave with unsaved edits?</DialogTitle>
                    <DialogDescription>
                        The contour has edits that are not saved. Save them, discard them, or keep editing.
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button emphasis="quiet" @click="leaveAsk = false">Keep editing</Button>
                    <Button emphasis="secondary" @click="discardAndLeave">Discard</Button>
                    <Button emphasis="primary" @click="saveAndLeave">Save</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>

        <ExportModal :open="showExport" :has-epicycles="hasEpicycles" @export="doExport" @close="showExport = false" />
        <FullscreenViewer :visible="showFullscreen" :is-editing="isEditing"
            @update:host="fsHost = $event" @close="showFullscreen = false" />
    </div>
</template>

<style scoped>
/* ── Configurator chassis (B.W2.a) ──
   The glass-ui `Configurator` supplies the stage|aside grid; the host only
   makes it flex-fill the workspace column and tunes the aside (controls)
   width band to match the prior left-panel widths. The substrate's intrinsic
   arrangement is stage-first (canvas) + controls-aside; the prior bespoke
   grid was controls-left + canvas-right.

   glass-ui 10.0.0 wraps the grid (`[data-slot="configurator"]`) in an outer
   `.configurator-shell`, and the component's `class` prop lands on that shell
   (the height envelope); the grid is its child. The consumer class therefore
   names the shell, and every rule below reaches it — and the grid inside — with
   `:deep()`, because the shell is not this component's scoped root (that is the
   producer's `display: contents` expand host, which carries `data-sidebar`). */
/* The gutters, the foot, the page radius and the sheet form's two panes are
   the stage routes' one file (`styles/workspace.css`, `.workspace-host`). */

/* I.ε — the View-Transitions morph anchor. The canvas stage is the persistent
   visual element across the `/w/`↔`/v/` route swap (both routes render this
   same component); naming it lets the browser geometry-morph it as a tracked
   group instead of the default whole-root cross-fade. Gated to a View-
   Transitions engine and bracketed by `prefers-reduced-motion` — the glass-ui
   `view-transition.css` cascade additionally zeroes `::view-transition-*`
   animation under PRM, so an unsupporting/PRM engine renders the unchanged
   remount (the inv-29 floor). The name is page-unique (one stage per route). */
@media (prefers-reduced-motion: no-preference) {
    @supports (view-transition-name: --x) {
        .canvas-stage {
            view-transition-name: viz-canvas-stage;
        }
    }
}
/* The aside band rides the producer's `--configurator-aside-{min,max}` pair
   (read by the grid's two-column container rule), set on the shell and
   inherited by the grid: it tracks the prior 360/400/440px left-panel widths.
   X.F.W14U.s widened each bound by two `--space-body` insets; X.F.W14V.s2
   keeps that band: the insets are now glass's detached aside card's own
   padding and edge, and without them the layer headers ellipsised their
   labels ("Decompos…") beside the header reset (O-68). */
@media (min-width: 1024px) {
    :deep(.viz-configurator) {
        --configurator-aside-min: calc(320px + 2 * var(--space-body));
        --configurator-aside-max: calc(360px + 2 * var(--space-body));
    }
}
@media (min-width: 1280px) {
    :deep(.viz-configurator) { --configurator-aside-min: calc(360px + 2 * var(--space-body)); --configurator-aside-max: calc(400px + 2 * var(--space-body)); }
}
@media (min-width: 1536px) {
    :deep(.viz-configurator) { --configurator-aside-min: calc(400px + 2 * var(--space-body)); --configurator-aside-max: calc(440px + 2 * var(--space-body)); }
}
/* The sheet form (`data-form="sheet"`, read from glass's shell): the two
   regions on one track, one in view, the top dock's Controls seat choosing
   (`styles/workspace.css`). */

/* X.F.W14V.au1 — A2-FO-L2-4 ⊕ X-1: the rail form (landscape, narrower than
   glass's split). Short landscape (844×390) spent 128 of 390 px on chrome with
   the controls a tab away and the docks over the stage; tablet landscape
   (1024×768) stacked a 285 px stage strip over a centred column. Here the two
   regions sit in a row: the stage takes the width, the aside is a rail beside
   it (glass's detached gap between them), each its own glass card. */
.viz-workspace[data-form="rail"] :deep(.viz-configurator > [data-slot="configurator"]) {
    display: flex;
    flex-direction: row;
    min-width: 0;
}
.viz-workspace[data-form="rail"] :deep(.viz-configurator .configurator-stage) {
    flex: 1 1 0%;
    min-width: 0;
    min-height: 0;
}
.viz-workspace[data-form="rail"] :deep(.viz-configurator > [data-slot="configurator"] > .configurator-aside) {
    flex: 0 0 clamp(16rem, 38%, 22rem);
    min-height: 0;
    border-block-start-width: 0;
}
/* A phone held sideways (audit 26): the stage passes half the screen. The
   rail narrows to 18rem and the gutters to 8 px. */
@media (orientation: landscape) and (max-height: 500px) {
    .viz-workspace[data-form="rail"] {
        --workspace-gutter: 0.5rem;
    }
    .viz-workspace[data-form="rail"] :deep(.viz-configurator > [data-slot="configurator"] > .configurator-aside) {
        flex-basis: 18rem;
    }
}

/* X-DS pass 3 · DS-F3-C8 — the split form's aside card hugs its sections.
   Stretched to the stage's row, the plate ran on as an empty slab under them
   (122 px on the default view, ~390 px under the contour editor's one layer);
   the ORIGIN cards hugged their content. It starts at the row's top, is as
   tall as its sections, and at most the stage's height, past which glass's
   own fading scroll (the aside's flex child) scrolls inside it. */
.viz-workspace:not([data-form="sheet"]):not([data-form="rail"]) :deep(.viz-configurator > [data-slot="configurator"] > .configurator-aside) {
    align-self: start;
    max-block-size: 100%;
}

/* ── Left panel (controls aside body) ── */
.viz-panel-left-wrap {
    position: relative;
    display: flex;
    flex-direction: column;
    max-width: 480px;
    margin: 0 auto;
    width: 100%;
    min-height: 0;
    flex: 1;
}
/* X.F.W14V.s2 — the X.F.W14U.s lg placement rule (an inset margin for the
   consumer Card) is deleted with the Card: the aside is glass's detached card,
   and glass owns the gap (`--configurator-detached-gap`). */

/* F.W1 / FR-CP-13 ⊕ FR-CP-24 — THE GAP DECISION, made once for both rows.
   At the adopted pin the producer FUSES adjacent inspector sections
   (`configurator/styles.css`: a section with a following sibling squares its
   bottom corners and drops its bottom border; a section preceded by one squares
   its top corners and collapses `margin-block-start` to 0) so that one
   inspector reads as ONE contiguous grouped list. That join assumes the stack
   spaces its children with MARGINS — which is exactly what a flex `gap` is not,
   and a `gap` the producer cannot cancel is what turns the fused group into
   flat-ended rectangles floating 12px apart, with FR-CP-24's `border-b`
   hairlines terminating in the same air.
   The decision is to KEEP THE FUSING (glass-ui-first: the producer ruled the
   grouped-list read) and to move this stack's spacing off `gap` and onto the
   children the fusing does NOT claim. The layers touch, the shared hairline is
   the one between them, and the non-layer cards above keep their 12px. */
/* X-DS DS-F-C4: no inset — the layer group's hairline is the aside's own
   edge (glass fuses the layers), not a second ring 8 px inside it.
   X·OD19 F5: the stack publishes the inset it really has. Glass derives a
   layer's corner as `--radius-ctx − --radius-inset`, and the shell still
   published its padded inset (`--configurator-pad-inline`, 1.25rem), so a
   layer flush 1px inside the 16px card took `max(4px, 16 − 20)` = 4px: a
   square inner ring at the card's corners. The real inset is the aside's 1px
   border, so the layer is concentric (15px). */
.viz-panel-left {
    --radius-inset: 1px;
    display: flex;
    flex-direction: column;
    width: 100%;
    padding: 0;
    min-height: 0;
    flex: 1;
}
.viz-panel-left > :not(.configurator-layer):not(:last-child) {
    margin-block-end: 0.75rem;
}

/* ── Right panel (the Configurator #stage cell body) ── */
.viz-panel-right {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    flex: 1;
    /* glass-ui's `.configurator-stage` grid cell is `position: relative` (not a
       flex container), so `flex: 1` here is inert — the stage would collapse to
       zero height and the absolutely-positioned `.canvas-container` (inset: 0)
       would render a 0px canvas. Fill the stage cell explicitly. (B.W4 fix.) */
    height: 100%;
    position: relative;
}

/* ── Canvas crossfade ── */
/* Both canvases are always absolutely positioned so switching between them
   is a pure opacity crossfade with no layout shift. */
/* X.F.W14V.u4 — UIA-F-239: the legend's first row (BasisCanvas reads this).
   The stage dock never spans the stage (owner, 2026-11-15): below `sm` it opens
   as a column down the right edge, wider as a row from the corner, so the
   legend keeps its 16 px at every width and in either state. */
.canvas-stage {
    --legend-inset-top: 16px;
    /* X-DS pass 8 · DS-F10-C2: the legend's and the epicycle inset's shared
       inline-start edge. */
    --stage-inset-inline: 16px;
    /* X-DS pass 4 · DS-F4-C8: the epicycle inset sits above the bottom dock's
       reserved block (`.controls-overlay`'s offset plus glass's `--dock-h`),
       with the inset's own 12 px over it. Once the dock is measured the inset
       stands on its foot instead (BasisCanvas `insetBottom`: the plate is two
       rows at a desk); this is the reserve until then. */
    --epicycle-inset-bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px) + var(--dock-h) + 12px);
}

.canvas-stage > .canvas-container,
.canvas-stage > .editor-shell {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    opacity: 1;
    z-index: 1;
    pointer-events: auto;
    transition: opacity var(--duration-mid, 0.24s) ease;
}
.canvas-stage > .canvas-container.is-hidden,
.canvas-stage > .editor-shell.is-hidden {
    opacity: 0;
    z-index: 0;
    pointer-events: none;
}

/* ── Controls overlay ── */
/* X.F.W14V.au1 — A2-FO-L2-2 (consumer half): the bottom docks clear the home
   indicator. The overlay read no inset, so on a phone the animation dock ended
   16 px inside the 34 px zone (in the stage and, teleported, in the takeover).
   glass's `--safe-block-end` root token is the producer half (O-74); until it
   lands the overlay adds the inset itself. */
.controls-overlay {
    position: absolute;
    bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
    left: 0.375rem;
    right: 0.375rem;
    z-index: var(--z-controls);
    display: flex;
    justify-content: center;
    pointer-events: none;
    /* X-OD19 · F1: the transport face sizes from this overlay's width (`cqi`). */
    container-type: inline-size;
}
.controls-overlay > * { pointer-events: auto; }
/* The strip stands on the stage's trailing edge, at its foot, the foot's own
   inset from the edge. glass centres a fit-content dock by its own auto
   margins, so the strip takes the free room before it. */
.controls-overlay[data-form="strip"] {
    right: calc(0.75rem + env(safe-area-inset-right, 0px));
}
.controls-overlay[data-form="strip"] > * {
    margin-inline: auto 0;
}

/* X.F.W4 · SP-6 / `fr-VisualizationView L-17 · D-16 · MIN-3` — the dead-CSS
   census, all five declarations, deleted with their zero-consumer proofs:

     • `overflow: visible` on `.controls-overlay` (just above) restated the
       initial value, so it was inert — and worse than inert, because its
       evident intent is structurally defeated by TWO ancestors
       (`.viz-panel-right { overflow: hidden }`, and the producer stage cell's
       own `overflow-hidden`). It was simultaneously a no-op AND a false
       "escape permitted" signal to the next reader, which is the expensive
       half.
     • the three `.expand-pop-*` rules styled a Vue <Transition> that appeared
       nowhere in this file: at the bytes this seat measured, every occurrence
       of the name was one of the three rules themselves, and no template node
       carried it. Their `transform` leg additionally consumed
       `--ease-apple-spring`, which is declared in NO tree — ⟨cmd⟩ `grep -roh --
       '--ease-apple-spring' node_modules/@mkbabb/glass-ui/dist | wc -l` → 0,
       re-run at this pin.
     • `.viz-grid`, in the narrow-viewport band, was the same shape: a class no
       element in this file carried. */

.panel-swap-enter-active, .panel-swap-leave-active { transition: opacity 0.2s var(--ease-standard), transform 0.2s var(--ease-standard); }
.panel-swap-enter-from { opacity: 0; transform: translateY(4px); }
.panel-swap-leave-to { opacity: 0; transform: translateY(-4px); }

.slide-down-enter-active { transition: opacity 0.3s var(--ease-standard), transform 0.3s var(--ease-standard); }
.slide-down-leave-active { transition: opacity 0.2s var(--ease-in), transform 0.2s var(--ease-in); }
.slide-down-enter-from { opacity: 0; transform: translateY(-8px); }
.slide-down-leave-to { opacity: 0; transform: translateY(-4px); }

.fade-enter-active, .fade-leave-active { transition: opacity 0.2s var(--ease-standard); }
.fade-enter-from, .fade-leave-to { opacity: 0; }
.dock-swap-leave-active { transition: opacity 120ms var(--ease-standard), translate 120ms var(--ease-standard); }
.dock-swap-enter-active { transition: opacity 160ms var(--ease-out), translate 160ms var(--ease-out); }
.dock-swap-enter-from, .dock-swap-leave-to { opacity: 0; translate: 0 0.25rem; }
@media (prefers-reduced-motion: reduce) {
    .dock-swap-enter-from, .dock-swap-leave-to { translate: none; }
}

/* ── X.F.W13.c — the main area's drop target (the one upload affordance) ── */
.drop-target {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    /* X-DS pass 10 · DS-F12-C4: the zone fills the stage's content box.
       X-DS F2R · DS-F2R-C3: inset by the residue step, not the card pad, so
       the dashed edge hugs the plate's own edge (one frame, not a frame drawn
       12 px inside a frame) and a phone keeps its gutter. */
    padding: var(--space-residue);
    text-align: center;
    pointer-events: none;
    z-index: var(--z-controls);
}
/* X.F.W14U.vstage — the empty state's hierarchy (UIA-F-69): the title, then the
   lede one step down, then the action; the gallery path sits apart below.
   X-DS pass 14 · DS-F16-C2: the route's h1 is on ONE rung app-wide — the
   /morph title's (display-1 at 400). Both stage messages (empty and load
   error) were on display-2 at 700, louder than any route's title. */
.drop-target-title,
.stage-error-title {
    margin: 0;
    max-inline-size: 18ch;
    font-size: var(--type-display-1);
    line-height: var(--type-leading-display);
    font-weight: 400;
    text-wrap: balance;
}
/* X-DS pass 15 · DS-F17-C2: the empty-stage title takes its own measure. The
   shared 18ch cap balanced "Draw any outline in circles" short-first ("Draw
   any" over a long second line) and forced two lines on a stage wide enough
   for one. Uncapped, it sets on one line at desktop and balance breaks it
   evenly at phone width. The load-error title keeps the 18ch cap. */
.drop-target-title {
    max-inline-size: none;
}
.drop-target-message {
    color: var(--destructive);
    max-inline-size: 42ch;
}
.drop-target > * {
    pointer-events: auto;
}
/* The empty stage's prompt and its action, under the drawing (it takes the
   room above; on a short landscape stage the two stand side by side), so the
   line never runs through the words. It draws no frame of its own (X-DS F4R ·
   DS-F4R-C1): the stage's hairline is the frame at rest and the stage's ring
   (below) is the one drop signal. */
/* The drawing stands over the invitation and the two are centred as one
   group, the drawing at most a little over half the stage's height. */
.drop-target > .rest-drawing {
    flex: 0 1 auto;
    align-self: stretch;
    block-size: min(55%, 22rem);
}
.drop-zone {
    position: relative;
    flex: none;
    align-self: stretch;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 2rem 1.5rem;
}
/* X-DS pass 4 · DS-F4-C9: on a phone the prompt sits on the app's one gutter,
   not two stacked 1.5rem insets, so the balanced title takes two lines
   ("Draw any / outline in circles"), never "outline" alone on a line. */
@media (width < 40rem) {
    .drop-zone {
        padding-inline: var(--page-gutter);
    }
}
/* A short landscape stage: the drawing and the invitation side by side. */
@media (orientation: landscape) and (height < 30rem) {
    .drop-target {
        flex-direction: row;
    }
    .drop-target > .rest-drawing {
        flex: 1 1 0;
        block-size: auto;
    }
    .drop-zone {
        flex: 0 1 auto;
        max-inline-size: 55%;
        padding-block: 1rem;
    }
}
/* UIA-F-166 — the whole stage signals a file dragged over it; inset, so the
   Configurator's rounded stage cell draws it on its own rim. With an image, a
   drop here replaces it.
   X-DS F4R · DS-F4R-C1: this ring is the ONE drop signal, on the empty and
   the loaded stage alike. The dashed rim 5px inside it and the ring round the
   Choose button fired on the same drag and drew three frames at once; both
   are deleted. */
.canvas-stage[data-dragging]::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 2px var(--focus-ring-color);
    pointer-events: none;
    z-index: var(--z-controls);
}

/* ── X.F.W14U.vstage — the stage's whole-route states (UIA-F-70 ⊕ F-73) ──
   The cold load, the load error and the first compute render inside the
   stage cell, centred, so the chassis never leaves. */
.stage-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.75rem;
    height: 100%;
    padding: 1.5rem 1rem;
}
/* X·OD19 ALL: the cold load's Skeleton stands where the canvas will paint, edge
   to edge in the stage cell, on the stage card's own corner. */
.stage-state--skeleton {
    padding: 0;
}
.stage-skeleton {
    inline-size: 100%;
    block-size: 100%;
    border-radius: inherit;
}
.stage-state--over {
    position: absolute;
    inset: 0;
    height: auto;
    z-index: var(--z-controls);
    pointer-events: none;
}
/* DS-F6C-C1: the stage's compute-failure line keeps its Retry pressable. */
.stage-state--over > .compute-status {
    max-inline-size: 100%;
    pointer-events: auto;
}
/* X-DS pass 12 · DS-F14-C1 — the load error on the stage's own frame: the
   empty stage's title and lede measures, the diagnosis under them, and one
   centred action group (a column since pass 14). */
.stage-error {
    text-align: center;
}
.stage-error-lede {
    margin: 0;
    max-inline-size: 52ch;
    text-wrap: pretty;
}
/* X-DS pass 14 · DS-F16-C5: one action grammar for the stage's two states —
   the drop zone's centred column (primary, then the second path beneath on
   the zone's gap), both primaries on the page-action rung (md), both second
   paths on glass's link rung at sm (F2R · DS-F2R-C4). */
.stage-error-actions {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
}
/* FORTY-FIRST F: the busy mark spans the stage and paints nothing. */
.stage-status {
    position: absolute;
    inset: 0;
    pointer-events: none;
}
/* The drop target arrives and leaves on a fade (the leave the quicker half). */
.stage-fade-enter-active {
    transition: opacity var(--duration-fast) var(--ease-standard);
}
.stage-fade-leave-active {
    transition: opacity 0.12s var(--ease-standard);
}
.stage-fade-enter-from,
.stage-fade-leave-to {
    opacity: 0;
}

/* ── X.F.W13.c — the sidebar arrives with content ──
   The producer's aside is always in the Configurator's DOM (8.0.0; also at glass
   src 10.0.1), so the host owns its column: with no image the aside takes no box
   and its band closes to zero, and the stage fills the full width. When an image
   lands the band opens on the glass panel spring while the content translates in
   on the same pair; it leaves on the panel exit clock. Motion only from the glass
   motion tokens; under reduced motion none of it moves. */
:deep(.viz-configurator > [data-slot="configurator"]) {
    transition:
        grid-template-columns var(--spring-panel-duration) var(--spring-panel),
        gap var(--spring-panel-duration) var(--spring-panel);
}
/* X.F.W14V.s2 — with the aside closed the detached gap closes with its band
   (glass's `--configurator-detached-gap`), so the stage card fills the studio. */
[data-sidebar="none"] > :deep(.viz-configurator) {
    --configurator-aside-min: 0px;
    --configurator-aside-max: 0px;
    --configurator-detached-gap: 0px;
}
[data-sidebar="none"] > :deep(.viz-configurator > [data-slot="configurator"] > .configurator-aside) {
    display: none;
}
/* LAST-TEN F-10: the reserved column holds its width with its card unseen;
   the card fades in with its content when the image lands. The sheet form
   stacks the aside under the stage, so there it takes no box until then. */
:deep(.viz-configurator > [data-slot="configurator"] > .configurator-aside) {
    transition: opacity var(--spring-panel-duration) var(--ease-out);
}
[data-sidebar="reserved"] > :deep(.viz-configurator > [data-slot="configurator"] > .configurator-aside) {
    opacity: 0;
}
.viz-workspace[data-form="sheet"] [data-sidebar="reserved"] > :deep(.viz-configurator > [data-slot="configurator"] > .configurator-aside) {
    display: none;
}
.viz-sidebar-enter-active {
    transition: opacity var(--spring-panel-duration) var(--ease-out),
                transform var(--spring-panel-duration) var(--spring-panel);
}
.viz-sidebar-leave-active {
    transition: opacity var(--spring-panel-exit-duration) var(--ease-in),
                transform var(--spring-panel-exit-duration) var(--ease-in);
}
.viz-sidebar-enter-from,
.viz-sidebar-leave-to {
    opacity: 0;
    transform: translateX(var(--enter-overlay-slide, 0.5rem));
}
/* Reduced motion: the column opens on a short tween, not its spring, and the
   content fades rather than cutting in or out (owner law: a fade, never a cut). */
@media (prefers-reduced-motion: reduce) {
    :deep(.viz-configurator > [data-slot="configurator"]) {
        transition-duration: var(--duration-fast);
        transition-timing-function: var(--ease-standard);
    }
    .viz-sidebar-enter-active,
    .viz-sidebar-leave-active {
        transition: opacity var(--duration-fast) var(--ease-out);
    }
    .viz-sidebar-enter-from,
    .viz-sidebar-leave-to {
        opacity: 0;
        transform: none;
    }
}

/* ── Mobile ── */
@media (max-width: 900px) {
    .controls-overlay { left: 0.5rem; right: 0.5rem; }
}
</style>
