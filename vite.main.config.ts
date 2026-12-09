import { defineConfig } from "vite";

// The Forge Vite plugin supplies the base main-process config (CJS output, Node externals).
export default defineConfig({
  build: {
    rollupOptions: {
      // pi is ESM-only with native/wasm deps. U3 loads it with a dynamic import() inside PiTutorModel only.
      external: [/^@earendil-works\//],
    },
  },
});
