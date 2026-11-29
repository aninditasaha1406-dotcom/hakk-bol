import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import twilio from "twilio";
import { createApp } from "../server/app.js";
import { loadConfig } from "../server/config.js";
import { createStore } from "../server/store.js";
import { createPaymentAdapter } from "../server/payment.js";
import { createOtpService } from "../server/otp.js";

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const prompts = load("../src/data/prompts.json");
const native = load("../src/data/prompts.native.json");
const mock = load("../src/data/mock.json");

const quiet = { info() {}, error() {}, warn() {} };
const servers = [];

// Starts the real Express app on a random port with test settings.
async function startServer(overrides = {}, deps = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "hakkbol-"));
  const config = {
    ...loadConfig({}),
    twilio: { accountSid: "", authToken: "", phoneNumber: "+15550001111", skipValidation: true },
    otpMode: "fixed",
    helplineNumber: "+919800011122",
    demoAnyNumber: false,
    dataDir,
    ...overrides,
  };
  const store = createStore(dataDir);
  const app = createApp({
    config,
    prompts,
    native,
    mock,
    payment: deps.payment || createPaymentAdapter(config),
    otp: deps.otp || createOtpService(config),
    store,
    log: quiet,
  });
  const server = await new Promise((res) => {
    const s = app.listen(0, () => res(s));
  });
  servers.push(server);
  return { base: `http://127.0.0.1:${server.address().port}`, dataDir, config, app };
}

after(() => servers.forEach((s) => s.close()));

// One simulated phone call: posts what Twilio would post and returns the TwiML.
function phoneCall(base, sid) {
  const post = async (path, fields = {}) => {
    const res = await fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ CallSid: sid, From: "+919800000000", ...fields }),
    });
    return { status: res.status, xml: await res.text() };
  };
  return {
    start: () => post("/voice/incoming"),
    say: (SpeechResult, Confidence = "0.9") => post("/voice/turn", { SpeechResult, Confidence }),
    silence: () => post("/voice/turn"),
    press: (Digits) => post("/voice/turn", { Digits }),
    post,
  };
}

const spoken = (xml) => [...xml.matchAll(/<Say[^>]*>([^<]*)<\/Say>/g)].map((m) => m[1]).join(" ");
const attr = (xml, name) => (xml.match(new RegExp(`${name}="([^"]*)"`)) || [])[1];

// ---------- the call line ----------

test("incoming call: plays the language menu in each enabled language's own voice and script", async () => {
  const { base } = await startServer();
  const { xml } = await phoneCall(base, "CA1").start();
  assert.match(xml, /<Gather/);
  assert.equal(attr(xml, "language"), "hi-IN");
  assert.match(attr(xml, "input"), /speech/);
  assert.match(attr(xml, "input"), /dtmf/);
  assert.equal(attr(xml, "numDigits"), "1");
  assert.equal(attr(xml, "actionOnEmptyResult"), "true");
  const t = spoken(xml);
  for (const piece of ["हिन्दी के लिए 1", "For English, press 2", "ಕನ್ನಡಕ್ಕಾಗಿ 3", "తెలుగు కోసం 4", "বাংলার জন্য 7", "ગુજરાતી માટે 8", "മലയാളത്തിന് 9"]) assert.match(t, new RegExp(piece));
  // Tamil, Marathi and Punjabi voices are not confirmed by Twilio's docs, so they start switched off
  assert.doesNotMatch(t, /தமிழுக்கு|मराठीसाठी|ਪੰਜਾਬੀ ਲਈ/);
  assert.match(xml, /voice="Google\.kn-IN-Standard-A"/);
  assert.match(xml, /voice="Google\.en-IN-Neural2-A"/);
});

test("ENABLED_LANGUAGES turns on Tamil, Marathi and Punjabi, and pressing 5 selects Tamil", async () => {
  const { base } = await startServer({ enabledLanguages: ["hi", "en", "kn", "te", "ta", "mr", "bn", "gu", "ml", "pa"] });
  const c = phoneCall(base, "CA-ta");
  const menu = await c.start();
  assert.match(spoken(menu.xml), /தமிழுக்கு 5/);
  assert.match(spoken(menu.xml), /ਪੰਜਾਬੀ ਲਈ 0/);
  const r = await c.press("5");
  assert.equal(attr(r.xml, "language"), "ta-IN");
  assert.match(spoken(r.xml), /வணக்கம்/);
  assert.match(r.xml, /voice="Google\.ta-IN-Standard-A"/);
});

