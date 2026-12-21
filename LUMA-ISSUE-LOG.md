# Luma issue log

## #1: grandMA2 patch import

- Reproduced the structural mismatch by inspecting a private grandMA2 export locally: its namespaced MA root contains direct Layer elements, which the importer previously skipped. No production fixture data is included.
- Both direct and wrapped layers now use the same bounded, namespaced fixture parser. Added a synthetic regression for mixed layout, fixture identity and universe boundaries, and kept the existing wrapped-layout test.
- The original 256-fixture limit blocked the real export. See the approved capacity follow-up below for the local verification and remaining unresolved rows.
- The local Continue agent hit an Ollama malformed-tool-call error before editing. The focused parser change was prepared directly instead. On the Surface, Cargo and locked npm dependencies were installed. The actual MA2 parser passed all four tests in an isolated Rust harness; npm run check passed 159 frontend tests plus lint, type check, and build. The GNU toolchain plus user-local MSYS2 binutils later passed the complete 41-test Rust library suite without desktop features. The MSVC installer requires Windows administrator approval.

## #2: local web remote sign-in

- Found the web remote already binds strictly to loopback. Removing its access check or replacing its existing long random token with a PIN would unnecessarily expose scene controls to other local clients.
- Added a desktop action to copy a same-machine link valid for 90 seconds and one use. The browser clears its fragment before exchange. The API requires the exact local origin and consumes the ticket before providing the existing session token. Manual sign-in and desktop-only live arming still work as before.
- Verified: 42 Rust library tests (Windows GNU, offline, no desktop features), Rust formatting, 163 frontend tests plus lint, type check and web build. No live lighting output or physical equipment tested. The later issue #3 desktop binary check also compiled this code; native GUI sign-in is not yet verified.

## #3: browser venue rendering

- The browser only received styled fixture marks in a grid. It could not see PDF pages, canonical placements, nodes, or fixtures with unresolved profiles.
- The local browser follows the selected desktop PDF page, renders existing placements read-only, and shows node and fixture positions on the fallback grid. Levels poll independently; the layout refreshes only when the desktop changes it. The legacy fixture/levels response remains available.
- The current PDF is served only after the existing local authorization and a matching asset ID check, with a 32 MiB browser read limit. The desktop PDF limit is unchanged. Larger plans still need the desktop view.
- Verified on the Surface: 43 offline Rust library tests, GNU desktop binary type-check, and the full frontend gate with 165 tests. Synthetic tests exercised authenticated routes and mocked browser rendering; no real venue files, GUI end-to-end playback, or hardware used.

## #4: desktop-only scene controls

- Moved recording, playback and local Browser access into the desktop sidebar beside Fixture patch. Existing desktop arming, destination checks and play confirmation were retained.
- Replaced the browser scene console with venue sign-in and monitoring only. The HTTP server has a typed read-only monitor callback and rejects every scene action, even with a valid token. Local sign-in and venue/PDF access still work.
- Verified: 43 offline Rust tests, Windows GNU desktop type-check, 166-test frontend gate and the six focused desktop tests including the added sidebar regression. Covered denied HTTP actions and mocked browser/desktop interactions, with no output sent to real lighting equipment.

## #5: reopen the last local project

- Startup used to construct a blank project after loading the workspace. The native store now remembers just the last successful local Open or Save path in a bounded per-user preference, not the project contents. Export does not change the remembered project.
- Startup uses the regular bundle validator and restores the saved fixture patch and first page. Missing or invalid files fall back to a usable blank workspace with an explanation. Explicit smoke-test builds skip auto-restore.
- Verified with 44 offline Rust tests, the Windows GNU desktop binary type-check, and 169 frontend tests plus lint, type check and web build. Tests used synthetic projects and mocked UI; no private project was opened.

## #6: higher PDF zoom

- Both the PDF coordinate helper and the Zoom in button stopped at 400%, even though the app already rerasterized the visible region.
- They now share the 1600% ceiling. The visible crop still rerenders at the available display resolution under the existing 16-megapixel and 8192-pixel edge bounds. Vector art can use the extra detail; zoom cannot recover pixels missing in a scan.
- The full frontend gate passed with 170 tests, including a synthetic 1600% panned 4K view that stayed inside the canvas budget. No private PDF was opened for testing.

## #7: offline node model presets and port order

- Replaced manual model entry with Generic or a documented offline preset: NETRON EP2, grandMA2 NPU, or grandMA3 processing unit M/L/XL. Existing imported names remain selectable, not silently rewritten.
- Port rows display and save in ascending P1, P2, P3 order. An explicit add-missing action fills only documented port positions and never changes existing bindings, directions or hardware. The hardware evidence page links the manufacturer references.
- The full frontend gate passed with 171 tests, including simulated preset application, preservation of a previously patched port, and ordering. No MA-Net integration or hardware compatibility is implied.

## #8: toggleable receive-only sACN preview

- Added a desktop sACN preview tab and View-menu toggle with a universe field and previous/next buttons. It shows fresh DMX slot values, leaves absent slots unknown, and clears stale data.
- The preview reuses the existing receiver and only prioritizes its universe while visible. Closing the pane restores the original patch subscription and the 16-universe monitoring budget stays in effect. Recording and playback stay desktop-only as in #4.
- Verified: 174 frontend tests plus lint, type check and web build, 44 offline Rust library tests, and synthetic UI checks for expiry and subscription changes. No packets sent to live equipment. The offline Windows GNU debug executable build also succeeded (src-tauri/target/debug/luma.exe). It was not launched; a native GUI and physical hardware were not tested.

## #1 follow-up: 512-fixture capacity

- Raised the common fixture bound across native show import, project validation, browser venue markers, frontend schemas, and the project contract. Other resource limits and address validation are unchanged.
- Verified the supplied MA2 export read-only through the real Rust preview entry point: 505 rows, including 456 simple supported patch addresses and 49 unresolved addresses. The 49 still show for review rather than being assigned guessed patches. No private show data or temporary probe was committed.
- Synthetic tests applied 505 fixtures in the frontend, saved and reopened a 512-fixture bundle, and verified that excess fixtures are rejected. The full frontend gate passed 175 tests, the offline Rust library suite passed 46, and the Windows GNU debug build succeeded. No GUI or lighting hardware was exercised.
