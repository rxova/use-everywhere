// @vitest-environment happy-dom
// Needs `document` and lifecycle events: half of what a bus must let go of is
// the listeners it put on the window.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBus } from "../bus.js";
import type { BusWire } from "../bus.types.js";
import { MemoryHub } from "../transport/memory-hub.js";
import type { Transport } from "../transport/transport.types.js";

/** A transport that records how it is used, so teardown is observable from outside. */
function spyTransport() {
  const posted: BusWire[] = [];
  const unsubscribe = vi.fn();
  const close = vi.fn();
  const transport: Transport = {
    post: (wire) => void posted.push(wire as BusWire),
    subscribe: () => unsubscribe,
    close,
  };
  return { transport, posted, unsubscribe, close };
}

const LIFECYCLE = ["pagehide", "pageshow", "visibilitychange"];

describe("what a bus lets go of on its last release", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("unsubscribes from the transport and closes it", () => {
    const { transport, unsubscribe, close } = spyTransport();
    const bus = getBus("bt-transport", { transport: () => transport });
    expect(unsubscribe).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();

    bus.release();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("puts nothing on the transport after its bye", () => {
    const { transport, posted } = spyTransport();
    const bus = getBus("bt-post", { transport: () => transport });
    bus.release();
    expect(posted[posted.length - 1]).toMatchObject({ scope: "presence", type: "bye" });
    const before = posted.length;

    bus.post({ v: 1, scope: "presence", type: "ping", clientId: bus.clientId, kind: bus.kind });

    // A real BroadcastChannel throws InvalidStateError when posted to after close.
    expect(posted).toHaveLength(before);
  });

  it("stops the heartbeat timer", () => {
    const { transport } = spyTransport();
    const bus = getBus("bt-timer", { transport: () => transport });
    expect(vi.getTimerCount()).toBe(1);

    bus.release();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("removes exactly the lifecycle listeners it added", () => {
    const added = vi.spyOn(globalThis, "addEventListener");
    const removed = vi.spyOn(globalThis, "removeEventListener");
    const { transport } = spyTransport();
    const bus = getBus("bt-listeners", { transport: () => transport });
    const pairs = added.mock.calls.map(([type, fn]) => [type, fn]);
    expect(pairs.map(([type]) => type)).toEqual(LIFECYCLE);

    bus.release();

    // Same function, not just same event: removing a different one is a leak.
    expect(removed.mock.calls.map(([type, fn]) => [type, fn])).toEqual(pairs);
  });
});

describe("what a live bus does and does not react to", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stops calling a listener that unsubscribed while the bus lives on", async () => {
    const hub = new MemoryHub();
    const bus = getBus("bt-unsub", { transport: () => hub.connect() });
    const rogue = hub.connect();
    const ping = () =>
      rogue.post({ v: 1, scope: "presence", type: "ping", clientId: "other", kind: "tab" });
    const heard = vi.fn();
    const off = bus.subscribe(heard);
    ping();
    await vi.advanceTimersByTimeAsync(0);
    expect(heard).toHaveBeenCalledTimes(1);

    off();
    ping();
    await vi.advanceTimersByTimeAsync(0);

    expect(heard).toHaveBeenCalledTimes(1);
    bus.release();
    rogue.close();
  });

  it("answers a presence hello with a ping, but not a store's hello", async () => {
    const hub = new MemoryHub();
    const bus = getBus("bt-hello", { transport: () => hub.connect() });
    const rogue = hub.connect();
    const pings: BusWire[] = [];
    rogue.subscribe((data) => {
      const wire = data as BusWire;
      if (wire.scope === "presence" && wire.type === "ping") pings.push(wire);
    });

    // A joining store says hello too, on the state scope. Answering that as
    // well would double the traffic of every join.
    rogue.post({ v: 1, scope: "state", type: "hello", clientId: "joiner", kind: "tab" });
    await vi.advanceTimersByTimeAsync(0);
    expect(pings).toHaveLength(0);

    rogue.post({ v: 1, scope: "presence", type: "hello", clientId: "joiner", kind: "tab" });
    await vi.advanceTimersByTimeAsync(0);
    expect(pings).toHaveLength(1);

    bus.release();
    rogue.close();
  });
});
