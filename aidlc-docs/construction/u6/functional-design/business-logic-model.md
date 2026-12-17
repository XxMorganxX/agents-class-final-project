# Business Logic Model: U6 Desktop Shell and UI

## A message from the window (changed log)

1. Check its shape.
2. If it is wrong, refuse it and log its name, if known, and the field that failed.
3. Otherwise pass it on and return the answer.

## The old name

A test reads the text of the window, the messages, the plugin and the launcher, and fails if "Pi" is still shown as the app's name. It allows the names in NAM-2.

## Testable properties (PBT-01, advisory)

| Property | Kind |
|---|---|
| Any value sent as a message is either a known message or refused, and never crashes the app | Invariant (PBT-03), existing |
| Whatever a refused message holds, the log gets only a known name and field (**new**) | Invariant (PBT-03) |
| Every status survives being sent to the window | Round trip (PBT-02), existing, with the new name added |
