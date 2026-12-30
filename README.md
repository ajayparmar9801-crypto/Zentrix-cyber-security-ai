# Zentrix CyberShield X

Advanced defensive cybersecurity workspace by Zentrix Digital Solutions.

## Included tools
- Local password-strength feedback and cryptographically secure password generation
- Browser-side SHA-256 hashing
- IPv4 CIDR/subnet calculator
- Authenticated server-side website URL security scan
- Existing account, scan-history, AI assistant and report modules from the CyberShield codebase

Only assess systems you own or have explicit written authorization to test. This product does not provide exploit execution, credential attacks, persistence, or stealth scanning.

## Deployment

### Vercel
- Framework preset: Other (or Vite)
- Build command: `npm run build`
- Output directory: `dist`
- Install command: `npm install`
- The Express API is exposed through `api/[...path].ts`.

Set these Vercel environment variables before expecting authenticated scans and account features to work:

**Database**
- `SQL_HOST`
- `SQL_USER`
- `SQL_PASSWORD`
- `SQL_DB_NAME`

**Firebase Admin**
- `FIREBASE_SERVICE_ACCOUNT_JSON`: the complete service-account JSON for the same Firebase project used by `firebase-applet-config.json`. Keep this value server-side only; never use a `VITE_` prefix.

**Optional integrations**
- `GEMINI_API_KEY`
- `GOOGLE_SAFE_BROWSING_API_KEY`
- `VIRUSTOTAL_API_KEY`

Payment secrets, if payment features are enabled, must also be server-side only:
- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `STRIPE_SECRET_KEY`

After setting variables, redeploy. Check `/api/health` for API availability. A healthy response does not by itself prove database, Firebase, or optional integrations are configured.

## Android
The Capacitor app ID is `com.zentrix.cybershield`. Build the web app first, then run:
```bash
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```
Use Android Studio to create a signed release APK/AAB. Do not ship a debug build as a public release.

## Local development
```bash
npm install
npm run dev
``

The Express development server listens on port 3000 by default.
