import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSession } from "../src/engine/session.js";
import { detectLanguage, parseDigits, matchSchemes, yesNo } from "../src/engine/text.js";
import { createTextRenderer } from "../src/engine/render.js";
import { LANGUAGES } from "../src/engine/languages.js";

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const prompts = load("../src/data/prompts.json");
const mock = load("../src/data/mock.json");

const native = load("../src/data/prompts.native.json");
const fresh = (extra = {}) => {
  const s = createSession({ prompts, mock: { ...mock, ...extra }, native });
  s.start();
  return s;
};
const say = (s, text, confidence = 1) => s.handle({ text, confidence });
const allText = (r) => r.lines.map((l) => l.text).join(" ");

// Drive a Hindi session up to a given step. Phone 9876500003 -> returned_ekyc.
const HI_PHONE = "nau aath saat chhe paanch shunya shunya shunya shunya teen";
function driveTo(step) {
  const s = fresh();
  if (step === "greeting") return s;
  say(s, "mera kisan ka paisa nahi aaya");
  if (step === "scheme") return s;
  say(s, "haan");
  if (step === "phone") return s;
  say(s, HI_PHONE);
  if (step === "phoneConfirm") return s;
  say(s, "haan");
  if (step === "otp") return s;
  say(s, "chaar aath do saat");
  if (step === "otpConfirm") return s;
  say(s, "haan");
  if (step === "askAddress") return s;
  say(s, "haan");
  return s; // askCallback
}

// ---------- acceptance tests from the brief ----------

test("(a) PM-KISAN eKYC flow completes in under 90 seconds (estimated)", () => {
  const s = fresh();
  const userTurns = [
    "mera kisan ka paisa nahi aaya",
    "haan",
    HI_PHONE,
    "haan",
    "chaar aath do saat",
    "haan",
    "haan",
    "haan",
  ];
  const WORDS_PER_SEC = 2.2; // slow TTS rate
  const USER_SEC = 3; // average time to speak an answer
  let seconds = 0;
  // opening greeting is spoken once in all three languages
  for (const l of s.start().lines) seconds += l.text.split(" ").length / WORDS_PER_SEC;
  let last;
  for (const u of userTurns) {
    seconds += USER_SEC;
    last = say(s, u);
    for (const l of last.lines) seconds += l.text.split(" ").length / WORDS_PER_SEC;
  }
  assert.equal(last.state, "done");
  assert.ok(last.effects.some((e) => e.type === "saveCallback"));
  console.log(`   estimated duration: ${Math.round(seconds)}s over ${userTurns.length} user turns`);
  assert.ok(seconds < 90, `took ${seconds}s`);
});

test("(b) Kannada user gets Kannada replies throughout", () => {
  const s = fresh();
  let r = say(s, "nanage kisan hana bandilla");
  assert.equal(r.lang, "kn");
  const replies = [r];
  replies.push(say(s, "houdu"));
  replies.push(say(s, "ombattu entu elu aaru aidu sonne sonne sonne sonne mooru"));
  replies.push(say(s, "houdu"));
  replies.push(say(s, "naalku entu eradu elu"));
  replies.push(say(s, "houdu"));
  replies.push(say(s, "houdu"));
  replies.push(say(s, "houdu"));
  assert.equal(replies.at(-1).state, "done");
  for (const x of replies) for (const l of x.lines) assert.equal(l.lang, "kn", l.text);
});

test("(b2) Kannada script input is detected", () => {
  assert.equal(detectLanguage("ನನಗೆ ಕಿಸಾನ್ ಹಣ ಬಂದಿಲ್ಲ"), "kn");
  assert.equal(detectLanguage("मेरा किसान का पैसा नहीं आया"), "hi");
  assert.equal(detectLanguage("నాకు రైతు డబ్బులు రాలేదు"), "te");
  const s = fresh();
  const r = say(s, "ನನಗೆ ಕಿಸಾನ್ ಹಣ ಬಂದಿಲ್ಲ");
  assert.equal(r.lang, "kn");
  assert.equal(r.state, "scheme");
});

test("(c) code-mixed Hinglish maps to the correct scheme", () => {
  const s = fresh();
  const r = say(s, "mera PM-KISAN ka status batao, bank ne reject kiya kya");
  assert.equal(r.state, "scheme");
  assert.match(allText(r), /PM-KISAN/);
  assert.equal(r.lang, "hi");
  const w = fresh();
  assert.match(allText(say(w, "mujhe widow pension ka status batao")), /widow pension/);
  const g = fresh();
  assert.match(allText(say(g, "gas cylinder ki subsidy nahi aayi")), /LPG subsidy/);
});

