// Thin wrapper around the browser Web Speech API (speech-to-text and text-to-speech).
//
// Voices: the app speaks native script (Devanagari, Tamil, Telugu...) and needs a voice for that
// language. Microsoft Edge ships free "Natural" Indian voices; Chrome has Hindi and English but
// usually fewer. When a language has no voice the app still shows the words and says so.

import { LANGUAGES } from "./engine/languages.js";

const SR = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

export const sttSupported = Boolean(SR);
export const ttsSupported = typeof window !== "undefined" && "speechSynthesis" in window;

let voices = [];
function refreshVoices() {
  if (ttsSupported) voices = window.speechSynthesis.getVoices() || [];
}
if (ttsSupported) {
  refreshVoices();
  window.speechSynthesis.onvoiceschanged = refreshVoices;
}

// Chrome loads voices asynchronously, so the first call can see an empty list.
export function whenVoicesReady(timeoutMs = 2000) {
  return new Promise((resolve) => {
    refreshVoices();
    if (voices.length || !ttsSupported) return resolve(voices);
    const t = setTimeout(() => resolve(voices), timeoutMs);
    window.speechSynthesis.addEventListener(
      "voiceschanged",
      () => {
        clearTimeout(t);
        refreshVoices();
        resolve(voices);
      },
      { once: true }
    );
  });
}

const norm = (l) => String(l || "").replace("_", "-").toLowerCase();

// Best installed voice for a language code like "ta-IN", or null when none is installed.
// Natural/Neural/Online voices (Edge) and Google voices are preferred over basic ones.
export function voiceFor(langCode) {
  if (!voices.length) refreshVoices();
  const want = norm(langCode);
  const prefix = want.split("-")[0];
  const cands = voices.filter((v) => norm(v.lang).split("-")[0] === prefix);
  if (!cands.length) return null;
  const score = (v) =>
    (norm(v.lang) === want ? 4 : 0) + (/natural|neural|online/i.test(v.name) ? 3 : 0) + (/google/i.test(v.name) ? 2 : 0) + (norm(v.lang).endsWith("-in") ? 1 : 0);
  return [...cands].sort((a, b) => score(b) - score(a))[0];
}

export function voiceReport() {
  return LANGUAGES.map((l) => ({ ...l, voice: voiceFor(l.tts) }));
}

export function cancelSpeech() {
  if (ttsSupported) window.speechSynthesis.cancel();
}

// Resolves { spoken } when finished or cancelled. spoken:false means no voice was available (or speech
// is switched off), so the caller can show a notice. Never hangs: a timer guards a stalled browser.
export function speak(text, { langCode = "hi-IN", rate = 0.9, enabled = true } = {}) {
  const estimate = Math.max(1200, text.length * 70);
  const silent = (ms) => new Promise((res) => setTimeout(() => res({ spoken: false }), ms));
  if (!enabled || !ttsSupported) return silent(enabled ? estimate : 350);
  const v = voiceFor(langCode);
  if (!v) return silent(estimate); // reading Tamil script with a Hindi voice would be gibberish
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v;
    u.lang = v.lang;
    u.rate = rate;
    let finished = false;
    const done = (spoken) => {
      if (finished) return;
      finished = true;
      clearTimeout(guard);
      resolve({ spoken });
    };
    u.onend = () => done(true);
    u.onerror = () => done(false);
    // Chrome sometimes never fires onend.
    const guard = setTimeout(() => done(true), estimate * 3 + 2000);
    window.speechSynthesis.speak(u);
  });
}

// Listens once. Callbacks: onResult({text, confidence}), onSilence(), onError(code), onSpeechStart(), onInterim(text).
// Returns { stop() }.
export function listen({ lang = "hi-IN", silenceMs = 5000, onResult, onSilence, onError, onSpeechStart, onInterim }) {
  if (!SR) return { stop() {} };
  const rec = new SR();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let settled = false;
  let heard = false;
  const settle = (fn) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    try {
      rec.abort();
    } catch {}
    fn();
  };
  // Hard 5 second limit for someone who never starts speaking.
  const timer = setTimeout(() => {
    if (!heard) settle(() => onSilence && onSilence());
  }, silenceMs);

  rec.onspeechstart = () => {
    heard = true;
    onSpeechStart && onSpeechStart();
  };
  rec.onresult = (e) => {
    heard = true;
    const r = e.results[e.results.length - 1];
    const alt = r[0];
    if (!r.isFinal) {
      onInterim && onInterim(alt.transcript);
      onSpeechStart && onSpeechStart();
      return;
    }
    settle(() => onResult({ text: alt.transcript, confidence: typeof alt.confidence === "number" && alt.confidence > 0 ? alt.confidence : 0.9 }));
  };
  rec.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") {
      if (e.error === "no-speech") settle(() => onSilence && onSilence());
      return;
    }
    settle(() => onError && onError(e.error));
  };
  rec.onend = () => {
    if (!settled) settle(() => onSilence && onSilence());
  };
  try {
    rec.start();
  } catch (err) {
    settle(() => onError && onError(String(err)));
  }
  return {
    stop() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        rec.abort();
      } catch {}
    },
  };
}
