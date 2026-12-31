import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import { previewSchema } from "../domain/dmxlan";
import type { BrowserVenue } from "../domain/browserVenue";
import { framesSchema, receiveDiagnosticsSchema, sourcesSchema, type Input } from "../domain/frames";
import { parseWorkspace, type Workspace } from "../domain/workspace";
import { profileBatchSchema, showSchema } from "../domain/show";
import {
  pdfAssetV1Schema,
  planPageV1Schema,
  projectErrorV1Schema,
  projectV1Schema,
  type FileCommandResultV1,
  type Id,
  type PdfAssetV1,
  type PlanPageV1,
  type ProjectV1,
  type PlotAssetSourceV1,
} from "../domain/project";

export function publishPlot(layout: BrowserVenue) {
  return invoke<void>("publish_plot_v1", { layout });
}
const commandEnvelopeSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("ok"), value: z.unknown() }),
  z.strictObject({ status: z.literal("cancelled") }),
  z.strictObject({ status: z.literal("error"), error: projectErrorV1Schema }),
]);

function parseCommandResult<T>(input: unknown, parseValue: (value: unknown) => T): FileCommandResultV1<T> {
  const envelope = commandEnvelopeSchema.parse(input);
  if (envelope.status !== "ok") return envelope;
  return { status: "ok", value: parseValue(envelope.value) };
}

const importPdfValueSchema = z.strictObject({
  asset: pdfAssetV1Schema,
  pages: z.array(planPageV1Schema).max(512),
});
const openedProjectValueSchema = z.strictObject({ project: projectV1Schema });
const recentProjectValueSchema = openedProjectValueSchema.extend({ fileName: z.string().min(1) });
export type RecentProject = z.infer<typeof recentProjectValueSchema>;

const savedProjectValueSchema = z.strictObject({ fileName: z.string().min(1) });

export interface ProjectCommandsV1 {
  import_pdf_v1(): Promise<FileCommandResultV1<{ asset: PdfAssetV1; pages: PlanPageV1[] }>>;
  open_project_v1(): Promise<FileCommandResultV1<{ project: ProjectV1 }>>;
  new_show_v1(allowDiscard: boolean): Promise<void>;
  read_project_pdf_v1(input: { assetId: Id }): Promise<Uint8Array>;
  save_project_v1(input: { project: ProjectV1 }): Promise<FileCommandResultV1<{ fileName: string }>>;
  export_project_v1(input: { project: ProjectV1 }): Promise<FileCommandResultV1<{ fileName: string }>>;
}

export async function import_pdf_v1(): Promise<FileCommandResultV1<{ asset: PdfAssetV1; pages: PlanPageV1[] }>> {
  return parseCommandResult(await invoke<unknown>("import_pdf_v1"), value => importPdfValueSchema.parse(value));
}

export async function open_project_v1(): Promise<FileCommandResultV1<{ project: ProjectV1 }>> {
  return parseCommandResult(await invoke<unknown>("open_project_v1"), value => openedProjectValueSchema.parse(value));
}

export async function new_show_v1(allowDiscard: boolean): Promise<void> {
  try {
    await invoke<void>("new_show_v1", { allowDiscard });
  } catch (error) {
    const parsed = projectErrorV1Schema.safeParse(error);
    if (parsed.success) throw parsed.data;
    throw error;
  }
}

export async function restoreRecentProject(): Promise<FileCommandResultV1<RecentProject>> {
  return parseCommandResult(await invoke<unknown>("restore_recent_project_v1"), value => recentProjectValueSchema.parse(value));
}

export async function read_project_pdf_v1(input: { assetId: Id }): Promise<Uint8Array> {
  try {
    const response = await invoke<unknown>("read_project_pdf_v1", { input });
    const bytes = response instanceof ArrayBuffer ? new Uint8Array(response) : response;
    if (!(bytes instanceof Uint8Array)) throw new TypeError("PDF asset response was not binary data");
    return bytes;
  } catch (error) {
    const parsed = projectErrorV1Schema.safeParse(error);
    if (parsed.success) throw parsed.data;
    throw error;
  }
}

export async function save_project_v1(input: { project: ProjectV1 }): Promise<FileCommandResultV1<{ fileName: string }>> {
  const project = projectV1Schema.parse(input.project);
  return parseCommandResult(
    await invoke<unknown>("save_project_v1", { input: { project } }),
    value => savedProjectValueSchema.parse(value),
  );
}

export async function export_project_v1(input: { project: ProjectV1 }): Promise<FileCommandResultV1<{ fileName: string }>> {
  const project = projectV1Schema.parse(input.project);
  return parseCommandResult(
    await invoke<unknown>("export_project_v1", { input: { project } }),
    value => savedProjectValueSchema.parse(value),
  );
}

export const projectCommandsV1: ProjectCommandsV1 = {
  import_pdf_v1,
  open_project_v1,
  new_show_v1,
  read_project_pdf_v1,
  save_project_v1,
  export_project_v1,
};

export const projectAssetSourceV1: PlotAssetSourceV1 = {
  readPdf: assetId => read_project_pdf_v1({ assetId }),
};

export async function chooseDmxlan() {
  return previewSchema.nullable().parse(await invoke<unknown>("preview_dmxlan_v1"));
}

export async function chooseProfileBatch() {
  return profileBatchSchema.nullable().parse(await invoke<unknown>("preview_profile_batch_v1"));
}

export async function chooseShow() {
  return showSchema.nullable().parse(await invoke<unknown>("preview_show_v1"));
}

// Only enabled in the CI webview build paired with the Rust smoke feature.
if (import.meta.env.VITE_SMOKE === "1") {
  let added = false;
  const observer = new MutationObserver(() => {
    const row = document.querySelector("tbody tr");
    if (!row?.textContent?.includes("Stage left") || row.querySelector("td")?.textContent !== "4") return;
    if (!added) {
      added = true;
      document.querySelector<HTMLButtonElement>(".patch-editor button[type=submit]")?.click();
    } else if (document.querySelector(".plot-marker")?.textContent?.includes("Missing")) {
      observer.disconnect();
      void invoke("smoke_ready");
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

export async function loadWorkspace(): Promise<Workspace> {
  return parseWorkspace(await invoke<unknown>("workspace_v1"));
}

export const input: Input = {
  start: (address, universes, multicast, multicastInterface) => invoke<void>("start_input_v1", {
    address, universes, ...(multicast === undefined ? {} : { multicast }),
    ...(multicastInterface === undefined ? {} : { multicastInterface }),
  }),
  diagnostics: async () => receiveDiagnosticsSchema.parse(await invoke<unknown>("read_input_diagnostics_v1")),
  read: async () => framesSchema.parse(await invoke<unknown>("read_input_v1")),
  sources: async universe => sourcesSchema.parse(await invoke<unknown>("read_input_sources_v1", { universe })),
  stop: () => invoke<void>("stop_input_v1"),
};
