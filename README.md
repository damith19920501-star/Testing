# OTA Commission & Booking Control Hub

A responsive hospitality agency dashboard for managing OTA bookings, double-booking overlap alerts, property onboarding, WhatsApp invoices, Google Sheets sync, and Google Calendar sync.

Runs completely **free** — no Google One, paid Google Workspace subscription, backend server, or database required.

## Free Hosting Options (Zero Google One Needed)

### 1. GitHub Pages (Auto-deploy included)
1. Push this repository to GitHub.
2. In your GitHub repository, open **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. The included workflow (`.github/workflows/deploy-pages.yml`) automatically builds and publishes the app for free.

### 2. Firebase Hosting (Free Spark Plan)
`firebase.json` and `.firebaserc` are preconfigured for `gen-lang-client-0083953458`:
```bash
npm install
npm run build
npx firebase-tools login
npx firebase-tools deploy --only hosting
```
Your site publishes free to `https://gen-lang-client-0083953458.web.app` (already an authorized Firebase Auth domain!).

### 3. Netlify / Vercel / Cloudflare Pages
Connect your GitHub repository using these settings:
- **Build command:** `npm run build`
- **Output directory:** `dist`

## Using Google Sync on Your Free Domain
- **Free Local Mode** works immediately with zero sign-in (browser storage, CSV/JSON export, and optional free Google Apps Script webhook).
- For **direct Google Sheets, Calendar & Firebase sync** on a custom host (GitHub Pages / Vercel / Netlify), add that domain under **Firebase Console → Authentication → Settings → Authorized domains**. (Firebase Hosting `.web.app` is authorized automatically.)
