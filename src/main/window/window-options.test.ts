import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../../shared/config";
import { contentSecurityPolicy, drawsOwnWindowControls, injectContentSecurityPolicy, isAllowedNavigation, mainWindowOptions } from "./window-options";

describe("mainWindowOptions", () => {
  const options = mainWindowOptions({ preloadPath: "/app/.vite/build/preload.cjs", config: CONFIG });

  it("isolates and sandboxes the window, with no Node in it (NFR-5.1)", () => {
    expect(options.webPreferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      preload: "/app/.vite/build/preload.cjs",
    });
  });

  it("is a normal movable window that doesn't steal focus or float on top (FR-3.4)", () => {
    expect(options.alwaysOnTop ?? false).toBe(false);
    expect(options.movable ?? true).toBe(true);
    expect(options.title).toBe(CONFIG.window.title);
  });

  it("has no OS title bar on macOS: the native buttons sit inside Pi's top bar (frameless requirement)", () => {
    const mac = mainWindowOptions({ preloadPath: "/p.cjs", config: CONFIG, platform: "darwin" });
    expect(mac.titleBarStyle).toBe("hiddenInset");
    expect(mac.trafficLightPosition).toEqual(CONFIG.window.trafficLightPosition);
    expect(mac.frame ?? true).toBe(true);
  });

  it("is frameless on other platforms, where the window draws its own buttons", () => {
    for (const platform of ["linux", "win32"] as const) {
      const options = mainWindowOptions({ preloadPath: "/p.cjs", config: CONFIG, platform });
      expect(options.frame).toBe(false);
      expect(options.titleBarStyle).toBeUndefined();
    }
    expect(drawsOwnWindowControls("linux")).toBe(true);
    expect(drawsOwnWindowControls("darwin")).toBe(false);
  });

  it("keeps the security settings whatever the platform", () => {
    for (const platform of ["darwin", "linux", "win32"] as const) {
      expect(mainWindowOptions({ preloadPath: "/p.cjs", config: CONFIG, platform }).webPreferences).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false });
    }
  });

  it("takes its size and background from config", () => {
    expect(options).toMatchObject({
      width: CONFIG.window.width,
      height: CONFIG.window.height,
      minWidth: CONFIG.window.minWidth,
      minHeight: CONFIG.window.minHeight,
      backgroundColor: CONFIG.window.backgroundColor,
    });
  });
});

describe("contentSecurityPolicy", () => {
  const production = contentSecurityPolicy(CONFIG, { devServer: false });
  const development = contentSecurityPolicy(CONFIG, { devServer: true });

  it("starts from default-src 'self'", () => {
    expect(production).toMatch(/(^|; )default-src 'self'(;|$)/);
  });

  it("allows no remote origin, no inline script and no eval in the packaged window", () => {
    expect(production).not.toMatch(/https?:/);
    expect(production).not.toMatch(/'unsafe-inline'|'unsafe-eval'|\*/);
    expect(production).toMatch(/script-src 'self'(;|$)/);
    expect(production).toMatch(/object-src 'none'/);
  });

  it("adds only the dev server's socket and injected styles while `npm start` serves the window", () => {
    expect(development).toMatch(/connect-src 'self' ws:\/\/localhost:\*/);
    expect(development).toMatch(/style-src 'self' 'unsafe-inline'/);
    expect(development).not.toMatch(/'unsafe-eval'/);
    expect(development).toMatch(/script-src 'self'(;|$)/);
  });

  it("relaxes nothing else in the dev-server policy `npm start` uses (`npm run demo` runs the strict one)", () => {
    const parse = (policy: string) => new Map(policy.split("; ").map((d) => [d.split(" ")[0] ?? "", d.split(" ").slice(1)] as const));
    const strict = parse(production);
    const dev = parse(development);
    const added = [...dev.entries()].flatMap(([name, values]) => values.filter((v) => !(strict.get(name) ?? []).includes(v)).map((v) => `${name} ${v}`));
    expect(added.sort()).toEqual(["connect-src ws://localhost:*", "style-src 'unsafe-inline'"]);
    expect([...strict.keys()].every((name) => dev.has(name))).toBe(true);
  });
});

describe("isAllowedNavigation", () => {
  it("allows a reload of the app's own page", () => {
    expect(isAllowedNavigation("http://localhost:5173/", "http://localhost:5173/")).toBe(true);
    expect(isAllowedNavigation("file:///app/index.html#feed", "file:///app/index.html")).toBe(true);
  });

  it("blocks any other page, origin or scheme", () => {
    expect(isAllowedNavigation("https://example.com/", "http://localhost:5173/")).toBe(false);
    expect(isAllowedNavigation("http://localhost:5173/other.html", "http://localhost:5173/")).toBe(false);
    expect(isAllowedNavigation("file:///etc/passwd", "file:///app/index.html")).toBe(false);
    expect(isAllowedNavigation("javascript:alert(1)", "file:///app/index.html")).toBe(false);
  });

  it("blocks a URL it can't parse", () => {
    expect(isAllowedNavigation("not a url", "file:///app/index.html")).toBe(false);
  });
});

describe("injectContentSecurityPolicy", () => {
  it("puts the policy into the page's CSP meta tag", () => {
    const html = '<head><meta http-equiv="Content-Security-Policy" content="%PI_CSP%" /></head>';
    expect(injectContentSecurityPolicy(html, "default-src 'self'")).toBe(
      '<head><meta http-equiv="Content-Security-Policy" content="default-src &#39;self&#39;" /></head>',
    );
  });

  it("refuses a page without the placeholder, so the window can never ship without a CSP", () => {
    expect(() => injectContentSecurityPolicy("<head></head>", "default-src 'self'")).toThrow(/%PI_CSP%/);
  });

  it("is what the real index.html uses", () => {
    const html = readFileSync("index.html", "utf8");
    const out = injectContentSecurityPolicy(html, contentSecurityPolicy(CONFIG, { devServer: false }));
    expect(out).toContain('http-equiv="Content-Security-Policy"');
    expect(out).not.toContain("%PI_CSP%");
  });
});
