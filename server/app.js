import crypto from "node:crypto";
import express from "express";
import twilio from "twilio";
import { createSession } from "../src/engine/session.js";
import { createRenderer, YESNO_STATES } from "./twiml.js";
import { LANGUAGES, LANG_CODES } from "../src/engine/languages.js";

const LANGS = LANG_CODES;
const mask = (p) => (p ? `…${String(p).slice(-4)}` : "-"); // never log full phone numbers

// Secret key carried in the webhook address (?k=...). Works even when Twilio sends no signature.
const WEBHOOK_KEY = process.env.WEBHOOK_KEY || "";
const keyOk = (given) => {
  if (!WEBHOOK_KEY || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(WEBHOOK_KEY);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

export function createApp({ config, prompts, native, mock, payment, otp, store, log = console }) {
  const app = express();
  app.get("/", (_req, res) => res.redirect("https://hakk-bol.vercel.app"));
  app.use((req, _res, next) => { console.log("[req]", req.method, req.path); next(); });
  app.use(express.urlencoded({ extended: false }));
  const renderer = createRenderer({ native, voices: config.voices });
  // Keypad language menu: each language keeps its own fixed key (1 Hindi, 2 English, 3 Kannada ...).
  const phoneLangs = LANGUAGES.filter((l) => config.enabledLanguages.includes(l.code));
  const LANG_BY_DIGIT = Object.fromEntries(phoneLangs.map((l) => [l.dtmf, l.code]));
  const menuLines = () => phoneLangs.map((l) => ({ key: "pressLang", lang: l.code, vars: {}, text: "" }));
  const calls = new Map(); // CallSid -> call state. In memory: use Redis if you run more than one server.

  // ---------- security: only Twilio may call these routes ----------
  // A request passes if (1) validation is skipped for local tests, (2) it carries the secret key, or
  // (3) it has a valid Twilio signature.

  function twilioAuth(req, res, next) {
    if (config.twilio.skipValidation) return next();
    if (keyOk(req.query.k)) return next();
    if (!config.twilio.authToken) {
      return res.status(503).type("text/plain").send("Server not configured: set TWILIO_AUTH_TOKEN or WEBHOOK_KEY (or SKIP_TWILIO_VALIDATION=true for local tests only).");
    }
    const proto = req.get("x-forwarded-proto") || req.protocol;
    const base = config.publicUrl || `${proto}://${req.get("host")}`;
    const ok = twilio.validateRequest(config.twilio.authToken, req.get("X-Twilio-Signature") || "", base + req.originalUrl, req.body || {});
    if (!ok) {
      log.error(`[auth] rejected ${req.path}: no valid Twilio signature and no valid webhook key`);
      return res.status(403).type("text/plain").send("Forbidden");
    }
    next();
  }

  const sendXml = (res, vr) => res.type("text/xml").send(vr.toString());
  const keyParam = WEBHOOK_KEY ? { k: WEBHOOK_KEY } : {};
  // Twilio needs full web addresses for follow-up steps, not relative ones.
  const baseUrl = () => (config.publicUrl || process.env.PUBLIC_URL || "").replace(/\/$/, "");

  // ---------- per-call state ----------

  function newCall(sid, from) {
    const callOtp = otp.newOtp();
    const session = createSession({
      prompts,
      native,
      // users is empty on purpose: the server looks people up through the payment adapter.
      mock: { schemes: mock.schemes, users: [], csc: mock.csc, otp: callOtp, demoAnyNumber: false },
    });
    const call = { sid, from, session, lookup: null, lookupFailed: false, lookedUp: null, menuReplays: 0, startedAt: Date.now() };
    calls.set(sid, call);
    return call;
  }

  // Look the number up while the caller is still hearing "Sahi hai?", so there is no pause later.
  function maybeLookup(call) {
    const snap = call.session.snapshot();
    if (snap.state !== "phoneConfirm" || !snap.phone || call.lookedUp === snap.phone) return;
    const phone = snap.phone;
    call.lookedUp = phone;
    call.lookup = payment
      .lookup(phone)
      .then((user) => call.session.provideUser(phone, user))
      .catch((err) => {
        log.error(`[call ${call.sid.slice(-6)}] payment lookup failed: ${err.message}`);
        call.lookupFailed = true;
      });
  }

  // ---------- side effects from the engine ----------

  async function recordHandoff(call, card) {
    const record = {
      at: new Date().toISOString(),
      callSid: call.sid,
      callerLast4: mask(call.from),
      trigger: card.trigger,
      scheme: card.scheme,
      status: card.status,
      reason: card.reason,
      language: card.language,
      transferred: Boolean(config.helplineNumber),
    };
    store.addHandoff(record);
    if (config.helplineWebhook) {
      try {
        await fetch(config.helplineWebhook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(record),
          signal: AbortSignal.timeout(4000),
        });
      } catch (err) {
        log.error(`[call ${call.sid.slice(-6)}] helpline webhook failed: ${err.message}`);
      }
    }
  }

  async function runEffects(call, result) {
    for (const e of result.effects) {
      if (e.type === "otpSent") {
        const r = await otp.deliver(e.phone, e.otp);
        log.info(`[call ${call.sid.slice(-6)}] OTP ${r.mode} ${r.delivered ? "sent" : "not sent"} to ${mask(e.phone)} ${r.reason || ""}`);
      }
      if (e.type === "saveCallback") store.addCallback({ ...e.request, callSid: call.sid, callerNumber: call.from });
      if (e.type === "handoff" && result.card) await recordHandoff(call, result.card);
    }
  }

  // ---------- turn the engine's answer into TwiML ----------

  async function finish(res, call, result) {
    await runEffects(call, result);
    const snap = call.session.snapshot();
    log.info(`[call ${call.sid.slice(-6)}] state=${snap.state} lang=${snap.lang || "?"} fails=${snap.attempts}`);

    if (result.state === "handoff") {
      const card = result.card || {};
      const lang = snap.lang || "hi";
      if (!config.helplineNumber) return sendXml(res, renderer.notice({ key: "handoffBusy", lang }));
      const summary = `Hakk Bol caller. Scheme: ${card.scheme || "not identified"}. Status: ${card.status ? card.status.replace(/_/g, " ") : "not checked"}. Reason: ${card.reason}. Language: ${card.language}.`;
      return sendXml(
        res,
        renderer.transfer({
          lines: result.lines,
          helplineNumber: config.helplineNumber,
          callerId: config.twilio.phoneNumber || undefined,
          whisperUrl: `${baseUrl()}/voice/whisper?${new URLSearchParams({ t: summary, ...keyParam })}`,
          afterDialUrl: `${baseUrl()}/voice/after-dial?${new URLSearchParams({ lang, ...keyParam })}`,
        })
      );
    }

    if (result.done) return sendXml(res, renderer.hangup({ lines: result.lines }));

    // While the language is still unknown, keep offering the keypad choice.
    const extraLines = result.state === "greeting" && !snap.lang ? menuLines() : [];
    return sendXml(res, renderer.listen({ lines: result.lines, state: result.state, lang: snap.lang || "hi", extraLines }));
  }

  // The caller hears "for <language>, press N" in each enabled language, in that language's own voice.
  function languageMenu(res) {
    return sendXml(res, renderer.listen({ lines: menuLines(), state: "greeting", lang: "hi" }));
  }

  function startCall(res, call) {
    call.session.start();
    return languageMenu(res);
  }

  // Twilio gives short words and digit strings a low confidence score even when they are right.
  // So for digit questions and yes/no questions we trust the words: the caller is asked to confirm the
  // number and the code afterwards, so a wrong hearing is caught there.
  const DIGIT_COUNT = { phone: 10, otp: 4, fixDigit: 1 };
  const YESNO_CONF_FLOOR = Number(process.env.YESNO_CONF_FLOOR || 0.8);

  function inputFromTwilio(body, state) {
    const speech = (body.SpeechResult || "").trim();
    const digits = (body.Digits || "").trim();
    if (digits) {
      if (YESNO_STATES.has(state)) return { text: digits === "1" ? "yes" : digits === "2" ? "no" : "", confidence: 1 };
      return { text: digits, confidence: 1 };
    }
    if (!speech) return { silence: true };
    const c = parseFloat(body.Confidence);
    const conf = Number.isFinite(c) ? c : 0.9;
    // Spoken digits ("860435 3062"): keep only the digits, and accept them when the count is right.
    if (DIGIT_COUNT[state]) {
      const d = speech.replace(/\D/g, "");
      if (d.length === DIGIT_COUNT[state]) return { text: d, confidence: 1 };
    }
    // At the scheme question, a sentence that names the scheme ("I am talking about PM Kisan") means yes.
    if (state === "scheme" && /(किसान|kisan|ಕಿಸಾನ್|కిసాన్|কিসান|કિસાન|കിസാൻ)/i.test(speech) && !/(नहीं|नही|\bno\b|\bnot\b|मत|ಇಲ್ಲ|కాదు|না|ના|ഇല്ല)/i.test(speech)) {
      return { text: "yes", confidence: 1 };
    }
    if (YESNO_STATES.has(state)) return { text: speech, confidence: Math.max(conf, YESNO_CONF_FLOOR) };
    return { text: speech, confidence: conf };
  }

  // ---------- routes ----------

  app.get("/health", (_req, res) => res.json({ ok: true, activeCalls: calls.size }));

  app.post("/voice/incoming", twilioAuth, (req, res) => {
    const call = newCall(req.body.CallSid, req.body.From);
    log.info(`[call ${call.sid.slice(-6)}] incoming from ${mask(call.from)}`);
    startCall(res, call);
  });

  app.post("/voice/turn", twilioAuth, async (req, res) => {
    let call = calls.get(req.body.CallSid);
    if (!call) {
      // The server restarted mid-call, so the conversation state is gone. Start again politely.
      call = newCall(req.body.CallSid, req.body.From);
      return startCall(res, call);
    }

    if (call.lookup) {
      await call.lookup;
      call.lookup = null;
    }
    if (call.lookupFailed) {
      call.lookupFailed = false;
      return finish(res, call, call.session.forceHandoff("Payment status system unavailable"));
    }

    const before = call.session.snapshot();
    const digits = (req.body.Digits || "").trim();

    // Language menu (the first thing a caller hears): a key press chooses the language.
    if (before.state === "greeting" && !before.lang && digits) {
      if (LANG_BY_DIGIT[digits]) {
        call.session.setLang(LANG_BY_DIGIT[digits]);
        const snap = call.session.snapshot();
        return finish(res, call, { lines: call.session.currentPrompt(), state: snap.state, lang: snap.lang, card: null, effects: [], done: false });
      }
      // A key that is not on the menu (for example a language that is switched off).
    }

    // Nothing pressed or said at the language menu: play the menu again, then give up politely.
    const spoke = (req.body.SpeechResult || "").trim();
    if (before.state === "greeting" && !before.lang && !spoke) {
      call.menuReplays++;
      if (call.menuReplays >= 3) return finish(res, call, call.session.forceHandoff("No language chosen on the phone menu"));
      return languageMenu(res);
    }

    const input = inputFromTwilio(req.body, before.state);
    console.log("HEARD state=" + before.state + " speech=[" + (req.body.SpeechResult || "") + "] conf=" + (req.body.Confidence || "") + " digits=[" + (req.body.Digits || "") + "]");
    const result = call.session.handle({ ...input, recLang: before.lang || "hi" });
    maybeLookup(call);
    return finish(res, call, result);
  });

  // Speech test: the phone reads back what Twilio heard, so you can tune settings without looking at logs.
  // Settings come from the address: ?lang=en-IN&model=phone_call&enhanced=true&st=auto
  app.post("/voice/speechtest", twilioAuth, (req, res) => {
    const q = req.query;
    const n = parseInt(q.n || "0", 10) || 0;
    const vr = new twilio.twiml.VoiceResponse();
    const say = (t) => vr.say({ language: "en-IN" }, t);
    if (n > 0) {
      const speech = (req.body.SpeechResult || "").trim();
      const conf = parseFloat(req.body.Confidence);
      console.log(`SPEECHTEST n=${n} lang=${q.lang || "en-IN"} model=${q.model || "default"} speech=[${speech}] conf=${req.body.Confidence || ""}`);
      if (speech) say(`I heard: ${speech}. Confidence ${Number.isFinite(conf) ? Math.round(conf * 100) : "unknown"} percent.`);
      else say("I heard nothing.");
    }
    if (n >= 5) {
      say("Test finished. Goodbye.");
      vr.hangup();
      return sendXml(res, vr);
    }
    const next = new URLSearchParams({ ...keyParam });
    for (const f of ["lang", "model", "enhanced", "st"]) if (q[f]) next.set(f, String(q[f]));
    next.set("n", String(n + 1));
    const g = vr.gather({
      input: "speech",
      action: `${baseUrl()}/voice/speechtest?${next}`,
      method: "POST",
      timeout: 5,
      speechTimeout: q.st || "auto",
      language: q.lang || "en-IN",
      actionOnEmptyResult: true,
      ...(q.model ? { speechModel: q.model } : {}),
      ...(q.enhanced === "true" ? { enhanced: true } : {}),
    });
    g.say({ language: "en-IN" }, n === 0 ? "Speech test. Say a short sentence after I finish." : "Say something else.");
    return sendXml(res, vr);
  });

  // Plays a private spoken summary to the agent before the caller is connected.
  app.post("/voice/whisper", twilioAuth, (req, res) => {
    sendXml(res, renderer.whisper(String(req.query.t || "Hakk Bol caller.").slice(0, 400)));
  });

  // Runs when the transfer ends. If nobody answered, tell the caller and record it for a callback.
  app.post("/voice/after-dial", twilioAuth, (req, res) => {
    const status = req.body.DialCallStatus;
    const lang = LANGS.includes(req.query.lang) ? req.query.lang : "hi";
    if (status === "completed" || status === "answered") return sendXml(res, new twilio.twiml.VoiceResponse().hangup());
    store.addHandoff({ at: new Date().toISOString(), event: "agent_unavailable", callSid: req.body.CallSid, dialStatus: status });
    sendXml(res, renderer.notice({ key: "handoffBusy", lang }));
  });

  app.post("/voice/status", twilioAuth, (req, res) => {
    if (["completed", "failed", "busy", "no-answer", "canceled"].includes(req.body.CallStatus)) calls.delete(req.body.CallSid);
    res.sendStatus(204);
  });

  // Anything unexpected: apologise in the caller's language and end the call. Never leave silence.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    log.error(`[error] ${req.path}: ${err.message}`);
    const call = calls.get(req.body?.CallSid);
    const lang = call?.session.snapshot().lang || "hi";
    sendXml(res, renderer.notice({ key: "systemError", lang }));
  });

  // Drop abandoned calls after 2 hours.
  const sweep = setInterval(() => {
    const cutoff = Date.now() - 2 * 3600_000;
    for (const [sid, c] of calls) if (c.startedAt < cutoff) calls.delete(sid);
  }, 10 * 60_000);
  sweep.unref();

  app.locals.calls = calls;
  return app;
}