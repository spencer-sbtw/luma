import { expect, it } from "vitest";
import example from "../../contracts/workspace-v1.example.json";
import { z } from "zod";
import schema from "../../contracts/workspace-v1.schema.json";
import { parseWorkspace, workspaceSchema } from "./workspace";

it("matches the Rust schema, normalizing literal versions to integer bounds", () => {
  const actual = z.toJSONSchema(workspaceSchema);
  delete actual.$schema;
  const version = { type: "number", const: 1 };
  expect(actual).toEqual({
    ...schema,
    properties: {
      ...schema.properties,
      version,
      project: {
        ...schema.properties.project,
        properties: { ...schema.properties.project.properties, schemaVersion: version },
      },
    },
  });
  expect(schema.properties.version).toEqual({ type: "integer", minimum: 1, maximum: 1 });
  expect(schema.properties.project.properties.schemaVersion).toEqual(schema.properties.version);
});

const node = example.nodes[0]!;

it("counts Unicode code points for the JSON Schema name limit", () => {
  const named = (count: number) => ({
    ...example, nodes: [{ ...node, name: "🎭".repeat(count) }],
  });
  expect(parseWorkspace(named(33))).toEqual(named(33));
  expect(parseWorkspace(named(64))).toEqual(named(64));
  expect(() => parseWorkspace(named(65))).toThrow();
});

it("accepts the Rust simulator response and preserves IDs", () => {
  expect(parseWorkspace(example)).toEqual(example);
});

it.each([
  null,
  { ...example, version: 2 },
  { ...example, project: { ...example.project, schemaVersion: 2 } },
  { ...example, project: { ...example.project, nodes: [] } },
  { ...example, project: { ...example.project, name: "   " } },
  { ...example, nodes: [node, { ...node, name: "Duplicate" }] },
  { ...example, nodes: [{ ...node, id: "192.0.2.1" }] },
  ...[0, 1.5, "4", 65536].map(ports => ({
    ...example, nodes: [{ ...node, ports }],
  })),
])("rejects incompatible workspace %#", input => {
  expect(() => parseWorkspace(input)).toThrow();
});
