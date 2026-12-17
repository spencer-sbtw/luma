import { useState, type ReactNode } from "react";
import type { Fixture } from "../domain/fixtures";
import type { Input } from "../domain/frames";
import { InputBar } from "../features/input/InputBar";
import { useInput } from "../features/input/useInput";
import { PatchEditor } from "../features/patch/PatchEditor";
import { FixturePlot } from "../features/plot/FixturePlot";

export function Desk({ input, title, children }: { input: Input; title: string; children: ReactNode }) {
  const [fixtures, onChange] = useState<Fixture[]>([]);
  const [selectedId, onSelect] = useState<string | null>(null);
  const universes = [...new Set(fixtures.map(f => f.universe))].sort((a, b) => a - b);
  const monitor = useInput(input, universes.join(","));
  const editor = { fixtures, selectedId, onSelect, onChange };
  return (
    <>
      <header>
        <strong className="brand">Luma</strong>
        <span role="status" className="badge">{monitor.phase}</span>
      </header>
      <main className="desk">
        <div className="eyebrow">Session only · Closing or reloading clears the patch</div>
        <h1>{title}</h1>
        <InputBar monitor={monitor} count={universes.length} />
        <div className="desk-grid">
          <FixturePlot {...editor} frames={monitor.frames} />
          <PatchEditor {...editor} />
        </div>
        {children}
      </main>
    </>
  );
}
