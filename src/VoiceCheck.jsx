import React, { useEffect, useState } from "react";
import { LANGUAGES } from "./engine/languages.js";
import native from "./data/prompts.native.json";
import { whenVoicesReady, voiceReport, speak, cancelSpeech, ttsSupported } from "./speech.js";

// Shows which of the ten languages have a speaking voice on THIS device, and lets you hear each one.
export default function VoiceCheck() {
  const [rows, setRows] = useState([]);

  useEffect(() => {
    let alive = true;
    whenVoicesReady().then(() => alive && setRows(voiceReport()));
    return () => {
      alive = false;
    };
  }, []);

  const ready = rows.filter((r) => r.voice).length;

  const play = (r) => {
    cancelSpeech();
    speak(native.greeting[r.code], { langCode: r.tts });
  };

  return (
    <details className="voice-check">
      <summary>
        Check voices on this device {rows.length ? `(${ready} of ${rows.length} languages ready)` : ""}
      </summary>
      {!ttsSupported && <p className="alert">This browser cannot speak at all. Use Microsoft Edge or Google Chrome.</p>}
      <ul>
        {rows.map((r) => (
          <li key={r.code} className={r.voice ? "ok" : "missing"}>
            <span className="vc-lang">{r.native}</span>
            <span className="vc-voice">{r.voice ? r.voice.name : "No voice installed"}</span>
            <button type="button" className="chip-light" disabled={!r.voice} onClick={() => play(r)}>
              Play
            </button>
          </li>
        ))}
      </ul>
      <p className="muted">
        For the best Indian voices, open this page in <b>Microsoft Edge</b> (it includes free natural voices for most Indian languages). If a language shows "No voice installed", add it in Windows: Settings, Time and language, Speech, Add voices. Listening works best in <b>Google Chrome</b>.
      </p>
    </details>
  );
}
