# Hardware and protocol evidence

This is a planning matrix, not an assertion of shipped functionality. No live hardware has been tested. Model, firmware and capability must be captured separately.

| Candidate | Discovery | Configuration | Initial status |
|---|---|---|---|
| Generic Art-Net node | ArtPoll/ArtPollReply where supported | Only documented and tested packet capabilities; unknown devices read-only | Research/simulation |
| LSC NEXEN family | Art-Net where supported | Documented Art-Net controls; HOUSTON X-specific operations only with verified supported interface | Research/simulation |
| LSC other models (e.g. user-supplied models) | Determine per model | Determine per model; no inherited claims | Unknown |
| Obsidian NETRON EP2/EN4/EP4/EN12 and other models | Art-Net where supported | Documented Art-Net subset; integrated web interface may be available; open in browser when direct API not verified | Research/simulation |
| ONYX console | Not a node adapter | Not an initial console control target | Out of scope |
| sACN sources | IPv4 unicast on 0.0.0.0:5568, optional multicast joins for monitoring and capture | Highest-priority active monitor source; preview-only source pin; highest-priority scene recording | Windows local UDP simulation received 300 full universes in a four-second recording. Physical hardware and multicast capacity unverified. |
| sACN recall | No discovery | Explicitly armed IPv4 unicast or multicast data and stream termination, priority 0–200 | Packet fixtures and simulated timed sender only. No physical output tests. |

## Plot-only presets

The node editor offers Generic, NETRON EP2, grandMA2 NPU and grandMA3 processing unit M/L/XL as offline drawing choices. The preset can fill missing numbered port positions without assuming direction, universe, device discovery, MA-Net support, or changing an existing binding. Manual additions remain possible, and existing imported model names are retained.

- [NETRON EP2](https://www.obsidiancontrol.com/products/ep2): two DMX ports.
- [grandMA2 NPU](https://help.malighting.com/grandMA2/en/help/key_so_what_is_the_network_processing_unit_npu.html): eight DMX ports.
- [grandMA3 processing unit M/L/XL](https://help2.malighting.com/grandMA3/2.1/HTML/key_pu_technical_data.html): eight DMX outputs per unit. This preset does not model the separate input or system protocol.

## Evidence links
- Art-Net official specification: https://art-net.org.uk/art-net-specification/
- Art-Net resources: https://art-net.org.uk/technical-resources/
- LSC NEXEN manual V1.1 (July 2024): https://www.lsccontrol.com.au/uploads/downloads/NEXEN%20User%20Manual%20V1.1%20July%202024.pdf — describes HOUSTON X and Art-Net configuration. Determine individual fields from current manuals and test hardware.
- Obsidian product FAQ: https://www.obsidiancontrol.com/pages/faq-products — describes EN12 web remote configuration.
- Obsidian EP2 installation guide: https://obsidiancontrol.com/pub/media//catalog/product/related_resources/12729/netron-ep2-installation-guide.pdf — describes browser configuration, not a public API.
- grandMA2 official export/import: https://help.malighting.com/grandMA2/en/help/key_export_and_import.html
- grandMA2 patch export notes: https://help2.malighting.com/grandMA2/en/help/release_notes/key_rn_v2_9.html — export variations; ask for actual XML samples rather than assume a schema.
- [ESTA ANSI E1.31-2018](https://tsp.esta.org/tsp/documents/docs/ANSI_E1-31-2018.pdf), Table 4-1 and sections 5–7. Synthetic data and malformed packet fixtures are in `src-tauri/src/sacn/tests.rs`. This receiver supports a subset only. Physical multicast, priority merging, preview and synchronisation remain outside the tested scope.
- Obtain authoritative E1.20 documentation before implementing that wire format.

## Verification rules
Record model + firmware, interface, feature/field, evidence link/version, observed test result, date and simulator fixture. Mark each field unknown/read-only/supported-simulated/supported-hardware-verified/unsupported. An advertised capability is not a successful interoperability test. Do not label a vendor supported just because it replies to ArtPoll.

For each supported setting: current value read -> validation -> user review -> explicit confirm -> targeted write -> re-read -> field-level results. For IP changes require a specific recovery plan, then user authorisation; leave outside MVP until tested. No vendor administrative functions unless scoped and approved. Unknown outcomes require manual resolution rather than retry. If an official interface is absent, prefer browser launch/manual workflow rather than invent a hidden API. Use isolated lab/authorized hardware only; no unrequested live show changes.

## Hardware acceptance sheet
| Model/firmware | NIC/subnet | Setting | Evidence | Simulated test | Isolated hardware test | Verified outcome |
|---|---|---|---|---|---|---|
| TBD | TBD | TBD | TBD | Not run | Not run | Unknown |
