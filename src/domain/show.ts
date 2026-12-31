import { z } from "zod";
import {
  entityId, maxFixtures, maxUniverse, modeFor, nextPosition, profiles as defaults,
  validateFixture, type Attribute, type Fixture, type Mode, type Profile,
} from "./fixtures";

import { fixturePixelsSchema } from "./project";

const profileSchema = z.object({
  key: z.string().max(512),
  name: z.string().max(512),
  mode: z.string().max(512),
  footprint: z.number().int().min(0).max(512),
  channels: z.record(z.string(), z.number().int().min(1).max(512)),
  pixels: fixturePixelsSchema.optional(),
}).strict();

const fixtureSchema = z.object({
  key: z.string().max(512),
  name: z.string().max(512),
  profile: z.string().max(512),
  mode: z.string().max(512),
  universe: z.number().int().min(0).max(0xffff_ffff),
  address: z.number().int().min(0).max(0xffff),
  typeNumber: z.number().int().min(0).max(0xffff_ffff).optional(),
  patchSpan: z.number().int().min(1).max(512).optional(),
}).strict();

export const showSchema = z.object({
  profiles: z.array(profileSchema).max(512),
  fixtures: z.array(fixtureSchema).max(maxFixtures),
  warnings: z.array(z.string().max(2048)).max(512),
}).strict();

export const profileBatchSchema = z.strictObject({
  profiles: z.array(profileSchema).max(512),
  files: z.array(z.strictObject({
    name: z.string().max(512), accepted: z.number().int().min(0).max(512),
    messages: z.array(z.string().max(2048)).max(20),
  })).max(512),
});
export type ProfileBatch = z.infer<typeof profileBatchSchema>;

export type Show = z.infer<typeof showSchema>;
export type ShowFixture = Show["fixtures"][number];
export type FixtureMapping = { profile: Profile; modeId: string };
export type FixtureMappings = ReadonlyMap<string, FixtureMapping>;

// Do not conflate different MA2 show-local type numbers or modes.
export function fixtureTypeKey(fixture: ShowFixture) {
  return JSON.stringify([fixture.profile, fixture.mode, fixture.typeNumber ?? null]);
}

export function embeddedMode(show: Show, fixture: ShowFixture) {
  const candidates = show.profiles.filter(raw => raw.key === fixture.profile
    && (!fixture.mode || (raw.mode || "default") === fixture.mode) && raw.footprint > 0);
  return candidates.length === 1 ? candidates[0] : undefined;
}

const maLabel = (value: string) => value.trim().replace(/\s+/gu, " ").toLowerCase();

export function automaticMa2Mapping(show: Show, fixture: ShowFixture, library: readonly Profile[]): FixtureMapping | undefined {
  if (!fixture.profile.startsWith("ma2:")) return undefined;
  const label = maLabel(fixture.profile.slice(4));
  if (!label) return undefined;
  const requestedMode = maLabel(fixture.mode);
  const exact: FixtureMapping[] = [];
  const modelOnly: FixtureMapping[] = [];
  for (const profile of library) {
    if (!profile.id.startsWith("import:ma2:")) continue;
    // The stable imported ID preserves the full original MA2 model name even
    // when the project's display name is shortened on save.
    const model = maLabel(profile.id.slice("import:ma2:".length));
    for (const mode of profile.modes) {
      if (requestedMode && maLabel(mode.id) !== requestedMode && maLabel(mode.name) !== requestedMode) continue;
      const candidate = { profile, modeId: mode.id };
      if (label === model) modelOnly.push(candidate);
      else if (mode.id !== "default" && label === maLabel(model + " " + mode.id)) exact.push(candidate);
    }
  }
  const candidates = [...exact, ...modelOnly];
  if (!candidates.length) return undefined;
  // Multiple saved variants are safe only if their physical and displayed
  // mappings are identical. Never use channel count as the sole identifier.
  const first = candidates.find(item => item.modeId === "default") ?? candidates[0]!;
  const mode = first.profile.modes.find(item => item.id === first.modeId)!;
  if (candidates.some(item => item.profile.id !== first.profile.id ||
      modeImportRelation(mode, item.profile.modes.find(candidate => candidate.id === item.modeId)!) !== "same")) return undefined;
  if (mode.footprint < (fixture.patchSpan ?? 1) || mode.footprint < 1 || fixture.address + mode.footprint - 1 > 512) return undefined;
  // A conflicting staged definition must not silently be replaced by a saved
  // mapping that happens to have the same model label.
  if (show.profiles.some(raw => raw.key.startsWith("ma2:") &&
      importedProfileId(raw) === first.profile.id &&
      (raw.mode || "default") === mode.id && modeImportRelation(mode, importMode(raw)) === "conflict")) return undefined;
  return first;
}

