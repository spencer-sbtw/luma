import { z } from "zod";
import { maxUniverse } from "./fixtures";

export const staleMs = 2500;
export const maxUniverses = 512;
export const frameSchema = z.strictObject({
  universe: z.int().min(1).max(maxUniverse),
  slots: z.array(z.int().min(0).max(255)).max(512),
  ageMs: z.int().min(0).max(4294967295),
});
export type Frame = Readonly<Omit<z.infer<typeof frameSchema>, "slots"> & { slots: readonly number[] }>;
export const framesSchema = z.array(frameSchema).max(maxUniverses);

export const sourceSchema = z.strictObject({
  cid: z.string().regex(/^[0-9a-f]{32}$/),
  name: z.string().max(128),
  ip: z.ipv4().nullable(),
  priority: z.int().min(0).max(200),
  ageMs: z.int().min(0).max(4294967295),
  slots: z.array(z.int().min(0).max(255)).max(512),
  automatic: z.boolean(),
});
export const sourcesSchema = z.array(sourceSchema).max(8);
export type SacnSource = z.infer<typeof sourceSchema>;

const diagnosticCount = z.int().min(0).max(4294967295);
export const receiveDiagnosticsSchema = z.strictObject({
  interface: z.ipv4(),
  groups: z.array(z.int().min(1).max(maxUniverse)).max(maxUniverses + 512),
  total: diagnosticCount,
  loopback: diagnosticCount,
  accepted: diagnosticCount,
  preview: diagnosticCount,
  synchronized: diagnosticCount,
  nonDmx: diagnosticCount,
  invalid: diagnosticCount,
  unsubscribed: diagnosticCount,
  staleOrDuplicate: diagnosticCount,
});
export type ReceiveDiagnostics = z.infer<typeof receiveDiagnosticsSchema>;

export interface Input {
  diagnostics?(): Promise<ReceiveDiagnostics>;
  sources?(universe: number): Promise<readonly SacnSource[]>;
  start(address: string, universes: readonly number[], multicast?: boolean, multicastInterface?: string): Promise<void>;
  read(): Promise<readonly Frame[]>;
  stop(): Promise<void>;
}
