# DialBridge

Private, consent-based personal phone bridge. You connect your own Android phone to your own web dashboard and call or message your own contacts, who gave consent, through your own SIM.

**Not for cold calling, spam, robocalling, or calling unknown or DND numbers.**
The consent rules are enforced in the server code, not only in the UI.

## What is in this repo

```
prisma/schema.prisma      Database schema (SQLite for the MVP)
web/                      Next.js 14 dashboard + API routes + Socket.io server + queue engine
  server.ts               Custom server: Next.js + Socket.io on one port (3000)
  src/lib/                Auth, API keys, compliance, queue engine, webhooks, audio signing
  src/app/(dashboard)/    Dialer, Queue, AI Agent, SMS, Contacts, Call Log, API, APK, Architecture, Compliance, Admin
  src/app/api/            All API routes
  public/uploads/         Uploaded MP3/WAV files (served only through signed URLs)
android-agent/            React 18 + Vite + TypeScript + Tailwind + Capacitor 6 agent app
  android/                Native Android project (CallPlugin.java, BridgeService.java, AndroidManifest.xml)
.env.example              Environment variables
```

## Requirements

- Node.js 20 or newer
- Java 17 and the Android SDK (only needed to build the APK)

## 1. Install

```bash
npm install
```

This installs both workspaces (`web` and `android-agent`).

## 2. Configure environment

```bash
cp .env.example .env
# Edit .env and set a long random JWT_SECRET, e.g. from: openssl rand -hex 32
```

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | SQLite file, relative to `prisma/schema.prisma` (`file:./dev.db`) |
| `JWT_SECRET` | Signs login sessions, agent tokens and audio URLs. Keep it secret. |
| `NEXT_PUBLIC_WS_URL` | Public origin of the server, e.g. `http://localhost:3000`. Used for signed audio URLs sent to the phone. Set it to the LAN address or public URL that the phone can reach. |
| `COOKIE_SECURE` | Optional. Set to `true` when you serve the dashboard over HTTPS. |

## 3. Create the database

```bash
npx prisma db push --schema prisma/schema.prisma
```

## 4. Run the web app (port 3000)

```bash
npm run dev
```

Open http://localhost:3000, create an account, and you land on the Dialer.

Production check:

```bash
npm run build
npm run start
```

## 5. Build the Android agent and the APK

The Android project is already in `android-agent/android`.

```bash
cd android-agent
npm run cap:sync         # builds the web app and copies it into the Android project
npx cap open android     # opens Android Studio: Build > Build APK(s)
```

Or build from the command line (Java 17 + Android SDK):

```bash
# from the repo root
export ANDROID_HOME=/path/to/android-sdk   # or set sdk.dir in android-agent/android/local.properties
npm run build:apk
```

`build:apk` runs `npm run cap:sync` (`vite build` and `cap sync android`), then `./gradlew assembleDebug`, and copies the APK to `web/public/downloads/dialbridge-agent.apk`. After that the **Android APK** page shows a real download button.

If the APK is not built, the Android APK page shows "No APK built yet - Run npm run build:apk". There is no fake download link.

On Windows, run `gradlew.bat assembleDebug` in `android-agent/android` instead of `./gradlew`.

## 6. Pair your phone

1. Sign in to the dashboard and open **Android APK**.
2. The pairing dialog shows the Server URL, the Room ID (8 characters) and a 6-digit Pairing Code that expires in 5 minutes.
3. Install the APK on your phone and open DialBridge Agent.
4. Enter those 3 values and tap **Pair & Connect**.
5. Tap **Set as Default Phone App** and pick DialBridge Agent. This role lets the dashboard end and answer calls. Grant the permissions in **Settings** (CALL_PHONE, READ_PHONE_STATE, READ_CALL_LOG, POST_NOTIFICATIONS, Set as Default Dialer).
6. The dashboard top bar turns green: **Phone Online**.

The pairing code is single use. A new code is generated after every successful pairing.

## 7. Add contacts with consent, then test

1. Open **Contacts & Consent** and add your own number in E.164 format, e.g. `+91 98XXX XXXXX` (your real number), with **Consent recorded** on.
2. **Test ONLY on your own number.** Never use a random number for testing.
3. Open **Dialer**, type your own number, upload a short MP3/WAV message, and press **Call**. The phone places the call, plays the audio after the play delay, and cuts the call after the auto-cut time.
4. Try **SMS** to your own number.
5. For bulk calls, open **Call Queue**, add numbers that have consent, pick the audio, and press **Start Queue**. You must tick the consent checkbox before the queue starts.

## 8. Compliance rules enforced in code

- A number can be dialed or messaged only when the matching Contact has `consent = true`, `isOptedOut = false` and `isDND = false`. This is checked when numbers are added, right before every dial, and for SMS and direct calls.
- Invalid, duplicate, non-consented, DND and opted-out numbers are rejected and the reason is shown.
- Start Queue requires `consentConfirmed: true` in the API request. The UI keeps the Start button disabled until you tick the box.
- One active call at a time.
- Minimum 30 seconds between calls (enforced on the server and in the agent app).
- Maximum 100 numbers per queue, maximum 200 calls per user per day, maximum 100 calls per agent session.
- The queue pauses automatically after 5 failures in a row, when the phone goes offline, or when the daily limit is reached.
- Every call is written to `CallLog`, and every consent change, queue admission, call, SMS, rejection and opt-out is written to `ConsentLog`.
- An incoming SMS reply of `STOP` or `UNSUBSCRIBE` sets `isOptedOut = true` for that contact.
- Only call consented contacts between 9 AM and 9 PM local time (see the **Compliance** page).
- Phone numbers in logs and consent entries are masked (e.g. `+91 98XXX XXXXX`) after 24 hours.

