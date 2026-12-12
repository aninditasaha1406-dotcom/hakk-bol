// Hakk Bol conversation engine: a pure state machine with no browser APIs.
// handle({ text, confidence, silence }) -> { lines, state, lang, card, effects, done }
// The UI speaks `lines`, shows `card`, and performs `effects` (like saving a callback).

import {
  normalize,
  tokenize,
  matchSchemes,
  detectLanguage,
  detectScript,
  yesNo,
  isHandoffRequest,
  parseDigits,
  parsePosition,
  spokenDigits,
  groupedDigits,
  hasWord,
} from "./text.js";
import { LANG_CODES, LANG_BY_CODE } from "./languages.js";
import { demoUserFor } from "./demo.js";

export const CONFIDENCE_MIN = 0.6;
const YESNO_STEPS = new Set(["scheme", "phoneConfirm", "otpConfirm", "askAddress", "askCallback", "switchConfirm"]);
export const MAX_FAILS = 3; // consecutive failures on one step before human handoff
export const MAX_OTP_TRIES = 3; // first try + two retries

const TERMINAL = new Set(["done", "handoff"]);
const LANGS = LANG_CODES;

const REASON_TEXT = {
  paid: "Payment already credited",
  processing: "Payment is being processed",
  returned_ekyc: "Returned by bank: eKYC pending",
  returned_seeding: "Returned by bank: account not linked to Aadhaar",
  returned_mismatch: "Returned by bank: name mismatch with Aadhaar",
};