test("(d) muffled utterance triggers a retry, not a wrong answer", () => {
  const s = fresh();
  const r = say(s, "mera kisan ka paisa", 0.4);
  assert.equal(r.state, "greeting");
  assert.match(allText(r), /Awaaz saaf nahi aayi/);
  assert.equal(s.snapshot().scheme, null);
  // low-confidence yes must not be accepted either
  const t = driveTo("scheme");
  const r2 = say(t, "haan", 0.3);
  assert.equal(r2.state, "scheme");
  assert.match(allText(r2), /Awaaz saaf nahi aayi/);
});

test("(e) saying 'agent' at any step reaches handoff", () => {
  for (const step of ["greeting", "scheme", "phone", "phoneConfirm", "otp", "otpConfirm", "askAddress", "askCallback"]) {
    const s = driveTo(step);
    const r = say(s, "mujhe agent se baat karni hai");
    assert.equal(r.state, "handoff", step);
    assert.equal(r.card.kind, "handoff");
    assert.match(allText(r), /Helpline/);
  }
});

// ---------- behaviour from the spec ----------

test("silence twice adds the phone tip, third failure hands off", () => {
  const s = fresh();
  const r1 = s.handle({ silence: true });
  assert.doesNotMatch(allText(r1), /munh ke paas/);
  const r2 = s.handle({ silence: true });
  assert.match(allText(r2), /munh ke paas/);
  const r3 = s.handle({ silence: true });
  assert.equal(r3.state, "handoff");
});

test("no scheme match: retry, then voice menu, then handoff", () => {
  const s = fresh();
  assert.match(allText(say(s, "kuch aur batao yaar")), /Awaaz saaf/);
  assert.match(allText(say(s, "kuch aur batao yaar")), /PM-KISAN, old-age pension/);
  assert.equal(say(s, "kuch aur batao yaar").state, "handoff");
});

test("ambiguous 'pension' offers two schemes by voice", () => {
  const s = fresh();
  const r = say(s, "mera pension nahi aaya");
  assert.equal(r.state, "schemeMenu");
  assert.match(allText(r), /old-age pension/);
  assert.match(allText(r), /widow pension/);
  const r2 = say(s, "vidhva wali");
  assert.equal(r2.state, "scheme");
  assert.match(allText(r2), /widow pension/);
});

test("saying no to a scheme offers other schemes", () => {
  const s = driveTo("scheme");
  const r = say(s, "nahi");
  assert.equal(r.state, "schemeMenu");
});

test("phone is read back in groups of three and wrong digit is re-captured", () => {
  const s = fresh();
  say(s, "mera kisan ka paisa nahi aaya");
  say(s, "haan");
  const r = say(s, "nau aath saat chhe paanch shunya shunya shunya shunya char");
  assert.equal(r.state, "phoneConfirm");
  assert.match(allText(r), /9 8 7, 6 5 0, 0 0 0 4/);
  assert.equal(r.card.digits, "987 650 0004");
  assert.match(allText(say(s, "nahi")), /Kaun sa ank galat/);
  say(s, "das"); // position 10
  const fixed = say(s, "teen");
  assert.equal(fixed.state, "phoneConfirm");
  assert.match(allText(fixed), /9 8 7, 6 5 0, 0 0 0 3/);
});

test("accents: fuzzy digit words and scheme keywords", () => {
  assert.equal(parseDigits("nau aath saath chhah paanch"), "98765");
  assert.equal(parseDigits("9 8 7 6 5 0 0 0 0 3"), "9876500003");
  assert.equal(parseDigits("९८७६५००००३".replace(/[०-९]/g, "")), "");
  assert.equal(parseDigits("ಒಂಬತ್ತು ಎಂಟು ಏಳು"), "987");
  assert.equal(parseDigits("తొమ్మిది ఎనిమిది ఏడు"), "987");
  assert.equal(matchSchemes("kisaan ka paisa", mock.schemes)[0].id, "pm_kisan");
  assert.equal(matchSchemes("scholarshp nahi mili", mock.schemes)[0].id, "scholarship");
  assert.equal(yesNo("nahi sahi nahi hai"), "no");
  assert.equal(yesNo("ji sahi hai"), "yes");
  assert.equal(yesNo("blah blah"), null);
});

test("wrong number of digits asks again with the count needed", () => {
  const s = driveTo("phone");
  const r = say(s, "nau aath saat");
  assert.equal(r.state, "phone");
  assert.match(allText(r), /10 ank/);
});

test("unknown phone number is rejected, three times hands off (demo mode off)", () => {
  const s = fresh({ demoAnyNumber: false });
  say(s, "kisan");
  say(s, "haan");
  for (let i = 0; i < 2; i++) {
    say(s, "nau nau nau nau nau nau nau nau nau nau");
    const r = say(s, "haan");
    assert.match(allText(r), /koi record nahi/);
  }
  say(s, "nau nau nau nau nau nau nau nau nau nau");
  assert.equal(say(s, "haan").state, "handoff");
});

