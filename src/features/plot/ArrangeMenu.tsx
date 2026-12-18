import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Arrangement } from "./arrange";

const commands: [Arrangement, string][] = [
  ["left", "Align left"], ["centerX", "Align horizontal centers"], ["right", "Align right"],
  ["top", "Align top"], ["centerY", "Align vertical centers"], ["bottom", "Align bottom"],
  ["spreadX", "Spread evenly horizontally"], ["spreadY", "Spread evenly vertically"],
];

export type MenuAnchor = { x: number; y: number; trigger: HTMLElement };

export function ArrangeMenu({ anchor, count, apply, dismiss }: {
  anchor: MenuAnchor;
  count: number;
  apply: (command: Arrangement) => void;
  dismiss: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = panel.current!;
    menu.style.left = Math.max(6, Math.min(anchor.x, innerWidth - menu.offsetWidth - 6)) + "px";
    menu.style.top = Math.max(6, Math.min(anchor.y, innerHeight - menu.offsetHeight - 6)) + "px";
    menu.querySelector("button")?.focus({ preventScroll: true });
    function outside(event: Event) {
      if (!menu.contains(event.target as Node)) dismiss();
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("resize", dismiss);
    };
  }, [anchor, dismiss]);

  function close() {
    dismiss();
    anchor.trigger.focus({ preventScroll: true });
  }

  return createPortal(<div role="menu" aria-label="Arrange selection" className="arrange-menu" ref={panel}
    onPointerDown={event => event.stopPropagation()}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
      const index = items.indexOf(event.target as HTMLButtonElement);
      const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    }}>
    <strong>{count} selected</strong>
    {commands.map(([command, label]) => <button key={command} type="button" role="menuitem"
      disabled={count < 3 && command.startsWith("spread")}
      onClick={() => { apply(command); close(); }}>{label}</button>)}
  </div>, document.body);
}
