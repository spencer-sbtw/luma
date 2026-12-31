import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";
import type { ProjectV1 } from "../domain/project";
import type { NetworkSettings } from "../features/settings/network";

const statusSchema = z.object({ configured: z.boolean(), armed: z.boolean(), remainingMs: z.number().nonnegative(), warning: z.string().nullable() });
export type HighlightStatus = z.infer<typeof statusSchema>;
export const inactiveHighlight: HighlightStatus = { configured: false, armed: false, remainingMs: 0, warning: null };
export async function highlightStatus() { return statusSchema.parse(await invoke("highlight_status_v1")); }
export async function highlightSetPin(currentPin: string | undefined, newPin: string) {
  return statusSchema.parse(await invoke("highlight_set_pin_v1", { currentPin, newPin }));
}
export async function highlightVerify(pin: string) { return z.boolean().parse(await invoke("highlight_verify_pin_v1", { pin })); }
export async function highlightArm(pin: string, network: NetworkSettings) {
  return statusSchema.parse(await invoke("highlight_arm_v1", { pin, sourceIp: network.outputInterface, destination: network.destination, priority: network.priority }));
}
export async function highlightSelection(project: ProjectV1, selectedIds: string[]) {
  return statusSchema.parse(await invoke("highlight_selection_v1", { project, selectedIds }));
}
export async function highlightDisable() { return statusSchema.parse(await invoke("highlight_disable_v1")); }