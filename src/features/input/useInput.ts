import { useEffect, useRef, useState } from "react";
import { maxUniverses, staleMs, type Input, type Frame } from "../../domain/frames";

export type Phase = "Starting" | "Listening" | "Retrying";

export function useInput(input: Input, universeKey: string, multicast = false, multicastInterface?: string) {
  const [phase, setPhase] = useState<Phase>("Starting");
  const [error, setError] = useState("");
  const [frames, setFrames] = useState<readonly Frame[]>([]);
  const [subscription, setSubscription] = useState("");
  const queue = useRef(Promise.resolve());
  const all = universeKey ? universeKey.split(",") : [];
  const key = all.slice(0, maxUniverses).join(",");
  const modeKey = `${key}:${multicast}:${multicastInterface ?? ""}`;

  useEffect(() => () => {
    queue.current = queue.current.then(() => input.stop()).catch(() => {});
  }, [input]);

  useEffect(() => {
    let cancelled = false;
    let timer: number;
    let expiry: number;
    let timeout: number;
    const universes = key ? key.split(",").map(Number) : [];
    setPhase("Starting");
    setError("");
    setFrames([]);

    function retry(message: string, reset = true) {
      if (cancelled) return;
      window.clearTimeout(expiry);
      setFrames([]);
      setError(message);
      setPhase("Retrying");
      timer = window.setTimeout(() => connect(reset), 2000);
    }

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
      let timedOut = false;
      timeout = window.setTimeout(() => {
        timedOut = true;
        retry("sACN timed out. Retrying automatically.");
      }, staleMs);
      try {
        const requested = performance.now();
        const snapshot = await input.read();
        if (!cancelled && !timedOut) {
          display(snapshot, requested);
          timer = window.setTimeout(poll, 50);
        }
      } catch {
        if (!timedOut) retry("sACN unavailable. Retrying automatically.");
      } finally {
        if (!cancelled && !timedOut) window.clearTimeout(timeout);
      }
    }

    // Serialize changes so a delayed bind cannot overwrite a newer patch.
    function connect(reset: boolean) {
      queue.current = queue.current.then(async () => {
        if (cancelled) return;
        if (reset) await input.stop();
        if (cancelled) return;
        if (multicastInterface !== undefined) {
          await input.start("0.0.0.0", universes, multicast, multicastInterface);
        } else if (multicast) {
          await input.start("0.0.0.0", universes, true);
        } else {
          await input.start("0.0.0.0", universes);
        }
        if (cancelled) return;
        setSubscription(modeKey);
        setError("");
        setPhase("Listening");
        void poll();
      }).catch((error: unknown) => {
        if (error === "capture_active") {
          retry("Stop scene recording before changing the multicast interface. Retrying automatically.", false);
        } else {
          retry(error === "multicast_join_failed"
            ? "Cannot join sACN multicast on the selected network interface. Retrying automatically."
            : "Cannot listen on UDP port 5568. Retrying automatically.");
        }
      });
    }

    connect(false);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
      window.clearTimeout(timeout);
    };
  }, [input, key, modeKey, multicast, multicastInterface]);

  const limit = all.length > maxUniverses ? `Monitoring is limited to ${maxUniverses} universes, including any selected preview.` : "";
  return { phase, error: error || limit, frames: phase === "Listening" && modeKey === subscription ? frames : [] };
}
