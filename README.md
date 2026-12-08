# Hakk Bol (हक़ बोल)

A voice-first assistant that tells people why a government payment (PM-KISAN, pensions, scholarship, LPG subsidy) has not arrived. It works in **10 languages**: Hindi, English, Kannada, Telugu, Tamil, Marathi, Bengali, Gujarati, Malayalam and Punjabi. People can use it two ways: a **web app** (microphone in the browser) and a **real phone line** (Twilio), which works on any phone, including keypad phones.

## What is real and what is not

| Part | Status |
|---|---|
| Conversation (scheme, phone number, OTP, status, next step, CSC address, callback, human handoff) | Working. 59 automated tests |
| 10 languages, spoken and shown in native script | Working |
| Handling of noise, silence, accents, mixed languages, misheard digits | Working |
| Web app with microphone | Working in Chrome and Edge |
| Phone line | Built and tested against simulated Twilio calls. **Not yet tested on a live call**, because it needs your Twilio account |
| Payment data | **Demo data.** Not connected to government records. The app says so out loud and on screen |
| OTP | Demo OTP 4827 unless you switch on SMS (see below) |

**Do not describe this as connected to PM-KISAN or any government system.** Describe it as a working system with demo data and a defined plug-in point for real data (`server/payment.js`). See "Making the data real" below.

---

# 1. Run the web app

You need Node.js 18 or newer.

```powershell
npm install
npm run dev
```

Open **http://localhost:5173**.

**Which browser?** Use **Microsoft Edge** for the best voices: it includes free natural voices for most Indian languages. Listening (speech recognition) is most reliable in **Google Chrome**. Try Edge first. If listening fails there, use Chrome.

1. Choose your language from the buttons at the top.
2. Press the big green mic and speak.
3. Open **"Check voices on this device"** at the bottom to see which languages can speak on your computer, and press **Play** on each. If a language says "No voice installed", add it in Windows: Settings, Time and language, Speech, Add voices. The app still shows every word on screen in the meantime.

## Which phone number works?

**Any 10-digit number works.** While no real data source is connected, the last digit decides the demo result, so you can show every case:

| Last digit | Result |
|---|---|
| 0, 1 | Paid |
| 2, 3 | Processing |
| 4, 5 | Returned: eKYC pending |
| 6, 7 | Returned: account not linked to Aadhaar |
| 8, 9 | Returned: name mismatch with Aadhaar |

Five sample numbers (9876500001 to 9876500005) are also listed in `server/data/users.json`. The OTP is always **4827**. Open the `</>` developer panel (top right) to see it.

