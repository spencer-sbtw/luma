import { useEffect, useRef, useState, type KeyboardEvent } from "react";

type Action = { label: string; run: () => void };
type Group = { label: string; items: Action[] };

export function MenuBar({ groups, imports }: { groups: Group[]; imports: Action[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [nested, setNested] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  function show(index: number | null, sub = false) {
    // Move focus off the item before replacing its menu in the WebView.
    if (index !== null && nested !== sub) {
      bar.current?.querySelectorAll<HTMLButtonElement>(".menu-trigger")[index]?.focus();
    }
    setNested(sub);
    setOpen(index);
  }

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!bar.current?.contains(event.target as Node)) show(null);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  useEffect(() => {
    popup.current?.querySelectorAll("button")[nested ? 1 : 0]?.focus();
  }, [open, nested]);

  function close() {
    if (open !== null) bar.current?.querySelectorAll<HTMLButtonElement>(".menu-trigger")[open]?.focus();
    show(null);
  }

  function keys(event: KeyboardEvent, index: number) {
    const key = event.key;
    const items = Array.from(popup.current?.querySelectorAll("button") ?? []);
    const active = items.indexOf(event.target as HTMLButtonElement);
    if (key === "Escape" || (nested && key === "ArrowLeft")) {
      if (nested) show(index);
      else close();
    } else if (key === "ArrowRight" && (event.target as HTMLElement).hasAttribute("data-import")) {
      show(index, true);
    } else if (key === "ArrowRight" || key === "ArrowLeft") {
      const next = (index + (key === "ArrowRight" ? 1 : -1) + groups.length) % groups.length;
      bar.current?.querySelectorAll<HTMLButtonElement>(".menu-trigger")[next]?.focus();
      if (open !== null) show(next);
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      if (active < 0) show(index);
      else items[(active + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (active < 0 && (key === "Enter" || key === " ")) show(index);
    else return;
    event.preventDefault();
  }

  return <nav ref={bar} role="menubar" aria-label="Application menu" className="application-menu"
    onBlur={event => {
      // WebView2 sends a null relatedTarget as a submenu replaces its trigger.
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) show(null);
    }}>
    {groups.map((group, index) => <div key={group.label} className="menu-root" role="none"
      onKeyDown={event => keys(event, index)}>
      <button className="menu-trigger" role="menuitem" aria-haspopup="menu" aria-expanded={open === index}
        onClick={() => show(open === index ? null : index)}>{group.label}</button>
      {open === index && <div role="menu" ref={popup} className="menu-popup" aria-label={nested ? "Import" : group.label}>
        {nested && <button role="menuitem" onClick={() => show(index)}>‹ Back to File</button>}
        {(nested ? imports : group.items).map(item =>
          <button role="menuitem" key={item.label} onClick={() => { close(); item.run(); }}>{item.label}</button>)}
        {index === 0 && !nested && <button role="menuitem" data-import="" aria-haspopup="menu"
          onClick={() => show(index, true)}>Import <span aria-hidden="true">›</span></button>}
      </div>}
    </div>)}
  </nav>;
}
