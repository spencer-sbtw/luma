import { z } from "zod";

const position = z.strictObject({ x: z.number(), y: z.number() });
const port = z.strictObject({
  number: z.int().min(0).max(65535),
  direction: z.string(), mode: z.string(), rdm: z.string(),
  protocol: z.string(), universe: z.string(),
});
const node = z.strictObject({
  name: z.string(), ip: z.string(), model: z.string(), label: z.string(),
  planColor: z.string().optional(), lock: z.string().optional(),
  nodeGeneration: z.string().optional(), backlight: z.string().optional(),
  position: position.nullable(), ports: z.array(port).max(64), issues: z.array(z.string()),
});
export const previewSchema = z.strictObject({
  nodes: z.array(node).max(512), warnings: z.array(z.string()),
});
export type Node = z.infer<typeof node>;
export type Port = z.infer<typeof port>;
export type Preview = z.infer<typeof previewSchema>;
