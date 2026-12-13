import twilio from "twilio";
import { createTextRenderer } from "../src/engine/render.js";
import { LANG_BY_CODE } from "../src/engine/languages.js";

const { VoiceResponse } = twilio.twiml;

// Number of keypad digits accepted in each state (alongside speech). 0 = speech only.
const DTMF_DIGITS = {
  greeting: 1, // language menu: 1 Hindi, 2 English, 3 Kannada ...
  scheme: 1, // 1 yes, 2 no
  phoneConfirm: 1,
  otpConfirm: 1,
  askAddress: 1,
  askCallback: 1,
  switchConfirm: 1,
  phone: 10,
  otp: 4,
  fixDigit: 1,
};

export const YESNO_STATES = new Set(["scheme", "phoneConfirm", "otpConfirm", "askAddress", "askCallback", "switchConfirm"]);

// Words the speech recogniser should expect on yes/no questions (improves accuracy on a phone line).
const YESNO_HINTS = {
  hi: "हाँ, नहीं, सही, गलत",
  en: "yes, yeah, yes please, no, nope, correct, right, wrong",
  kn: "ಹೌದು, ಇಲ್ಲ, ಸರಿ, ತಪ್ಪು",
  te: "అవును, కాదు, సరే, తప్పు",
  ta: "ஆம், இல்லை, சரி, தவறு",
  mr: "हो, नाही, बरोबर, चूक",
  bn: "হ্যাঁ, না, ঠিক, ভুল",
  gu: "હા, ના, સાચું, ખોટું",
  ml: "അതെ, ഇല്ല, ശരി, തെറ്റ്",
  pa: "ਹਾਂ, ਨਹੀਂ, ਠੀਕ, ਗਲਤ",
};

// Number words for questions that expect digits (helps the recogniser on a phone line).
const DIGIT_HINTS = {
  en: "zero, one, two, three, four, five, six, seven, eight, nine",
  hi: "शून्य, एक, दो, तीन, चार, पांच, छह, सात, आठ, नौ",
};

// The next-step address Twilio calls after the caller speaks or presses a key.
// It carries the secret webhook key when one is set.
const turnUrl = () => {
  const base = (process.env.PUBLIC_URL || "").replace(/\/$/, "") + "/voice/turn";
  return process.env.WEBHOOK_KEY ? base + "?k=" + encodeURIComponent(process.env.WEBHOOK_KEY) : base;
};

export function createRenderer({ native, voices }) {
  const render = createTextRenderer(native);
  const code = (l) => (LANG_BY_CODE[l] ? l : "hi");

  const say = (parent, line) => {
    const r = render(line);
    const lang = code(r.lang);
    parent.say({ voice: voices[lang], language: LANG_BY_CODE[lang].tts }, r.text);
  };

  function hintsFor(state, lang) {
    if (YESNO_STATES.has(state)) return YESNO_HINTS[lang] || "";
    if (state === "phone" || state === "otp" || state === "fixDigit") return DIGIT_HINTS[lang] || "";
    if (state === "greeting" || state === "schemeMenu") return Object.values(native.labels[lang] || {}).join(", ");
    return "";
  }

  // Lines to speak, then listen for the caller (speech and, where it makes sense, keypad).
  function listen({ lines, state, lang, extraLines = [] }) {
    const l = code(lang);
    const vr = new VoiceResponse();
    const digits = DTMF_DIGITS[state] || 0;
    // Speech settings can be changed from the server's environment variables, with no code edit:
    // SPEECH_MODEL (e.g. phone_call, googlev2_telephony), SPEECH_ENHANCED=true (only with phone_call),
    // SPEECH_TIMEOUT (seconds, default auto), STT_LANG_EN (e.g. en-IN or en-US), SPEECH_HINTS=off (no hint words).
    const sttLang = (l === "en" && process.env.STT_LANG_EN) || LANG_BY_CODE[l].twilioStt;
    const g = vr.gather({
      input: digits ? "speech dtmf" : "speech",
      action: turnUrl(),
      method: "POST",
      timeout: Number(process.env.SPEECH_WAIT || 7),
      speechTimeout: process.env.SPEECH_TIMEOUT || "auto",
      ...(process.env.SPEECH_MODEL ? { speechModel: process.env.SPEECH_MODEL } : {}),
      ...(process.env.SPEECH_ENHANCED === "true" ? { enhanced: true } : {}),
      language: sttLang,
      actionOnEmptyResult: true,
      ...(process.env.SPEECH_HINTS === "off" ? {} : { hints: hintsFor(state, l) }),
      ...(digits ? { numDigits: digits } : {}),
    });
    for (const line of [...lines, ...extraLines]) say(g, line);
    return vr;
  }

  function hangup({ lines }) {
    const vr = new VoiceResponse();
    for (const l of lines) say(vr, l);
    vr.hangup();
    return vr;
  }

  // Speak the handoff line, then transfer the live call. The agent hears a private spoken summary first.
  function transfer({ lines, helplineNumber, callerId, whisperUrl, afterDialUrl }) {
    const vr = new VoiceResponse();
    for (const l of lines) say(vr, l);
    const dial = vr.dial({ ...(callerId ? { callerId } : {}), timeout: 25, action: afterDialUrl, method: "POST" });
    dial.number({ url: whisperUrl, method: "POST" }, helplineNumber);
    return vr;
  }

  // A short spoken notice, then hang up. key: "handoffBusy" | "systemError"
  function notice({ key, lang }) {
    const l = code(lang);
    const vr = new VoiceResponse();
    vr.say({ voice: voices[l], language: LANG_BY_CODE[l].tts }, native[key][l]);
    vr.hangup();
    return vr;
  }

  function whisper(text) {
    const vr = new VoiceResponse();
    vr.say({ language: "en-IN" }, text);
    return vr;
  }

  return { render, listen, hangup, transfer, notice, whisper };
}