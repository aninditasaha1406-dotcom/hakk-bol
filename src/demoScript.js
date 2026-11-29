// Scripted noisy-Hindi session for demo mode. Shows retry, tip, digit fix and the full happy path.
export const DEMO_SCRIPT = [
  { silence: true, note: "Silence: nobody speaks for 5 seconds" },
  { text: "mera ... kis.. paisa", confidence: 0.38, note: "Muffled and noisy: low confidence" },
  { text: "mera kisan ka paisa nahi aaya", confidence: 0.82, note: "Clear now: Hindi + PM-KISAN" },
  { text: "haan", confidence: 0.9 },
  { text: "nau aath saat chhe paanch shunya shunya shunya shunya char", confidence: 0.78, note: "Last digit misheard as 4" },
  { text: "nahi", confidence: 0.9, note: "Caller says it is wrong" },
  { text: "das", confidence: 0.85, note: "Position 10 is wrong" },
  { text: "teen", confidence: 0.88, note: "Corrected digit: 3" },
  { text: "haan", confidence: 0.9 },
  { text: "chaar aath do saat", confidence: 0.8, note: "Speaks the OTP" },
  { text: "haan", confidence: 0.9 },
  { text: "haan", confidence: 0.9, note: "Wants the CSC address" },
  { text: "haan", confidence: 0.9, note: "Wants a callback" },
];