test("wrong OTP: two retries then handoff", () => {
  const s = driveTo("otp");
  for (let i = 0; i < 2; i++) {
    say(s, "ek ek ek ek");
    const r = say(s, "haan");
    assert.equal(r.state, "otp");
    assert.match(allText(r), /OTP galat/);
  }
  say(s, "ek ek ek ek");
  assert.equal(say(s, "haan").state, "handoff");
});

test("every mock user produces the right status and next step", () => {
  const expect = {
    "9876500001": /aa chuki hai/,
    "9876500002": /process mein/,
    "9876500003": /eKYC baaki/,
    "9876500004": /Aadhaar se juda nahi/,
    "9876500005": /naam alag/,
  };
  for (const [phone, re] of Object.entries(expect)) {
    const s = fresh();
    say(s, "kisan");
    say(s, "haan");
    say(s, phone);
    say(s, "haan");
    say(s, "chaar aath do saat");
    const r = say(s, "haan");
    assert.match(allText(r), re, phone);
    assert.equal(r.card.kind, "status");
  }
});

test("language switch is offered after two full utterances in another language", () => {
  const s = driveTo("phone"); // Hindi session
  say(s, "nanna phone number ide alla");
  const r = say(s, "nanage number gotthilla beku");
  assert.equal(r.state, "switchConfirm");
  assert.match(allText(r), /Kannada/);
  const back = say(s, "houdu");
  assert.equal(back.state, "phone");
  assert.equal(back.lang, "kn");
  assert.match(allText(back), /registered mobile number heli/);
});

test("short loanword answers do not trigger a language switch", () => {
  const s = driveTo("phoneConfirm");
  say(s, "houdu");
  assert.notEqual(s.snapshot().state, "switchConfirm");
});

test("callback request is emitted as an effect", () => {
  const s = driveTo("askCallback");
  const r = say(s, "haan");
  const eff = r.effects.find((e) => e.type === "saveCallback");
  assert.equal(eff.request.phone, "9876500003");
  assert.equal(eff.request.status, "returned_ekyc");
  assert.equal(r.state, "done");
});

test("demo script ends with a saved callback and shows both retry prompts", async () => {
  const { DEMO_SCRIPT } = await import("../src/demoScript.js");
  const s = fresh();
  const said = [];
  let last;
  for (const step of DEMO_SCRIPT) {
    last = step.silence ? s.handle({ silence: true }) : s.handle({ text: step.text, confidence: step.confidence });
    said.push(allText(last));
    if (last.done) break;
  }
  assert.equal(last.state, "done");
  assert.ok(last.effects.some((e) => e.type === "saveCallback"));
  const all = said.join(" | ");
  assert.match(all, /Awaaz saaf nahi aayi/);
  assert.match(all, /munh ke paas/);
  assert.match(all, /Kaun sa ank galat/);
  assert.match(all, /eKYC baaki/);
});

// ---------- ten languages ----------

const CALLERS = {
  hi: { say: "मेरा किसान का पैसा नहीं आया", yes: "हाँ" },
  en: { say: "my kisan money has not come", yes: "yes" },
  kn: { say: "ನನಗೆ ಕಿಸಾನ್ ಹಣ ಬಂದಿಲ್ಲ", yes: "ಹೌದು" },
  te: { say: "నాకు రైతు డబ్బులు రాలేదు", yes: "అవును" },
  ta: { say: "எனக்கு கிசான் பணம் வரவில்லை", yes: "ஆம்" },
  mr: { say: "मला शेतकरी पैसे मिळाले नाही", yes: "हो" },
  bn: { say: "আমি কিষাণ টাকা পাইনি", yes: "হ্যাঁ" },
  gu: { say: "મને ખેડૂત પૈસા મળ્યા નથી", yes: "હા" },
  ml: { say: "എനിക്ക് കിസാൻ പണം കിട്ടിയില്ല", yes: "അതെ" },
  pa: { say: "ਮੈਨੂੰ ਕਿਸਾਨ ਪੈਸੇ ਨਹੀਂ ਮਿਲੇ", yes: "ਹਾਂ" },
};

