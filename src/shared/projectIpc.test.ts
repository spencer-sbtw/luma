import { beforeEach, describe, expect, it, vi } from "vitest";
import example from "../../contracts/project-v1.example.json";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import {
  export_project_v1,
  import_pdf_v1,
  open_project_v1,
  new_show_v1,
  read_project_pdf_v1,
  save_project_v1,
} from "./ipc";
import { projectV1Schema } from "../domain/project";

const project = projectV1Schema.parse(example.project);

describe("ProjectCommandsV1 IPC", () => {
  beforeEach(() => invoke.mockReset());

  it("uses native dialogs and validates the import/open result envelopes", async () => {
    const added = {
      status: "ok",
      value: {
        asset: { id: "00000000-0000-4000-8000-000000000002", fileName: "floor.pdf", byteLength: 10 },
        pages: [{ id: "00000000-0000-4000-8000-000000000003", assetId: "00000000-0000-4000-8000-000000000002", pageIndex: 0 }],
      },
    };
    invoke.mockResolvedValueOnce(added).mockResolvedValueOnce({
      status: "ok",
      value: { project },
    }).mockResolvedValueOnce({ status: "cancelled" });
    await expect(import_pdf_v1()).resolves.toEqual(added);
    await expect(open_project_v1()).resolves.toEqual({ status: "ok", value: { project } });
    await expect(import_pdf_v1()).resolves.toEqual({ status: "cancelled" });
    expect(invoke.mock.calls).toEqual([
      ["import_pdf_v1"],
      ["open_project_v1"],
      ["import_pdf_v1"],
    ]);
  });

  it("requests a new show with explicit permission to discard unsaved scene changes", async () => {
    invoke.mockResolvedValueOnce(null);
    await expect(new_show_v1(false)).resolves.toBeUndefined();
    expect(invoke).toHaveBeenCalledWith("new_show_v1", { allowDiscard: false });
    const error = { code: "IO", message: "Stop scene playback first." };
    invoke.mockRejectedValueOnce(error);
    await expect(new_show_v1(true)).rejects.toEqual(error);
  });

  it("uses binary asset responses and save/export DTOs without sending paths", async () => {
    const bytes = new Uint8Array([37, 80, 68, 70]);
    invoke.mockResolvedValueOnce(bytes)
      .mockResolvedValueOnce({ status: "ok", value: { fileName: "Venue.luma" } })
      .mockResolvedValueOnce({ status: "ok", value: { fileName: "Copy.luma" } });
    await expect(read_project_pdf_v1({ assetId: project.id })).resolves.toBe(bytes);
    await expect(save_project_v1({ project })).resolves.toEqual({
      status: "ok", value: { fileName: "Venue.luma" },
    });
    await expect(export_project_v1({ project })).resolves.toEqual({
      status: "ok", value: { fileName: "Copy.luma" },
    });
    expect(invoke.mock.calls).toEqual([
      ["read_project_pdf_v1", { input: { assetId: project.id } }],
      ["save_project_v1", { input: { project } }],
      ["export_project_v1", { input: { project } }],
    ]);
  });

  it("accepts the native WebView ArrayBuffer response for a PDF", async () => {
    const data = new Uint8Array([37, 80, 68, 70]);
    invoke.mockResolvedValueOnce(data.buffer);
    await expect(read_project_pdf_v1({ assetId: project.id })).resolves.toEqual(data);
  });

  it("decodes the typed asset-read rejection", async () => {
    const failure = { code: "ASSET_UNAVAILABLE", message: "PDF asset is unavailable." };
    invoke.mockRejectedValueOnce(failure);
    await expect(read_project_pdf_v1({ assetId: project.id })).rejects.toEqual(failure);
  });
});
