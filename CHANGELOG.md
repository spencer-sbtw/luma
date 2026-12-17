# Changelog

## Unreleased

- Project saves now omit unused built-in fixture profiles while retaining imported and previously saved profiles.

- Added a reviewed, session-only show import for grandMA2 XML patches, MVR 1.5/1.6 files and GDTF 1.1/1.2 fixture types. Importers require explicit source-universe-to-sACN mapping; unpatched, ambiguous or unsupported records remain unresolved with warnings.
- Added offline import of dmXLAN 4.0 XML node records with a review step, primary sACN bindings, conflict blocking and one-step undo. Unsupported Art-Net IDs remain unresolved. No hardware settings are applied.

- Added session-only manual patching for generic dimmer, RGB and RGBW fixtures. Choose a mode, inspect the slot order, check address conflicts and retain positions while repatching.
- Added a responsive 2D fixture view with drag and keyboard placement, intensity and colour, and distinct missing, partial and stale data states.
- Added optional receive-only sACN unicast monitoring for up to 16 patched universes, using the first active source per universe.
- Added offline comparison of user-supplied release notices. Luma displays unverified notes as plain text and performs no installation.

- Added the offline Luma desktop shell with a read-only simulated node, project name, stable node ID, port count and retry action. No network discovery or hardware control is enabled.
