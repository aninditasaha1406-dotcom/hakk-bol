// The ten languages Hakk Bol speaks. One place to change codes, voices and keypad digits.
//   stt        Web Speech API (browser) recognition code
//   tts        browser speech-synthesis language
//   twilioStt  Twilio <Gather> language code
//   voice      Twilio <Say> voice (Google voices)
//   dtmf       key a caller presses on the phone to pick this language
//   phoneDefault  true = turned on by default on the phone line. Twilio's published voice list
//                 confirms these. Turn the others on with ENABLED_LANGUAGES once you have
//                 confirmed the voice in your own Twilio console.
export const LANGUAGES = [
  { code: "hi", name: "Hindi", native: "हिन्दी", stt: "hi-IN", tts: "hi-IN", twilioStt: "hi-IN", voice: "Google.hi-IN-Neural2-A", dtmf: "1", phoneDefault: true },
  { code: "en", name: "English", native: "English", stt: "en-IN", tts: "en-IN", twilioStt: "en-IN", voice: "Google.en-IN-Neural2-A", dtmf: "2", phoneDefault: true },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", stt: "kn-IN", tts: "kn-IN", twilioStt: "kn-IN", voice: "Google.kn-IN-Standard-A", dtmf: "3", phoneDefault: true },
  { code: "te", name: "Telugu", native: "తెలుగు", stt: "te-IN", tts: "te-IN", twilioStt: "te-IN", voice: "Google.te-IN-Standard-A", dtmf: "4", phoneDefault: true },
  { code: "ta", name: "Tamil", native: "தமிழ்", stt: "ta-IN", tts: "ta-IN", twilioStt: "ta-IN", voice: "Google.ta-IN-Standard-A", dtmf: "5", phoneDefault: false },
  { code: "mr", name: "Marathi", native: "मराठी", stt: "mr-IN", tts: "mr-IN", twilioStt: "mr-IN", voice: "Google.mr-IN-Standard-A", dtmf: "6", phoneDefault: false },
  { code: "bn", name: "Bengali", native: "বাংলা", stt: "bn-IN", tts: "bn-IN", twilioStt: "bn-IN", voice: "Google.bn-IN-Standard-A", dtmf: "7", phoneDefault: true },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", stt: "gu-IN", tts: "gu-IN", twilioStt: "gu-IN", voice: "Google.gu-IN-Standard-A", dtmf: "8", phoneDefault: true },
  { code: "ml", name: "Malayalam", native: "മലയാളം", stt: "ml-IN", tts: "ml-IN", twilioStt: "ml-IN", voice: "Google.ml-IN-Standard-A", dtmf: "9", phoneDefault: true },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", stt: "pa-Guru-IN", tts: "pa-IN", twilioStt: "pa-guru-IN", voice: "Google.pa-IN-Standard-A", dtmf: "0", phoneDefault: false },
];

export const LANG_CODES = LANGUAGES.map((l) => l.code);
export const LANG_BY_CODE = Object.fromEntries(LANGUAGES.map((l) => [l.code, l]));
