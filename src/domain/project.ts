import { z } from "zod";
import { maxFixtures } from "./fixtures";

export const projectIdSchema = z.string().regex(
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
);

const boundedText = (max: number) => z.string()
  .refine(value => Array.from(value).length <= max, `Must be at most ${max} Unicode code points`);
const name = boundedText(64).min(1).regex(/\S/);
const optionalText = boundedText(1024);

export const protocolAddressV1Schema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("sacn"), universe: z.int().min(1).max(63999) }),
  z.strictObject({ kind: z.literal("artnet"), portAddress: z.int().min(0).max(32767) }),
]);

export const pdfAssetV1Schema = z.strictObject({
  id: projectIdSchema,
  fileName: optionalText.min(1),
  byteLength: z.number().int().positive().max(268435456),
});

export const planPageV1Schema = z.strictObject({
  id: projectIdSchema,
  assetId: projectIdSchema,
  pageIndex: z.number().int().nonnegative(),
});

export const fixtureAttributeV1Schema = z.enum([
  "intensity", "red", "green", "blue", "white", "amber", "pan", "tilt", "panFine", "tiltFine",
]);

export const pixelAttributeV1Schema = z.enum(["intensity", "red", "green", "blue", "white", "amber"]);
export const fixturePixelsSchema = z.array(z.partialRecord(pixelAttributeV1Schema, z.int().min(1).max(512))).max(512);
export const fixtureVisualFields = {
  panInvert: z.boolean().optional(),
  tiltInvert: z.boolean().optional(),
  rotationDeg: z.number().finite().min(0).lt(360).optional(),
  hiddenFromPlot: z.boolean().optional(),
  markerSize: z.int().min(4).max(48).optional(),
};

export const fixtureModeV1Schema = z.strictObject({
  id: boundedText(512).min(1).regex(/\S/),
  name,
  footprint: z.number().int().min(1).max(512),
  channels: z.partialRecord(fixtureAttributeV1Schema, z.number().int().min(1).max(512)),
  pixels: fixturePixelsSchema.optional(),
});

export const fixtureTypeV1Schema = z.strictObject({
  id: boundedText(512).min(1).regex(/\S/),
  name,
  modes: z.array(fixtureModeV1Schema),
});

export const patchBreakV1Schema = z.strictObject({
  id: projectIdSchema,
  breakNumber: z.number().int().min(1).max(65535),
  address: z.number().int().min(1).max(512),
  footprint: z.number().int().min(1).max(512),
  protocolAddress: protocolAddressV1Schema,
});

const gridPosition = z.strictObject({
  x: z.number().finite().min(0).max(100),
  y: z.number().finite().min(0).max(100),
});
const offlineIpv4 = z.ipv4().refine(ip => {
  const first = Number(ip.split(".")[0]);
  return first > 0 && first < 224 && first !== 127;
});

export const fixtureV1Schema = z.strictObject({
  id: projectIdSchema,
  name,
  typeId: boundedText(512).min(1).regex(/\S/),
  modeId: boundedText(512).min(1).regex(/\S/),
  patchBreaks: z.array(patchBreakV1Schema).max(32),
  ...fixtureVisualFields,
  gridPosition: gridPosition.optional(),
  source: boundedText(512).min(1).regex(/\S/).optional(),
});

export const devicePortV1Schema = z.strictObject({
  number: z.number().int().min(1).max(65535),
  direction: z.enum(["input", "output", "unknown"]),
  binding: protocolAddressV1Schema.optional(),
});

export const deviceV1Schema = z.strictObject({
  id: projectIdSchema,
  name,
  vendor: optionalText.optional(),
  model: optionalText.optional(),
  gridPosition: gridPosition.optional(),
  offlineIp: offlineIpv4.optional(),
  markerSize: z.int().min(4).max(48).optional(),
  ports: z.array(devicePortV1Schema).max(64),
});

