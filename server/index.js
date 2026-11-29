import { readFileSync } from "node:fs";
import { loadConfig } from "./config.js";
import { createApp } from "./app.js";
import { createStore } from "./store.js";
import { createPaymentAdapter } from "./payment.js";
import { createOtpService } from "./otp.js";

const load = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));

const config = loadConfig();
const app = createApp({
  config,
  prompts: load("../src/data/prompts.json"),
  native: load("../src/data/prompts.native.json"),
  mock: load("../src/data/mock.json"),
  payment: createPaymentAdapter(config),
  otp: createOtpService(config),
  store: createStore(config.dataDir),
});

app.listen(config.port, () => {
  console.log(`\nHakk Bol phone server listening on http://localhost:${config.port}`);
  console.log(`  Voice webhook : POST ${config.publicUrl || "https://<your-public-url>"}/voice/incoming`);
  console.log(`  Status webhook: POST ${config.publicUrl || "https://<your-public-url>"}/voice/status`);
  console.log(`  Health check  : GET  http://localhost:${config.port}/health\n`);
  const warn = (m) => console.warn(`  WARNING: ${m}`);
  if (config.twilio.skipValidation) warn("SKIP_TWILIO_VALIDATION=true. Anyone can call your webhooks. Local testing only.");
  else if (!config.twilio.authToken) warn("TWILIO_AUTH_TOKEN is not set, so every webhook request will be rejected.");
  if (config.otpMode === "fixed") warn(`OTP_MODE=fixed. Every caller's OTP is ${config.fixedOtp}. Demo only, not secure.`);
  if (config.otpMode === "sms" && !config.twilio.phoneNumber) warn("OTP_MODE=sms needs TWILIO_PHONE_NUMBER.");
  if (!config.helplineNumber) warn("HELPLINE_NUMBER is not set. Handoffs will play a 'we will call you back' message instead of transferring.");
  if (config.paymentAdapter === "mock") warn(`Using MOCK payment data from ${config.usersFile}.`);
  console.log(`  Phone languages: ${config.enabledLanguages.join(", ")} (set ENABLED_LANGUAGES to change)`);
  if (config.paymentAdapter === "mock" && config.demoAnyNumber) console.log("  Demo mode: any phone number gets labelled DEMO data (last digit picks the case).");
  console.log("");
});
