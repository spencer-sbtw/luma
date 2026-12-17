# Scenes and the local web API

Open **Scenes → Browser access** in the running desktop app. Copy the displayed URL (normally `http://127.0.0.1:8080`, with an OS-assigned fallback port) and session token. Open that URL on the same computer and enter the token. Restarting Luma rotates the token and clears recordings. Keep the token private. Disconnect clears the browser form, while the token remains valid until desktop exit.

The web console shares scene controls and a read-only fixture plot with the desktop. The plot shows relative positions from the patch, including fixtures on other pages, and up to 16 monitored universes. PDF documents, patch editing, local files and output arming stay desktop-only. No firewall rule or LAN exposure is required.

## Record and recall

1. Enter a scene name, first universe, count and duration. Record receives unicast sent to this computer on UDP 5568. Select **Multicast** to also join the corresponding IPv4 groups on the OS default interface. A failed group join aborts recording. Some operating systems restrict membership counts.
2. Choose **Record**. Capture is independent of the fixture patch. The engine samples up to 512 consecutive universes at a target of 30 frames per second. Each sample uses the first active source per universe, discarding preview, synchronized and nonzero start-code data. It holds the latest levels for less than 2.5 seconds. There is no source priority merge. Received counts distinct universes seen at least once. Check that count before playback. Missing streams are omitted. Empty takes are discarded.
3. Stop early or wait for completion. Each take lasts 1–60 requested seconds, subject to the available budget. The shared session allows 64 takes and a conservative 384 MiB allocation estimate. With an empty library, 300 universes fit for 60 seconds. Recordings are in RAM and are not part of a saved project.
4. **Live output** can affect connected lighting. Only on an authorized network, use **Configure live output** on the desktop, choose one unicast IPv4 address or `multicast`, set priority from 0 to 200, and confirm arming. Arming permits API clients with the session token to recall any take to that target. It sends no levels by itself.
5. Select a take, optional starting offset and loop, then confirm **Play live**. Original universe numbers and slot values are used. Pause keeps transmitting the held frame. Stop ends streams but leaves the destination armed. Disarm stops active work and clears authorization. Closing a browser tab or dialog does not stop output. Always disarm after use.

## HTTP v1

Send `Authorization: Bearer <session token>` on both routes. Use the exact numeric host and port shown in Luma. Requests from other browser origins are rejected. The host accepts HTTP/1.1 with a content length, no transfer encoding, up to 8 KiB of headers and 16 KiB of body.

- `GET /api/v1/plot` returns `markers` with names, relative x/y percentages, universe, address, footprint and channel offsets, plus `frames` with universe, ageMs and slots.
- `POST /api/v1/scenes` accepts a single JSON object with `Content-Type: application/json`. Each action returns the current scene state. Poll status for progress. HTTP errors contain an `error` string. A successful status can also report an asynchronous error.

| Action | Example body |
|---|---|
| List and progress | `{"op":"status"}` |
| Record | `{"op":"record","name":"Opening","first":1,"count":300,"seconds":10,"multicast":false}` |
| Recall live output | `{"op":"play","id":1,"offsetMs":0,"loop":false,"destination":"192.0.2.10","priority":100}` |
| Hold | `{"op":"pause"}` |
| Continue | `{"op":"resume","id":1,"destination":"192.0.2.10","priority":100}` |
| End recording or playback | `{"op":"stop"}` |
| Stop and clear output permission | `{"op":"disarm"}` |
| Remove a take | `{"op":"delete","id":1}` |

Use the actual ID from `scenes` and match `armed.destination` and `armed.priority` exactly. Play fails if the desktop has changed the target or disarmed. For a different start point, stop and play from the new offset. Only one recording or playback can run at once. A status response for an empty library looks like this.

```json
{"phase":"idle","activeId":null,"positionMs":0,"durationMs":0,"received":0,"scenes":[],"armed":null,"error":null}
```

Scene entries contain `id`, `name`, `first`, `count`, `durationMs` and `received`. The phases are idle, recording, playing and paused. The API does not expose desktop file or device commands.
