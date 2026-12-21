// Derived fixture data: Open Fixture Library (MIT). See docs/OFL-LICENSE.txt.
import { lstat, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [root, sourceCommit, out] = process.argv.slice(2);
if (!root || !/^[0-9a-f]{40}$/.test(sourceCommit ?? "") || !out) {
  throw new Error("Usage: node scripts/build-ofl-catalog.mjs FIXTURES_DIR COMMIT_SHA OUT_JSON");
}
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.trim() &&
  !/[\x00-\x1f\x7f]/.test(value) && [...value].length <= 64;
const slug = /^[a-z0-9][a-z0-9-]{0,79}$/;
const colors = new Map(["Red", "Green", "Blue", "White", "Amber"].map(color => [color, color.toLowerCase()]));

async function read(path) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error("Invalid catalogue input file");
  return JSON.parse(await readFile(path, "utf8"));
}

function fixtureModes(fixture) {
  const table = record(fixture.availableChannels) ? fixture.availableChannels : {};
  const fine = new Map(), switching = new Set();
  for (const [key, channel] of Object.entries(table)) {
    if (!record(channel)) continue;
    for (const alias of Array.isArray(channel.fineChannelAliases) ? channel.fineChannelAliases : []) {
      if (typeof alias === "string") fine.set(alias, fine.has(alias) ? null : key);
    }
    for (const capability of [channel.capability, ...(Array.isArray(channel.capabilities) ? channel.capabilities : [])]) {
      if (record(capability?.switchChannels)) {
        for (const alias of Object.keys(capability.switchChannels)) switching.add(alias);
      }
    }
  }
  if (!Array.isArray(fixture.modes) || fixture.modes.length > 128) return [];
  const names = new Set(), modes = [];
  for (const mode of fixture.modes) {
    const channels = mode?.channels;
    if (!text(mode?.name) || names.has(mode.name) || !Array.isArray(channels) ||
      channels.length < 1 || channels.length > 512) continue;

    const seen = new Set(), offsets = new Map();
    let valid = true;
    for (const [i, key] of channels.entries()) {
      if (key === null) continue;
      if (typeof key !== "string" || seen.has(key) || switching.has(key)) { valid = false; break; }
      seen.add(key);
      const def = Object.hasOwn(table, key) ? table[key] : undefined;
      if (!record(def)) {
        const coarse = fine.get(key);
        if (!coarse || !channels.includes(coarse)) { valid = false; break; }
        continue;
      }
      const cap = def.capability;
      if (!record(cap) || def.capabilities !== undefined || cap.switchChannels !== undefined) continue;
      const attr = cap.type === "Intensity" ? "intensity" : cap.type === "ColorIntensity" ? colors.get(cap.color) : undefined;
      if (attr) offsets.set(attr, offsets.has(attr) ? null : i + 1);
    }
    if (!valid) continue;
    names.add(mode.name);
    const slots = [...offsets].filter(([, offset]) => offset !== null)
      .map(([attribute, offset]) => ({ offset, attribute })).sort((a, b) => a.offset - b.offset);
    modes.push({ name: mode.name, footprint: channels.length, slots });
  }
  return modes;
}

const manifest = await read(join(root, "manufacturers.json"));
if (!record(manifest)) throw new Error("Malformed OFL manufacturer list");
const fixtures = [];
let inspected = 0;
const makers = (await readdir(root, { withFileTypes: true }))
  .filter(dir => dir.isDirectory() && slug.test(dir.name)).map(dir => dir.name).sort();
for (const maker of makers) {
  const manufacturer = Object.hasOwn(manifest, maker) ? manifest[maker]?.name : null;
  if (!text(manufacturer)) continue;
  const dir = join(root, maker);
  const keys = (await readdir(dir, { withFileTypes: true }))
    .filter(file => file.isFile() && file.name.endsWith(".json") && slug.test(file.name.slice(0, -5)))
    .map(file => file.name.slice(0, -5)).sort();
  for (const key of keys) {
    if (++inspected > 10000) throw new Error("Too many fixture files");
    const fixture = await read(join(dir, key + ".json"));
    if (!record(fixture) || !text(fixture.name)) continue;
    const modes = fixtureModes(fixture);
    if (modes.length) fixtures.push({ key: maker + "/" + key, manufacturer, name: fixture.name, modes });
  }
}
if (!fixtures.length) throw new Error("No usable fixture modes found");
const output = JSON.stringify({ sourceCommit, fixtures });
if (Buffer.byteLength(output) > 4 * 1024 * 1024) throw new Error("Catalogue output too large");
await writeFile(out, output + "\n", "utf8");
console.log("Wrote " + fixtures.length + " fixtures from " + sourceCommit + "; inspected " + inspected + ".");