export function chosenMode(show: Show, fixture: ShowFixture, mappings: FixtureMappings, library: readonly Profile[] = []) {
  const explicit = mappings.get(fixtureTypeKey(fixture));
  if (explicit) return explicit.profile.modes.find(mode => mode.id === explicit.modeId);
  if (fixture.profile.startsWith("ma2:")) {
    const automatic = automaticMa2Mapping(show, fixture, library);
    return automatic?.profile.modes.find(mode => mode.id === automatic.modeId);
  }
  return fixture.patchSpan !== undefined ? undefined : embeddedMode(show, fixture);
}

const attributes: ReadonlySet<string> = new Set(["intensity", "red", "green", "blue", "white", "amber", "pan", "tilt", "panFine", "tiltFine"]);
type ImportedMode = { profileId: string; modeId: string };

function isAttribute(value: string): value is Attribute {
  return attributes.has(value);
}

export type ShowImportResult = {
  profiles: Profile[];
  fixtures: Fixture[];
  profileCount: number;
  fixtureCount: number;
  warnings: string[];
};

function channelSignature(channels: Readonly<Record<string, number | undefined>>) {
  return JSON.stringify(Object.entries(channels).sort());
}

// Only enrich a saved mode when the physical layout and all existing visual
// mappings agree. Never overwrite a conflicting definition or its footprint.
export function modeImportRelation(saved: Mode, incoming: Mode): "same" | "enrich" | "conflict" {
  if (saved.footprint !== incoming.footprint) return "conflict";
  const previousPixels = saved.pixels ?? [];
  const nextPixels = incoming.pixels ?? [];
  const equalPixels = previousPixels.length === nextPixels.length &&
    previousPixels.every((cell, i) => channelSignature(cell) === channelSignature(nextPixels[i]!));
  if (channelSignature(saved.channels) === channelSignature(incoming.channels) && equalPixels) return "same";
  if (previousPixels.length && !equalPixels) return "conflict";
  if (Object.entries(saved.channels).some(([attribute, offset]) => incoming.channels[attribute as Attribute] !== offset)) return "conflict";
  return "enrich";
}

export function importMode(raw: Show["profiles"][number]): Mode {
  const channels: Partial<Record<Attribute, number>> = {};
  for (const [attribute, offset] of Object.entries(raw.channels)) {
    if (isAttribute(attribute)) channels[attribute] = offset;
  }
  return {
    id: raw.mode || "default",
    name: raw.mode || "Default",
    footprint: raw.footprint,
    channels,
    ...(raw.pixels?.length ? { pixels: raw.pixels } : {}),
  };
}

export function importedProfileId(profile: Show["profiles"][number]) {
  const prefix = profile.key.startsWith("ma2:") ? `import:ma2:${profile.name}` : `import:gdtf:${profile.key}`;
  return prefix.slice(0, 512);
}

