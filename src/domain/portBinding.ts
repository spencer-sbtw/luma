import type { Port } from "./dmxlan";
import { maxUniverse } from "./fixtures";

// Support here describes a logical binding in the file only. RDM remains opaque.
export type OutputBinding = { port: number; protocol: "sACN"; universe: number };
type Description =
  | { supported: true; summary: string; binding: OutputBinding; reason?: never }
  | { supported: false; summary: string; reason: string };

export function describePort(port: Port): Description {
  const { number, direction, mode, protocol, universe, rdm } = port;
  const summary = [
    `Port ${number}`, `${direction || "?"} / ${mode || "?"}`,
    `${protocol || "?"} ${universe || "?"}`, `RDM (raw) ${rdm || "?"}`,
  ].join(" · ");

  if (direction !== "Output" || mode !== "Single") {
    return { supported: false, summary, reason: "Only single-universe outputs are supported." };
  }
  if (protocol === "Art-Net") {
    return { supported: false, summary, reason: "Art-Net ID encoding is unverified for this format." };
  }
  if (protocol !== "sACN") {
    return { supported: false, summary, reason: "Missing or unsupported universe protocol." };
  }
  const id = Number(universe);
  if (!/^\d+$/.test(universe) || id < 1 || id > maxUniverse) {
    return { supported: false, summary, reason: `Expected a decimal sACN universe from 1 to ${maxUniverse}.` };
  }
  return { supported: true, summary, binding: { port: number, protocol: "sACN", universe: id } };
}
