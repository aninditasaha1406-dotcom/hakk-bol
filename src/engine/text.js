// Text helpers: normalisation, fuzzy matching, language detection, spoken digits.
// Pure functions, no browser APIs, so they run in the browser and under `npm test`.

export function normalize(s = "") {
  return String(s)
    .toLowerCase()
    .normalize("NFC")
    .replace(/[‌‍]/g, "")
    .replace(/[.,!?;:'"“”‘’()\-–—_/\\|।]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(s) {
  const n = normalize(s);
  return n ? n.split(" ") : [];
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

// Edit-distance tolerance grows with word length, so short words must match exactly.
export function fuzzyEq(a, b) {
  if (a === b) return true;
  const len = Math.min(a.length, b.length);
  const max = len >= 8 ? 2 : len >= 5 ? 1 : 0;
  return max > 0 && levenshtein(a, b) <= max;
}

export function hasWord(tokens, words) {
  return tokens.some((t) => words.some((w) => fuzzyEq(t, w)));
}

const isLatin = (s) => /^[a-z0-9 ]+$/.test(s);

// ---------- scheme matching ----------

const GENERIC = new Set([
  "pension", "subsidy",
  "पेंशन", "पेन्शन", "ಪಿಂಚಣಿ", "పెన్షన్", "பென்ஷன்", "ஓய்வூதியம்", "পেনশন", "પેન્શન", "പെൻഷൻ", "ਪੈਨਸ਼ਨ",
  "सब्सिडी", "सबसिडी", "ಸಬ್ಸಿಡಿ", "సబ్సిడీ", "மானியம்", "ভর্তুকি", "સબસિડી", "സബ്സിഡി", "ਸਬਸਿਡੀ",
]);

function keywordHit(norm, tokens, kw) {
  const k = normalize(kw);
  if (!k) return false;
  if (norm.includes(k)) return true;
  if (!isLatin(k)) return false;
  const kt = k.split(" ");
  for (let i = 0; i + kt.length <= tokens.length; i++) {
    if (fuzzyEq(tokens.slice(i, i + kt.length).join(" "), k)) return true;
  }
  return false;
}

// Returns matching schemes, best first. Generic words ("pension") score low so that
// "vidhva pension" picks widow pension, while "pension" alone returns both pensions.
export function matchSchemes(text, schemes) {
  const norm = normalize(text);
  const tokens = norm ? norm.split(" ") : [];
  const scored = [];
  for (const s of schemes) {
    let best = 0;
    for (const kw of s.keywords) {
      if (keywordHit(norm, tokens, kw)) {
        const k = normalize(kw);
        best = Math.max(best, GENERIC.has(k) ? 1 : k.length);
      }
    }
    if (best) scored.push({ scheme: s, score: best });
  }
  scored.sort((a, b) => b.score - a.score);
  if (!scored.length) return [];
  const top = scored[0].score;
  return scored.filter((x) => x.score === top).map((x) => x.scheme);
}

// ---------- language detection ----------

// Scripts that belong to exactly one language. Devanagari is shared by Hindi and Marathi.
const SCRIPT = {
  kn: /[\u0C80-\u0CFF]/g,
  te: /[\u0C00-\u0C7F]/g,
  ta: /[\u0B80-\u0BFF]/g,
  bn: /[\u0980-\u09FF]/g,
  gu: /[\u0A80-\u0AFF]/g,
  pa: /[\u0A00-\u0A7F]/g,
  ml: /[\u0D00-\u0D7F]/g,
};
const DEVANAGARI = /[\u0900-\u097F]/g;

const MARATHI_WORDS = ["आहे", "नाही", "मला", "माझे", "माझा", "माझी", "पैसे", "आले", "मिळाले", "होय", "काय", "तुमचा", "तुमची", "सांगा", "बोला", "आलेले", "आलेला", "खात्यात", "हप्ता"];
const HINDI_WORDS = ["है", "नहीं", "नही", "मेरा", "मेरी", "मुझे", "पैसा", "आया", "आई", "क्या", "हाँ", "हां", "आपका", "बोलिए", "में", "किस्त", "बताओ", "बताइए"];

function devanagariLang(raw) {
  const toks = tokenize(raw);
  const mr = toks.filter((t) => MARATHI_WORDS.includes(t)).length;
  const hi = toks.filter((t) => HINDI_WORDS.includes(t)).length;
  return mr > hi ? "mr" : "hi";
}

// Returns the language when the text is written in a clear script, otherwise null.
// Latin (romanised) text never matches here.
export function detectScript(text) {
  const raw = String(text || "");
  let best = null;
  let bestCount = 0;
  for (const [lang, re] of Object.entries(SCRIPT)) {
    const c = (raw.match(re) || []).length;
    if (c > bestCount) {
      bestCount = c;
      best = lang;
    }
  }
  const dev = (raw.match(DEVANAGARI) || []).length;
  if (dev > bestCount) return devanagariLang(raw);
  return best;
}

const LEXICON = {
  hi: ["mera", "meri", "mujhe", "nahi", "nahin", "aaya", "aayi", "kya", "hai", "haan", "batao", "bataiye", "kab", "hua", "mila", "wapas", "kisht", "boliye", "aapka", "abhi"],
  kn: ["nanna", "nanage", "bandilla", "baralilla", "illa", "houdu", "haudu", "yaake", "enu", "ide", "alli", "hana", "beku", "heli", "tappu", "nimma", "ninna", "bandide"],
  te: ["naaku", "nenu", "raaledu", "ledu", "avunu", "kaadu", "enduku", "emi", "undi", "dabbulu", "kavali", "cheppandi", "mee", "naa", "ela", "vachindi"],
  en: ["my", "money", "not", "has", "have", "come", "came", "received", "payment", "please", "where", "why", "what", "when", "the", "is", "did", "hello", "check", "need", "want"],
  ta: ["enakku", "panam", "varala", "varalai", "vandhu", "illai", "aama", "enna", "eppo", "ungal", "unga", "sollunga", "venum", "irukku", "kidaikkala", "kidaikkavillai"],
  mr: ["majhe", "maza", "mazi", "mala", "ahe", "aale", "paise", "kay", "tumcha", "kadhi", "milale", "hoy", "sanga", "pahije", "khatyat"],
  bn: ["amar", "amake", "taka", "poysha", "paini", "ashe", "keno", "bolun", "dorkar", "hoyni", "pelam", "apnar", "tomar", "ache"],
  gu: ["mara", "mane", "maru", "nathi", "aavyu", "aavya", "shu", "kyare", "joiye", "tamaru", "tamara"],
  ml: ["enikku", "ente", "panam", "vannilla", "vannittilla", "athe", "entha", "evide", "venam", "parayu", "onnum", "kittiyilla", "kittilla"],
  pa: ["mainu", "mennu", "kithe", "kiven", "dasso", "chahida", "tuhada", "tuhanu", "paisse", "keeta", "hunna", "haiga"],
};

// Returns a language code, or null when there is no clear signal (only digits or loanwords).
export function detectLanguage(text) {
  const byScript = detectScript(text);
  if (byScript) return byScript;
  const score = Object.fromEntries(Object.keys(LEXICON).map((k) => [k, 0]));
  for (const t of tokenize(text)) {
    for (const lang of Object.keys(LEXICON)) {
      if (LEXICON[lang].some((w) => fuzzyEq(t, w))) score[lang]++;
    }
  }
  const ranked = Object.entries(score).sort((x, y) => y[1] - x[1]);
  if (ranked[0][1] > 0 && ranked[0][1] > ranked[1][1]) return ranked[0][0];
  return null;
}

// ---------- yes / no / handoff ----------

const YES = ["haan", "han", "haa", "ha", "ji", "jee", "theek", "thik", "sahi", "sahee", "yes", "yeah", "ok", "okay", "correct", "right", "houdu", "haudu", "hauda", "sari", "sariyagide", "avunu", "avnu", "sare", "हाँ", "हां", "जी", "ठीक", "सही", "ಹೌದು", "ಸರಿ", "అవును", "సరే"];
const NO = ["nahi", "nahin", "nai", "na", "no", "galat", "wrong", "illa", "alla", "tappu", "kaadu", "kadu", "ledu", "vaddu", "नहीं", "ना", "गलत", "ಇಲ್ಲ", "ಅಲ್ಲ", "ತಪ್ಪು", "కాదు", "లేదు", "తప్పు"];

// Any negation wins, so "nahi, sahi nahi hai" is a no.
export function yesNo(text) {
  const t = tokenize(text);
  if (hasWord(t, NO)) return "no";
  if (hasWord(t, YES)) return "yes";
  return null;
}

const HANDOFF = ["insaan", "insan", "aadmi", "agent", "human", "person", "helpline", "officer", "adhikari", "operator", "manushya", "vyakti", "manishi", "इंसान", "एजेंट", "हेल्पलाइन", "ಏಜೆಂಟ್", "ఏజెంట్"];

export function isHandoffRequest(text) {
  return hasWord(tokenize(text), HANDOFF);
}

YES.push("aam", "aama", "aamaa", "ஆம்", "சரி", "ho", "hoy", "barobar", "हो", "होय", "बरोबर", "hyan", "thik", "হ্যাঁ", "হ্যা", "ঠিক", "sachu", "હા", "સાચું", "સાચુ", "sheri", "ശരി", "അതെ", "ਹਾਂ", "ਠੀਕ", "ਜੀ");
NO.push("illai", "vendam", "thavaru", "இல்லை", "வேண்டாம்", "தவறு", "chuk", "chukiche", "नाही", "चूक", "चुकीचे", "चुकीचं", "bhul", "না", "ভুল", "khotu", "ના", "ખોટું", "ખોટુ", "thettu", "അല്ല", "ഇല്ല", "തെറ്റ്", "ਨਹੀਂ", "ਨਾ", "ਗਲਤ", "ਗ਼ਲਤ");
HANDOFF.push("முகவர்", "ஏஜென்ட்", "மனிதர்", "ஹெல்ப்லைன்", "एजंट", "माणूस", "এজেন্ট", "মানুষ", "হেল্পলাইন", "એજન્ટ", "માણસ", "હેલ્પલાઇન", "ഏജന്റ്", "ഹെൽപ്പ്ലൈൻ", "മനുഷ്യൻ", "ਏਜੰਟ", "ਬੰਦਾ", "ਹੈਲਪਲਾਈਨ");

// ---------- spoken digits ----------

const DIGIT_WORDS = {
  0: ["zero", "shunya", "shoonya", "sunna", "sonne", "शून्य", "ಸೊನ್ನೆ", "సున్నా"],
  1: ["one", "ek", "ondu", "okati", "एक", "ಒಂದು", "ఒకటి"],
  2: ["two", "do", "eradu", "rendu", "दो", "ಎರಡು", "రెండు"],
  3: ["three", "teen", "tin", "mooru", "moodu", "तीन", "ಮೂರು", "మూడు"],
  4: ["four", "char", "chaar", "naalku", "nalku", "naalugu", "चार", "ನಾಲ್ಕು", "నాలుగు"],
  5: ["five", "paanch", "panch", "paach", "aidu", "पांच", "पाँच", "ಐದು", "ఐదు"],
  6: ["six", "chhe", "chhah", "chheh", "che", "chhey", "aaru", "आरू", "छह", "छः", "छे", "ಆರು", "ఆరు"],
  7: ["seven", "saat", "sat", "elu", "edu", "सात", "ಏಳು", "ఏడు"],
  8: ["eight", "aath", "aat", "entu", "enimidi", "आठ", "ಎಂಟು", "ఎనిమిది"],
  9: ["nine", "nau", "nav", "ombattu", "tommidi", "नौ", "ಒಂಬತ್ತು", "తొమ్మిది"],
};

// Spoken digits for the other languages (native script and common romanised spellings).
const EXTRA_DIGIT_WORDS = {
  0: ["pootchiyam", "poojyam", "pujyam", "shunyo", "zero", "பூஜ்ஜியம்", "பூஜ்யம்", "শূন্য", "શૂન્ય", "പൂജ്യം", "ਜ਼ੀਰੋ", "ਸਿਫ਼ਰ", "ਸਿਫਰ", "जीरो", "ज़ीरो"],
  1: ["ondru", "onnu", "ikk", "ஒன்று", "এক", "એક", "ഒന്ന്", "ਇੱਕ", "ਇਕ"],
  2: ["randu", "dui", "don", "be", "இரண்டு", "দুই", "दोन", "બે", "രണ്ട്", "ਦੋ"],
  3: ["moondru", "moonnu", "tinn", "tran", "மூன்று", "তিন", "ત્રણ", "മൂന്ന്", "ਤਿੰਨ"],
  4: ["naangu", "naalu", "நான்கு", "চার", "ચાર", "നാല്", "ਚਾਰ"],
  5: ["ainthu", "anchu", "panj", "pach", "ஐந்து", "পাঁচ", "પાંચ", "അഞ്ച്", "ਪੰਜ", "पाच"],
  6: ["aaru", "chhoy", "choy", "chha", "saha", "ஆறு", "ছয়", "છ", "ആറ്", "ਛੇ", "सहा"],
  7: ["ezhu", "shat", "satt", "ஏழு", "সাত", "સાત", "ഏഴ്", "ਸੱਤ"],
  8: ["atth", "எட்டு", "আট", "આઠ", "എട്ട്", "ਅੱਠ"],
  9: ["onbathu", "ombathu", "noy", "ஒன்பது", "নয়", "નવ", "ഒമ്പത്", "ഒൻപത്", "ਨੌਂ", "ਨੌ", "नऊ"],
};
for (const [d, words] of Object.entries(EXTRA_DIGIT_WORDS)) DIGIT_WORDS[d].push(...words);

const WORD_TO_DIGIT = new Map();
for (const [d, words] of Object.entries(DIGIT_WORDS)) {
  for (const w of words) WORD_TO_DIGIT.set(normalize(w), d);
}

function commonPrefix(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

function wordToDigit(tok) {
  if (WORD_TO_DIGIT.has(tok)) return WORD_TO_DIGIT.get(tok);
  if (tok.length < 4) return null; // short words must match exactly
  // Fuzzy: closest word wins; ties are broken by the longest shared prefix
  // ("saath" -> saat, not aath). A tie that remains is ambiguous, so we ignore it.
  let best = [];
  let bestDist = 2;
  for (const [w, d] of WORD_TO_DIGIT) {
    if (w.length < 4) continue;
    const dist = levenshtein(tok, w);
    if (dist > 1) continue;
    const entry = { d, pre: commonPrefix(tok, w) };
    if (dist < bestDist) {
      bestDist = dist;
      best = [entry];
    } else if (dist === bestDist) best.push(entry);
  }
  if (!best.length) return null;
  const maxPre = Math.max(...best.map((e) => e.pre));
  const top = new Set(best.filter((e) => e.pre === maxPre).map((e) => e.d));
  return top.size === 1 ? [...top][0] : null;
}

// "9 8 7 6 5 0 0 0 0 3", "9876500003" and "nau aath saat chhe paanch shunya ..." all work.
export function parseDigits(text) {
  let out = "";
  for (const tok of tokenize(text)) {
    if (/^\d+$/.test(tok)) {
      out += tok;
      continue;
    }
    const d = wordToDigit(tok);
    if (d !== null) out += d;
  }
  return out;
}

const ORDINALS = {
  1: ["pehla", "pehle", "pahla", "first", "modalane", "modalu", "mudati"],
  2: ["doosra", "dusra", "second", "eradane"],
  3: ["teesra", "tisra", "third", "moorane"],
  4: ["chautha", "fourth"],
  5: ["paanchva", "panchva", "fifth"],
  6: ["chhatha", "chatha", "sixth"],
  7: ["saatva", "satva", "seventh"],
  8: ["aathva", "athva", "eighth"],
  9: ["nauva", "nawa", "ninth"],
  10: ["dasva", "dasvan", "tenth", "das", "dus", "ten", "hattu", "padi", "दस", "ಹತ್ತು", "పది"],
};

ORDINALS[10].push("pathu", "pattu", "dasa", "dosh", "dahava", "பத்து", "দশ", "દસ", "പത്ത്", "ਦਸ", "दहा");

// Which digit of a 10-digit number is wrong? Returns 1..10 or null.
export function parsePosition(text) {
  const toks = tokenize(text);
  for (const t of toks) {
    if (/^\d+$/.test(t)) {
      const n = parseInt(t, 10);
      if (n >= 1 && n <= 10) return n;
    }
  }
  for (const t of toks) {
    for (const [n, words] of Object.entries(ORDINALS)) {
      if (words.some((w) => normalize(w) === t || (t.length >= 5 && levenshtein(t, normalize(w)) <= 1))) return Number(n);
    }
  }
  for (const t of toks) {
    const d = wordToDigit(t);
    if (d !== null && Number(d) >= 1) return Number(d);
  }
  return null;
}

export function spokenDigits(d) {
  const groups = d.length === 10 ? [d.slice(0, 3), d.slice(3, 6), d.slice(6)] : [d];
  return groups.map((g) => g.split("").join(" ")).join(", ");
}

export function groupedDigits(d) {
  return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : d;
}