Before every result the assistant says "This is demo information, not real" (in the caller's language), and the result card shows a **DEMO DATA** badge. This is intentional. To turn demo mode off so unknown numbers get "no record", set `demoAnyNumber` to `false` in `src/data/mock.json`.

## Try it

- Say (Hindi): **"Mera kisan ka paisa nahi aaya"**, or in your own language, for example Tamil: **"எனக்கு கிசான் பணம் வரவில்லை"**
- Confirm the scheme, say your number, confirm it, say the OTP (4827), confirm it.
- Listen to the status, the next step, the CSC address, and book a callback.
- Say **"agent"** (or "इंसान", "முகவர்"...) at any point to reach the helpline handoff card.
- **No microphone?** Open the `</>` panel and type sentences in the "Simulate" box. The **Demo** button plays a scripted noisy-Hindi session showing silence, a muffled retry, a misheard digit being corrected, and the full happy path.

## How to verify it works (checklist)

1. `npm test` shows **59 passing**.
2. **Voices:** "Check voices" lists each language with a voice name, and Play speaks it clearly.
3. **Listening:** pick a language, tap the mic, speak. The `</>` panel shows exactly what was heard and the confidence.
4. **Your own number:** say or type any 10-digit number. You get a result (marked demo), not "not registered".
5. **Noise handling:** stay silent for 5 seconds, or mumble. You hear "I could not hear you clearly" and are asked again. Never a wrong guess.
6. **Wrong digit:** say "no" when the number is read back, say which digit is wrong ("10", "das"), then say the right one.
7. **Handoff:** say "agent". A summary card appears.

## How it handles problems

| Situation | What happens |
|---|---|
| Silence for 5 seconds, or confidence below 0.6 | Asks again. The second time it adds "hold the phone close to your mouth" |
| 3 failed attempts in a row on any step | Human handoff with a case summary |
| No scheme understood | Retry, then a voice menu of the five schemes, then handoff |
| Misheard input | Scheme, number and OTP are always read back. A wrong digit is fixed on its own |
| Accents and spelling variants | Edit-distance matching on scheme words and spoken digits, native script and romanised |
| Mixed languages | The call language stays fixed. After two full sentences in another language it asks to switch, in that language |
| Wrong OTP | Two retries, then handoff |

---

## Run with Docker (one command)

If you have Docker installed, this starts the web app with no Node.js and no secret keys:

```powershell
docker compose up --build
```

Then open **http://localhost:8080** in Edge or Chrome (the microphone works on localhost). Stop it with `Ctrl + C`.

If port 8080 is already used on your computer, choose another (PowerShell): `$env:HAKK_PORT=8081; docker compose up --build`, then open http://localhost:8081.

---

# 2. Put the web app online (a public link to submit)

The web app is a static site, so it can be hosted free in a few minutes. It must be on **HTTPS** for the microphone to work, and these hosts provide that.

```powershell
npm run build
```

Then drag the new **`dist`** folder onto **https://app.netlify.com/drop** (free, no coding). You get a public `https://...netlify.app` link. Vercel and GitHub Pages also work. Open the link in Edge or Chrome to test it before you share it.

Anyone using the link needs their own browser's speech voices (see "Check voices"). The link does not need your phone server.

---

# 3. Real phone line (Twilio)

Someone calls a number and hears **"For Hindi, press 1. For English, press 2..."** in each language's own voice. After choosing, they talk to the same conversation, using speech or the keypad (1/2 for yes/no, or typing the number and OTP). Saying "agent", or failing three times, **transfers the live call** to your helpline number, and the agent first hears a private spoken summary.

## Keypad menu

| Key | Language | On by default? |
|---|---|---|
| 1 | Hindi | Yes |
| 2 | English | Yes |
| 3 | Kannada | Yes |
| 4 | Telugu | Yes |
| 5 | Tamil | No |
| 6 | Marathi | No |
| 7 | Bengali | Yes |
| 8 | Gujarati | Yes |
| 9 | Malayalam | Yes |
| 0 | Punjabi | No |

Twilio's published text-to-speech list confirms voices for the languages marked Yes. For Tamil, Marathi and Punjabi it was not confirmed, so they start switched off to avoid a failed call. Check them in your Twilio console (Voice, Settings, Text-to-speech), then turn them on in `.env`:

```
ENABLED_LANGUAGES=hi,en,kn,te,ta,mr,bn,gu,ml,pa
```

If a voice name is wrong for your account, change it with `VOICE_TA=...`, `VOICE_MR=...` and so on.

## Setup

1. Create a **Twilio account** (twilio.com) and get a phone number with voice. The free trial works for testing.
2. Install ngrok (ngrok.com) for a temporary public address.
3. Copy the settings file and fill it in:
   ```powershell
   copy .env.example .env
   ```
   Fill in `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `HELPLINE_NUMBER` (a trial account can only dial verified numbers) and later `PUBLIC_URL`.
4. Terminal 1: `npm run server`. Terminal 2: `ngrok http 3000`.
5. Copy the `https://....ngrok-free.app` address into `PUBLIC_URL` in `.env`, then restart the server.
6. In the Twilio console, open your number. Under **Voice Configuration**:
   - *A call comes in*: Webhook, POST, `https://YOUR-ADDRESS/voice/incoming`
   - *Call status changes*: POST, `https://YOUR-ADDRESS/voice/status`
7. Call the number. On a trial account, call from a phone you verified in Twilio.

Health check: `http://localhost:3000/health`. Callback requests and handoffs are saved in `server/data/runtime/` and logs show only the last 4 digits of a number.

For a link that stays up (not just while your laptop runs), host `npm run server` on a service such as Render or Railway and use its address as `PUBLIC_URL`.

---

# 4. Making the data real

The prototype uses demo data on purpose. The PM-KISAN portal has no public per-person lookup, and scraping it would break its terms and put people's data at risk. To serve real people you need an **authorised data source**: an approved gateway from the scheme's department, or a service run by an authorised operator.

`server/payment.js` defines the small contract that source has to follow (phone number in, status out). Set `PAYMENT_ADAPTER=http` and `PAYMENT_API_URL=...` in `.env`. Nothing else in the app changes. Once real data is connected, the spoken "demo information" notice stops automatically.

For real OTPs, set `OTP_MODE=sms`: a random OTP is texted to the registered number (limited to 3 per number per hour). To test it, put **your own** number in `server/data/users.json`, not the sample numbers.

## Honest limits

- **The phone line has not been tested on a live call.** Expect to adjust small things on your first calls.
- **Native speakers should review the wording** of every language in `src/data/prompts.native.json` before real use. The text was written to be natural and simple, but it has not been checked by speakers of each language.
- **Speech accuracy** drops with strong dialects and loud places. The read-backs, retries and human handoff exist for that. Run a pilot with real callers before any launch.
- **Indian phone numbers on Twilio** need a regulatory bundle with documents. For testing, call a US Twilio number from India (international rates apply). For a real launch, a provider with Indian toll-free numbers, such as Exotel, is the usual route.
- **Privacy law.** Aadhaar-linked data and phone numbers are personal data under India's Digital Personal Data Protection Act. A real launch needs consent wording, a retention rule and a way to delete data.
- **One server only.** Call state is kept in memory.

---

# Where things are

| File | What it does |
|---|---|
| `src/data/prompts.native.json` | Every spoken line, in native script, for all 10 languages. Edit wording here |
| `src/data/mock.json` | Scheme names and synonyms, sample users, CSC address, demo-mode switch |
| `src/engine/languages.js` | The 10 languages: codes, voices, keypad digits |
| `src/engine/session.js` | The conversation state machine |
| `src/engine/text.js` | Language detection, fuzzy matching, spoken digits, yes/no |
| `src/engine/demo.js` | Demo result by last digit |
| `src/speech.js`, `src/useHakkBol.js` | Browser listening and speaking |
| `src/App.jsx`, `VoiceCheck.jsx`, `Cards.jsx`, `DevPanel.jsx` | The screens |
| `server/app.js`, `twiml.js` | The phone line |
| `server/payment.js`, `otp.js`, `store.js`, `config.js` | Data source, SMS OTP, saved callbacks, settings |
| `tests/` | 59 automated tests |
