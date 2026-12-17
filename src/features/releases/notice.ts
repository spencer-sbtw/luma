import { z } from "zod";

export const maxNoticeLength = 16384;
const stableVersion = z.string().regex(/^(?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2}$/);
const notice = z.strictObject({
  version: stableVersion,
  notes: z.string().trim().min(1).max(8192),
});

export function checkNotice(text: string, installed: string) {
  if (text.length > maxNoticeLength || !stableVersion.safeParse(installed).success) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const checked = notice.safeParse(data);
  if (!checked.success) return null;
  const current = installed.split(".").map(Number);
  const difference = checked.data.version.split(".")
    .map((part, index) => Number(part) - current[index]!)
    .find(delta => delta !== 0) ?? 0;
  const comparison = difference > 0 ? "newer" : difference < 0 ? "older" : "same";
  return { ...checked.data, comparison };
}
