// Makes Twilio ring your phone and run the Hakk Bol call flow.
//   node scripts/call-me.js                      normal call
//   node scripts/call-me.js test                 speech test: the phone reads back what Twilio heard
//   node scripts/call-me.js test --lang=en-US --model=phone_call --enhanced --st=2
import fs from "node:fs";
import twilio from "twilio";

// Read .env without needing any extra package.
try {
    for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
        if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
} catch {
    /* no .env file: rely on real environment variables */
}

const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, PUBLIC_URL, WEBHOOK_KEY } = process.env;
const to = process.env.CALL_ME_NUMBER || process.env.HELPLINE_NUMBER;

const missing = Object.entries({ TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, PUBLIC_URL })
    .filter(([, v]) => !v)
    .map(([k]) => k);
if (!to) missing.push("CALL_ME_NUMBER or HELPLINE_NUMBER");
if (missing.length) {
    console.error("Missing in .env: " + missing.join(", "));
    process.exit(1);
}

const args = process.argv.slice(2);
const isTest = args[0] === "test";
const params = new URLSearchParams();
if (WEBHOOK_KEY) params.set("k", WEBHOOK_KEY);
if (isTest) {
    for (const a of args.slice(1)) {
        const m = a.match(/^--([a-z]+)(?:=(.*))?$/);
        if (!m) continue;
        params.set(m[1], m[2] === undefined ? "true" : m[2]);
    }
}
const path = isTest ? "/voice/speechtest" : "/voice/incoming";
const query = params.toString();
const url = PUBLIC_URL.replace(/\/$/, "") + path + (query ? "?" + query : "");

try {
    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    const call = await client.calls.create({ to, from: TWILIO_PHONE_NUMBER, url });
    if (isTest) {
        const shown = [...params.entries()].filter(([k]) => k !== "k").map(([k, v]) => `${k}=${v}`).join(" ") || "default settings";
        console.log(`Speech test calling ${to} now with ${shown}.`);
        console.log("Answer, press any key after the trial message, then say a short sentence each time it asks.");
    } else {
        console.log(`Calling ${to} now. Pick up, press any key after Twilio's trial message, then choose a language.`);
    }
    console.log("Call id: " + call.sid);
} catch (err) {
    console.error("Twilio refused the call: " + err.message + (err.code ? " (code " + err.code + ")" : ""));
    process.exit(1);
}