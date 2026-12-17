import { useState } from "react";
import { checkNotice, maxNoticeLength } from "./notice";
import "./releases.css";

export function Releases({ version }: { version: string }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ReturnType<typeof checkNotice>>();
  return (
    <details className="releases">
      <summary>Luma {version} · Compare versions offline</summary>
      <p>Paste a release notice to compare it with this installation. Notices are unverified.
        Luma will not download or install anything.</p>
      <form onSubmit={event => {
        event.preventDefault();
        setResult(checkNotice(text, version));
      }}>
        <label>Release notice (JSON)
          <textarea rows={4} maxLength={maxNoticeLength} spellCheck={false} value={text}
            placeholder={'{"version":"1.2.3","notes":"Release notes"}'}
            onChange={event => { setText(event.target.value); setResult(undefined); }} />
        </label>
        <button type="submit" disabled={!text.trim()}>Compare versions</button>
      </form>
      {result === null && <p role="alert">Use only a stable version like 1.2.3 and nonempty notes
        up to 8,192 characters in a JSON object.</p>}
      {result && <>
        <p role="status">{result.comparison === "same"
          ? `The notice matches your version (${version}).`
          : `The notice lists a ${result.comparison} version (${result.version}).`}</p>
        <strong>Unverified release notes</strong>
        <p className="release-notes">{result.notes}</p>
      </>}
    </details>
  );
}