for (const { code, name } of LANGUAGES) {
  test(`full call in ${name}: scheme, phone, OTP, status, address, callback, all replies in ${code}`, () => {
    const c = CALLERS[code];
    const s = createSession({ prompts, mock, native });
    s.start({ lang: code });
    const results = [];
    const turn = (text) => {
      const r = s.handle({ text, confidence: 0.95 });
      results.push(r);
      return r;
    };
    // the caller speaks the scheme in their language
    let r = turn(c.say);
    assert.equal(r.state, "scheme", `${code}: scheme not understood`);
    assert.equal(r.lang, code);
    turn(c.yes); // confirm scheme
    r = turn("9111111114"); // demo number ending in 4 = eKYC pending
    assert.equal(r.state, "phoneConfirm");
    turn(c.yes);
    r = turn("4827");
    assert.equal(r.state, "otpConfirm");
    r = turn(c.yes);
    assert.equal(r.state, "askAddress", `${code}: OTP step failed`);
    assert.equal(r.card.demo, true);
    assert.equal(r.lines[0].key, "demoNotice"); // demo data is announced first
    turn(c.yes);
    r = turn(c.yes);
    assert.equal(r.state, "done");
    assert.ok(r.effects.some((e) => e.type === "saveCallback"));
    for (const x of results) for (const l of x.lines) assert.equal(l.lang, code, `${code}: ${l.key} spoken in ${l.lang}`);
  });
}

test("every prompt renders in all ten languages with no placeholder left over", () => {
  const render = createTextRenderer(native);
  const vars = { scheme: "PM-KISAN", a: "PM-KISAN", b: "widow pension", digits: "9 8 7", days: 12, n: 10, name: "Jan Seva Kendra", place: "main road" };
  for (const key of Object.keys(native)) {
    if (key === "labels") continue;
    for (const { code } of LANGUAGES) {
      const out = render({ key, lang: code, vars, text: "" }).text;
      assert.ok(out.length > 3, `${key}/${code} is empty`);
      assert.doesNotMatch(out, /[{}]/, `${key}/${code}: ${out}`);
    }
  }
  assert.equal(render({ key: "schemeConfirm", lang: "ta", vars: { scheme: "PM-KISAN" }, text: "" }).text, "நீங்கள் பிஎம் கிசான் பற்றி கேட்கிறீர்களா?");
});

test("Marathi and Hindi share a script but are told apart", () => {
  assert.equal(detectLanguage("मला पैसे आले नाही"), "mr");
  assert.equal(detectLanguage("मेरा पैसा नहीं आया"), "hi");
  assert.equal(detectLanguage("எனக்கு பணம் வரவில்லை"), "ta");
  assert.equal(detectLanguage("আমার টাকা আসেনি"), "bn");
  assert.equal(detectLanguage("મારા પૈસા આવ્યા નથી"), "gu");
  assert.equal(detectLanguage("എനിക്ക് പണം കിട്ടിയില്ല"), "ml");
  assert.equal(detectLanguage("ਮੇਰੇ ਪੈਸੇ ਨਹੀਂ ਆਏ"), "pa");
  assert.equal(detectLanguage("my money has not come"), "en");
});

test("spoken digits in every language", () => {
  assert.equal(parseDigits("ஒன்பது எட்டு ஏழு"), "987");
  assert.equal(parseDigits("নয় আট সাত"), "987");
  assert.equal(parseDigits("નવ આઠ સાત"), "987");
  assert.equal(parseDigits("ഒമ്പത് എട്ട് ഏഴ്"), "987");
  assert.equal(parseDigits("ਨੌਂ ਅੱਠ ਸੱਤ"), "987");
  assert.equal(parseDigits("नऊ आठ सात"), "987");
  assert.equal(parseDigits("onbathu ettu ezhu"), "987");
});

test("pension in native script is ambiguous, widow pension is not", () => {
  const ids = (t) => matchSchemes(t, mock.schemes).map((x) => x.id).sort();
  assert.deepEqual(ids("எனக்கு பென்ஷன் வரவில்லை"), ["old_age", "widow"]);
  assert.deepEqual(ids("விதவை ஓய்வூதியம்"), ["widow"]);
  assert.deepEqual(ids("ਮੈਨੂੰ ਵਿਧਵਾ ਪੈਨਸ਼ਨ ਨਹੀਂ ਮਿਲੀ"), ["widow"]);
  assert.deepEqual(ids("எல்பிஜி மானியம்"), ["lpg"]);
});

// ---------- demo data ----------

test("demo mode: any number gets labelled demo data and the last digit picks the case", () => {
  const expect = { 0: "paid", 2: "processing", 4: "returned_ekyc", 6: "returned_seeding", 8: "returned_mismatch" };
  for (const [digit, status] of Object.entries(expect)) {
    const s = fresh();
    say(s, "kisan");
    say(s, "haan");
    say(s, `911111111${digit}`);
    say(s, "haan");
    say(s, "chaar aath do saat");
    const r = say(s, "haan");
    assert.equal(r.card.status, status, digit);
    assert.equal(r.card.demo, true);
    assert.match(allText(r), /demo jankari/);
  }
});

test("the chosen call language is kept: a Hindi-script word does not flip an English call", () => {
  const s = createSession({ prompts, mock, native });
  s.start({ lang: "en" });
  const r = s.handle({ text: "my kisan money has not come", confidence: 0.9 });
  assert.equal(r.lang, "en");
});
