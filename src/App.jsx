import React, { useState } from "react";
import { useHakkBol } from "./useHakkBol.js";
import { LANGUAGES, LANG_BY_CODE } from "./engine/languages.js";
import Waveform from "./Waveform.jsx";
import Cards from "./Cards.jsx";
import DevPanel from "./DevPanel.jsx";
import VoiceCheck from "./VoiceCheck.jsx";

const LABEL = {
  idle: "Tap the mic and speak",
  speaking: "Speaking. Tap to interrupt",
  listening: "Listening",
  thinking: "One moment",
  ended: "Call finished. Tap to start again",
};

export default function App() {
  const hb = useHakkBol();
  const [dev, setDev] = useState(false);
  const { status } = hb;

  const onMic = () => {
    if (status === "speaking") hb.interrupt();
    else if (status === "listening") hb.stop();
    else if (status === "thinking") return;
    else hb.start();
  };

  const active = status === "listening" || status === "speaking";
  const activeLang = hb.snap.lang && status !== "idle" ? hb.snap.lang : hb.chosenLang;

  return (
    <div className="app">
      <header>
        <div>
          <h1>Hakk Bol</h1>
          <p className="tag-line">हक़ बोल · Check your government payment by voice</p>
          <p className="demo-pill">Demo data: not linked to real government records</p>
        </div>
        <button className="dev-toggle" onClick={() => setDev((d) => !d)} aria-pressed={dev} title="Developer panel">
          {"</>"}
        </button>
      </header>

      <main>
        <div className="langs" role="group" aria-label="Choose your language">
          {LANGUAGES.map((l) => (
            <button key={l.code} className={`lang ${activeLang === l.code ? "on" : ""}`} onClick={() => hb.pickLanguage(l.code)} aria-pressed={activeLang === l.code}>
              {l.native}
            </button>
          ))}
        </div>

        <div className={`subtitle ${hb.subLang || ""}`} aria-live="polite" lang={hb.subLang || undefined}>
          {hb.subtitle || "Choose your language, press the green button and tell us about your payment."}
        </div>

        <Waveform status={status} />

        <button className={`mic ${status}`} onClick={onMic} aria-label={LABEL[status]} disabled={status === "thinking"}>
          <svg viewBox="0 0 24 24" width="44" height="44" fill="currentColor" aria-hidden="true">
            {status === "listening" ? (
              <rect x="6" y="6" width="12" height="12" rx="2" />
            ) : (
              <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2Z" />
            )}
          </svg>
        </button>
        <p className="status-label">{LABEL[status]}</p>
        {hb.lastHeard && active && <p className="heard">“{hb.lastHeard}”</p>}

        {hb.micError && <p className="alert">{hb.micError}</p>}
        {hb.voiceMissing.length > 0 && (
          <p className="alert">
            No voice for {hb.voiceMissing.map((c) => LANG_BY_CODE[c].name).join(", ")} on this device, so you can read the words but not hear them. Open the page in <b>Microsoft Edge</b>, or open "Check voices" below to see which languages can speak.
          </p>
        )}
        {!hb.sttSupported && (
          <p className="alert">
            This browser cannot listen to speech. Open the app in Google Chrome, or type test sentences in the developer panel ({"</>"}).
          </p>
        )}

        <Cards cards={hb.cards} callbacks={hb.callbacks} />

        <div className="actions">
          <button className="secondary" onClick={hb.runDemo}>
            ▶ Demo: noisy Hindi session
          </button>
          {status !== "idle" && (
            <button className="secondary" onClick={() => hb.start()}>
              Start over
            </button>
          )}
        </div>
        {hb.demoNote && <p className="demo-note">{hb.demoNote}</p>}

        <VoiceCheck />
      </main>

      {dev && <DevPanel hb={hb} onClose={() => setDev(false)} />}
    </div>
  );
}
