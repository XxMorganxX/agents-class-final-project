# Business Logic Model: U1a Project Skeleton and Contracts

## Launch

1. Validate the config. If it fails, stop with `config-invalid` and the list of problems.
2. Create Pi's app-data folder. If that fails, stop with `app-data-unavailable`.
3. Read `.env`. A missing key or unknown provider stops the launch. Demo mode needs no key.
4. Build the object graph, in this order: registry, budget, log, hook intake, tutor, session, installer, setup, hook server.
5. Start the hook server, then write the runtime file with its port and a new token. If the file can't be written, the server is stopped again.
6. Mark Pi as started. The window opens after this.

A second `start()` does nothing. `start()` after `stop()` fails with `stopped`.

## Quit

Stop the demo driver, the hook server and its runtime file, then the orchestrator, then write out the log. `stop()` can be called at any time, more than once.

## Config validation

1. Check the whole object against its schema. If anything fails, return those problems.
2. Otherwise run every rule between settings and collect all problems.
3. Return the config, or the list.

## Boundary check

`check(schema, value)` returns the value, or a list of `{ path, message }`. Missing and unknown fields are reported at their own path.

## Testable properties (PBT-01, advisory)

| Property | Kind |
|---|---|
| Every C2 schema survives encode, JSON and decode unchanged | Round trip (PBT-02) |
| `check` and `validateConfig` never throw | Invariant (PBT-03) |
| A numeric setting made negative is named by its exact path | Invariant (PBT-03) |
| Student text in an IPC request is accepted up to its limit and refused above it | Invariant (PBT-03) |
