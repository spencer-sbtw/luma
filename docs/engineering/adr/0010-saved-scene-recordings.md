# 0010 – Completed recordings in saved projects

The project ZIP may include one optional stored entry, `scenes/v1.bin`. If absent, the project contains no takes. Existing PDF and manifest schemas are unchanged. Older readers reject a project containing the new entry rather than silently dropping recordings.

The entry starts with the eight-byte marker `4c 55 4d 41 53 43 01 00`, then a u16 scene count. Each scene stores u32 ID, u16 name byte length and UTF-8 name, u16 first universe and count, u32 duration in milliseconds, and u16 frame count. Each frame stores u32 time from start, u16 universe count, then u16 universe, u16 slot count, and the slot bytes per universe. All integers are little-endian. Timing and levels are lossless; no output state is saved.

Read through the ZIP checksum, bound decoded allocation by the existing 384 MiB recording estimate, and keep the archive-wide 512 MiB limit. Decode and validate before replacing the active project. Reject open while recording or playing; disarm when a new project opens. Save As and Export both include completed takes; Export does not mark the original project saved. Opening or restoring a project never sends lighting output.
