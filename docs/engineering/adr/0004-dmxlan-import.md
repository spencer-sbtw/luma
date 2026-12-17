# 0004 Reviewed offline dmXLAN imports

Accepted for a limited UTF-8 XML subset. No saved project format changes.

## Evidence and compatibility

[ELC file compatibility](https://manual.elclighting.com/software/controller-editor/getting-started/files/) and [patch exchange](https://manual.elclighting.com/software/controller-editor/controller/patch/) describe .dxl interoperability and optional fixture metadata. [ELC's toolbar](https://manual.elclighting.com/software/panels/toolbar/) also describes partial configuration files. The extension alone cannot establish the content. [Version 4.40 release notes](https://www.elclighting.com/wp-content/uploads/2019/11/dmXLAN-4.40-release-notes.pdf) mention CSV summaries and softpatch exchange. Neither a CSV schema nor a cross-version guarantee was found.

A private project verified the non-namespaced XML layout below. The root marker 4.0 is a file version. The producing application build is unknown. Other root versions, DTDs, non-UTF-8 input and encrypted or binary files are rejected. Partial files, other application builds and Controller Editor exports have no independent compatibility test. A successful preview covers only the recognised records. Never commit venue data or derived fixture dumps.

| Observed path under dmXLAN version 4.0 | Interpretation |
|---|---|
| NetworkItems / NetworkItem / Generic | Name, IP_Address, Item_Type and Description become name, IPv4 address, model and label. No reliable subnet mask or permanent device identifier was established. |
| NetworkItem / Plan_view / Position | Keep finite x and y as source coordinates. No physical units, page mapping or conversion to fixture percentages are implied. |
| NetworkItem / Port / Port_N | Positive port number, source Type, Mode and opaque RDM flag. |
| Port_N / Primary | Only Output / Single with sACN and decimal UniverseID 1–63999 yields a logical binding. Preserve other settings as source text for review. |
| Universes, UsedFixtures, Fixtures, Groups and other sections | Unsupported. Empty fixture and group collections supplied no record schema. Embedded profiles and external image references are never loaded. |

[Universe preferences](https://manual.elclighting.com/software/preferences/) show that the same Art-Net display number can reflect different bases. Negative IDs have no verified mapping. [Flexible Patch](https://manual.elclighting.com/software/features/) can involve multiple universes. Do not infer an offset, subnet mask, complete route or physical cable from a primary value.

## Decision and safety

The argument-free `preview_dmxlan_v1` command uses rfd for the native picker and returns null on cancellation. The backend accepts a regular file up to 2 MiB and uses quick-xml for bounded, streaming parsing. The ShowImporter trait separates the decoder from the picker and review UI. Limits include 64 nested levels, 200,000 XML events, 512 nodes and 64 ports per node. Validation tests compare Rust and TypeScript against the [preview schema](../../../contracts/dmxlan-v1.schema.json).

The existing workspace v1 inventory represents observations only. Maintain a separate session collection of offline records with generated UUIDs and normalised sACN bindings. Leave fixture patches, monitoring subscriptions and simulated nodes untouched. An explicit selection adds records atomically. Missing names, invalid addresses, duplicate port numbers and ambiguous names or IPs block affected entries. Recheck the entire preview before adding. Undo restores the preceding inventory.

Name and IP are collision checks, not persistent identities. If both change, the operator must recognise the device. Automatic reconciliation and updates require stronger identity evidence and a versioned project model. Import has no configuration, discovery or output commands.
