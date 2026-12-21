# Luma issue log

## #1: grandMA2 patch import

- Reproduced the structural mismatch by inspecting a private grandMA2 export locally: its namespaced MA root contains direct Layer elements, which the importer previously skipped. No production fixture data is included.
- Both direct and wrapped layers now use the same bounded, namespaced fixture parser. Added a synthetic regression for mixed layout, fixture identity and universe boundaries, and kept the existing wrapped-layout test.
- The real export exceeds the existing 256-fixture preview limit. Full import is still not verified; the parser, preview, and UI limits need a separate coordinated change.
- The local Continue agent hit an Ollama malformed-tool-call error before editing. The focused parser change was prepared directly instead. On the Surface, Cargo and locked npm dependencies were installed. The actual MA2 parser passed all four tests in an isolated Rust harness; npm run check passed 159 frontend tests plus lint, type check, and build. The GNU toolchain plus user-local MSYS2 binutils later passed the complete 41-test Rust library suite without desktop features. The MSVC installer requires Windows administrator approval.

## #2: local web remote sign-in

- Found the web remote already binds strictly to loopback. Removing its access check or replacing its existing long random token with a PIN would unnecessarily expose scene controls to other local clients.
- Added a desktop action to copy a same-machine link valid for 90 seconds and one use. The browser clears its fragment before exchange. The API requires the exact local origin and consumes the ticket before providing the existing session token. Manual sign-in and desktop-only live arming still work as before.
- Verified: 42 Rust library tests (Windows GNU, offline, no desktop features), Rust formatting, 163 frontend tests plus lint, type check and web build. No live lighting output or physical equipment tested. Desktop binary type-check was started separately; native GUI sign-in is not yet verified.
