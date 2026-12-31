# Changelog

## Unreleased

- Clear the entire plot selection on a stationary left-click on empty grid or PDF space, retaining selection during panning and marker or resize-handle interaction.

- Use eight circular selection handles on grid and PDF plots, left-drag to pan, right-drag to box-select, and stationary right-click to open the arrangement menu.

- Fix browser plot updates for richer fixture markers, raise the receive-only monitoring limit to 512 universes, and reduce repeated rendering and large-list overhead with cached projections and paged fixture lists.
- Add pointer-anchored zoom up to 2000% on both grid and PDF plots, group stretch handles, and scroll-wheel sizing over selected fixtures or nodes. Individual marker sizes are saved in the show; layout lock prevents geometry changes without preventing navigation or selection.
- Centralize receive mode/interface, explicit output interface, destination and priority in Network settings. Network settings never arm output. Protect layout unlocking, node configuration and desktop fixture highlight with a user-configured local PIN.
- Add explicit, PIN-armed highlight of mapped intensity and RGB/white slots, retaining other slots from a fresh, unambiguous full-universe baseline. Highlight expires after two minutes without selection changes; scenes and highlight cannot operate simultaneously. Bench-test only until physical output is verified.

- Automatically match MA2 patch-only fixture type labels against imported and saved fixture modes, including normalized spacing/case and verified whole-fixture footprints. Keep ambiguous or conflicting matches reviewable and allow manual overrides.

- Visualise explicitly mapped fixture cells and movement from received sACN data; save per-fixture pan/tilt inversion, symbol rotation and floorplan visibility with the show. Add a searchable list of patched fixtures and raise PDF zoom to 2000%. No output controls or live configuration changes.

- Keep valid MA2 modes with no visual attributes or gaps in physical offsets as patchable fixture profiles; expand explicit one-based multi-instance patch offsets into verified whole-fixture footprints; omit virtual attributes from footprint calculation and distinguish unsupported visualisation from an unlit fixture. Collapse detailed bulk-import reports by default; ambiguous physical breaks and unknown footprints still require review.

- Bulk import MA2 fixture-type XML and GDTF files from a multi-select picker. Review per-file results, add definitions directly to an open patch preview, and preserve existing modes and patch selections.

- Make patch-only grandMA2 XML imports reviewable even when no embedded fixture profiles are present: group fixture types, select exact modes from the project or offline Open Fixture Library, and map source universes in bulk. Preserve same-universe multi-instance patch starts only with a verified whole-fixture mode; leave ambiguous or unpatched entries unresolved.

- Add File > New Show to start a blank project, clearing the patch, custom profiles, nodes, plans and completed scenes without overwriting the previous showfile. Unsaved edits require confirmation; active recording or playback must be stopped first.

- Persist grid fixture and node positions, fixture source identity and offline node addresses; prevent silent loss of unapplied edits. Clarify standalone MA2 fixture-type import and how to patch the imported profile.

- Require an explicit local IPv4 output interface before arming Scenes; multicast no longer uses an implicit system route.

- Add multicast interface selection and bounded receive diagnostics to explain localhost, preview, synchronized, wrong-universe and invalid sACN packets.

- Save completed scene recordings with the project, including their timing and DMX levels. Opening a project never arms playback.

- Scene recording listens for multicast and unicast by default, with an explicit unicast-only option. Live playback also prefills multicast but still requires arming and confirmation.

- List active sACN senders per preview universe, show the highest-priority source automatically, or pin a sender without affecting recording. Scenes records the highest-priority active sender separately for each universe.

- Browse an offline Open Fixture Library snapshot to add a manufacturer fixture mode to your project without an MA2 file.

- Choose unicast or multicast + unicast for live sACN monitoring. Scene recording retains its own receive mode and shares overlapping multicast subscriptions safely.

- Increase the bounded fixture capacity from 256 to 512 across import, saved projects and the browser venue view.

- Open a receive-only sACN preview beside the fixture patch and inspect slots by universe, including unpatched universes.

- Select offline node models from presets, optionally fill missing physical ports, and see ports in ascending order.

- Zoom PDF plans up to 1600% while re-rendering only the visible area within the existing canvas budget.

- The desktop reopens the last successfully opened or saved local project on startup, falling back to a blank workspace if it is unavailable.

- Scene recording and playback now live alongside fixture patching in the desktop sidebar. The local browser is monitor-only.

- The browser venue view follows the active PDF page with read-only fixture and node positions, plus separate live level updates.

- Open the local web console with a short-lived, single-use sign-in link instead of entering the session token manually.

- Recognise grandMA2 patch exports with layers directly under the MA root, as well as exports with a Layers wrapper.

- Zoomed PDF plans now redraw the visible area from the source document at display resolution after panning or zooming.
- Select nodes and fixtures together on the grid or PDF, move or nudge them as a group, and use Arrange or right-click for alignment and even spacing.

- Added selectable node dots on the grid and PDF plan, with draggable placement and an offline node inspector for names, models, port directions and logical sACN or Art-Net bindings. Reviewed dmXLAN imports populate the plan.
- Fixed native PDF binary responses, a canvas mounting race and Import submenu focus in WebView2.

- Added a session scene recorder for up to 512 consecutive sACN universes, with timed recall, pause, start offset, looping and desktop-armed unicast or multicast playback at priority 0–200.
- Added a token-protected local web console and v1 API for scene control and read-only fixture monitoring.

- Venue plan is now the main view. Fixtures retain their relative positions when adding a PDF and display live levels on the document. File groups all imports, Edit opens fixture controls and View manages the patch panel, node lists and release notes.
- Receive-only sACN starts automatically on all IPv4 interfaces at UDP port 5568 and follows patch edits. Failed connections retry automatically.

- Project saves now omit unused built-in fixture profiles while retaining imported and previously saved profiles.

- Added a reviewed, session-only show import for grandMA2 XML patches, MVR 1.5/1.6 files and GDTF 1.1/1.2 fixture types. Importers require explicit source-universe-to-sACN mapping; unpatched, ambiguous or unsupported records remain unresolved with warnings.
- Added offline import of dmXLAN 4.0 XML node records with a review step, primary sACN bindings, conflict blocking and one-step undo. Unsupported Art-Net IDs remain unresolved. No hardware settings are applied.

- Added session-only manual patching for generic dimmer, RGB and RGBW fixtures. Choose a mode, inspect the slot order, check address conflicts and retain positions while repatching.
- Added a responsive 2D fixture view with drag and keyboard placement, intensity and colour, and distinct missing, partial and stale data states.
- Added optional receive-only sACN unicast monitoring for up to 16 patched universes, using the first active source per universe.
- Added offline comparison of user-supplied release notices. Luma displays unverified notes as plain text and performs no installation.

- Added the offline Luma desktop shell with a read-only simulated node, project name, stable node ID, port count and retry action. No network discovery or hardware control is enabled.
