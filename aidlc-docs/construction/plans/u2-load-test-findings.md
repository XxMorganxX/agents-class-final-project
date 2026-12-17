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

# Follow-up Tests (2026-12-16, Linux)

These tests cover the first two "not tested yet" items above and the third in part. Measured on Alex's laptop (Linux under WSL2, 8 cores, Node 26.13.1), **not on a Mac**. Trial scripts ran against Pi's real hook server and intake, in a separate process. An event counts as delivered only if the server handed it on. No application code changed.

`fetch` is today's script. `socket` sends the same request and exits once the system has it. `small` is `socket` sending only the fields Pi uses.

## Busy laptop (100 events each, about 2 KB)

| Script | Limit | Lost, idle | Lost, 16 busy (2 per core) | Lost, 32 busy (4 per core) | Total time p50 at 0 / 16 / 32 busy | Runs over 200 ms at 32 busy |
|---|---|---|---|---|---|---|
| fetch (today) | 75 ms | 0 | 96 | 100 | 77 / 218 / 368 ms | 100 |
| socket | 75 ms | 0 | 0 | 0 | 34 / 121 / 208 ms | 64 |
| socket | 150 ms | 0 | 0 | 0 | 34 / 112 / 212 ms | 68 |
| small | 75 ms | 0 | 0 | 0 | 34 / 120 / 216 ms | 72 |
| small | 100 ms | 0 | 0 | 0 | 32 / 118 / 214 ms | 65 |

The p50 values are the mean of two rounds of 50. An earlier series, partly run alongside another test, included `fetch` at 150 ms: it lost 0, 9 and 111 of 120. In the same series today's script lost 2 of 120 with no added load.

## Pi too busy to read (20 events each)

Pi's main thread was blocked almost all the time, in stretches of 60, 300 or 1,000 ms. Pi was then let go, and events that arrived late still count as delivered.

| Event size | fetch, 75 ms | socket, 75 ms | small, 75 ms |
|---|---|---|---|
| 2 KB | 0 lost at every stretch | 0 lost | 0 lost |
| 100 KB | 0 lost | 0 lost | 0 lost |
| 900 KB | 15, 20 and 20 lost | 11, 20 and 20 lost | 0 lost |

Typical total time (p50) was 99 to 108 ms for `fetch` and 29 to 39 ms for `small`.

## What this adds

- The real server still hands an event on after the script has gone.
- A longer limit isn't needed with the socket script. Reading a 49 MB transcript (about 52 ms) is shorter than the shortest stretch tested.
- The socket script alone still loses very large events when Pi is busy. Sending only the fields Pi uses fixes that.
- At four busy processes per core, no script keeps every run under 200 ms. This agrees with the Mac results.

## The same event delivered twice

With the hooks installed and the `/pi:start` plugin enabled, both scripts are set to send every event. The recorded session was replayed through the real app with a fake model: sent once it started 3 model runs, sent twice it started 6. The replay waited for Pi between events, so in real use some copies may be merged. This wasn't observed with a real Claude Code session.

## Still not tested

- Any of this on a Mac, where socket buffers differ.
- The plugin's own copy with the change. The trial used the installed script's copy, which differs only in how it finds Pi.

# Final Load Test of the Real Scripts (2026-12-16, Linux)

Same laptop and method as the follow-up tests, with U2's finished code: both real scripts, each finding Pi its own way, against the changed server and intake. "Old" is the script before U2, run again for comparison. The plugin's script wasn't tested before.

## Busy laptop (100 events each, about 2 KB, 75 ms limit)

| Script | Lost, idle | Lost, 16 busy (2 per core) | Lost, 32 busy (4 per core) | Total time p50 at 0 / 16 / 32 busy | Runs over 200 ms at 0 / 16 / 32 busy |
|---|---|---|---|---|---|
| Old | 3 | 95 | 100 | 80 / 223 / 391 ms | 0 / 67 / 100 |
| Installed | 0 | 0 | 1 | 34 / 128 / 218 ms | 0 / 0 / 79 |
| Plugin | 0 | 0 | 2 | 32 / 122 / 230 ms | 0 / 0 / 84 |

## Pi too busy to read (20 events each)

Both scripts lost nothing with Pi blocked in stretches of 60, 300 or 1,000 ms, at 2 KB, 900 KB and 2 MB. Every p50 was between 32 and 48 ms.

## Reading the results

- The target in U2-N3 is met: none lost up to two busy processes per core.
- At four per core, the finished scripts lost 1 and 2 of 100. The trial versions lost none in their 100, so a few losses at that load are to be expected. Most runs there also pass 200 ms, as before.
- Every run exited with status 0 and printed nothing.
- Still not tested on a Mac.
