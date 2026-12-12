import twilio from "twilio";

// Prints one [auth-debug] line explaining why a Twilio signature check failed.
// It never prints the token or the signature itself.
export function explainAuthFailure({ token, url, signature, body, headers, log = console }) {
  try {
    const parts = [];
    parts.push(`signature=${signature ? "present" : "MISSING"}`);
    parts.push(`url=${url}`);
    parts.push(`bodyKeys=${Object.keys(body || {}).length}`);
    parts.push(`userAgent=${(headers && headers["user-agent"]) || "none"}`);
    parts.push(`headerNames=${Object.keys(headers || {}).join(",")}`);

    if (signature) {
      const u = new URL(url);
      const variants = {};
      variants.asIs = url;
      variants.http = url.replace(/^https:/, "http:");
      variants.https = url.replace(/^http:/, "https:");
      variants.withPort443 = `${u.protocol}//${u.hostname}:${u.protocol === "https:" ? 443 : 80}${u.pathname}${u.search}`;
      variants.noQuery = `${u.protocol}//${u.host}${u.pathname}`;
      variants.trailingSlash = url.endsWith("/") ? url.slice(0, -1) : url + "/";
      const matches = [];
      for (const [name, v] of Object.entries(variants)) {
        if (twilio.validateRequest(token, signature, v, body || {})) matches.push(name);
      }
      parts.push(`matchesVariant=${matches.length ? matches.join("+") : "none (token or body mismatch)"}`);
    } else {
      parts.push("hint=request was not signed by Twilio");
    }
    log.error(`[auth-debug] ${parts.join(" | ")}`);
  } catch (err) {
    log.error(`[auth-debug] could not run diagnostics: ${err.message}`);
  }
}