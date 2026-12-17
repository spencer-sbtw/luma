import { z } from "zod";

const identity = {
  id: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/),
  // JSON Schema measures Unicode code points, JS string.length counts UTF-16 units.
  name: z.string().min(1).regex(/\S/)
    .refine(value => value.length <= 128 && Array.from(value).length <= 64)
    .meta({ maxLength: 64 }),
};

export const workspaceSchema = z.strictObject({
  version: z.literal(1),
  project: z.strictObject({ schemaVersion: z.literal(1), ...identity }),
  nodes: z.array(z.strictObject({
    ...identity,
    ports: z.int().min(1).max(65535),
  })).max(256),
});

export type Workspace = z.infer<typeof workspaceSchema>;

export function parseWorkspace(input: unknown): Workspace {
  const workspace = workspaceSchema.parse(input);
  const ids = new Set(workspace.nodes.map(node => node.id));
  if (ids.size !== workspace.nodes.length) {
    throw new Error("Duplicate simulated node ID");
  }
  return workspace;
}
