# Luma issue log

## #1: grandMA2 patch import

- Reproduced the structural mismatch by inspecting a private grandMA2 export locally: its namespaced MA root contains direct Layer elements, which the importer previously skipped. No production fixture data is included.
- Both direct and wrapped layers now use the same bounded, namespaced fixture parser. Added a synthetic regression for mixed layout, fixture identity and universe boundaries, and kept the existing wrapped-layout test.
- The real export exceeds the existing 256-fixture preview limit. Full import is still not verified; the parser, preview, and UI limits need a separate coordinated change.
- The local Continue agent hit an Ollama malformed-tool-call error before editing. The focused parser change was prepared directly instead. The Rust regression has not run on this machine because Cargo is unavailable.
