import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";
import { copyFileSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import latexPaperPlugin from "@mkbabb/latex-paper/vite";

/**
 * `public/assets` links the repository's whole `assets/` tree, which also holds
 * the contour test photographs (`assets/portraits/`). The SPA serves none of
 * them, and they are people's photos, so the built site never carries them:
 * the same rule `.dockerignore` already states for the image's build.
 */
function withoutPhotographs(): Plugin {
    let outDir = "";
    return {
        name: "fourier:without-photographs",
        apply: "build",
        configResolved(config) {
            outDir = resolve(config.root, config.build.outDir);
        },
        closeBundle() {
            rmSync(join(outDir, "assets", "portraits"), { recursive: true, force: true });
        },
    };
}

/**
 * The build writes `404.html` (the shell). With it, Pages answers a path the
 * build does not hold, and that `_redirects` does not name as a route, with
 * 404 and no long cache, not with the shell as 200: a missing `/app/*` file
 * is never cached as HTML. An unknown page still gets the shell, whose router
 * renders the not-found card.
 */
function notFoundPage(): Plugin {
    let outDir = "";
    return {
        name: "fourier:not-found-page",
        apply: "build",
        configResolved(config) {
            outDir = resolve(config.root, config.build.outDir);
        },
        closeBundle() {
            copyFileSync(join(outDir, "index.html"), join(outDir, "404.html"));
        },
    };
}

/** The document's first paint holds the fourier mark (index.html): the component's own drawing, so there is one. */
function bootMark(): Plugin {
    const component = fileURLToPath(new URL("./src/components/layout/FourierMark.vue", import.meta.url));
    return {
        name: "fourier:boot-mark",
        transformIndexHtml(html) {
            const svg = readFileSync(component, "utf8").match(/<svg[^]*?<\/svg>/)?.[0];
            if (!svg || !html.includes("<!--fourier-mark-->")) throw new Error("boot-mark: no mark, or no seat for it");
            return html.replace("<!--fourier-mark-->", svg.replace('class="fourier-mark"', 'class="boot-mark"'));
        },
    };
}

/**
 * Each page's own code and styles, asked for by the document itself. A route is
 * a dynamic import, so its files were first named by the entry script: a phone
 * fetched the document, then the entry, and only then the page, one round trip
 * after the other with the screen empty. The build knows every route's files,
 * so the head carries them by the address's first segment and asks for the
 * current one's beside the entry. The import that follows finds them there.
 */
const ROUTE_VIEWS: Record<string, string> = {
    paper: "components/paper/PaperView.vue",
    visualize: "components/visualization/VisualizationView.vue",
    w: "components/visualization/VisualizationView.vue",
    v: "components/visualization/VisualizationView.vue",
    s: "components/visualization/VisualizationView.vue",
    gallery: "components/gallery/GalleryView.vue",
    equation: "components/equation/EquationView.vue",
    morph: "components/morph/FourierMorphDemo.vue",
};
/** The bare address opens Home (`HOME_PATH`, router/routes.ts). */
const HOME_VIEW = "paper";

/** Pages whose first screen sets italic text: without the face in hand, its lines wrap again as it arrives. */
const ITALIC_VIEWS = new Set(["paper", "equation"]);

function routePreloads(): Plugin {
    let base = "/";
    return {
        name: "fourier:route-preloads",
        apply: "build",
        configResolved(config) {
            base = config.base;
        },
        transformIndexHtml: {
            order: "post",
            handler(html, { bundle, chunk: entry }) {
                if (!bundle || !entry) return html;
                const chunks = Object.values(bundle).filter((o) => o.type === "chunk");
                const byFile = new Map(chunks.map((c) => [c.fileName, c]));
                /** A chunk's static imports and itself, with the styles each brings. */
                const filesOf = (file: string, seen = new Set<string>()): Set<string> => {
                    const chunk = byFile.get(file);
                    if (!chunk || seen.has(file)) return seen;
                    seen.add(file);
                    for (const css of chunk.viteMetadata?.importedCss ?? []) seen.add(css);
                    for (const next of chunk.imports) filesOf(next, seen);
                    return seen;
                };
                const eager = filesOf(entry.fileName);
                const italic = Object.keys(bundle).find((f) => /\/cmunti-latin-[^/]*\.woff2$/.test(f));
                if (!italic) throw new Error("route-preloads: the bundle has no italic face");
                const files: string[] = [];
                const routes = Object.fromEntries(
                    Object.entries(ROUTE_VIEWS).map(([segment, view]) => {
                        const chunk = chunks.find((c) => c.moduleIds.some((id) => id.endsWith(`/src/${view}`)));
                        if (!chunk) throw new Error(`route-preloads: no chunk holds ${view} (/${segment})`);
                        return [
                            segment,
                            [...filesOf(chunk.fileName), ...(ITALIC_VIEWS.has(segment) ? [italic] : [])]
                                .filter((f) => !eager.has(f))
                                .map((f) => (files.includes(f) ? files.indexOf(f) : files.push(f) - 1)),
                        ];
                    }),
                );
                // `crossorigin` as Vite's own loader sets it, or the file is fetched twice.
                const script =
                    `(function(){var f=${JSON.stringify(files)},r=${JSON.stringify(routes)},b=${JSON.stringify(base)};` +
                    `(r[location.pathname.slice(b.length).split("/")[0]||${JSON.stringify(HOME_VIEW)}]||[]).forEach(function(i){` +
                    `var l=document.createElement("link"),a=/\\.css$/.test(f[i])?"style":/\\.woff2$/.test(f[i])?"font":"";` +
                    `l.rel=a?"preload":"modulepreload";if(a)l.as=a;l.crossOrigin="";l.href=b+f[i];document.head.appendChild(l)})})()`;
                // Before the entry's own tags: a script after a stylesheet waits for it.
                const at = html.search(/[ \t]*<script type="module"/);
                if (at < 0) throw new Error("route-preloads: the document has no entry script");
                return `${html.slice(0, at)}<script>${script}</script>\n${html.slice(at)}`;
            },
        },
    };
}

export default defineConfig({
    plugins: [
        latexPaperPlugin({
            texPath: "../paper/fourier_paper.tex",
            callouts: {
                applications: {
                    text: "Upload an image and watch epicycles trace its contour",
                    link: "/visualize",
                },
                "image-reconstruction-via-epicycles": {
                    text: "Try the epicycle reconstruction yourself",
                    link: "/visualize",
                },
            },
        }),
        vue(),
        withoutPhotographs(),
        notFoundPage(),
        bootMark(),
        routePreloads(),
    ],
    base: process.env.VITE_BASE_URL || "/",
    resolve: {
        // Cross-repo dev-resolution contract-v2 (docs/precepts/cross-repo-dev-resolution.md §2.2):
        // the `development` condition is STRUCK; consumers resolve `dist/` via the
        // bare specifier through each sibling's `exports` map, dev and prod alike.
        // No `@mkbabb/*` `dist/`-path `resolve.alias` (forbidden by §2.4).
        alias: {
            "@": fileURLToPath(new URL("./src", import.meta.url)),
        },
    },
    css: {
        postcss: {
            plugins: [(await import("@tailwindcss/postcss")).default],
        },
    },
    appType: "spa",
    build: {
        // The built files' own directory, apart from `/assets/*`: that is the
        // repository's pictures, served under the names they have there. A file
        // here is named by its content and never changes, so `public/_headers`
        // lets a browser keep it for good; a picture may be redrawn in place.
        assetsDir: "app",
        // A face is a file, never text in a stylesheet: inlined, KaTeX's small
        // sizes were sent with every page that draws math, used or not.
        assetsInlineLimit: (file) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined),
        // E.W7 T-P1 — manualChunks bundle split. Pre-W7 the index chunk was
        // 854 kB (warned by Vite). A named vendor chunk is only ever for a
        // cluster EVERY route loads (it is cached apart from the app code):
        //   - vendor-vue:    Vue/Pinia/vue-router/vueuse — long-lived; cache-friendly.
        //   - vendor-math:   value.js colour maths (`lib/colors.ts`, run at boot).
        //   - vendor-keyframes: animation runtime.
        //   - <route>:       Vite's built-in route-level chunking handles the rest.
        //
        // X·OD19 ALL (owner, 2026-10-19: "All loading times for all apps needs
        // to be improved, every page") — a weld of a lazy dependency into an
        // eager chunk makes every route pay for it, so three welds are struck:
        //   - `katex` (258 kB) rode `vendor-math`, which boot needs, so every
        //     route parsed it; it now rides the chunk its consumers share
        //     (/paper, /equation, the visualizer's notation).
        //   - `vendor-ui` (glass-ui + reka-ui + lucide, 369 kB) put every
        //     component any route uses on the boot path (DataTable, Dialog,
        //     the paper's and the admin's controls); Rollup now places each
        //     where it is imported — the shell's own in the entry, a route's in
        //     its chunk, a shared set in a shared chunk.
        //   - `vendor-paper` named the packages' bare `"."` entries, which the
        //     app never imports (it imports `@mkbabb/latex-paper/vue`), so it
        //     built an EMPTY chunk that /paper fetched for nothing; the paper
        //     cluster rides PaperView's chunk, the one route that loads it.
        //
        // F.W1 — value.js 4.0.0 publishes NO `"."` export, so its cluster is
        // named by the subpaths this repo imports. A bare `@mkbabb/value.js` id
        // here resolves to nothing and would silently drop the split.
        rollupOptions: {
            output: {
                manualChunks: {
                    "vendor-vue": ["vue", "vue-router", "pinia", "@vueuse/core"],
                    // `./easing` is deliberately NOT named here (FR-AH-7): the
                    // persistent header reaches it through DarkModeToggle →
                    // useFourierMorph → lib/easings, so welding it to katex is
                    // what made a 348 kB math cluster eager. The easing curves
                    // ride the chunk of whoever imports them; so does katex
                    // (X·OD19 ALL, above).
                    // X·F F-D11: `./color` alone. At value.js 4.2.0 `./css` is
                    // the whole CSS grammar, and naming it here welded it into
                    // this eager chunk (od19 cold JS +56..+105 KB on every
                    // route); fourier's colours read `parseCssColor` from
                    // `./color` now, and nothing on the boot path needs `./css`.
                    "vendor-math": ["@mkbabb/value.js/color"],
                    "vendor-keyframes": ["@mkbabb/keyframes.js"],
                },
            },
        },
    },
    server: {
        port: 3000,
        // Under contract-v2 the sibling-`src/` `fs.allow` widening is STRUCK
        // (docs/precepts/cross-repo-dev-resolution.md §2.2). Consumers resolve
        // sibling `dist/` via the `file:` symlink inside node_modules — already
        // inside Vite's default allow-list.
        proxy: {
            "/api": {
                target: process.env.VITE_PROXY_API || "http://localhost:8000",
                changeOrigin: true,
            },
        },
    },
});
