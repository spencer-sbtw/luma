import { useState } from "react";
import { maxUniverses } from "../../domain/frames";
import type { useInput } from "./useInput";

type Props = { monitor: ReturnType<typeof useInput>; count: number };

export function InputBar({ monitor, count }: Props) {
  const [address, setAddress] = useState("");
  const offline = monitor.phase === "Offline";
  return (
    <section className="input-bar" aria-label="sACN input">
      <div>
        <h2>sACN unicast <span>{count} {count === 1 ? "universe" : "universes"}</span></h2>
        <p>Receive only · UDP 5568 · First active source per universe</p>
      </div>
      <form onSubmit={e => {
        e.preventDefault();
        if (offline && count && count <= maxUniverses && address.trim()) void monitor.start(address.trim());
      }}>
        <label>Local IPv4 address
          <input value={address} maxLength={15} required disabled={!offline}
            placeholder="e.g. 192.168.1.25" onChange={e => setAddress(e.target.value)} />
        </label>
        {offline
          ? <button disabled={!address.trim() || !count || count > maxUniverses}>Start listening</button>
          : <button type="button" disabled={monitor.phase !== "Listening" && monitor.phase !== "Stop failed"}
              onClick={() => void monitor.stop()}>Stop</button>}
      </form>
      {!count && <p>Add a fixture to choose the first universe.</p>}
      {count > maxUniverses && <p role="alert">Listening requires at most {maxUniverses} patched universes.</p>}
      {monitor.error && <p role="alert">{monitor.error}</p>}
    </section>
  );
}
