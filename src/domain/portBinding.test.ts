import { expect, it } from "vitest";
import type { Port } from "./dmxlan";
import { describePort } from "./portBinding";

const output: Port = {
  number: 3, direction: "Output", mode: "Single", rdm: "1", protocol: "sACN", universe: "1",
};

it.each(["1", "00042", "63999"])("recognises decimal sACN output %s without reinterpreting RDM", universe => {
  const port = Object.freeze({ ...output, universe });
  expect(describePort(port)).toEqual({
    supported: true,
    binding: { port: 3, protocol: "sACN", universe: Number(universe) },
    summary: `Port 3 · Output / Single · sACN ${universe} · RDM (raw) 1`,
  });
});

it.each(["", "0", "64000", "-1", "+1", " 1", "1\n", "1.5", "1e2", "0x10"])(
  "rejects invalid or ambiguous sACN input %j", universe => {
    const result = describePort({ ...output, universe });
    expect(result.supported).toBe(false);
    expect(result.reason).toContain("63999");
  },
);

it.each(["-1", "0", "1", "0A"])("keeps Art-Net ID %s unresolved", universe => {
  const result = describePort({ ...output, protocol: "Art-Net", universe });
  expect(result.supported).toBe(false);
  expect(result.reason).toContain("Art-Net");
  expect(result.summary).toContain(`Art-Net ${universe}`);
});

it.each([{ direction: "Input" }, { mode: "HTP" }, { protocol: "Shownet" }])(
  "preserves unsupported metadata %#", fields => {
    const result = describePort({ ...output, ...fields, rdm: "unknown" });
    expect(result.supported).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(result.summary).toContain(Object.values(fields)[0]);
    expect(result.summary).toContain("RDM (raw) unknown");
  },
);