export function importShow(
  show: Show,
  fixtures: readonly Fixture[],
  library: readonly Profile[] = defaults,
  mappings: FixtureMappings = new Map(),
): ShowImportResult {
  const updatedLibrary = new Map(library.map(profile => [profile.id, profile] as const));
  const aliases = new Map<string, ImportedMode[]>();
  const warnings = [...show.warnings];
  const addedProfileIds = new Set<string>();

  for (const raw of show.profiles) {
    const profileId = importedProfileId(raw);
    const existing = updatedLibrary.get(profileId);
    const modeId = raw.mode || "default";
    const mode = importMode(raw);
    const modes = [...(existing?.modes ?? [])];
    const index = modes.findIndex(candidate => candidate.id === mode.id);
    if (index >= 0) {
      const saved = modes[index]!;
      const relation = modeImportRelation(saved, mode);
      if (relation === "conflict") {
        warnings.push(`Existing mode ${raw.name} / ${mode.name} differs; its saved definition was preserved.`);
        continue;
      }
      if (relation === "enrich") {
        modes[index] = { ...mode, name: saved.name };
        addedProfileIds.add(profileId);
      }
    } else {
      modes.push(mode);
      addedProfileIds.add(profileId);
    }
    updatedLibrary.set(profileId, {
      id: profileId,
      name: raw.name,
      source: raw.key.startsWith("ma2:") ? "grandMA2" : "GDTF",
      modes,
    });

    const alias: ImportedMode = { profileId, modeId };
    const targets = aliases.get(raw.key) ?? [];
    if (!targets.some(target => target.profileId === profileId && target.modeId === modeId)) {
      targets.push(alias);
      aliases.set(raw.key, targets);
    }
  }

  // Only bring in the library modes actually used by the selected fixtures.
  for (const raw of show.fixtures) {
    const mapping = mappings.get(fixtureTypeKey(raw));
    const selected = mapping?.profile.modes.find(mode => mode.id === mapping.modeId);
    if (!mapping || !selected) continue;
    const existing = updatedLibrary.get(mapping.profile.id);
    if (existing?.modes.some(mode => mode.id === selected.id)) continue;
    updatedLibrary.set(mapping.profile.id, {
      ...mapping.profile,
      name: existing?.name ?? mapping.profile.name,
      modes: [...(existing?.modes ?? []), selected],
    });
    addedProfileIds.add(mapping.profile.id);
  }

  const nextFixtures = [...fixtures];
  const knownIds = new Set(nextFixtures.map(fixture => fixture.id));
  const importedProfiles = [...updatedLibrary.values()];
  let fixtureCount = 0;

  for (const [index, raw] of show.fixtures.entries()) {
    if (!raw.universe || !raw.address) {
      warnings.push(`${raw.name || `Fixture ${index + 1}`} has no supported patch address and was left in preview.`);
      continue;
    }
    if (raw.universe > maxUniverse || raw.address > 512) {
      warnings.push(`${raw.name || `Fixture ${index + 1}`} has an out-of-range sACN universe or DMX address and was not added.`);
      continue;
    }
    if (nextFixtures.length >= maxFixtures) {
      warnings.push("The session fixture limit was reached; remaining fixtures were left in preview.");
      break;
    }

    const targets = aliases.get(raw.profile) ?? [];
    const modeTargets = raw.mode
      ? targets.filter(candidate => candidate.modeId === raw.mode)
      : targets;
    const manual = mappings.get(fixtureTypeKey(raw));
    const matching = manual ?? automaticMa2Mapping(show, raw, importedProfiles);
    const target = matching
      ? { profileId: matching.profile.id, modeId: matching.modeId }
      : !raw.profile.startsWith("ma2:") && raw.patchSpan === undefined && modeTargets.length === 1 ? modeTargets[0] : undefined;
    const mode = target && modeFor(target, importedProfiles);
    if (!target || !mode || mode.footprint < (raw.patchSpan ?? 1)) {
      warnings.push(`${raw.name || `Fixture ${index + 1}`} needs a verified fixture type and mode; it was left in preview.`);
      continue;
    }
    const { profileId, modeId } = target;
    const existing = nextFixtures.find(fixture => raw.key && fixture.source === raw.key);
    if (existing) {
      warnings.push(`${raw.name || `Fixture ${index + 1}`} was already imported and was left unchanged.`);
      continue;
    }
    const id = entityId();
    if (knownIds.has(id)) {
      throw new Error("Fixture ID allocation returned a duplicate ID.");
    }

    const candidate: Fixture = {
      id,
      source: raw.key || undefined,
      name: raw.name.trim() || `Imported fixture ${index + 1}`,
      profileId,
      modeId,
      universe: raw.universe,
      address: raw.address,
      ...nextPosition(nextFixtures),
    };
    if (Array.from(candidate.name).length > 64) {
      warnings.push(`${candidate.name.slice(0, 64)} has a name longer than the session limit and was not added.`);
      continue;
    }
    const errors = validateFixture(candidate, nextFixtures, importedProfiles);
    if (errors.length) {
      warnings.push(`${candidate.name} was not added: ${errors.join(" ")}`);
      continue;
    }
    nextFixtures.push(candidate);
    knownIds.add(id);
    fixtureCount++;
  }

  return {
    profiles: importedProfiles,
    fixtures: nextFixtures,
    profileCount: addedProfileIds.size,
    fixtureCount,
    warnings: [...new Set(warnings)],
  };
}
