import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";

export type SceneAction =
  | { op: "status" | "stop" | "pause" | "disarm" }
  | { op: "resume"; id: number; destination: string; priority: number }
  | { op: "record"; name: string; first: number; count: number; multicast: boolean; seconds: number }
  | { op: "arm"; destination: string; priority: number }
  | { op: "play"; id: number; offsetMs: number; loop: boolean; destination: string; priority: number }
  | { op: "delete"; id: number };

const natural = z.number().int().nonnegative();
const state = z.object({
  phase: z.enum(["idle", "recording", "playing", "paused"]),
  positionMs: natural, durationMs: natural, activeId: natural.nullable(),
  scenes: z.array(z.object({
    id: natural, name: z.string(), durationMs: natural, first: natural, count: natural, received: natural,
  })),
  armed: z.object({ destination: z.string(), priority: natural }).nullable(),
  error: z.string().nullable(), received: natural,
});
export type SceneState = z.infer<typeof state>;

const access = z.object({ url: z.string(), token: z.string() });
export type WebAccess = z.infer<typeof access>;
export async function webAccess() {
  return access.parse(await invoke("web_info_v1"));
}

export async function webSignInLink() {
  return z.string().parse(await invoke("web_sign_in_link_v1"));
}

export async function connectFromLink() {
  const url = new URL(window.location.href);
  const prefix = "#luma-connect=";
  if (!url.hash.startsWith(prefix)) return undefined;
  const code = url.hash.slice(prefix.length);
  url.hash = "";
  window.history.replaceState(window.history.state, "", url);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !/^[a-f0-9]{64}$/.test(code)) {
    throw new Error("Use a new sign-in link from the Luma desktop.");
  }
  const response = await fetch("/api/v1/session", {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { Authorization: `Bearer ${code}` }, signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error("The sign-in link is expired or has already been used.");
  const data: unknown = await response.json();
  return z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).parse(data).token;
}

export async function sceneRequest(action: SceneAction, token?: string) {
  if (token === undefined) return state.parse(await invoke("scene_v1", { action }));
  if (action.op === "arm") throw new Error("Arm output on the desktop.");
  const response = await fetch("/api/v1/scenes", {
    method: "POST", redirect: "error", cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(action), signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401 || response.status === 403) throw new Error("Access denied. Check the session token.");
  const data: unknown = await response.json();
  const failure = z.strictObject({ error: z.string() }).safeParse(data);
  if (!response.ok || failure.success) throw new Error(failure.success ? failure.data.error : "Scene command failed.");
  return state.parse(data);
}