export const placementV1Schema = z.strictObject({
  target: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("fixture"), id: projectIdSchema }),
    z.strictObject({ kind: z.literal("device"), id: projectIdSchema }),
  ]),
  pageId: projectIdSchema,
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  rotationDeg: z.number().finite().min(0).lt(360),
});

export const logicalAssociationV1Schema = z.strictObject({
  id: projectIdSchema,
  fixtureId: projectIdSchema,
  breakId: projectIdSchema,
  deviceId: projectIdSchema,
  portNumber: z.number().int().min(1).max(65535),
  kind: z.literal("logical"),
  note: optionalText.optional(),
});

const projectShape = {
  schemaVersion: z.literal(1),
  id: projectIdSchema,
  name,
  pdfAssets: z.array(pdfAssetV1Schema).max(32),
  pages: z.array(planPageV1Schema).max(512),
  fixtureTypes: z.array(fixtureTypeV1Schema).max(512),
  fixtures: z.array(fixtureV1Schema).max(maxFixtures),
  devices: z.array(deviceV1Schema).max(512),
  placements: z.array(placementV1Schema).max(768),
  associations: z.array(logicalAssociationV1Schema).max(8192),
};

const addressKey = (address: z.infer<typeof protocolAddressV1Schema>) =>
  address.kind === "sacn" ? `sacn:${address.universe}` : `artnet:${address.portAddress}`;

