import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createChannel } from "../channel.js";
import { MemoryHub } from "../transport/memory-hub.js";

type Requests = { ping: number; config: null };
type Replies = { config: string };

/** What a question leaves behind once it is settled, and what close() silences. */
describe("channel", () => {
  let hub: MemoryHub;
  beforeEach(() => {
    vi.useFakeTimers();
    hub = new MemoryHub();
  });
  afterEach(() => vi.useRealTimers());

  const build = (name: string) =>
    createChannel<Requests, Replies>(name, { transport: () => hub.connect() });

  it("cancels the timeout of a question that was answered", async () => {
    const asker = build("ct-answered");
    const responder = build("ct-answered");
    responder.answer("config", () => "dark");
    const idle = vi.getTimerCount();

    const reply = asker.ask("config", null);
    expect(vi.getTimerCount()).toBe(idle + 1);
    await vi.advanceTimersByTimeAsync(0);

    await expect(reply).resolves.toBe("dark");
    expect(vi.getTimerCount()).toBe(idle);

    asker.close();
    responder.close();
  });

  it("cancels the timeout of a question its schema refused", async () => {
    const asker = createChannel<{ ping: number }, { ping: number }>("ct-refused", {
      transport: () => hub.connect(),
      schema: {
        ping: {
          "~standard": {
            version: 1,
            vendor: "handwritten",
            validate: () => ({ issues: [{ message: "no" }] }),
          },
        },
      },
      onInvalid: () => {},
    });
    const idle = vi.getTimerCount();

    await expect(asker.ask("ping", 1)).rejects.toThrow(/does not match its schema/);

    expect(vi.getTimerCount()).toBe(idle);
    asker.close();
  });

  it.each([
    [undefined, 5000],
    [{ timeoutMs: 50 }, 50],
  ])("says how long it waited, given %o", async (options, waited) => {
    const asker = build("ct-message");
    const assertion = expect(asker.ask("config", null, options)).rejects.toThrow(
      `within ${String(waited)}ms`,
    );
    await vi.advanceTimersByTimeAsync(waited);
    await assertion;
    asker.close();
  });

  it("does not echo to its own handlers once closed", () => {
    const channel = build("ct-echo");
    const heard = vi.fn();
    channel.on("ping", heard);
    channel.post("ping", 1, { echo: true });
    expect(heard).toHaveBeenCalledTimes(1);

    channel.close();
    channel.post("ping", 2, { echo: true });

    expect(heard).toHaveBeenCalledTimes(1);
  });
});
