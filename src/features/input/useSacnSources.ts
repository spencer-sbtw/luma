import { useEffect, useState } from "react";
import { staleMs, type Input, type SacnSource } from "../../domain/frames";

export function useSacnSources(read: Input["sources"], universe: number) {
  const [sample, setSample] = useState<{ universe: number; sources: readonly SacnSource[] } | null>(null);
  useEffect(() => {
    if (!read) return;
    let disposed = false;
    let timer: number;
    let expire: number;
    async function poll(fetch: NonNullable<Input["sources"]>) {
      // Bound a hung request's visible results without accumulating IPC requests.
      expire = window.setTimeout(() => {
        if (!disposed) setSample(null);
      }, staleMs);
      try {
        const sources = await fetch(universe);
        if (!disposed) setSample({ universe, sources: sources.filter(source => source.ageMs < staleMs) });
      } catch {
        if (!disposed) setSample(null);
      } finally {
        window.clearTimeout(expire);
        if (!disposed) timer = window.setTimeout(() => void poll(fetch), 250);
      }
    }
    void poll(read);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.clearTimeout(expire);
    };
  }, [read, universe]);
  return sample?.universe === universe ? sample.sources : [];
}
