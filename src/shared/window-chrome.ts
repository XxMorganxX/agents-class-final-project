/**
 * macOS draws its own close, minimise and expand buttons inside Pi's top bar (`hiddenInset`); on
 * other platforms the window is frameless and draws them itself (D-73). Shared, so main's window
 * options and the preload agree.
 */
export function drawsOwnWindowControls(platform: string): boolean {
  return platform !== "darwin";
}
