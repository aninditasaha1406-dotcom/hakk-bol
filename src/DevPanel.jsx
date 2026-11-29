import React, { useState } from "react";

const QUICK = [
  ["Hinglish scheme", "mera PM-KISAN ka status batao, bank ne reject kiya kya"],
  ["Kannada", "nanage kisan hana bandilla"],
  ["Telugu", "naaku rythu dabbulu raaledu"],
  ["Pension (ambiguous)", "mera pension nahi aaya"],
  ["Phone (eKYC user)", "nau aath saat chhe paanch shunya shunya shunya shunya teen"],
  ["OTP", "chaar aath do saat"],
  ["haan", "haan"],
  ["nahi", "nahi"],
  ["agent", "mujhe agent se baat karni hai"],
];

export default function DevPanel({ hb, onClose }) {
  const [text, setText] = useState("");
  const [conf, setConf] = useState(0.9);
  const { snap, log, settings, setSettings } = hb;

  const send = (e) => {
    e?.preventDefault();
    if (!text.trim()) return;
    hb.simulate(text, conf);
    setText("");
  };

  return (
    <aside className="dev" aria-label="Developer panel">
      <div className="dev-head">
        <strong>Developer panel</strong>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>

      <div className="dev-grid">
        <div>
          <span>State</span>
          <b>{snap.state}</b>
        </div>
        <div>
          <span>Language</span>
          <b>{snap.lang || "not detected"}</b>
        </div>
        <div>
          <span>Failed attempts</span>
          <b>{snap.attempts}</b>
        </div>
        <div>
          <span>Scheme</span>
          <b>{snap.scheme || "-"}</b>
        </div>
        <div>
          <span>Heard</span>
          <b>{hb.lastHeard || "-"}</b>
        </div>
        <div>
          <span>Confidence</span>
          <b>{hb.lastConfidence == null ? "-" : hb.lastConfidence.toFixed(2)}</b>
        </div>
      </div>

      {hb.otpHint && (
        <div className="otp-hint">
          Mock OTP sent to {hb.otpHint.phone}: <b>{hb.otpHint.otp}</b>
        </div>
      )}

      <form onSubmit={send} className="sim">
        <label htmlFor="sim-text">Simulate what the caller said (type in the chosen language)</label>
        <div className="row">
          <input id="sim-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a transcript, press Enter" disabled={!hb.status || hb.status === "idle"} />
          <button type="submit" disabled={hb.status === "idle"}>
            Send
          </button>
        </div>
        <label className="range">
          Confidence {conf.toFixed(2)}
          <input type="range" min="0" max="1" step="0.05" value={conf} onChange={(e) => setConf(Number(e.target.value))} />
        </label>
        <div className="chips">
          <button type="button" className="chip" onClick={hb.simulateSilence} disabled={hb.status === "idle"}>
            Silence
          </button>
          {QUICK.map(([label, t]) => (
            <button type="button" key={label} className="chip" disabled={hb.status === "idle"} onClick={() => hb.simulate(t, conf)}>
              {label}
            </button>
          ))}
        </div>
        {hb.status === "idle" && <p className="muted">Press the mic (or Demo) to start a call first.</p>}
      </form>

      <div className="toggles">
        <label>
          <input type="checkbox" checked={settings.speakAloud} onChange={(e) => setSettings({ speakAloud: e.target.checked })} /> Speak replies aloud
        </label>
        <label>
          <input type="checkbox" checked={settings.bargeIn} onChange={(e) => setSettings({ bargeIn: e.target.checked })} /> Hands-free barge-in (use headphones)
        </label>
      </div>

      <h4>Turn log</h4>
      <div className="log">
        {log.length === 0 && <p className="muted">No turns yet.</p>}
        {log.map((l) => (
          <div key={l.id} className="log-row">
            <div className="log-top">
              <span>{l.t}</span>
              <span className="tag">{l.source}</span>
              <span className="tag">{l.language}</span>
              {l.confidence != null && <span className="tag">conf {Number(l.confidence).toFixed(2)}</span>}
              <span className="tag">
                {l.from} → {l.to}
              </span>
            </div>
            <div>
              <b>Heard:</b> {l.heard}
            </div>
            <div>
              <b>Said:</b> {l.said || "(nothing)"}
            </div>
          </div>
        ))}
      </div>

      <h4>Saved callbacks ({hb.callbacks.length})</h4>
      {hb.callbacks.length > 0 && (
        <>
          <pre className="json">{JSON.stringify(hb.callbacks, null, 2)}</pre>
          <button className="link" onClick={hb.clearCallbacks}>
            Clear saved callbacks
          </button>
        </>
      )}
    </aside>
  );
}
