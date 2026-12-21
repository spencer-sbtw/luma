# 0008 — Use a pinned offline fixture catalogue

Luma adds a searchable snapshot of Open Fixture Library (OFL), without a runtime HTTP client or any sharing of show/fixture queries. The catalogue is generated from OFL commit `424cf1f554a73bb6870c805a75f7eb09e236731b` with `scripts/build-ofl-catalog.mjs`. See the [pinned upstream dataset](https://github.com/OpenLightingProject/open-fixture-library/tree/424cf1f554a73bb6870c805a75f7eb09e236731b/fixtures) and [the OFL MIT notice](../../OFL-LICENSE.txt).

The generator keeps only explicit single-universe slot arrays with resolvable channel names. Null placeholders, unsupported visual attributes and fine aliases count toward the exact footprint; matrix expansion and switched channels are not guessed. Only unambiguous coarse intensity and RGBWA slots are mapped to Luma's six visual attributes. The original fixture settings and physical calibration remain authoritative.

Add only a mode the user explicitly selects. Keep the saved copy independent of future catalogue changes and continue using Luma's existing fixture placement, overlap and project validation paths. This does not create a fixture, assign an address, or write to hardware.

To update, check out a reviewed upstream commit, retain the accompanying MIT license, and run:

```sh
node scripts/build-ofl-catalog.mjs /path/to/ofl/fixtures FULL_REVIEWED_COMMIT_SHA src/features/imports/ofl-catalog.json
npm run check
```
