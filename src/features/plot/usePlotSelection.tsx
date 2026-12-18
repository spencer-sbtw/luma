import { useCallback, useEffect, useRef, useState, type HTMLAttributes, type PointerEvent, type RefObject } from "react";
import { arrange, inBox, translate, type PointItem } from "./arrange";
import { ArrangeMenu, type MenuAnchor } from "./ArrangeMenu";

type Point = { x: number; y: number };
type Gesture = {
  pointer: number; start: Point; bounds: DOMRect; initial: PointItem[]; box: boolean;
};
type Options = {
  items: PointItem[];
  surface: RefObject<HTMLDivElement | null>;
  active: string | null;
  select: (id: string | null) => void;
  commit: (items: PointItem[]) => void;
  step: number;
  readOnly?: boolean;
};

function additive(event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  return event.shiftKey || event.ctrlKey || event.metaKey;
}

export function usePlotSelection({ items, surface, active, select, commit, step, readOnly }: Options) {
  const [group, setGroup] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [box, setBox] = useState<{ start: Point; end: Point } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const dismiss = useCallback(() => setAnchor(null), []);
  useEffect(() => {
    if (group.length && group.at(-1) !== active) {
      setGroup([]);
      dismiss();
    }
  }, [active, group, dismiss]);

  // A selection made in the inspector replaces the canvas group.
  const visible = new Set(items.map(item => item.id));
  const ids = new Set(active && group.at(-1) === active ? group : active ? [active] : []);
  for (const id of ids) if (!visible.has(id)) ids.delete(id);
  const selected = items.filter(item => ids.has(item.id));

  function choose(next: string[]) {
    setGroup(next);
    select(next.at(-1) ?? null);
  }

  function toggle(id: string) {
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    choose([...ids]);
  }

  function begin(event: PointerEvent<HTMLElement>, initial: PointItem[], rectangle: boolean) {
    const bounds = surface.current?.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { initial, pointer: event.pointerId, bounds, box: rectangle,
      start: { x: event.clientX, y: event.clientY } };
  }

  function move(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    event.stopPropagation();
    const { start, bounds } = drag;
    const dx = (event.clientX - start.x) / bounds.width;
    const dy = (event.clientY - start.y) / bounds.height;
    if (!drag.box) {
      commit(translate(drag.initial, dx, dy));
      return;
    }
    const first = { x: (start.x - bounds.left) / bounds.width, y: (start.y - bounds.top) / bounds.height };
    setBox({ start: first, end: { x: first.x + dx, y: first.y + dy } });
  }

  function cancel() {
    gesture.current = null;
    setBox(null);
  }

  function finish(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (drag.box) {
      const matches = box ? inBox(items, box.start, box.end) : [];
      choose([...new Set([...drag.initial, ...matches].map(item => item.id))]);
    }
    cancel();
  }

  function open(trigger: HTMLElement, x?: number, y?: number) {
    const bounds = trigger.getBoundingClientRect();
    setAnchor({ trigger, x: x ?? bounds.left, y: y ?? bounds.bottom });
  }

  const handlers = { onPointerMove: move, onPointerUp: finish, onPointerCancel: cancel, onLostPointerCapture: cancel };
  function marker(id: string, locked = false): HTMLAttributes<HTMLButtonElement> {
    const pressed = ids.has(id);
    const targets = pressed ? selected : items.filter(item => item.id === id);
    return {
      ...handlers,
      "aria-pressed": pressed,
      onPointerDown(event) {
        event.stopPropagation();
        if (locked || event.button !== 0 || !event.isPrimary || additive(event)) return;
        if (!pressed) choose([id]);
        begin(event, targets, false);
      },
      onDoubleClick(event) { event.stopPropagation(); },
      onClick(event) {
        if (locked) { select(id); return; }
        if (additive(event)) toggle(id);
        else if (!pressed || event.detail === 0) choose([id]);
      },
      onContextMenu(event) {
        if (locked || !pressed || selected.length < 2) {
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        open(event.currentTarget, event.clientX, event.clientY);
      },
      onKeyDown(event) {
        if (locked) return;
        if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
          if (selected.length > 1) { event.preventDefault(); open(event.currentTarget); }
          return;
        }
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
        if (!delta) return;
        event.preventDefault();
        if (!pressed) choose([id]);
        else select(active);
        const amount = step * (event.shiftKey ? 5 : 1);
        commit(translate(targets, delta[0]! * amount, delta[1]! * amount));
      },
    };
  }

  const field: HTMLAttributes<HTMLDivElement> = readOnly ? {} : {
    ...handlers,
    tabIndex: 0,
    onPointerDown(event) {
      if (event.button !== 0 || !event.isPrimary) return;
      begin(event, event.ctrlKey || event.metaKey ? selected : [], true);
    },
    onContextMenu(event) {
      if (selected.length < 2) return;
      event.preventDefault();
      open(event.currentTarget, event.clientX, event.clientY);
    },
    onKeyDown(event) {
      if (event.key === "Escape") { cancel(); choose([]); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
        event.preventDefault();
        choose(items.map(item => item.id));
      }
    },
  };

  return {
    field, marker,
    box: box && <div className="plot-marquee" style={{
      left: Math.min(box.start.x, box.end.x) * 100 + "%", top: Math.min(box.start.y, box.end.y) * 100 + "%",
      width: Math.abs(box.end.x - box.start.x) * 100 + "%", height: Math.abs(box.end.y - box.start.y) * 100 + "%",
    }} />,
    controls: !readOnly && selected.length > 1 && <>
      <button type="button" className="plot-arrange" aria-haspopup="menu"
        onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
        onClick={event => open(event.currentTarget)}>Arrange {selected.length} selected</button>
      {anchor && <ArrangeMenu anchor={anchor} count={selected.length} dismiss={dismiss}
        apply={command => commit(arrange(selected, command))} />}
    </>,
  };
}
