import { z } from "zod";
import { expect, it } from "vitest";
import schema from "../../contracts/frame-v1.schema.json";
import { frameSchema, framesSchema, maxUniverses } from "./frames";

it("validates the Rust frame contract with a bounded snapshot", () => {
  const actual = z.toJSONSchema(frameSchema);
  delete actual.$schema;
  expect(actual).toEqual(schema);
  const frame = { universe: 63999, slots: [0, 255], ageMs: 0 };
  expect(framesSchema.parse([frame])).toEqual([frame]);
  for (const invalid of [{ slots: [256] }, { slots: Array(513).fill(0) },
    { ageMs: -1 }, { universe: 0 }, { universe: 64000 }]) {
    expect(() => frameSchema.parse({ ...frame, ...invalid })).toThrow();
  }
  expect(framesSchema.parse(Array(maxUniverses).fill(frame))).toHaveLength(maxUniverses);
  expect(() => framesSchema.parse(Array(maxUniverses + 1).fill(frame))).toThrow();
});
