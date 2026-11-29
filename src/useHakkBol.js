import { useCallback, useEffect, useRef, useState } from "react";
import { createSession } from "./engine/session.js";
import { createTextRenderer } from "./engine/render.js";
import { LANG_BY_CODE } from "./engine/languages.js";
import prompts from "./data/prompts.json";
import native from "./data/prompts.native.json";
import mock from "./data/mock.json";
import { speak, listen, cancelSpeech, whenVoicesReady, sttSupported, ttsSupported } from "./speech.js";
import { DEMO_SCRIPT } from "./demoScript.js";

const CALLBACK_KEY = "hakkbol.callbacks";
const LANG_KEY = "hakkbol.lang";
const render = createTextRenderer(native);

const newSession = () => createSession({ prompts, mock, native });
const sayText = (lines) => lines.map((l) => render(l).text).join(" ");

export function useHakkBol() {
  const sessionRef = useRef(null);
  const listenerRef = useRef(null);
  const runId = useRef(0); // bumps on every restart/interrupt so stale async work stops
  const settingsRef = useRef({ speakAloud: true, bargeIn: false });
  const statusRef = useRef("idle");
  const chosenRef = useRef("hi");

  const [status, setStatusState] = useState("idle"); // idle | speaking | listening | thinking | ended
  const [subtitle, setSubtitle] = useState("");
  const [subLang, setSubLang] = useState(null);
  const [cards, setCards] = useState([]);
  const [log, setLog] = useState([]);
  const [snap, setSnap] = useState({ state: "greeting", lang: null, attempts: 0 });
  const [settings, setSettingsState] = useState(settingsRef.current);
  const [lastHeard, setLastHeard] = useState("");
  const [lastConfidence, setLastConfidence] = useState(null);
  const [micError, setMicError] = useState(null);
  const [voiceMissing, setVoiceMissing] = useState([]);
  const [chosenLang, setChosenLangState] = useState(() => {
    try {
      const v = localStorage.getItem(LANG_KEY);
      if (v && LANG_BY_CODE[v]) {
        chosenRef.current = v;
        return v;
      }
    } catch {}
    return "hi";
  });
  const [callbacks, setCallbacks] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(CALLBACK_KEY) || "[]");
    } catch {
      return [];
    }
  });
  const [otpHint, setOtpHint] = useState(null);
  const [demoNote, setDemoNote] = useState("");

  const setStatus = useCallback((s) => {
    statusRef.current = s;
    setStatusState(s);
  }, []);

  const setSettings = (patch) => {
    settingsRef.current = { ...settingsRef.current, ...patch };
    setSettingsState(settingsRef.current);
  };

  const addLog = useCallback((entry) => {
    setLog((l) => [{ id: l.length + 1, t: new Date().toLocaleTimeString(), ...entry }, ...l].slice(0, 200));
  }, []);

  const stopListening = () => {
    listenerRef.current?.stop();
    listenerRef.current = null;
  };

  const performEffects = useCallback((effects) => {
    for (const e of effects) {
      if (e.type === "otpSent") setOtpHint({ otp: e.otp, phone: e.phone });
      if (e.type === "saveCallback") {
        try {
          const prev = JSON.parse(localStorage.getItem(CALLBACK_KEY) || "[]");
          const next = [...prev, e.request];
          localStorage.setItem(CALLBACK_KEY, JSON.stringify(next));
          setCallbacks(next);
        } catch {
          setCallbacks((c) => [...c, e.request]);
        }
      }
    }
  }, []);

  // Speak the lines of one engine response, one after another, in native script.
  const speakLines = useCallback(async (lines, id) => {
    const s = settingsRef.current;
    for (const l of lines) {
      if (id !== runId.current) return false;
      const r = render(l);
      setStatus("speaking");
      setSubtitle(r.text);
      setSubLang(l.lang);
      const res = await speak(r.text, { langCode: LANG_BY_CODE[l.lang].tts, enabled: s.speakAloud });
      if (s.speakAloud && res && res.spoken === false) setVoiceMissing((m) => (m.includes(l.lang) ? m : [...m, l.lang]));
    }
    return id === runId.current;
  }, [setStatus]);

  const handleInputRef = useRef(null);

  const beginListening = useCallback(
    (id) => {
      if (id !== runId.current) return;
      const session = sessionRef.current;
      const st = session?.snapshot().state;
      if (!session || st === "done" || st === "handoff") {
        setStatus("ended");
        return;
      }
      if (!sttSupported) {
        setStatus("listening"); // no mic available: the developer panel text box drives the demo
        return;
      }
      const lang = session.sttLang();
      setStatus("listening");
      setMicError(null);
      listenerRef.current = listen({
        lang,
        silenceMs: 5000,
        onInterim: (t) => setLastHeard(t),
        onResult: ({ text, confidence }) => handleInputRef.current({ text, confidence, recLang: lang.slice(0, 2), source: "mic" }, id),
        onSilence: () => handleInputRef.current({ silence: true, source: "mic" }, id),
        onError: (code) => {
          if (code === "not-allowed" || code === "service-not-allowed") {
            setMicError("Microphone is blocked. Allow it in the browser address bar, or use the developer panel to type test sentences.");
            setStatus("idle");
          } else if (code === "network") {
            setMicError("Speech recognition needs an internet connection.");
            setStatus("idle");
          } else if (code === "language-not-supported") {
            setMicError(`This browser cannot recognise ${LANG_BY_CODE[lang.slice(0, 2)]?.name || lang} speech. Try Google Chrome for listening.`);
            setStatus("idle");
          } else {
            handleInputRef.current({ silence: true, source: "mic" }, id);
          }
        },
      });
    },
    [setStatus]
  );

  const handleInput = useCallback(
    async (input, id = runId.current) => {
      if (id !== runId.current) return;
      const session = sessionRef.current;
      if (!session) return;
      stopListening();
      setStatus("thinking");
      const before = session.snapshot();
      const res = session.handle(input);
      const after = session.snapshot();
      setSnap(after);
      setLastHeard(input.silence ? "(silence)" : input.text || "");
      setLastConfidence(input.silence ? null : input.confidence ?? 1);
      addLog({
        heard: input.silence ? "(silence)" : input.text,
        confidence: input.silence ? null : input.confidence ?? 1,
        language: after.lang || "unknown",
        from: before.state,
        to: after.state,
        said: sayText(res.lines),
        source: input.source || "dev",
      });
      if (res.card) setCards((c) => [...c, res.card]);
      performEffects(res.effects);
      const ok = await speakLines(res.lines, id);
      if (!ok) return;
      if (res.done) setStatus("ended");
      else beginListening(id);
    },
    [addLog, beginListening, performEffects, speakLines, setStatus]
  );
  handleInputRef.current = handleInput;

  const resetScreen = () => {
    setCards([]);
    setLog([]);
    setOtpHint(null);
    setLastHeard("");
    setLastConfidence(null);
    setDemoNote("");
    setMicError(null);
  };

  const start = useCallback(
    async (langOverride) => {
      cancelSpeech();
      stopListening();
      const id = ++runId.current;
      await whenVoicesReady();
      if (id !== runId.current) return;
      const lang = langOverride || chosenRef.current;
      sessionRef.current = newSession();
      resetScreen();
      const res = sessionRef.current.start({ lang });
      setSnap(sessionRef.current.snapshot());
      addLog({ heard: "(session start)", language: lang, from: "-", to: "greeting", said: sayText(res.lines), source: "system" });
      const ok = await speakLines(res.lines, id);
      if (ok) beginListening(id);
    },
    [addLog, beginListening, speakLines]
  );

  // Tap the mic while the app is talking: stop speaking and listen now (barge-in).
  const interrupt = useCallback(() => {
    if (!sessionRef.current) return;
    const id = ++runId.current;
    cancelSpeech();
    stopListening();
    beginListening(id);
  }, [beginListening]);

  const stop = useCallback(() => {
    runId.current++;
    cancelSpeech();
    stopListening();
    setStatus("idle");
  }, [setStatus]);

  // Change language in the middle of a call: repeat the current question in the new language.
  const switchLanguage = useCallback(
    async (code) => {
      const session = sessionRef.current;
      if (!session) return;
      const id = ++runId.current;
      cancelSpeech();
      stopListening();
      session.setLang(code);
      setSnap(session.snapshot());
      const lines = session.currentPrompt();
      if (!lines.length) return;
      const ok = await speakLines(lines, id);
      if (ok) beginListening(id);
    },
    [beginListening, speakLines]
  );

  // Language chips: pick the language before a call, or change it during one.
  const pickLanguage = useCallback(
    (code) => {
      if (!LANG_BY_CODE[code]) return;
      chosenRef.current = code;
      setChosenLangState(code);
      try {
        localStorage.setItem(LANG_KEY, code);
      } catch {}
      const st = statusRef.current;
      if (sessionRef.current && (st === "speaking" || st === "listening" || st === "thinking")) switchLanguage(code);
    },
    [switchLanguage]
  );

  // Developer panel: simulate a transcript (typed) with a chosen confidence.
  const simulate = useCallback(
    (text, confidence = 0.9) => {
      if (!sessionRef.current) return;
      const id = ++runId.current;
      cancelSpeech();
      stopListening();
      handleInput({ text, confidence, source: "typed" }, id);
    },
    [handleInput]
  );

  const simulateSilence = useCallback(() => {
    if (!sessionRef.current) return;
    const id = ++runId.current;
    cancelSpeech();
    stopListening();
    handleInput({ silence: true, source: "typed" }, id);
  }, [handleInput]);

  const runDemo = useCallback(async () => {
    cancelSpeech();
    stopListening();
    const id = ++runId.current;
    await whenVoicesReady();
    if (id !== runId.current) return;
    sessionRef.current = newSession();
    resetScreen();
    const first = sessionRef.current.start({ lang: "hi" }); // the scripted caller speaks Hindi
    setSnap(sessionRef.current.snapshot());
    addLog({ heard: "(demo start)", language: "hi", from: "-", to: "greeting", said: sayText(first.lines), source: "demo" });
    if (!(await speakLines(first.lines, id))) return;
    for (const step of DEMO_SCRIPT) {
      if (id !== runId.current) return;
      setDemoNote(step.note || "");
      await new Promise((r) => setTimeout(r, 900));
      if (id !== runId.current) return;
      const session = sessionRef.current;
      const before = session.snapshot();
      const input = step.silence ? { silence: true } : { text: step.text, confidence: step.confidence };
      setStatus("listening");
      setLastHeard(step.silence ? "(silence)" : step.text);
      setLastConfidence(step.silence ? null : step.confidence);
      await new Promise((r) => setTimeout(r, 900));
      const res = session.handle(input);
      const after = session.snapshot();
      setSnap(after);
      addLog({
        heard: step.silence ? "(silence)" : step.text,
        confidence: step.silence ? null : step.confidence,
        language: after.lang || "unknown",
        from: before.state,
        to: after.state,
        said: sayText(res.lines),
        source: "demo",
      });
      if (res.card) setCards((c) => [...c, res.card]);
      performEffects(res.effects);
      if (!(await speakLines(res.lines, id))) return;
      if (res.done) break;
    }
    setDemoNote("Demo finished");
    setStatus("ended");
  }, [addLog, performEffects, speakLines, setStatus]);

  const clearCallbacks = () => {
    try {
      localStorage.removeItem(CALLBACK_KEY);
    } catch {}
    setCallbacks([]);
  };

  useEffect(
    () => () => {
      runId.current++;
      cancelSpeech();
      stopListening();
    },
    []
  );

  // Optional hands-free barge-in: while the app talks, a second recogniser listens for the user.
  // Echo can trigger it on speakers, so it is off by default (works best with headphones).
  useEffect(() => {
    if (!settings.bargeIn || status !== "speaking" || !sttSupported || !sessionRef.current) return;
    const rec = listen({
      lang: sessionRef.current.sttLang(),
      silenceMs: 60000,
      onSpeechStart: () => interrupt(),
      onResult: () => {},
      onSilence: () => {},
      onError: () => {},
    });
    return () => rec.stop();
  }, [settings.bargeIn, status, interrupt]);

  return {
    status,
    subtitle,
    subLang,
    cards,
    log,
    snap,
    settings,
    setSettings,
    lastHeard,
    lastConfidence,
    micError,
    callbacks,
    otpHint,
    demoNote,
    chosenLang,
    voiceMissing,
    start,
    stop,
    interrupt,
    pickLanguage,
    simulate,
    simulateSilence,
    runDemo,
    clearCallbacks,
    sttSupported,
    ttsSupported,
  };
}