export const projectV1Schema = z.strictObject(projectShape).superRefine((project, ctx) => {
  const ids = new Set<string>();
  const addId = (id: string, path: (string | number)[]) => {
    if (ids.has(id)) ctx.addIssue({ code: "custom", path, message: "Duplicate project ID" });
    ids.add(id);
  };
  addId(project.id, ["id"]);
  const assets = new Map<string, z.infer<typeof pdfAssetV1Schema>>();
  project.pdfAssets.forEach((asset, i) => {
    addId(asset.id, ["pdfAssets", i, "id"]);
    assets.set(asset.id, asset);
    if (/[/\\\p{Cc}]/u.test(asset.fileName) || asset.fileName === "." || asset.fileName === "..") {
      ctx.addIssue({ code: "custom", path: ["pdfAssets", i, "fileName"], message: "Expected a safe display basename" });
    }
  });
  const pages = new Map<string, z.infer<typeof planPageV1Schema>>();
  project.pages.forEach((page, i) => {
    addId(page.id, ["pages", i, "id"]);
    pages.set(page.id, page);
    if (!assets.has(page.assetId)) {
      ctx.addIssue({ code: "custom", path: ["pages", i, "assetId"], message: "Unknown PDF asset" });
    }
  });

  const typeIds = new Set<string>();
  const modesByType = new Map<string, Set<string>>();
  let modeCount = 0;
  project.fixtureTypes.forEach((type, ti) => {
    if (typeIds.has(type.id)) ctx.addIssue({ code: "custom", path: ["fixtureTypes", ti, "id"], message: "Duplicate fixture type ID" });
    typeIds.add(type.id);
    const typeModes = new Set<string>();
    type.modes.forEach((mode, mi) => {
      modeCount++;
      if (typeModes.has(mode.id)) ctx.addIssue({ code: "custom", path: ["fixtureTypes", ti, "modes", mi, "id"], message: "Duplicate fixture mode ID within the same type" });
      typeModes.add(mode.id);
      for (const [attribute, slot] of Object.entries(mode.channels)) {
        if (slot > mode.footprint) {
          ctx.addIssue({ code: "custom", path: ["fixtureTypes", ti, "modes", mi, "channels", attribute], message: "Channel slot exceeds mode footprint" });
        }
      }
      mode.pixels?.forEach((pixel, pi) => {
        for (const [attribute, slot] of Object.entries(pixel)) {
          if (slot > mode.footprint) ctx.addIssue({ code: "custom", path: ["fixtureTypes", ti, "modes", mi, "pixels", pi, attribute], message: "Pixel slot exceeds mode footprint" });
        }
      });
    });
    modesByType.set(type.id, typeModes);
  });
  if (modeCount > 512) ctx.addIssue({ code: "custom", path: ["fixtureTypes"], message: "Too many fixture modes" });

  const fixtures = new Map(project.fixtures.map(fixture => [fixture.id, fixture]));
  const breaks = new Map<string, { fixture: z.infer<typeof fixtureV1Schema>; item: z.infer<typeof patchBreakV1Schema> }>();
  const occupied: Array<{ address: string; start: number; end: number; path: (string | number)[] }> = [];
  project.fixtures.forEach((fixture, fi) => {
    addId(fixture.id, ["fixtures", fi, "id"]);
    const modeSet = modesByType.get(fixture.typeId);
    if (!modeSet || !modeSet.has(fixture.modeId)) {
      ctx.addIssue({ code: "custom", path: ["fixtures", fi, "modeId"], message: "Unknown fixture type or mode" });
    }
    const breakIds = new Set<string>();
    const breakNumbers = new Set<number>();
    fixture.patchBreaks.forEach((item, bi) => {
      addId(item.id, ["fixtures", fi, "patchBreaks", bi, "id"]);
      if (breakIds.has(item.id) || breakNumbers.has(item.breakNumber)) {
        ctx.addIssue({ code: "custom", path: ["fixtures", fi, "patchBreaks", bi], message: "Duplicate patch break ID or number" });
      }
      breakIds.add(item.id);
      breakNumbers.add(item.breakNumber);
      if (item.address + item.footprint - 1 > 512) {
        ctx.addIssue({ code: "custom", path: ["fixtures", fi, "patchBreaks", bi], message: "Patch range exceeds DMX slots" });
      }
      breaks.set(item.id, { fixture, item });
      occupied.push({ address: addressKey(item.protocolAddress), start: item.address, end: item.address + item.footprint - 1, path: ["fixtures", fi, "patchBreaks", bi] });
    });
  });

  const devices = new Map(project.devices.map(device => [device.id, device]));
  const ports = new Map<string, z.infer<typeof devicePortV1Schema>>();
  project.devices.forEach((device, di) => {
    addId(device.id, ["devices", di, "id"]);
    const portNumbers = new Set<number>();
    device.ports.forEach((port, pi) => {
      if (portNumbers.has(port.number)) ctx.addIssue({ code: "custom", path: ["devices", di, "ports", pi, "number"], message: "Duplicate device port number" });
      portNumbers.add(port.number);
      if (port.direction !== "output" && port.binding !== undefined) {
        ctx.addIssue({ code: "custom", path: ["devices", di, "ports", pi, "binding"], message: "Only output ports may have bindings" });
      }
      ports.set(`${device.id}:${port.number}`, port);
    });
  });

  occupied.forEach((range, i) => {
    if (occupied.slice(0, i).some(other =>
      other.address === range.address && other.start <= range.end && range.start <= other.end,
    )) {
      ctx.addIssue({ code: "custom", path: range.path, message: "Patch ranges overlap on the same protocol address" });
    }
  });
  const targets = new Set<string>();
  project.placements.forEach((placement, i) => {
    const key = `${placement.target.kind}:${placement.target.id}`;
    if (targets.has(key)) ctx.addIssue({ code: "custom", path: ["placements", i, "target"], message: "Entity already has a placement" });
    targets.add(key);
    if (!pages.has(placement.pageId)) ctx.addIssue({ code: "custom", path: ["placements", i, "pageId"], message: "Unknown page" });
    if (placement.target.kind === "fixture" ? !fixtures.has(placement.target.id) : !devices.has(placement.target.id)) {
      ctx.addIssue({ code: "custom", path: ["placements", i, "target"], message: "Unknown placement target" });
    }
  });
  const associationKeys = new Set<string>();
  project.associations.forEach((association, i) => {
    addId(association.id, ["associations", i, "id"]);
    const key = `${association.fixtureId}:${association.breakId}:${association.deviceId}:${association.portNumber}`;
    if (associationKeys.has(key)) ctx.addIssue({ code: "custom", path: ["associations", i], message: "Repeated logical association" });
    associationKeys.add(key);
    const fixture = fixtures.get(association.fixtureId);
    const patchBreak = breaks.get(association.breakId);
    const port = ports.get(`${association.deviceId}:${association.portNumber}`);
    if (!fixture || !patchBreak || patchBreak.fixture.id !== association.fixtureId
      || !devices.has(association.deviceId) || !port || port.direction !== "output"
      || !port.binding || !patchBreak || addressKey(port.binding) !== addressKey(patchBreak.item.protocolAddress)) {
      ctx.addIssue({ code: "custom", path: ["associations", i], message: "Association does not match an explicit fixture break and output binding" });
    }
  });
});

