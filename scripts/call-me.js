// (version 3) Makes Twilio ring YOUR phone and connect you to Hakk Bol.
// Use it when your own phone cannot place international calls (the "no ISD" message).
// Run:  node scripts/call-me.js            (rings HELPLINE_NUMBER from your .env)
//       node scripts/call-me.js +919812345678   (rings another verified number)
import "dotenv/config";
import twilio from "twilio";

const sid = process.env.TWILIO_ACCOUNT_SID;
const token = process.env.TWILIO_AUTH_TOKEN;
const from = process.env.TWILIO_PHONE_NUMBER;
const base = (process.env.PUBLIC_URL || "").replace(/\/$/, "");
const to = process.argv[2] || process.env.HELPLINE_NUMBER;

const missing = [
    ["TWILIO_ACCOUNT_SID", sid],
    ["TWILIO_AUTH_TOKEN", token],
    ["TWILIO_PHONE_NUMBER", from],
    ["PUBLIC_URL", base && !base.includes("your-address") ? base : ""],
    ["a number to call (HELPLINE_NUMBER or pass it after the command)", to],
].filter(([, v]) => !v).map(([k]) => k);

if (missing.length) {
    console.error("Missing in your .env: " + missing.join(", "));
    process.exit(1);
}

try {
    const call = await twilio(sid, token).calls.create({
        to,
        from,
        url: `${base}/voice/incoming`,
    });
    console.log(`Calling ${to} now. Pick up, press any key after Twilio's trial message, then choose a language.`);
    console.log(`Call id: ${call.sid}`);
} catch (err) {
    console.error("Twilio refused the call: " + err.message);
    if (err.code) console.error("Error code: " + err.code + "  (more at https://www.twilio.com/docs/errors/" + err.code + ")");
    process.exit(1);
}