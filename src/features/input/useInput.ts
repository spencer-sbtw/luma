import { useEffect, useState } from "react";
import { staleMs, type Input, type Frame } from "../../domain/frames";

export type Phase = "Offline" | "Starting" | "Listening" | "Stopping" | "Stop failed";

// Only one poll at a time. Ignore late results after stop or a subscription change.
export function useInput(input: Input, universeKey: string) {
  const [phase, setPhase] = useState<Phase>("Offline");
  const [error, setError] = useState("");
  const [frames, setFrames] = useState<readonly Frame[]>([]);
  const [subscription, setSubscription] = useState("");

  async function start(address: string) {
    if (phase !== "Offline") return;
    setPhase("Starting");
    setError("");
    setSubscription(universeKey);
    try {
      await input.start(address, universeKey.split(",").map(Number));
      setPhase("Listening");
    } catch {
      setError("Cannot listen. Check the local IPv4 address and whether UDP port 5568 is available.");
      setPhase("Offline");
    }
  }

  async function stop(message = "") {
    setPhase("Stopping");
    setFrames([]);
    try {
      await input.stop();
      setError(message);
      setPhase("Offline");
    } catch {
      setError("Could not confirm the listener stopped. Retry Stop or close Luma.");
      setPhase("Stop failed");
    }
  }

  useEffect(() => {
    if (phase !== "Listening") return;
    if (universeKey !== subscription) {
      void stop("Patched universes changed. Start listening again to use the new selection.");
      return;
    }
    let cancelled = false;
    let timer: number;
    let expiry: number;

    // Age each snapshot even while the next IPC response is pending.
    function display(snapshot: readonly Frame[], received: number) {
      window.clearTimeout(expiry);
      const elapsed = Math.floor(performance.now() - received);
      const aged = snapshot.map(frame => ({ ...frame, ageMs: frame.ageMs + elapsed }));
      setFrames(aged);
      const remaining = aged.filter(frame => frame.ageMs < staleMs).map(frame => staleMs - frame.ageMs);
      if (remaining.length) {
        expiry = window.setTimeout(() => display(snapshot, received), Math.min(...remaining));
      }
    }

    async function poll() {
      const timeout = window.setTimeout(() => {
        if (!cancelled) {
          cancelled = true;
          void stop("Input timed out. Restart the listener.");
        }
      }, staleMs);
      try {
        const requested = performance.now();
        const snapshot = await input.read();
        if (!cancelled) {
          display(snapshot, requested);
          timer = window.setTimeout(poll, 50);
        }
      } catch {
        if (!cancelled) void stop("Input unavailable. Check the interface and retry.");
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void poll();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
    };
  }, [input, phase, subscription, universeKey]);

  return { start, stop, phase, error, frames: phase === "Listening" && universeKey === subscription ? frames : [] };
}