const fill = (tpl, vars = {}) => tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`));

// `native` (optional): native-script prompts. Used for any language that `prompts` does not cover.
export function createSession({ prompts, mock, native = null }) {
  const S = {};
  // Users looked up outside the engine (e.g. by a server calling a payment API).
  // A null value means "looked up, not found".
  const directory = new Map();

  function reset() {
    Object.assign(S, {
      state: "greeting",
      lang: null,
      attempts: 0,
      scheme: null,
      candidates: [],
      rejected: [],
      phone: "",
      fixPos: null,
      otpInput: "",
      otpTries: 0,
      notFound: 0,
      user: null,
      switchStreak: 0,
      switchTarget: null,
      returnState: null,
    });
  }
  reset();

  const lang = () => S.lang || "hi";
  const P = (key, l = lang()) => prompts[key]?.[l] ?? native?.[key]?.[l] ?? prompts[key]?.hi ?? "";
  const line = (key, vars = {}, l = lang()) => ({ key, lang: l, text: fill(P(key, l), vars), vars });

  function setState(state, keepAttempts = false) {
    S.state = state;
    if (!keepAttempts) S.attempts = 0;
  }

  function out(lines = [], extra = {}) {
    return {
      lines,
      state: S.state,
      lang: S.lang,
      card: extra.card || null,
      effects: extra.effects || [],
      done: TERMINAL.has(S.state),
    };
  }

  // ---------- prompts for each state (used for first ask and for re-asking) ----------

  function promptFor(state) {
    switch (state) {
      case "greeting":
        return S.lang ? [line("greeting")] : ["hi", "en"].map((l) => line("greeting", {}, l));
      case "scheme":
        return [line("schemeConfirm", { scheme: S.scheme.label })];
      case "schemeMenu":
        return [line("schemeMenu", { a: S.candidates[0].label, b: S.candidates[1].label })];
      case "phone":
        return [line("askPhone")];
      case "phoneConfirm":
        return [line("confirmPhone", { digits: spokenDigits(S.phone) })];
      case "fixPos":
        return [line("whichDigitWrong")];
      case "fixDigit":
        return [line("newDigit")];
      case "otp":
        return [line("askOtp")];
      case "otpConfirm":
        return [line("confirmOtp", { digits: spokenDigits(S.otpInput) })];
      case "askAddress":
        return [line("askAddress")];
      case "askCallback":
        return [line("askCallback")];
      case "switchConfirm":
        return [line("switchLang", {}, S.switchTarget)];
      default:
        return [];
    }
  }

  // ---------- failure handling ----------

  function handoff(trigger) {
    const status = S.user?.status;
    setState("handoff");
    return out([line("handoff")], {
      card: {
        kind: "handoff",
        scheme: S.scheme?.label || null,
        status: status || null,
        reason: status ? REASON_TEXT[status] : trigger,
        trigger,
        language: S.lang ? LANG_BY_CODE[S.lang].name : "Not detected yet",
      },
      effects: [{ type: "handoff" }],
    });
  }

  // kind: noise | nomatch | yn | digits
  function fail(kind, vars = {}) {
    S.attempts++;
    if (S.attempts >= MAX_FAILS) return handoff(`${MAX_FAILS} failed attempts at step "${S.state}"`);

    // No scheme understood after two tries: read out the voice menu.
    if (kind === "nomatch" && (S.state === "greeting" || S.state === "schemeMenu") && S.attempts === 2) {
      return out([line("menu")]);
    }
    const lines = [];
    if (kind === "yn") lines.push(line("yesNoRetry"));
    else if (kind === "digits") lines.push(line("needDigits", vars));
    else {
      lines.push(line("noise"));
      if (S.attempts === 2) lines.push(line("noiseTip"));
    }
    return out(lines, { effects: [{ type: "retry", attempts: S.attempts }] });
  }

  // ---------- language switching ----------

  // Two consecutive full utterances in another language -> offer to switch.
  function voteLanguage(text) {
    if (!S.lang || S.state === "greeting" || S.state === "switchConfirm") return null;
    if (tokenize(text).length < 3) return null; // short answers like "haan" are not full utterances
    const d = detectLanguage(text);
    if (!d) return null;
    if (d === S.lang) {
      S.switchStreak = 0;
      return null;
    }
    S.switchStreak++;
    S.switchTarget = d;
    if (S.switchStreak < 2) return null;
    S.returnState = S.state;
    S.switchStreak = 0;
    setState("switchConfirm");
    return out(promptFor("switchConfirm"));
  }

  // ---------- status ----------

  function statusResult() {
    const u = S.user;
    const vars = { days: u.days };
    const card = {
      kind: "status",
      name: u.name,
      scheme: S.scheme?.label,
      status: u.status,
      days: u.days,
      reason: REASON_TEXT[u.status],
      demo: Boolean(u.demo),
    };
    // Demo data is announced out loud so nobody mistakes it for a real payment record.
    const lines = u.demo ? [line("demoNotice")] : [];
    lines.push(line(`status_${u.status}`, vars));
    if (u.status === "paid") {
      lines.push(line("step_none"), line("goodbye"));
      setState("done");
    } else if (u.status === "processing") {
      lines.push(line("askCallback"));
      setState("askCallback");
    } else {
      lines.push(line(`step_${u.status}`), line("askAddress"));
      setState("askAddress");
    }
    return out(lines, { card });
  }

  // ---------- main entry ----------

  // start({ lang }) opens the call in a chosen language. Without it, the greeting is in Hindi and English.
  function start({ lang: chosen } = {}) {
    reset();
    if (chosen && LANG_BY_CODE[chosen]) S.lang = chosen;
    return out(promptFor("greeting"));
  }

  function handle({ text = "", confidence = 1, silence = false, recLang = null } = {}) {
    if (TERMINAL.has(S.state)) return out([]);
    const norm = normalize(text);

    // A person can be asked for at any step.
    if (norm && isHandoffRequest(norm)) return handoff("User asked for a person");

    // Silence, empty or low-confidence audio never gets interpreted. We ask again.
    // Phone recognisers often report confidence 0 for a short "yes" or "no" even when it was heard right.
    // On a yes/no question a short, clear yes or no is accepted when the confidence is 0 (not provided) or at least 0.4.
    // Clearly poor audio (between 0 and 0.4) is still asked again. The answer is read back at the next step anyway.
    const clearYesNo =
      YESNO_STEPS.has(S.state) && (confidence === 0 || confidence >= 0.4) && tokenize(norm).length <= 3 && yesNo(text) !== null;
    if (silence || !norm || (confidence < CONFIDENCE_MIN && !clearYesNo)) return fail("noise");

    const sw = voteLanguage(text);
    if (sw) return sw;

    switch (S.state) {
      case "greeting": {
        // A clear script always wins. Romanised words only decide when no language is chosen yet.
        const ds = detectScript(text);
        if (ds) S.lang = ds;
        else if (!S.lang) {
          const d = detectLanguage(text);
          if (d) S.lang = d;
        }
        const m = matchSchemes(text, mock.schemes);
        if (!m.length) return fail("nomatch");
        if (!S.lang) S.lang = recLang && LANGS.includes(recLang) ? recLang : "hi";
        if (m.length === 1) {
          S.scheme = m[0];
          setState("scheme");
        } else {
          S.candidates = m.slice(0, 2);
          setState("schemeMenu");
        }
        return out(promptFor(S.state));
      }

      case "scheme": {
        const yn = yesNo(text);
        if (yn === "yes") {
          setState("phone");
          return out(promptFor("phone"));
        }
        if (yn === "no") {
          S.rejected.push(S.scheme.id);
          const pool = mock.schemes.filter((s) => !S.rejected.includes(s.id));
          if (!pool.length) return handoff("No scheme matched the user's need");
          if (pool.length === 1) {
            S.scheme = pool[0];
            setState("scheme");
          } else {
            S.candidates = pool.slice(0, 2);
            setState("schemeMenu");
          }
          return out(promptFor(S.state));
        }
        return fail("yn");
      }

      case "schemeMenu": {
        let pick = null;
        const toks = tokenize(text);
        if (hasWord(toks, ["pehla", "pehle", "first", "ek", "ondu", "okati"])) pick = S.candidates[0];
        else if (hasWord(toks, ["doosra", "dusra", "second", "do", "eradu", "rendu"])) pick = S.candidates[1];
        const m = matchSchemes(text, mock.schemes);
        if (m.length === 1) pick = m[0];
        if (!pick) return fail("nomatch");
        S.scheme = pick;
        setState("scheme");
        return out(promptFor("scheme"));
      }

      case "phone": {
        const d = parseDigits(text);
        if (!d) return fail("nomatch");
        if (d.length !== 10) return fail("digits", { n: 10 });
        S.phone = d;
        setState("phoneConfirm");
        return out(promptFor("phoneConfirm"), { card: { kind: "phone", digits: groupedDigits(d) } });
      }

      case "phoneConfirm": {
        const yn = yesNo(text);
        if (yn === "no") {
          setState("fixPos");
          return out(promptFor("fixPos"));
        }
        if (yn !== "yes") return fail("yn");
        const known = directory.has(S.phone) ? directory.get(S.phone) : (mock.users || []).find((u) => u.phone === S.phone);
        // With demo mode on, any number the data source does not know gets clearly-labelled demo data.
        S.user = known || (!directory.has(S.phone) && mock.demoAnyNumber ? demoUserFor(S.phone) : null);
        if (!S.user) {
          S.notFound++;
          if (S.notFound >= MAX_FAILS) return handoff("Phone number not found 3 times");
          setState("phone");
          return out([line("notFound"), line("askPhone")]);
        }
        S.otpTries = 0;
        setState("otp");
        return out(promptFor("otp"), { effects: [{ type: "otpSent", otp: mock.otp, phone: S.phone }] });
      }

      case "fixPos": {
        const pos = parsePosition(text);
        if (!pos) return fail("nomatch");
        S.fixPos = pos;
        setState("fixDigit");
        return out(promptFor("fixDigit"));
      }

      case "fixDigit": {
        const d = parseDigits(text);
        if (!d) return fail("nomatch");
        if (d.length !== 1) return fail("digits", { n: 1 });
        S.phone = S.phone.slice(0, S.fixPos - 1) + d + S.phone.slice(S.fixPos);
        setState("phoneConfirm");
        return out(promptFor("phoneConfirm"), { card: { kind: "phone", digits: groupedDigits(S.phone) } });
      }

      case "otp": {
        const d = parseDigits(text);
        if (!d) return fail("nomatch");
        if (d.length !== 4) return fail("digits", { n: 4 });
        S.otpInput = d;
        setState("otpConfirm");
        return out(promptFor("otpConfirm"));
      }

      case "otpConfirm": {
        const yn = yesNo(text);
        if (yn === "no") {
          setState("otp");
          return out(promptFor("otp"));
        }
        if (yn !== "yes") return fail("yn");
        if (S.otpInput === mock.otp) return statusResult();
        S.otpTries++;
        if (S.otpTries >= MAX_OTP_TRIES) return handoff("Wrong OTP 3 times");
        setState("otp");
        return out([line("otpWrong")]);
      }

      case "askAddress": {
        const yn = yesNo(text);
        if (yn === "yes") {
          setState("askCallback");
          return out([line("address", mock.csc), line("askCallback")], {
            card: { kind: "csc", ...mock.csc },
          });
        }
        if (yn === "no") {
          setState("askCallback");
          return out(promptFor("askCallback"));
        }
        return fail("yn");
      }

      case "askCallback": {
        const yn = yesNo(text);
        if (yn === "yes") {
          const request = {
            phone: S.phone,
            scheme: S.scheme?.label,
            status: S.user?.status,
            language: S.lang,
            at: new Date().toISOString(),
          };
          setState("done");
          return out([line("callbackSaved")], {
            card: { kind: "callback", phone: groupedDigits(S.phone) },
            effects: [{ type: "saveCallback", request }],
          });
        }
        if (yn === "no") {
          setState("done");
          return out([line("goodbye")]);
        }
        return fail("yn");
      }

      case "switchConfirm": {
        const yn = yesNo(text);
        if (yn === "yes") S.lang = S.switchTarget;
        else if (yn !== "no") return fail("yn");
        S.switchStreak = 0;
        setState(S.returnState || "phone");
        return out(promptFor(S.state));
      }

      default:
        return out([]);
    }
  }

  // Which language should the speech recogniser listen for right now?
  function sttLang() {
    if (S.lang) return LANG_BY_CODE[S.lang].stt;
    // Language not known yet: rotate through the languages on each retry.
    return LANG_BY_CODE[LANGS[S.attempts % LANGS.length]].stt;
  }

  // A server calls this once its payment lookup for `phone` has finished.
  function provideUser(phone, user) {
    directory.set(phone, user || null);
  }

  // A server calls this when something outside the conversation fails (e.g. payment API down).
  function forceHandoff(trigger) {
    return handoff(trigger);
  }

  function setLang(l) {
    if (LANGS.includes(l)) S.lang = l;
  }

  function snapshot() {
    return {
      state: S.state,
      lang: S.lang,
      attempts: S.attempts,
      scheme: S.scheme?.label || null,
      phone: S.phone || null,
      otpTries: S.otpTries,
    };
  }

  return { start, handle, sttLang, setLang, snapshot, provideUser, forceHandoff, currentPrompt: () => promptFor(S.state) };
}