export const projectManifestV1Schema = z.strictObject({
  version: z.literal(1),
  project: projectV1Schema,
});

export type Id = z.infer<typeof projectIdSchema>;
export type ProtocolAddressV1 = z.infer<typeof protocolAddressV1Schema>;
export type PdfAssetV1 = z.infer<typeof pdfAssetV1Schema>;
export type PlanPageV1 = z.infer<typeof planPageV1Schema>;
export type FixtureAttributeV1 = z.infer<typeof fixtureAttributeV1Schema>;
export type FixtureModeV1 = z.infer<typeof fixtureModeV1Schema>;
export type FixtureTypeV1 = z.infer<typeof fixtureTypeV1Schema>;
export type PatchBreakV1 = z.infer<typeof patchBreakV1Schema>;
export type FixtureV1 = z.infer<typeof fixtureV1Schema>;
export type DevicePortV1 = z.infer<typeof devicePortV1Schema>;
export type DeviceV1 = z.infer<typeof deviceV1Schema>;
export type PlacementV1 = z.infer<typeof placementV1Schema>;
export type LogicalAssociationV1 = z.infer<typeof logicalAssociationV1Schema>;
export type ProjectV1 = z.infer<typeof projectV1Schema>;
export type ProjectManifestV1 = z.infer<typeof projectManifestV1Schema>;

export type ProjectErrorCodeV1 =
  | "IO" | "INVALID_ARCHIVE" | "INVALID_MANIFEST" | "UNSUPPORTED_VERSION"
  | "LIMIT_EXCEEDED" | "ASSET_MISSING" | "ASSET_CORRUPT" | "INVALID_PDF"
  | "PROJECT_INVALID" | "ASSET_UNAVAILABLE" | "WRITE_FAILED";

export const projectErrorV1Schema = z.strictObject({
  code: z.enum([
    "IO", "INVALID_ARCHIVE", "INVALID_MANIFEST", "UNSUPPORTED_VERSION",
    "LIMIT_EXCEEDED", "ASSET_MISSING", "ASSET_CORRUPT", "INVALID_PDF",
    "PROJECT_INVALID", "ASSET_UNAVAILABLE", "WRITE_FAILED",
  ]),
  message: boundedText(1024).min(1),
  issues: z.array(z.strictObject({
    path: boundedText(1024),
    code: boundedText(128).min(1),
    message: boundedText(1024).min(1),
  })).max(128).optional(),
});

export interface ProjectErrorV1 {
  code: ProjectErrorCodeV1;
  message: string;
  issues?: Array<{ path: string; code: string; message: string }>;
}

export type FileCommandResultV1<T> =
  | { status: "ok"; value: T }
  | { status: "cancelled" }
  | { status: "error"; error: ProjectErrorV1 };

export interface PlotAssetSourceV1 {
  readPdf(assetId: Id): Promise<Uint8Array>;
}

export interface PlotEditorInputV1 {
  page: PlanPageV1;
  placements: readonly PlacementV1[];
  assets: PlotAssetSourceV1;
  onPlacementsChanged(next: PlacementV1[]): void;
}
