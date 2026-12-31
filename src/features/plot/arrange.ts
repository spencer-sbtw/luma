export type PointItem = { id: string; x: number; y: number };
export type Arrangement = "left" | "right" | "top" | "bottom" | "centerX" | "centerY" | "spreadX" | "spreadY";

function extent(items: readonly PointItem[], axis: "x" | "y") {
  let min = 1;
  let max = 0;
  for (const item of items) {
    min = Math.min(min, item[axis]);
    max = Math.max(max, item[axis]);
  }
  return { min, max };
}

/** Clamp the shared displacement so the group keeps its shape at page edges. */
export function translate(items: readonly PointItem[], dx: number, dy: number): PointItem[] {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return [...items];
  const x = extent(items, "x");
  const y = extent(items, "y");
  const shiftX = Math.max(-x.min, Math.min(1 - x.max, dx));
  const shiftY = Math.max(-y.min, Math.min(1 - y.max, dy));
  return items.map(item => ({ ...item, x: item.x + shiftX, y: item.y + shiftY }));
}

/** Align marker centers to the selection bounds, preserving input order and identity. */
export function arrange(items: readonly PointItem[], action: Arrangement): PointItem[] {
  if (items.length < 2) return [...items];
  const axis = action === "left" || action === "right" || action.endsWith("X") ? "x" : "y";
  const { min, max } = extent(items, axis);
  if (action === "spreadX" || action === "spreadY") {
    const result = [...items];
    const order = items.map((_, i) => i).sort((a, b) => items[a]![axis] - items[b]![axis]);
    for (let rank = 1; rank < order.length - 1; rank++) {
      const index = order[rank]!;
      result[index] = { ...items[index]!, [axis]: min + (max - min) * rank / (order.length - 1) };
    }
    return result;
  }
  const position = action === "left" || action === "top" ? min
    : action === "right" || action === "bottom" ? max : (min + max) / 2;
  return items.map(item => ({ ...item, [axis]: position }));
}

export function inBox(
  items: readonly PointItem[],
  start: { x: number; y: number },
  end: { x: number; y: number },
): PointItem[] {
  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const bottom = Math.max(start.y, end.y);
  return items.filter(({ x, y }) => x >= left && x <= right && y >= top && y <= bottom);
}

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export function selectionExtent(items: readonly PointItem[]) {
  const x = extent(items, "x"), y = extent(items, "y");
  return { left: x.min, top: y.min, width: x.max - x.min, height: y.max - y.min };
}

/** Affine resize of relative marker centers; anchor the opposite edge, keep order, no flips. */
export function resizeSelection(items: readonly PointItem[], handle: ResizeHandle, dx: number, dy: number): PointItem[] {
  if (items.length < 2 || !Number.isFinite(dx) || !Number.isFinite(dy)) return [...items];
  const { left, top, width, height } = selectionExtent(items);
  const right = left + width, bottom = top + height;
  const minSpan = 0.0001;
  let l = left, r = right, t = top, b = bottom;
  if (width > 0 && handle.includes("w")) l = Math.max(0, Math.min(right - Math.min(width, minSpan), left + dx));
  if (width > 0 && handle.includes("e")) r = Math.min(1, Math.max(left + Math.min(width, minSpan), right + dx));
  if (height > 0 && handle.includes("n")) t = Math.max(0, Math.min(bottom - Math.min(height, minSpan), top + dy));
  if (height > 0 && handle.includes("s")) b = Math.min(1, Math.max(top + Math.min(height, minSpan), bottom + dy));
  const bound = (v: number) => Math.max(0, Math.min(1, v));
  return items.map(item => ({
    ...item,
    x: width > 0 ? bound(l + (item.x - left) * (r - l) / width) : item.x,
    y: height > 0 ? bound(t + (item.y - top) * (b - t) / height) : item.y,
  }));
}
