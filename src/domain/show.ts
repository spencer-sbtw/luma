import { z } from "zod";
import {
  entityId, maxFixtures, maxUniverse, modeFor, nextPosition, profiles as defaults,
  validateFixture, type Attribute, type Fixture, type Mode, type Profile,
} from "./fixtures";

const profileSchema = z.object({
  key: z.string().max(512),
  name: z.string().max(512),
  mode: z.string().max(512),
  footprint: z.number().int().min(0).max(512),
  channels: z.record(z.string(), z.number().int().min(1).max(512)),
}).strict();

const fixtureSchema = z.object({
  key: z.string().max(512),
  name: z.string().max(512),
  profile: z.string().max(512),
  mode: z.string().max(512),
  universe: z.number().int().min(0).max(0xffff_ffff),
  address: z.number().int().min(0).max(0xffff),
}).strict();

export const showSchema = z.object({
  profiles: z.array(profileSchema).max(512),
  fixtures: z.array(fixtureSchema).max(maxFixtures),
  warnings: z.array(z.string().max(2048)).max(512),
}).strict();

export type Show = z.infer<typeof showSchema>;

const attributes: ReadonlySet<string> = new Set(["intensity", "red", "green", "blue", "white", "amber"]);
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

function importedProfileId(profile: Show["profiles"][number]) {
  const prefix = profile.key.startsWith("ma2:") ? `import:ma2:${profile.name}` : `import:gdtf:${profile.key}`;
  return prefix.slice(0, 512);
}

export function importShow(
  show: Show,
  fixtures: readonly Fixture[],
  library: readonly Profile[] = defaults,
): ShowImportResult {
  const updatedLibrary = new Map(library.map(profile => [profile.id, profile] as const));
  const aliases = new Map<string, ImportedMode[]>();
  const warnings = [...show.warnings];
  const profileCount = new Set(show.profiles.map(importedProfileId)).size;

  for (const raw of show.profiles) {
    const profileId = importedProfileId(raw);
    const existing = updatedLibrary.get(profileId);
    const modeId = raw.mode || "default";
    const channels: Partial<Record<Attribute, number>> = {};
    for (const [attribute, offset] of Object.entries(raw.channels)) {
      if (isAttribute(attribute)) channels[attribute] = offset;
    }

    const mode: Mode = {
      id: modeId,
      name: raw.mode || "Default",
      footprint: raw.footprint,
      channels,
    };
    const modes = [...(existing?.modes ?? [])];
    const index = modes.findIndex(candidate => candidate.id === mode.id);
    if (index >= 0) modes[index] = mode;
    else modes.push(mode);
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
    const target = modeTargets.length === 1 ? modeTargets[0] : undefined;
    const profileId = target?.profileId ?? `unresolved:${raw.profile || "missing"}`;
    const profile = importedProfiles.find(candidate => candidate.id === profileId);
    const matchingMode = raw.mode
      ? profile?.modes.find(candidate => candidate.id === raw.mode)
      : undefined;
    const modeId = raw.mode
      ? matchingMode?.id ?? raw.mode
      : target?.modeId ?? (profile?.modes.length === 1 ? profile.modes[0]!.id : "");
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
    if (modeFor(candidate, importedProfiles)) {
      const errors = validateFixture(candidate, nextFixtures, importedProfiles);
      if (errors.length) {
        warnings.push(`${candidate.name} was not added: ${errors.join(" ")}`);
        continue;
      }
    } else if (nextFixtures.some(other =>
      other.universe === candidate.universe && other.address === candidate.address
    )) {
      warnings.push(`${candidate.name} has an unresolved profile and conflicts at its patch start address; it was not added.`);
      continue;
    } else {
      warnings.push(`${candidate.name} was imported with an unresolved fixture type or mode. Review it in Fixture patch.`);
    }
    nextFixtures.push(candidate);
    knownIds.add(id);
    fixtureCount++;
  }

  return {
    profiles: importedProfiles,
    fixtures: nextFixtures,
    profileCount,
    fixtureCount,
    warnings: [...new Set(warnings)],
  };
}
