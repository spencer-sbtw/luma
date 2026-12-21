import { useEffect, useRef, useState } from "react";
import {
  connectFromLink, sceneRequest, webAccess, webSignInLink, type SceneAction, type SceneState, type WebAccess,
} from "../../shared/scenes";
import "./scenes.css";

function Access() {
  const [info, setInfo] = useState<WebAccess>();
  const [message, setMessage] = useState("");
  const [visible, reveal] = useState(false);
  useEffect(() => {
    void webAccess().then(setInfo, () => setMessage("Browser access unavailable."));
  }, []);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copied.");
    } catch { setMessage("Clipboard unavailable. Select the text to copy it."); }
  }
  return <details onToggle={event => { if (!event.currentTarget.open) reveal(false); }}>
    <summary>Browser access</summary>
    {info && <>
      <p>Open the sign-in link on this computer within 90 seconds. It works once. The manual token is still available if needed.</p>
      <button onClick={() => void webSignInLink().then(copy, () => setMessage("Sign-in link unavailable."))}>
        Copy sign-in link
      </button>
      <p>Anyone with browser access can control armed output and delete scenes.</p>
      <div><code>{info.url}</code><button onClick={() => void copy(info.url)}>Copy URL</button></div>
      <div>{visible && <code>{info.token}</code>}
        <button onClick={() => reveal(!visible)}>{visible ? "Hide" : "Reveal"} token</button>
        <button onClick={() => void copy(info.token)}>Copy token</button>
      </div>
    </>}
    <span role="status">{message}</span>
  </details>;
}

const time = (ms: number) => (ms / 1000).toFixed(2) + " s";

type Props = {
  browser?: boolean;
  onToken?: (token: string) => void;
  onPhase?: (phase: string) => void;
};