test("a key for a switched-off language replays the menu; silence three times ends politely", async () => {
  const { base } = await startServer();
  const c = phoneCall(base, "CA-off");
  await c.start();
  let r = await c.press("5"); // Tamil is off by default
  assert.match(spoken(r.xml), /हिन्दी के लिए 1/);
  r = await c.silence();
  assert.match(spoken(r.xml), /हिन्दी के लिए 1/);
  r = await c.silence();
  assert.match(r.xml, /<Hangup\/>|<Dial/); // third failure: handed off or told we will call back
});

test("full Hindi call (Devanagari speech, as Twilio returns it): eKYC status, address, callback saved", async () => {
  const { base, dataDir } = await startServer();
  const c = phoneCall(base, "CA2");
  await c.start();
  let r = await c.say("मेरा किसान का पैसा नहीं आया");
  assert.match(spoken(r.xml), /पी एम किसान/);
  r = await c.say("हाँ");
  assert.match(spoken(r.xml), /मोबाइल नंबर/);
  assert.equal(attr(r.xml, "numDigits"), "10");
  r = await c.say("9876500003");
  assert.match(spoken(r.xml), /9 8 7, 6 5 0, 0 0 0 3/);
  r = await c.say("हाँ");
  assert.match(spoken(r.xml), /ओटीपी/);
  assert.equal(attr(r.xml, "numDigits"), "4");
  r = await c.say("4827");
  r = await c.say("हाँ");
  assert.match(spoken(r.xml), /ई-केवाईसी बाकी है/);
  assert.match(spoken(r.xml), /सीएससी/);
  r = await c.say("हाँ");
  assert.match(spoken(r.xml), /Jan Seva Kendra/);
  r = await c.say("हाँ");
  assert.match(r.xml, /<Hangup\/>/);
  assert.match(spoken(r.xml), /फ़ोन करूँगा/);
  const saved = readFileSync(join(dataDir, "callbacks.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].phone, "9876500003");
  assert.equal(saved[0].status, "returned_ekyc");
});

test("Kannada call: keypad 3 selects Kannada, then speech and replies stay in Kannada", async () => {
  const { base } = await startServer();
  const c = phoneCall(base, "CA3");
  await c.start();
  let r = await c.press("3");
  assert.equal(attr(r.xml, "language"), "kn-IN");
  assert.match(spoken(r.xml), /ನಮಸ್ಕಾರ/);
  assert.doesNotMatch(spoken(r.xml), /नमस्ते/);
  r = await c.say("ನನಗೆ ಕಿಸಾನ್ ಹಣ ಬಂದಿಲ್ಲ");
  assert.equal(attr(r.xml, "language"), "kn-IN");
  assert.match(spoken(r.xml), /ಪಿಎಂ ಕಿಸಾನ್/);
  r = await c.say("ಹೌದು");
  assert.match(spoken(r.xml), /ನೋಂದಾಯಿತ/);
  assert.match(r.xml, /voice="Google\.kn-IN/);
});

test("Telugu speech in the greeting switches the call to Telugu", async () => {
  const { base } = await startServer();
  const c = phoneCall(base, "CA4");
  await c.start();
  const r = await c.say("నాకు రైతు డబ్బులు రాలేదు");
  assert.equal(attr(r.xml, "language"), "te-IN");
  assert.match(spoken(r.xml), /పీఎం కిసాన్/);
});

test("keypad works for yes/no and for the phone number", async () => {
  const { base } = await startServer();
  const c = phoneCall(base, "CA5");
  await c.start();
  await c.say("मेरा किसान का पैसा नहीं आया");
  let r = await c.press("1"); // yes
  assert.match(spoken(r.xml), /मोबाइल नंबर/);
  r = await c.press("9876500001");
  assert.match(spoken(r.xml), /9 8 7, 6 5 0, 0 0 0 1/);
});

test("silence and low confidence are re-asked, never guessed", async () => {
  const { base } = await startServer();
  const c = phoneCall(base, "CA6");
  await c.start();
  await c.press("1"); // choose Hindi from the menu first
  let r = await c.silence();
  assert.match(spoken(r.xml), /आवाज़ साफ़ नहीं आई/);
  r = await c.say("मेरा किसान", "0.3");
  assert.match(spoken(r.xml), /आवाज़ साफ़ नहीं आई/);
  assert.match(spoken(r.xml), /मुँह के पास/); // tip appears on the second failure
});

test("unknown number: 'no record' message, then asks again", async () => {
  const { base } = await startServer();
  const c = phoneCall(base, "CA7");
  await c.start();
  await c.say("किसान");
  await c.say("हाँ");
  await c.say("9999999999");
  const r = await c.say("हाँ");
  assert.match(spoken(r.xml), /कोई रिकॉर्ड नहीं मिला/);
  assert.match(spoken(r.xml), /मोबाइल नंबर/);
});

// ---------- helpline transfer ----------

test("asking for an agent transfers the call with a private summary for the agent", async () => {
  const { base, dataDir } = await startServer();
  const c = phoneCall(base, "CA8");
  await c.start();
  await c.say("किसान");
  const r = await c.say("मुझे एजेंट से बात करनी है");
  assert.match(r.xml, /<Dial[^>]*>/);
  assert.match(r.xml, /<Number[^>]*>\+919800011122<\/Number>/);
  assert.match(spoken(r.xml), /हेल्पलाइन/);
  const whisperPath = decodeURIComponent((r.xml.match(/<Number url="([^"]*)"/) || [])[1]).replace(/&amp;/g, "&");
  const w = await c.post(whisperPath);
  assert.match(spoken(w.xml), /Hakk Bol caller\. Scheme: PM-KISAN/);
  const rec = JSON.parse(readFileSync(join(dataDir, "handoffs.jsonl"), "utf8").trim());
  assert.equal(rec.scheme, "PM-KISAN");
  assert.equal(rec.transferred, true);
  assert.match(rec.callerLast4, /^…\d{4}$/); // full number is never logged
});

test("no agent answers: caller hears a callback message and it is recorded", async () => {
  const { base, dataDir } = await startServer();
  const c = phoneCall(base, "CA9");
  const r = await c.post("/voice/after-dial?lang=kn", { DialCallStatus: "no-answer" });
  assert.match(spoken(r.xml), /ಬ್ಯುಸಿ/);
  assert.match(r.xml, /<Hangup\/>/);
  assert.match(readFileSync(join(dataDir, "handoffs.jsonl"), "utf8"), /agent_unavailable/);
});

test("no helpline configured: handoff says we will call back instead of dialling", async () => {
  const { base } = await startServer({ helplineNumber: "" });
  const c = phoneCall(base, "CA10");
  await c.start();
  const r = await c.say("agent");
  assert.doesNotMatch(r.xml, /<Dial/);
  assert.match(spoken(r.xml), /वापस फ़ोन करेंगे/);
});

test("payment system down: caller is handed to a person, not told 'no record'", async () => {
  const payment = { lookup: async () => { throw new Error("gateway timeout"); } };
  const { base } = await startServer({}, { payment });
  const c = phoneCall(base, "CA11");
  await c.start();
  await c.say("किसान");
  await c.say("हाँ");
  await c.say("9876500003");
  const r = await c.say("हाँ");
  assert.match(r.xml, /<Dial/);
});

// ---------- security ----------

test("requests without a valid Twilio signature are rejected", async () => {
  const token = "test_auth_token_123";
  const { base, config } = await startServer({
    twilio: { accountSid: "ACx", authToken: token, phoneNumber: "+15550001111", skipValidation: false },
    publicUrl: "https://example.test",
  });
  const fields = { CallSid: "CA12", From: "+919800000000" };
  const body = new URLSearchParams(fields);

  let res = await fetch(base + "/voice/incoming", { method: "POST", body });
  assert.equal(res.status, 403);

  res = await fetch(base + "/voice/incoming", { method: "POST", body, headers: { "X-Twilio-Signature": "forged" } });
  assert.equal(res.status, 403);

  const sig = twilio.getExpectedTwilioSignature(token, `${config.publicUrl}/voice/incoming`, fields);
  res = await fetch(base + "/voice/incoming", { method: "POST", body, headers: { "X-Twilio-Signature": sig } });
  assert.equal(res.status, 200);
});

test("with no auth token and validation not skipped, the server refuses (fails closed)", async () => {
  const { base } = await startServer({ twilio: { accountSid: "", authToken: "", phoneNumber: "", skipValidation: false } });
  const res = await fetch(base + "/voice/incoming", { method: "POST", body: new URLSearchParams({ CallSid: "CA13" }) });
  assert.equal(res.status, 503);
});

test("server restart mid-call: conversation restarts instead of crashing", async () => {
  const { base } = await startServer();
  const r = await phoneCall(base, "CA-unknown").say("हाँ");
  assert.equal(r.status, 200);
  assert.match(spoken(r.xml), /हिन्दी के लिए 1/); // back to the language menu
});

// ---------- OTP by SMS ----------

test("OTP service: fixed mode sends nothing; sms mode sends a random OTP and rate-limits", async () => {
  const fixed = createOtpService({ otpMode: "fixed", fixedOtp: "4827", twilio: {} });
  assert.equal(fixed.newOtp(), "4827");
  assert.equal((await fixed.deliver("9876500003", "4827")).delivered, false);

  const sentMessages = [];
  const client = { messages: { create: async (m) => sentMessages.push(m) } };
  const sms = createOtpService({ otpMode: "sms", twilio: { phoneNumber: "+15550001111" } }, { client });
  const otp = sms.newOtp();
  assert.match(otp, /^\d{4}$/);
  const r = await sms.deliver("9876500003", otp);
  assert.equal(r.delivered, true);
  assert.equal(sentMessages[0].to, "+919876500003");
  assert.match(sentMessages[0].body, new RegExp(otp));
  await sms.deliver("9876500003", otp);
  await sms.deliver("9876500003", otp);
  const blocked = await sms.deliver("9876500003", otp);
  assert.equal(blocked.delivered, false);
  assert.equal(blocked.reason, "rate_limited");
  assert.equal(sentMessages.length, 3);
});

test("SMS failure never crashes the call", async () => {
  const client = { messages: { create: async () => { throw new Error("number not verified"); } } };
  const sms = createOtpService({ otpMode: "sms", twilio: { phoneNumber: "+1555" } }, { client });
  const r = await sms.deliver("9876500003", "1234");
  assert.equal(r.delivered, false);
  assert.match(r.reason, /not verified/);
});

test("health check and status callback", async () => {
  const { base, app } = await startServer();
  const c = phoneCall(base, "CA14");
  await c.start();
  assert.equal(app.locals.calls.size, 1);
  const res = await c.post("/voice/status", { CallStatus: "completed" });
  assert.equal(res.status, 204);
  assert.equal(app.locals.calls.size, 0);
  assert.equal((await (await fetch(base + "/health")).json()).ok, true);
});

test("every spoken native prompt exists in all ten languages", () => {
  const all = ["bn", "en", "gu", "hi", "kn", "ml", "mr", "pa", "ta", "te"];
  for (const [key, val] of Object.entries(native)) {
    assert.deepEqual(Object.keys(val).sort(), all, key);
  }
  assert.ok(existsSync(new URL("../server/data/users.json", import.meta.url)));
});

test("demo mode: a number nobody registered gets demo data, and the caller is told it is demo information", async () => {
  const { base } = await startServer({ demoAnyNumber: true });
  const c = phoneCall(base, "CA-demo");
  await c.start();
  await c.press("1");
  await c.say("किसान");
  await c.say("हाँ");
  await c.say("9111111114"); // ends in 4: eKYC pending
  await c.say("हाँ");
  await c.say("4827");
  const r = await c.say("हाँ");
  assert.match(spoken(r.xml), /यह डेमो जानकारी है, असली नहीं/);
  assert.match(spoken(r.xml), /ई-केवाईसी बाकी है/);
});

test("with demo mode off, an unregistered number still gets 'no record'", async () => {
  const { base } = await startServer({ demoAnyNumber: false });
  const c = phoneCall(base, "CA-nodemo");
  await c.start();
  await c.press("2"); // English
  await c.say("kisan money");
  await c.say("yes");
  await c.say("9111111114");
  const r = await c.say("yes");
  assert.match(spoken(r.xml), /No record was found/);
});

test("English call: native English prompts and the English voice", async () => {
  const { base } = await startServer({ demoAnyNumber: true });
  const c = phoneCall(base, "CA-en");
  await c.start();
  let r = await c.press("2");
  assert.equal(attr(r.xml, "language"), "en-IN");
  assert.match(spoken(r.xml), /Hello, please tell me how I can help you/);
  r = await c.say("my kisan money has not come");
  assert.match(spoken(r.xml), /Are you asking about PM-KISAN/);
  assert.match(r.xml, /voice="Google\.en-IN-Neural2-A"/);
});
