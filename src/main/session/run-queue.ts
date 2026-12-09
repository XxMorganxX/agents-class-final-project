/**
 * The run queue (services.md S1, Q8 A): at most one agent run at a time.
 *
 * - Items that can merge (Builder activity) wait in one slot; a new one merges into it while a run
 *   is busy, so a burst of Claude's edits becomes one trigger.
 * - Items that can't merge (student responses, End session) wait in order and always go before
 *   the merged Builder activity, so a student never waits behind Claude's edits (analysis 7).
 * - A run that throws doesn't stop the queue.
 *
 * Generic over the item (D-63): C9's items carry the trigger plus what the run needs (when it
 * arrived, which card a follow-up belongs to), not only the bare Trigger the design names.
 */
export interface RunQueueDeps<T> {
  run(item: T): Promise<void>;
  mergeable(item: T): boolean;
  /** Merges `next` into the waiting `current` (both mergeable). */
  merge(current: T, next: T): T;
  /** Called whenever `waiting` or `busy` changes (the window's "n waiting" and "preparing"). */
  onChange?(): void;
}

export class RunQueue<T> {
  private readonly ordered: T[] = [];
  private merged: T | undefined;
  private running = false;
  private idleWaiters: (() => void)[] = [];

  constructor(private readonly deps: RunQueueDeps<T>) {}

  enqueue(item: T): void {
    if (this.deps.mergeable(item)) this.merged = this.merged === undefined ? item : this.deps.merge(this.merged, item);
    else this.ordered.push(item);
    this.changed();
    if (!this.running) {
      this.running = true;
      queueMicrotask(() => void this.drain());
    }
  }

  /** Drops waiting items that match (End session drops pending Builder activity). The running item is untouched. */
  clear(matches: (item: T) => boolean): void {
    for (let i = this.ordered.length - 1; i >= 0; i--) if (matches(this.ordered[i] as T)) this.ordered.splice(i, 1);
    if (this.merged !== undefined && matches(this.merged)) this.merged = undefined;
    this.changed();
  }

  get waiting(): number {
    return this.ordered.length + (this.merged === undefined ? 0 : 1);
  }

  get busy(): boolean {
    return this.running;
  }

  /** Resolves once nothing is running or waiting. */
  onIdle(): Promise<void> {
    if (!this.running && this.waiting === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private next(): T | undefined {
    if (this.ordered.length > 0) return this.ordered.shift();
    const merged = this.merged;
    this.merged = undefined;
    return merged;
  }

  private async drain(): Promise<void> {
    for (let item = this.next(); item !== undefined; item = this.next()) {
      this.changed();
      try {
        await this.deps.run(item);
      } catch {
        // A failed run must not stop later ones (NFR-3.2); the runner logs its own failures.
      }
    }
    this.running = false;
    this.changed();
    // A status listener may have queued another item and started a new loop; that loop resolves the waiters.
    if (this.running) return;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  private changed(): void {
    try {
      this.deps.onChange?.();
    } catch {
      // A status listener can't break the queue.
    }
  }
}
