import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BusWire } from "../bus.types.js";
import { createPresence } from "../presence.js";
import { MemoryHub } from "../transport/memory-hub.js";

/** Which wires may touch the roster, when it is swept, and what close() lets go of. */
describe("presence", () => {
  let hub: MemoryHub;
  beforeEach(() => {
    vi.useFakeTimers();
    hub = new MemoryHub();
  });
  afterEach(() => vi.useRealTimers());

  const flush = () => vi.advanceTimersByTimeAsync(0);
  const ghost = { v: 1, clientId: "ghost", kind: "tab" } as const;

  it("keeps a peer that sends an application message named bye", async () => {
    const presence = createPresence("pt-bye", { transport: () => hub.connect() });
    const peer = hub.connect();
    peer.post({ ...ghost, scope: "presence", type: "hello" } satisfies BusWire);
    // Channel message types are the application's to choose, "bye" included.
    peer.post({ ...ghost, scope: "event", type: "bye", payload: null, msgId: "m1" });
    await flush();

    expect(presence.getPeers().map((p) => p.id)).toEqual(["ghost"]);

    presence.close();
    peer.close();
  });

  it("takes metadata from presence wires only", async () => {
    const presence = createPresence("pt-scope", { transport: () => hub.connect() });
    const peer = hub.connect();
    peer.post({
      ...ghost,
      scope: "presence",
      type: "hello",
      metadata: { display: "Ada" },
    } satisfies BusWire);
    peer.post({
      ...ghost,
      scope: "event",
      type: "note",
      payload: null,
      msgId: "m1",
      metadata: { display: "not presence" },
    });
    await flush();

    expect(presence.getPeers()[0]?.metadata).toEqual({ display: "Ada" });

    presence.close();
    peer.close();
  });

  it("announces no metadata key when it has none", async () => {
    const seen: BusWire[] = [];
    const wire = hub.connect();
    wire.subscribe((data) => seen.push(data as BusWire));
    const presence = createPresence("pt-key", { transport: () => hub.connect() });
    await flush();

    const hellos = seen.filter((w) => w.type === "hello");
    expect(hellos.length).toBeGreaterThan(0);
    for (const hello of hellos) expect("metadata" in hello).toBe(false);

    presence.close();
    wire.close();
  });

  it("sweeps at half the probe grace under the default timings", async () => {
    const presence = createPresence("pt-cadence", { transport: () => hub.connect() });
    hub.connect().post({ ...ghost, scope: "presence", type: "hello" } satisfies BusWire);
    await flush();

    // Swept every 500ms: silent past 5000 is first seen at 5500, and the 1000ms
    // grace is up at 6500. A faster sweep would drop the peer sooner.
    await vi.advanceTimersByTimeAsync(6400);
    expect(presence.getPeers()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(presence.getPeers()).toHaveLength(0);

    presence.close();
  });

  it("leaves no timer running after close", () => {
    const presence = createPresence("pt-timer", { transport: () => hub.connect() });
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    presence.close();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("notifies nobody once closed, even if metadata is set afterwards", () => {
    const presence = createPresence("pt-closed", { transport: () => hub.connect() });
    const listener = vi.fn();
    presence.subscribe(listener);
    presence.setMetadata({ display: "before" });
    expect(listener).toHaveBeenCalledTimes(1);

    presence.close();
    presence.setMetadata({ display: "after" });

    expect(listener).toHaveBeenCalledTimes(1);
  });
});
