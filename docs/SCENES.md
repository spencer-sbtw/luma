# Scenes and the local web API

Open **Scenes → Browser access** in the running desktop app. Use **Copy sign-in link** and open it on the same computer within 90 seconds. Manual sign-in with the displayed URL and token is still available. Restarting Luma rotates the token. Completed recordings are included when saving the show; unfinished or unsaved recordings are not persisted. Keep the token private. Disconnect clears the browser form, while the token remains valid until desktop exit.

Scene recording, playback and output permissions are in the desktop right sidebar beside **Fixture patch**. The browser follows the current PDF page (up to 32 MiB), nodes, fixture placements and up to 512 monitored universes. It cannot record, play, pause, stop or delete scenes, or change patch data. No firewall rule or LAN exposure is required.

## Receive diagnostics

Open sACN preview for cumulative receiver counters, including packets arriving from 127.0.0.1 and why packets were rejected. A successful UDP bind is not proof that levels arrive. Choose the transmitted universe; IPv4 127.0.0.1 is local to the sender host, so a separate computer or VM needs the receiver's LAN address. Preview-marked, synchronized and alternate start-code packets are reported but never applied to live levels. Auto uses the OS default multicast interface; an explicit local IPv4 address selects a different multicast interface, not a unicast filter. Counters reset when the socket is replaced.

## Record and recall

1. Enter a scene name, first universe, count and duration. Record receives multicast and unicast by default on UDP 5568. In **Network settings**, select Unicast only to skip multicast joins, or Multicast + unicast and Auto or a local IPv4 address for membership before recording. The receiver still listens for unicast on all IPv4 addresses. Stop recording before changing the interface. A failed group join aborts recording. Some operating systems restrict membership counts. Recording and monitoring use the same saved network settings. Changing the live preview does not drop a group the recording is using. Recording uses the highest-priority active sender on each universe and ignores any preview pin.
2. Choose **Record**. Capture is independent of the fixture patch. The engine samples up to 512 consecutive universes at a target of 30 frames per second. Each sample uses the highest-priority active source per universe, discarding preview, synchronized and nonzero start-code data. The recorder waits for packets observed after recording starts instead of using cached preview levels. It holds the latest eligible levels for less than 2.5 seconds. There is no source priority merge. Received counts distinct universes seen at least once. Check that count before playback. Missing streams are omitted. Empty takes are discarded.
3. Stop early or wait for completion. Each take lasts 1–60 requested seconds, subject to the available budget. The shared session allows 64 takes and a conservative 384 MiB allocation estimate. With an empty library, 300 universes fit for 60 seconds. Save the project to keep completed takes. Scene timings and levels reopen with the project, but arming, playback and unfinished takes do not. Stop recording before saving, and stop playback before opening a different project. Older builds cannot open a project that contains saved takes.
4. **Live output** can affect connected lighting. Only on an authorized network, open **Network settings** on the desktop, choose an explicit local output adapter IPv4, keep the default `multicast` destination or enter one unicast IPv4 address, set priority from 0 to 200, save, and confirm **Arm output**. Arming allows a later confirmed desktop play to that target; browser sign-in grants no output permission. It sends no levels by itself.
5. Select a take, optional starting offset and loop, then confirm **Play live**. Original universe numbers and slot values are used. Pause keeps transmitting the held frame. Stop ends streams but leaves the destination armed. Disarm stops active work and clears authorization. Closing the browser or switching sidebar panels does not stop output. Always disarm after use.

## Local monitor HTTP v1

Read routes use the desktop process bearer token and the exact numeric loopback host and port. Other browser origins are rejected. There is no browser scene route.

- GET /api/v1/levels returns a layout revision and current fixture level frames.
- GET /api/v1/venue returns the current revision and read-only positions.
- GET /api/v1/plan/{assetId} returns only the currently selected PDF within the browser size limit.
- GET /api/v1/plot retains the original fixture and level snapshot.
- POST /api/v1/session exchanges a valid one-use local sign-in ticket for the monitor token.
