# U2 Load Test Findings: the Hook Script's Time Limit

Evidence for U2's design, measured 2026-12-16 on Morgan's laptop (Apple M4, 10 cores, Node 24.4.1). No application code changed.

**Method.** Copies of `resources/pi-hook.mjs` each sent 40 events to a small test server, while 0, 10, 20 or 40 other processes kept the CPU busy. `fetch` is today's script with different limits. `socket` is a trial version that sends the same request over a plain socket and exits once it is handed to macOS, without waiting for Pi's reply.

| Script | Limit | Lost, 0 to 20 busy | Lost, 40 busy | Total time p50 / p95 / max, 40 busy |
|---|---|---|---|---|
| fetch (today) | 75 ms | 0 | 28 of 40 | 258 / 442 / 467 ms |
| fetch | 100 ms | 0 | 29 of 40 | 265 / 483 / 501 ms |
| fetch | 125 ms | 0 | 28 of 40 | 278 / 423 / 436 ms |
| fetch | 150 ms | 0 | 22 of 40 | 299 / 448 / 533 ms |
| socket | 75 ms | 0 | 1 of 40 | 77 / 280 / 312 ms |
| socket | 100 ms | 0 | 2 of 40 | 84 / 180 / 209 ms |

With 20 busy processes, the total time was p50 79 ms and max 136 ms for today's script, and p50 49 ms and max 67 ms for socket at 75 ms.

**What this shows**
- The failure is reproduced, but only at 40 busy processes (four per core).
- A longer limit barely helps. With a 2-second limit, the script's own work took a median of 244 ms at 40 busy, more than US-07's whole 200 ms.
- Sending over a plain socket fixes most of it and is faster at every load.
- No version keeps every run under 200 ms at 40 busy, because starting Node alone took up to 144 ms at p95. The limit can't control that part.

**Not tested yet**
- The trial version against Pi's real hook server, which hands an event on only after its reply is finished. It must still do so when the script has already gone.
- A Pi that accepts the connection but is too busy to read.
- The plugin's copy, `plugin/hooks/pi-hook.mjs`, which needs the same change.
