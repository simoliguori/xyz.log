import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";
import { resolve } from "node:path";

const here = fileURLToPath(new URL(".", import.meta.url));

// Vite serves the widget frontend. The shared core is imported from its TS
// sources via an alias, so no separate package build step is needed.
export default defineConfig({
	root: ".",
	clearScreen: false,
	resolve: {
		alias: {
			"@xyzlog/core": fileURLToPath(
				new URL("../../packages/core/src/index.ts", import.meta.url)
			),
		},
	},
	server: {
		port: 5177,
		strictPort: true,
	},
	build: {
		target: "es2021",
		outDir: "dist",
		emptyOutDir: true,
		rollupOptions: {
			// the main window (index.html) and the docked bad-habits strip
			// (strip.html) are two entry points of the same frontend bundle
			input: {
				main: resolve(here, "index.html"),
				strip: resolve(here, "strip.html"),
				// the settings, in a window of their own (desktop)
				settings: resolve(here, "settings.html"),
			},
		},
	},
});
