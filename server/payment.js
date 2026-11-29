import { readFileSync } from "node:fs";
import { demoUserFor } from "../src/engine/demo.js";

export const STATUSES = ["paid", "processing", "returned_ekyc", "returned_seeding", "returned_mismatch"];

// Every adapter has one method: lookup(phone) -> user | null (not found). It throws if the system is down.
// A user looks like: { phone, name, scheme, status, days }

// Mock data. Every result is marked demo:true, so the assistant tells the caller it is demo information.
function mockAdapter(file, { demoAnyNumber }) {
  const users = JSON.parse(readFileSync(file, "utf8"));
  return {
    async lookup(phone) {
      const u = users.find((x) => x.phone === phone);
      if (u) return { ...u, demo: true };
      return demoAnyNumber ? demoUserFor(phone) : null;
    },
  };
}

// Template for connecting a real data source.
//
// IMPORTANT: this is NOT the PM-KISAN portal. That portal has no public per-person API, and scraping it
// would break its terms. This adapter expects an endpoint that YOU or an authorised partner provides
// (for example an approved government gateway, or a service run by a CSC operator), with this contract:
//
//   GET {PAYMENT_API_URL}?phone=9876500003      Authorization: Bearer {PAYMENT_API_KEY}
//   200 -> { "name": "Mohan", "scheme": "pm_kisan",
//            "status": "paid | processing | returned_ekyc | returned_seeding | returned_mismatch",
//            "days": 12 }
//   404 -> no record for this number
//
// If the real API looks different, change only the mapping below.
function httpAdapter({ paymentApiUrl, paymentApiKey }) {
  if (!paymentApiUrl) throw new Error("PAYMENT_ADAPTER=http needs PAYMENT_API_URL");
  return {
    async lookup(phone) {
      const res = await fetch(`${paymentApiUrl}?phone=${encodeURIComponent(phone)}`, {
        headers: paymentApiKey ? { Authorization: `Bearer ${paymentApiKey}` } : {},
        signal: AbortSignal.timeout(4000),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`payment API answered ${res.status}`);
      const j = await res.json();
      if (!STATUSES.includes(j.status)) throw new Error(`unknown payment status "${j.status}"`);
      return { phone, name: j.name || "", scheme: j.scheme || "pm_kisan", status: j.status, days: Number(j.days) || 0 };
    },
  };
}

export function createPaymentAdapter(config) {
  return config.paymentAdapter === "http" ? httpAdapter(config) : mockAdapter(config.usersFile, config);
}
