// Makes Twilio ring your phone and run the Hakk Bol call flow. Run: node scripts/call-me.js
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

const base = PUBLIC_URL.replace(/\/$/, "") + "/voice/incoming";
const url = WEBHOOK_KEY ? base + "?k=" + encodeURIComponent(WEBHOOK_KEY) : base;

try {
    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    const call = await client.calls.create({ to, from: TWILIO_PHONE_NUMBER, url, method: "POST" });
    console.log(`Calling ${to} now. Pick up, press any key after Twilio's trial message, then choose a language.`);
    console.log("Call id: " + call.sid);
} catch (err) {
    console.error("Twilio refused the call: " + err.message + (err.code ? " (code " + err.code + ")" : ""));
    process.exit(1);
}