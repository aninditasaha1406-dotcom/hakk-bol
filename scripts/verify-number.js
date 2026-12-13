// Asks Twilio to verify a phone number as a caller ID, without using the console.
// Run: node scripts/verify-number.js +91XXXXXXXXXX
import fs from "node:fs";
import twilio from "twilio";

try {
    for (const line of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
        if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
} catch {
    /* no .env file */
}

const phoneNumber = process.argv[2];
if (!phoneNumber || !/^\+\d{8,15}$/.test(phoneNumber)) {
    console.error("Give the number with country code and no spaces, for example: node scripts/verify-number.js +91XXXXXXXXXX");
    process.exit(1);
}

try {
    const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    const r = await client.validationRequests.create({ phoneNumber, friendlyName: "Hakk Bol helpline" });
    console.log(`Twilio is calling ${phoneNumber} now.`);
    console.log(`When that phone rings, answer it and type this code on its keypad: ${r.validationCode}`);
} catch (err) {
    console.error("Twilio refused: " + err.message + (err.code ? " (code " + err.code + ")" : ""));
    process.exit(1);
}