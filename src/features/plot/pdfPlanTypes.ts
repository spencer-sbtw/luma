import type { LivePlot } from "./FixtureLight";
import type {
  Id,
  PlacementV1,
  PlanPageV1,
  PlotEditorInputV1,
} from "../../domain/project";

export type { Id, PlacementV1, PlanPageV1, PlotEditorInputV1 } from "../../domain/project";

export interface PlotMarkerLabel {
  target: PlacementV1["target"];
  label: string;
  detail?: string;
  markerSize?: number;
}

export interface PdfPlanPlotProps extends PlotEditorInputV1, Partial<LivePlot> {
  /** Mirror the desktop without enabling placement edits. */
  readOnly?: boolean;
  layoutLocked?: boolean;
  onResizeMarkers?: (sizes: Record<string, number>) => void;
  onSelectionChange?: (ids: readonly string[]) => void;
  /** Optional project pages, used for in-canvas previous/next navigation. */
  pages?: readonly PlanPageV1[];
  onPageChange?: (page: PlanPageV1) => void;
  /** Human-readable fixture/device names; entity IDs remain the identity. */
  labels?: readonly PlotMarkerLabel[];
  onPlaceTarget?: (kind: "fixture" | "device", point: { x: number; y: number }, pageId: Id) => void;
}