export function SceneConsole({ browser = false, onToken, onPhase }: Props) {
  const [token, setToken] = useState("");
  const [state, setState] = useState<SceneState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [selection, select] = useState<number>();
  const [offset, seek] = useState(0);
  const [loop, repeat] = useState(false);
  const generation = useRef(0);
  const connected = !browser || !!token;
  const key = browser ? token : undefined;
  const phase = state?.phase === "idle" && state.armed ? "armed" : state?.phase;
  useEffect(() => {
    if (!browser) return;
    void connectFromLink().then(next => {
      if (next) setToken(current => current || next);
    }, () => setError("Could not use this link. Copy a new link on the Luma desktop or enter the token manually."));
  }, [browser]);
  useEffect(() => {
    if (browser) onToken?.(phase && !offline ? token : "");
    if (phase) onPhase?.(offline ? "unknown" : phase);
  }, [browser, phase, offline, token, onToken, onPhase]);

  useEffect(() => {
    if (!connected || busy) return;
    const version = ++generation.current;
    let timer: number;
    async function refresh() {
      try {
        const snapshot = await sceneRequest({ op: "status" }, key);
        if (version !== generation.current) return;
        setState(snapshot);
        setOffline(false);
      } catch {
        if (version !== generation.current) return;
        setOffline(true);
      }
      timer = window.setTimeout(refresh, 500);
    }
    void refresh();
    return () => { generation.current++; window.clearTimeout(timer); };
  }, [connected, busy, key]);

  async function run(action: SceneAction) {
    if (busy) return;
    generation.current++;
    setBusy(true);
    setError("");
    try {
      setState(await sceneRequest(action, key));
      setOffline(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally { setBusy(false); }
  }

  const scene = state?.scenes.find(item => item.id === selection);
  const active = state?.scenes.find(item => item.id === state.activeId);
  const output = state?.armed;
  const target = output ? output.destination + " at priority " + output.priority : "disarmed";
  const idle = state?.phase === "idle" && !offline && !busy;
  const feedback = error || state?.error;
  return <section className={browser ? "scene-console standalone" : "scene-console"} aria-label="Scenes">
    <div><h2>Scenes</h2><span>Session only</span>
      {browser && connected && <button disabled={busy} onClick={() => {
        setToken(""); setState(undefined); setOffline(false); setError(""); select(undefined);
      }}>Disconnect</button>}
    </div>
    {!browser && <Access />}
    {!connected && <form onSubmit={event => {
      event.preventDefault();
      setError("");
      setToken(String(new FormData(event.currentTarget).get("token")).trim());
    }}>
      <label>Session token<input type="password" name="token" autoComplete="off" required /></label>
      <button>Connect</button>
    </form>}
    {offline && <p role="alert">Status unavailable. Check the connection{browser && " and session token"}. Output may still be active.</p>}
    {feedback && <p role="alert">{feedback}</p>}
    {state && <>
      <div className="scene-transport">
        <strong>{state.phase} {active?.name}</strong>
        <span>{time(state.positionMs)} / {time(state.durationMs)}</span>
        {state.phase === "recording" && <span>{state.received} received</span>}
        {state.phase === "playing" && <button disabled={busy} onClick={() => void run({ op: "pause" })}>Pause</button>}
        {state.phase === "paused" && <button disabled={busy || offline || !output} onClick={() => {
          if (active && output && window.confirm("Resume " + active.name + " live to " + target + "?"))
            void run({ op: "resume", id: active.id, ...output });
        }}>Resume</button>}
        <button disabled={busy || (idle && !offline)} onClick={() => void run({ op: "stop" })}>Stop</button>
      </div>
      <div><strong>Output {target}</strong>
        {output && <button disabled={busy} onClick={() => void run({ op: "disarm" })}>Disarm</button>}
      </div>
      {!browser && !output && <details>
        <summary>Configure live output</summary>
        <form onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const destination = String(data.get("destination")).trim();
          const priority = Number(data.get("priority"));
          const parts = destination.split(".");
          if (destination !== "multicast" && (parts.length !== 4 ||
            parts.some(part => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255) ||
            Number(parts[0]) < 1 || Number(parts[0]) >= 224)) {
            setError("Enter a unicast IPv4 address or multicast.");
            return;
          }
          if (window.confirm(`Arm live sACN to ${destination} at priority ${priority}? Browser clients will also be able to start output.`))
            void run({ op: "arm", destination, priority });
        }}>
          <label>Destination<input name="destination" required placeholder="IPv4 or multicast" /></label>
          <label>Priority<input type="number" name="priority" min="0" max="200" defaultValue="100" required /></label>
          <button disabled={!idle}>Arm output</button>
        </form>
      </details>}
      <p>Record at 30 fps. Session recording limit 384 MiB.</p>
      <form onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const name = String(data.get("name")).trim();
        const first = Number(data.get("first"));
        const count = Number(data.get("count"));
        if (!name || first + count > 64000) {
          setError("Enter a scene name and keep the last universe at or below 63999.");
          return;
        }
        void run({ op: "record", name, first, count, multicast: data.has("multicast"), seconds: Number(data.get("seconds")) });
      }}>
        <label>Scene name<input name="name" required /></label>
        <label>First universe<input type="number" name="first" min="1" max="63999" defaultValue="1" required /></label>
        <label>Count<input type="number" name="count" min="1" max="512" defaultValue="300" required /></label>
        <label>Seconds<input type="number" name="seconds" min="1" max="60" defaultValue="10" required /></label>
        <label><input type="checkbox" name="multicast" /> Multicast</label>
        <button disabled={!idle}>Record</button>
      </form>
      <div>
        <label>Recorded scenes<select value={scene?.id ?? ""} onChange={event => {
          select(event.target.value ? Number(event.target.value) : undefined); seek(0);
        }}>
          <option value="">{state.scenes.length ? "Choose scene" : "No recordings"}</option>
          {state.scenes.map(item => <option value={item.id} key={item.id}>{item.name} · {time(item.durationMs)}</option>)}
        </select></label>
        {scene && <>
          <span>U{scene.first}–{scene.first + scene.count - 1} · {scene.received} received</span>
          <button disabled={!idle} onClick={() => {
            if (window.confirm("Delete " + scene.name + "?")) void run({ op: "delete", id: scene.id });
          }}>Delete</button>
        </>}
      </div>
      {scene && <div>
        <label>Start at {time(offset)}<input type="range" min="0" max={Math.max(0, scene.durationMs - 1)} value={offset}
          onChange={event => seek(Number(event.target.value))} /></label>
        <label><input type="checkbox" checked={loop} onChange={event => repeat(event.target.checked)} /> Loop</label>
        <button disabled={!idle || !output} onClick={() => {
          if (output && window.confirm(`Send live sACN to ${target}? ${scene.name}, U${scene.first}–${scene.first + scene.count - 1}, from ${time(offset)}${loop ? ", looping" : ""}.`))
            void run({ op: "play", id: scene.id, offsetMs: offset, loop, destination: output.destination, priority: output.priority });
        }}>Play live</button>
        {!output && <span>Arm output on the desktop to play.</span>}
      </div>}
    </>}
  </section>;
}