## 9. Security notes

- Passwords are hashed with bcrypt. Sessions use a JWT in an httpOnly cookie (7 days).
- Only `/api/auth/login`, `/api/auth/register` and `/api/health` are public. All other `/api/*` routes require a session JWT, an API key, or (for pairing, audio streaming, webhooks) their own signed credential.
- Socket.io: the dashboard namespace `/` verifies the JWT cookie and only joins the user's own room. The agent namespace `/agent` verifies a device token issued at pairing, the room owner, and the device row. Unknown or mismatched connections are rejected and logged.
- Pairing code: 6 random digits, valid 5 minutes, single use, rotated after every pairing, with an IP rate limit on the pair endpoint.
- API keys: shown once, stored only as a SHA-256 hash. Send as `Authorization: Bearer <key>` or `X-API-KEY`. Scoped to the owning user. Rate limit 60 requests/minute per key, 100 numbers max per request, 200 calls per user per day.
- Webhooks: payload signed with HMAC-SHA256, header `X-DialBridge-Signature: sha256=<hex>`; 3 retries with backoff.
- Audio: MP3/WAV only, max 10 MB, stored in `web/public/uploads`. Direct `/uploads/*` access is blocked by middleware; files are served only through `/api/audio/stream/:id?token=...` signed URLs that expire after 1 hour.
- Input validation with Zod on every endpoint. Phone numbers must match `^\+[1-9]\d{7,14}$`.
- API keys and passwords are never logged.

## 10. API examples

```bash
# Queue calls (starts the queue on your paired phone)
curl -X POST http://localhost:3000/api/v1/calls \
  -H "Authorization: Bearer <YOUR_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"numbers":["+91 98XXX XXXXX"],"audioUrl":"https://your-server/api/audio/stream/<id>?token=<signed>","simSlot":1,"playDelay":1,"autoCutSec":35}'

# Send SMS
curl -X POST http://localhost:3000/api/v1/sms \
  -H "Authorization: Bearer <YOUR_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"number":"+91 98XXX XXXXX","message":"Hello"}'

# Logs
curl "http://localhost:3000/api/v1/logs?limit=50" -H "Authorization: Bearer <YOUR_API_KEY>"

# Queue status
curl -X POST http://localhost:3000/api/v1/calls/status \
  -H "Authorization: Bearer <YOUR_API_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"queueId":"q_xxxxxxxxxxxx"}'
```

## 11. Android agent notes

- Screens: Pair, Home (connection status, room, SIMs, current call, live activity log) and Settings (permission checklist with Fix buttons, auto-play toggle, play delay and auto-cut sliders).
- The agent connects to `Server URL + /agent` with `{ roomId, pairingCode, deviceId, deviceName, token }`.
- Heartbeat every 15 seconds with battery %, signal and connection state. The server marks the phone offline after 45 seconds without one.
- Commands handled only inside the `roomId` room: `DIAL`, `ANSWER`, `HANGUP`, `SEND_SMS`, `PING`.
- `DIAL`: validates E.164, rejects with `CALL_BUSY` when already in a call, enforces the 30 second gap and the 100 calls per session limit, calls `CallPlugin.makeCall`, waits for off-hook, waits the play delay, plays the audio with `CallPlugin.playAudioInCall`, cuts the call after the auto-cut time, and emits `CALL_ENDED { callId, durationSec, status }`.
- Reconnect uses exponential backoff: 1 s, 2 s, 5 s, 10 s. The app never crashes on a network error.
- Phone numbers are masked in the agent UI after a call: `+91 98XXX XXXXX`.
- `CallPlugin.java` methods: `makeCall`, `endCall`, `answerCall`, `sendSms`, `playAudioInCall`, `stopAudio`, `getDeviceInfo`, plus `getPermissionStatus`, `requestPermission`, `requestDefaultDialer`, `startBridgeService` used by the screens.
- `endCall` and `answerCall` need the Default Phone App role. Without it the plugin shows the toast "Set as Default Phone App to auto-end".
- SIM slot selection is exact when the agent is the default Phone app; otherwise Android dials with the default SIM.
- Foreground service notification: "DialBridge Service - Bridge Connected".
- In a desktop browser the agent runs in preview mode: calls and audio are simulated. Real calls need the APK on Android.

## 12. Legal note

DialBridge is a personal tool for one user to control their own phone. Use it only for people who gave you clear, recorded consent. Follow TRAI DND and the TCCCP regulations in India, the TCPA in the United States, and your local telecom laws. Only call between 9 AM and 9 PM local time. Do not use it for cold calling, spam, robocalling, or unknown numbers. You are responsible for how you use it.
