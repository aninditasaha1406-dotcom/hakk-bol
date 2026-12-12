import "dotenv/config";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { LANGUAGES } from "../src/engine/languages.js";

const here = dirname(fileURLToPath(import.meta.url));

function enabledLanguages(value) {
  const all = LANGUAGES.map((l) => l.code);
  const asked = String(value || "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => all.includes(x));
  const list = asked.length ? asked : LANGUAGES.filter((l) => l.phoneDefault).map((l) => l.code);
  return all.filter((c) => list.includes(c)); // keeps the fixed keypad order
}

export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 3000),
    // The public HTTPS address Twilio calls, e.g. https://abcd.ngrok-free.app (no trailing slash).
    // Needed to verify Twilio's request signatures.
    publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || "").replace(/\/$/, ""),

    twilio: {
      accountSid: env.TWILIO_ACCOUNT_SID || "",
      authToken: env.TWILIO_AUTH_TOKEN || "",
      phoneNumber: env.TWILIO_PHONE_NUMBER || "",
      // Local testing only. Never set this to true on a public server.
      skipValidation: env.SKIP_TWILIO_VALIDATION === "true",
    },

    // "fixed": everyone's OTP is DEMO_OTP (demo only, NOT secure).
    // "sms": a random OTP is texted to the registered number through Twilio.
    otpMode: env.OTP_MODE === "sms" ? "sms" : "fixed",
    fixedOtp: env.DEMO_OTP || "4827",

    // Where "talk to a person" calls are transferred, in international format, e.g. +919812345678.
    helplineNumber: env.HELPLINE_NUMBER || "",
    // Optional: receives a JSON case summary whenever a call is handed off (CRM, Slack relay, etc.).
    helplineWebhook: env.HELPLINE_WEBHOOK_URL || "",

    // Languages offered on the phone menu. Default: the ones Twilio's published voice list confirms.
    // Add ta, mr or pa after you have confirmed those voices in your own Twilio console,
    // for example ENABLED_LANGUAGES=hi,en,kn,te,ta,mr,bn,gu,ml,pa
    enabledLanguages: enabledLanguages(env.ENABLED_LANGUAGES),

    // Text-to-speech voice per language. Override one with VOICE_TA=..., VOICE_KN=..., etc.
    voices: Object.fromEntries(LANGUAGES.map((l) => [l.code, env[`VOICE_${l.code.toUpperCase()}`] || l.voice])),

    // While there is no real payment source, any phone number gets clearly-labelled DEMO data
    // (the last digit picks the outcome) and the caller is told it is demo information.
    // Set DEMO_ANY_NUMBER=false to answer only for the numbers in server/data/users.json.
    demoAnyNumber: env.DEMO_ANY_NUMBER !== "false",

    // "mock" reads server/data/users.json. "http" calls your payment status API (see server/payment.js).
    paymentAdapter: env.PAYMENT_ADAPTER === "http" ? "http" : "mock",
    paymentApiUrl: env.PAYMENT_API_URL || "",
    paymentApiKey: env.PAYMENT_API_KEY || "",
    usersFile: env.USERS_FILE || join(here, "data", "users.json"),

    dataDir: env.DATA_DIR || join(here, "data", "runtime"),
  };
}
