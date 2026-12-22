// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useInput } from "./useInput";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  const hook = renderHook((key: string) => useInput(input, key), { initialProps: "" });
  return { input, ...hook };
}

async function advance(ms = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

it("binds before patching and changes subscriptions without closing the socket", async () => {
  const { input, rerender, unmount, result } = setup();
  await advance();
  expect(input.start).toHaveBeenCalledWith("0.0.0.0", []);
  rerender("1,63999");
  await advance();
  expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [1, 63999]);
  expect(input.stop).not.toHaveBeenCalled();
  expect(result.current.phase).toBe("Listening");
  unmount();
  await advance();
  expect(input.stop).toHaveBeenCalledOnce();
});

it("retries bind failures automatically and keeps stale replies out of a new subscription", async () => {
  const { input, result, rerender } = setup();
  input.start.mockRejectedValueOnce("private");
  await advance();
  expect(result.current.error).toContain("5568");
  expect(input.read).not.toHaveBeenCalled();
  let resolve!: () => void;
  input.read.mockImplementationOnce(() => new Promise(done => {
    resolve = () => done([{ universe: 1, slots: [128], ageMs: 0 }]);
  }));
  await advance(2000);
  expect(result.current.phase).toBe("Listening");
  rerender("2");
  await advance();
  resolve();
  await advance();
  expect(result.current.frames).toEqual([]);
  expect(result.current.error).toBe("");
});

it("switches receive mode without stopping the shared socket", async () => {
  vi.useFakeTimers();
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  const { rerender } = renderHook(multicast => useInput(input, "1", multicast), { initialProps: false });
  await advance();
  expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [1]);
  rerender(true);
  await advance();
  expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [1], true);
  rerender(false);
  await advance();
  expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [1]);
  expect(input.stop).not.toHaveBeenCalled();
});

it("retries a multicast adapter change without stopping an active capture", async () => {
  vi.useFakeTimers();
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  const { result, rerender } = renderHook(
    ({ address }: { address?: string }) => useInput(input, "1", false, address),
    { initialProps: { address: undefined as string | undefined } },
  );
  await advance();
  input.start.mockRejectedValueOnce("capture_active");
  rerender({ address: "127.0.0.1" });
  await advance();
  expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [1], false, "127.0.0.1");
  expect(result.current.error).toContain("Stop scene recording");
  expect(input.stop).not.toHaveBeenCalled();
  await advance(2000);
  expect(input.start).toHaveBeenCalledTimes(3);
  expect(result.current.phase).toBe("Listening");
  expect(input.stop).not.toHaveBeenCalled();
});
