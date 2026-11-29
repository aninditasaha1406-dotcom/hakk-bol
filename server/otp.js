import crypto from "node:crypto";
import twilio from "twilio";

const MAX_SMS_PER_HOUR = 3; // per phone number, so the line cannot be used to spam someone

// `client` can be injected for tests. In real use it is created from your Twilio credentials.
export function createOtpService(config, { client = null, now = () => Date.now() } = {}) {
  const sent = new Map(); // phone -> [timestamps]
  let twilioClient = client;

  return {
    newOtp() {
      return config.otpMode === "sms" ? String(crypto.randomInt(1000, 10000)) : config.fixedOtp;
    },

    // Returns { mode, delivered, reason? }. Never throws: a failed SMS means the caller will fail the OTP
    // step and be handed to a person, which is the safe outcome.
    async deliver(phone, otp) {
      if (config.otpMode !== "sms") return { mode: "fixed", delivered: false };

      const hourAgo = now() - 3600_000;
      const recent = (sent.get(phone) || []).filter((t) => t > hourAgo);
      if (recent.length >= MAX_SMS_PER_HOUR) return { mode: "sms", delivered: false, reason: "rate_limited" };

      try {
        if (!twilioClient) twilioClient = twilio(config.twilio.accountSid, config.twilio.authToken);
        await twilioClient.messages.create({
          to: `+91${phone}`,
          from: config.twilio.phoneNumber,
          body: `Hakk Bol OTP: ${otp}. Do not share it with anyone.`,
        });
        sent.set(phone, [...recent, now()]);
        return { mode: "sms", delivered: true };
      } catch (err) {
        return { mode: "sms", delivered: false, reason: String(err.message || err) };
      }
    },
  };
}
