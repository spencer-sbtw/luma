import { z } from "zod";

export type NetworkSettings = { multicast: boolean; multicastInterface: string; outputInterface: string; destination: string; priority: number };
export const defaultNetwork: NetworkSettings = { multicast: true, multicastInterface: "", outputInterface: "", destination: "multicast", priority: 100 };
const key = "luma.network.v1";
const schema = z.object({ multicast: z.boolean(), multicastInterface: z.string(), outputInterface: z.string(), destination: z.string(), priority: z.number().int().min(0).max(200) });
function localIPv4(value: string) {
  const first = Number(value.split(".")[0]);
  return z.ipv4().safeParse(value).success && first >= 1 && first <= 223;
}

export function validateNetwork(value: NetworkSettings, requireOutput = false): string | null {
  if (value.multicastInterface && !localIPv4(value.multicastInterface)) return "Enter a valid receive interface local IPv4, or leave it blank for Auto.";
  if ((requireOutput || value.outputInterface) && !localIPv4(value.outputInterface)) return "Enter an explicit local IPv4 address of the output adapter.";
  if (value.destination !== "multicast" && !localIPv4(value.destination)) return "Enter a unicast IPv4 address or multicast.";
  if (!Number.isInteger(value.priority) || value.priority < 0 || value.priority > 200) return "Priority must be a whole number from 0 to 200.";
  return null;
}

export function readNetwork(): NetworkSettings {
  try {
    const saved = schema.safeParse(JSON.parse(localStorage.getItem(key) ?? "null"));
    if (saved.success && !validateNetwork(saved.data)) return saved.data;
  } catch { /* Unavailable storage must never arm output. */ }
  return { ...defaultNetwork };
}

export function persistNetwork(value: NetworkSettings) {
  const parsed = schema.parse(value);
  if (validateNetwork(parsed)) throw new Error("Invalid network configuration.");
  try { localStorage.setItem(key, JSON.stringify(parsed)); } catch { /* Session only if storage is unavailable. */ }
}