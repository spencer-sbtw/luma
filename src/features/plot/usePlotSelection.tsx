import { useCallback, useEffect, useRef, useState, type HTMLAttributes, type PointerEvent, type RefObject } from "react";
import { arrange, inBox, resizeSelection, selectionExtent, translate, type PointItem, type ResizeHandle } from "./arrange";
import { ArrangeMenu, type MenuAnchor } from "./ArrangeMenu";

type Point = { x: number; y: number };
type Gesture = {
  pointer: number; start: Point; bounds: DOMRect; initial: PointItem[]; box: boolean; resize?: ResizeHandle; moved?: boolean; last?: Point; trigger: HTMLElement;
};
type Options = {
  items: PointItem[];
  surface: RefObject<HTMLDivElement | null>;
  active: string | null;
  select: (id: string | null) => void;
  commit: (items: PointItem[]) => void;
  step: number;
  readOnly?: boolean;
  layoutLocked?: boolean;
  zoom?: number;
  onSelectionChange?: (ids: readonly string[]) => void;
};

function additive(event: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  return event.shiftKey || event.ctrlKey || event.metaKey;
}

export function usePlotSelection({ items, surface, active, select, commit, step, readOnly, layoutLocked, zoom = 1, onSelectionChange }: Options) {
  const [group, setGroup] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [box, setBox] = useState<{ start: Point; end: Point } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressContext = useRef(false);
  const [preview, setPreview] = useState<PointItem[] | null>(null);
  const lastSelection = useRef<string | null>(null);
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

  const selectedKey = JSON.stringify([...ids]);
  useEffect(() => {
    if (lastSelection.current === selectedKey) return;
    lastSelection.current = selectedKey;
    onSelectionChange?.(JSON.parse(selectedKey) as string[]);
  }, [selectedKey, onSelectionChange]);
  const displayed = layoutLocked ? selected : preview ?? selected;
  const positions = new Map(layoutLocked ? [] : preview?.map(point => [point.id, point]) ?? []);
  const position = (id: string, x: number, y: number) => positions.get(id) ?? { x, y };

  function choose(next: string[]) {
    setGroup(next);
    select(next.at(-1) ?? null);
  }

  function toggle(id: string) {
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    choose([...ids]);
  }

  function begin(event: PointerEvent<HTMLElement>, initial: PointItem[], rectangle: boolean, resize?: ResizeHandle) {
    const bounds = surface.current?.getBoundingClientRect();
    if (!bounds || !bounds.width || !bounds.height) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { initial, pointer: event.pointerId, bounds, box: rectangle, resize,
      start: { x: event.clientX, y: event.clientY }, trigger: event.currentTarget };
  }

  function move(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (layoutLocked && !drag.box) { cancel(); return; }
    event.stopPropagation();
    const { start, bounds } = drag;
    drag.last = { x: event.clientX, y: event.clientY };
    if (drag.box) {
      drag.moved ||= Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 3;
      if (!drag.moved) return;
    }
    const dx = (event.clientX - start.x) / bounds.width;
    const dy = (event.clientY - start.y) / bounds.height;
    if (drag.resize) {
      setPreview(resizeSelection(drag.initial, drag.resize, dx, dy));
      return;
    }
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
    setPreview(null);
  }

  function finish(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (layoutLocked && !drag.box) { cancel(); return; }
    if (drag.resize) {
      event.stopPropagation();
      const resized = resizeSelection(drag.initial, drag.resize,
        (event.clientX - drag.start.x) / drag.bounds.width, (event.clientY - drag.start.y) / drag.bounds.height);
      if (resized.some((point, i) => point.x !== drag.initial[i]?.x || point.y !== drag.initial[i]?.y)) commit(resized);
    } else if (drag.box) {
      event.preventDefault();
      event.stopPropagation();
      suppressContext.current = true;
      // The native contextmenu may arrive before or after pointerup. Handle mouse
      // right-click at release, never allow a drag to open an arrangement menu.
      const end = drag.last ?? { x: event.clientX, y: event.clientY };
      if (drag.moved || Math.hypot(end.x - drag.start.x, end.y - drag.start.y) >= 3) {
        const normalize = (p: Point) => ({ x: (p.x - drag.bounds.left) / drag.bounds.width, y: (p.y - drag.bounds.top) / drag.bounds.height });
        const matches = inBox(items, normalize(drag.start), normalize(end));
        choose([...new Set([...drag.initial, ...matches].map(item => item.id))]);
      } else if (!layoutLocked && selected.length > 1) {
        open(drag.trigger, drag.start.x, drag.start.y);
      }
    }
    cancel();
  }

  function open(trigger: HTMLElement, x?: number, y?: number) {
    const bounds = trigger.getBoundingClientRect();
    setAnchor({ trigger, x: x ?? bounds.left, y: y ?? bounds.bottom });
  }

  function contextMenu(event: React.MouseEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (gesture.current?.box) return;
    if (suppressContext.current) { suppressContext.current = false; return; }
    if (!layoutLocked && !readOnly && selected.length > 1) open(event.currentTarget, event.clientX, event.clientY);
  }

  const handlers = { onPointerMove: move, onPointerUp: finish, onPointerCancel: cancel, onLostPointerCapture: cancel };
  function marker(id: string, locked = false): HTMLAttributes<HTMLButtonElement> {
    const pressed = ids.has(id);
    const targets = pressed ? selected : items.filter(item => item.id === id);
    return {
      ...handlers,
      "aria-pressed": pressed,
      onPointerDown(event) {
        if (event.button === 2) return; // Right-drag is handled by the viewport.
        event.stopPropagation();
        if (locked || layoutLocked || event.button !== 0 || !event.isPrimary || additive(event)) return;
        if (!pressed) choose([id]);
        begin(event, targets, false);
      },
      onDoubleClick(event) { event.stopPropagation(); },
      onClick(event) {
        if (locked) { choose([id]); return; }
        if (additive(event)) toggle(id);
        else if (!pressed || event.detail === 0) choose([id]);
      },
      onContextMenu: contextMenu,
      onKeyDown(event) {
        if (locked || layoutLocked) return;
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
      if (event.button !== 2 || !event.isPrimary) return;
      event.preventDefault();
      dismiss();
      suppressContext.current = false;
      begin(event, event.ctrlKey || event.metaKey ? selected : [], true);
    },
    onContextMenu: contextMenu,
    onKeyDown(event) {
      if (event.key === "Escape") { cancel(); choose([]); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
        event.preventDefault();
        choose(items.map(item => item.id));
      }
    },
  };

  return {
    field, marker, position, selectedIds: [...ids],
    clear() { dismiss(); choose([]); },
    bounding: !readOnly && !layoutLocked && displayed.length > 1 && (() => {
      const extent = selectionExtent(displayed);
      const handleLabels: Record<ResizeHandle, string> = {
        nw: "top left", n: "top", ne: "top right", e: "right",
        se: "bottom right", s: "bottom", sw: "bottom left", w: "left",
      };
      return <div className="plot-selection-bounds" aria-label="Selection bounds" style={{
        left: `calc(${extent.left * 100}% - ${26 / zoom}px)`, top: `calc(${extent.top * 100}% - ${26 / zoom}px)`,
        width: `calc(${extent.width * 100}% + ${52 / zoom}px)`, height: `calc(${extent.height * 100}% + ${52 / zoom}px)`,
        borderWidth: 1 / zoom,
      }}>
        {(Object.keys(handleLabels) as ResizeHandle[]).map(handle => {
          // Keep all eight handles visible, even on a single row or column.
          // A corner still stretches the non-degenerate axis.
          return <button key={handle} type="button" className={`plot-resize-handle resize-${handle}`}
            aria-label={`Resize selection ${handleLabels[handle]}`}
            style={{ transform: `translate(-50%, -50%) scale(${1 / zoom})` }}
            {...handlers}
            onPointerDown={event => {
              if (event.button === 2) return;
              event.stopPropagation();
              if (event.isPrimary && event.button === 0) begin(event, selected, false, handle);
            }}
            onClick={event => event.stopPropagation()}
            onDoubleClick={event => event.stopPropagation()}
            onContextMenu={contextMenu}
            onKeyDown={event => {
              const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
              if (event.key === "Escape") { event.stopPropagation(); cancel(); return; }
              if (!delta) return;
              event.preventDefault();
              event.stopPropagation();
              const amount = step * (event.shiftKey ? 5 : 1);
              commit(resizeSelection(selected, handle, delta[0]! * amount, delta[1]! * amount));
            }} />;
        })}
      </div>;
    })(),
    box: box && <div className="plot-marquee" style={{
      left: Math.min(box.start.x, box.end.x) * 100 + "%", top: Math.min(box.start.y, box.end.y) * 100 + "%",
      width: Math.abs(box.end.x - box.start.x) * 100 + "%", height: Math.abs(box.end.y - box.start.y) * 100 + "%",
    }} />,
    controls: !readOnly && !layoutLocked && selected.length > 1 && <>
      <button type="button" className="plot-arrange" aria-haspopup="menu"
        onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
        onClick={event => open(event.currentTarget)}>Arrange {selected.length} selected</button>
      {anchor && <ArrangeMenu anchor={anchor} count={selected.length} dismiss={dismiss}
        apply={command => commit(arrange(selected, command))} />}
    </>,
  };
}
