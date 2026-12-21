import { z } from "zod";
import { maxUniverse } from "./fixtures";

export const staleMs = 2500;
export const maxUniverses = 16;
export const frameSchema = z.strictObject({
  universe: z.int().min(1).max(maxUniverse),
  slots: z.array(z.int().min(0).max(255)).max(512),
  ageMs: z.int().min(0).max(4294967295),
});
export type Frame = Readonly<Omit<z.infer<typeof frameSchema>, "slots"> & { slots: readonly number[] }>;
export const framesSchema = z.array(frameSchema).max(maxUniverses);

export interface Input {
  start(address: string, universes: readonly number[], multicast?: boolean): Promise<void>;
  read(): Promise<readonly Frame[]>;
  stop(): Promise<void>;
}
