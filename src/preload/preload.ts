/**
 * C19 Preload API: exposes `window.pi` through contextBridge, and nothing else (NFR-5.2). It never
 * exposes `ipcRenderer`, Node or any key. Runs sandboxed (`sandbox: true`).
 */
import { contextBridge, ipcRenderer } from "electron";
import { drawsOwnWindowControls } from "../shared/window-chrome";
import { createPiApi } from "./pi-api";

contextBridge.exposeInMainWorld("pi", createPiApi(ipcRenderer, drawsOwnWindowControls(process.platform)));
