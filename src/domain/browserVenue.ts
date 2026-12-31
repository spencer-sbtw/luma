import { z } from "zod";
import { fixtureAttributeV1Schema, fixturePixelsSchema, fixtureVisualFields, placementV1Schema, planPageV1Schema, projectIdSchema } from "./project";
import { framesSchema } from "./frames";
import { maxFixtures, type Fixture, type Profile } from "./fixtures";

const position = z.number().finite().min(0).max(100);
const entity = z.object({ id: projectIdSchema, name: z.string().max(512), x: position, y: position });
export const browserVenueSchema = z.object({
  markers: z.array(entity.extend({
    universe: z.int().min(1).max(63999), address: z.int().min(1).max(512),
    footprint: z.int().min(1).max(512).nullable(),
    channels: z.partialRecord(fixtureAttributeV1Schema, z.int().min(1).max(512)),
    pixels: fixturePixelsSchema.optional(),
    ...fixtureVisualFields,
  })).max(maxFixtures),
  devices: z.array(entity.extend({ detail: z.string().max(1024).nullable(), markerSize: z.int().min(4).max(48).optional() })).max(512),
  page: planPageV1Schema.nullable(),
  placements: z.array(placementV1Schema).max(768),
});
export type BrowserVenue = z.infer<typeof browserVenueSchema>;
const revision = z.int().min(0).max(0xffffffff);
export const venueSnapshotSchema = z.object({ revision, layout: browserVenueSchema });
export const venueLevelsSchema = z.object({ revision, frames: framesSchema });

export function browserFixtures(layout: BrowserVenue) {
  const fixtures: Fixture[] = layout.markers.map(({ id, name, x, y, universe, address, panInvert, tiltInvert, rotationDeg, hiddenFromPlot, markerSize }) => ({
    id, name, x, y, universe, address, profileId: id, modeId: id,
    ...(panInvert === undefined ? {} : { panInvert }),
    ...(tiltInvert === undefined ? {} : { tiltInvert }),
    ...(rotationDeg === undefined ? {} : { rotationDeg }),
    ...(hiddenFromPlot === undefined ? {} : { hiddenFromPlot }),
    ...(markerSize === undefined ? {} : { markerSize }),
  }));
  const library: Profile[] = layout.markers.flatMap(({ id, name, footprint, channels, pixels }) =>
    footprint === null ? [] : [{ id, name, modes: [{ id, name, footprint, channels, ...(pixels?.length ? { pixels } : {}) }] }]);
  return { fixtures, library };
}
