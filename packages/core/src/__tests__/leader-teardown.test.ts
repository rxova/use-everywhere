// @vitest-environment happy-dom
// Needs `document` and lifecycle events for the listeners the election attaches.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLeader } from "../leader.js";
import { MemoryHub } from "../transport/memory-hub.js";

describe("what the heartbeat election lets go of on close", () => {
  let hub: MemoryHub;
  beforeEach(() => {
    vi.useFakeTimers();
    hub = new MemoryHub();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const build = (name: string) =>
    createLeader(name, { strategy: "heartbeat", transport: () => hub.connect() });

  it("leaves no timer running, whether it was leading or still waiting", async () => {
    const waiting = build("lt-waiting");
    waiting.close();
    expect(vi.getTimerCount()).toBe(0);

    const leading = build("lt-leading");
    await vi.advanceTimersByTimeAsync(1000);
    expect(leading.getSnapshot().isLeader).toBe(true);
    leading.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("removes every lifecycle listener that was added", () => {
    const added = vi.spyOn(globalThis, "addEventListener");
    const removed = vi.spyOn(globalThis, "removeEventListener");
    const leader = build("lt-listeners");
    const pairs = added.mock.calls.map(([type, fn]) => [type, fn]);
    // The bus's three plus the election's own two.
    expect(pairs).toHaveLength(5);

    leader.close();

    const gone = removed.mock.calls.map(([type, fn]) => [type, fn]);
    expect(gone).toHaveLength(5);
    expect(gone).toEqual(expect.arrayContaining(pairs));
  });
});
