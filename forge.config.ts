import { VitePlugin } from "@electron-forge/plugin-vite";
import type { ForgeConfig } from "@electron-forge/shared-types";

// Pi runs from source (`npm start`) or as an installed Mac app (`npm run install:mac`, which runs
// `electron-forge package` and copies out/Pi-darwin-<arch>/Pi.app to Applications).
//
// The Vite plugin would pack only `.vite/`. An installed Pi also needs:
// - `node_modules/`: the pi SDK stays out of the Vite bundle (dynamic import, wasm deps), so the
//   packaged app loads it from here. Electron Packager prunes dev dependencies.
// - `resources/`: the demo repo (demo mode) and the hook script.
const KEEP = ["/.vite", "/resources", "/node_modules", "/package.json"];

const config: ForgeConfig = {
  packagerConfig: {
    name: "Pi",
    executableName: "Pi",
    appBundleId: "dev.pi-sidecar.app",
    appCategoryType: "public.app-category.education",
    // wasm and the resources folder are read as real files (the demo repo is a working folder).
    asar: { unpack: "**/*.wasm", unpackDir: "resources" },
    ignore: (file: string) => file !== "" && !KEEP.some((kept) => file === kept || file.startsWith(`${kept}/`)),
    prune: true,
  },
  rebuildConfig: {},
  makers: [],
  plugins: [
    new VitePlugin({
      build: [
        { entry: "src/main/electron-main.ts", config: "vite.main.config.ts", target: "main" },
        { entry: "src/preload/preload.ts", config: "vite.preload.config.ts", target: "preload" },
      ],
      renderer: [{ name: "main_window", config: "vite.renderer.config.ts" }],
    }),
  ],
};

export default config;
