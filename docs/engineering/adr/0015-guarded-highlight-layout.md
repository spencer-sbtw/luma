# 0015 - Per-marker layout editing and guarded highlight

Status: implemented; physical lighting output not yet verified.

## Context and decision

Large imported shows must remain responsive. The previous 16-universe monitor bound and narrow browser marker parser blocked a valid large patch. Receive-only monitoring now accepts up to 512 universes with bounded sources and buffers. Fixture projections are cached and the sidebar is searchable and paged. Grid and PDF use 2000% zoom, selection bounding handles and individual wheel sizing. Optional `markerSize` is a showfile field (4–48 pixels); absent values retain legacy defaults. This supersedes the global size controls in ADR 0014. Geometry changes require an unlocked layout; selection, zoom and pan remain usable while locked.

Network settings control receive multicast membership, explicit local send IPv4, destination and priority. They are local preferences, not output authorization. A user-created 6–12 digit PIN is locally stored as a salted hash, never in a portable project. Changing the PIN requires the current PIN; verify-and-view briefly reveals only the entered and verified value. When configured, reopening a project locks editing. Node configuration changes and layout unlocking require verification. No default PIN.

## Highlight

Desktop-only, explicit PIN authorization; never enabled by loading a show or saving settings. Selected known fixture intensity and RGB/white slots go full; unknown channels, movement, and other slots are preserved. Highlight uses at most 64 active universes, requires a fresh complete 512-slot highest-priority eligible source for each universe, rejects equal-priority conflicts, and requires configured priority strictly above the baseline. A missing, incomplete, stale or changed baseline stops output. Whole-universe priority takeover is not a protocol-level per-fixture merge. Do not use on a live lighting network until independently verified. Scene recording/playback and highlight are mutually exclusive. Native 120-second inactivity expiry, explicit disarm and project lifecycle changes stop transmission; stream termination is sent. Browser remains receive-only. No automatic live output on startup, saved project load or PIN setup.

## Compatibility and verification

Old showfiles without marker sizes remain valid; new sizes round-trip via schema and native persistence. No showfile format change for PIN or network preferences. Test native marker validation, buffered source limits, PIN verification and expiry, full-baseline preservation, project round-trip, grid/PDF geometry and lock behavior, node cancellation and central settings. Simulated or fixture-free tests only; real console/node and physical high-universe multicast behavior remain unverified.
