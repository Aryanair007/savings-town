# Savings Town (Savings Jar) — 3D Daily Savings PWA

A mobile-first Progressive Web App (PWA) for tracking daily savings in **Indian rupees (`₹`)**, growing an animated isometric 3D **Savings Town**, completing the **365 Days Saving Challenge (`₹66,795`)**, and saving together with friends in private groups.

**Live App:** [https://savings-jar-eight.vercel.app](https://savings-jar-eight.vercel.app)

Built with **HTML, CSS, JavaScript (ES Modules)**, **Firebase Spark Plan (Auth + Firestore)**, and **Vercel Hobby** — **100% free with no credit card required**.

---

## Visual Design

- **Dark Concrete Grey + Neon Electric Lime + Isometric 3D Architecture**:
  - Concrete studio background `#BFC0BE` / `#A9AAA8`, dimensional card surfaces `#D8D9D6` with `#E7E8E5` highlights, primary text `#202120`, secondary text `#626461`, dark charcoal navigation `#252625`, neon electric lime `#B8F500` / `#D0FF28` with controlled ambient glow.
- **Animated Isometric 3D Town Diorama (SVG)**:
  - Floating square concrete platform with thick retaining walls, lime rim trim, cross-roads, central plaza with a **glowing miniature fountain**, architectural **stairs**, pulsing illuminated windows, soft clouds, **floating 3D neon-lime `₹` coins**, and a **glowing lime waterfall** cascading over the front edge.
  - Progressive buildings grow taller as you save (`> ₹0`, `> ₹1,000`, `> ₹3,000`, `> ₹6,000`) and each saving entry plants a sculpted lime tree (**maximum 8**).
  - Lightweight animations automatically respect `prefers-reduced-motion`.

---

## Features

- **Authentication**: Email/password sign up (name, email, phone, privacy notice consent modal), login, password reset, profile editing, and **Delete my account** (removes entries, group memberships, own messages, profile, and Auth account).
- **Home**:
  - Stacked **`SAVINGS TOWN.`** editorial wordmark, quick `365` shortcut, Admin badge (admin UID only), and circular profile button with neon-lime ring.
  - Daily reminder card featuring a 3D grey piggy bank + floating lime coin (*"You haven't saved today!"*).
  - Total savings balance with ambient lime glow, real monthly growth indicator, and `x/8` tree progress indicator.
  - **`SAVE TODAY ↗`** primary CTA, one-tap **`+₹50` / `+₹100` / `+₹500`** quick-save chips with **Undo**, custom entry & withdrawal form (balance never goes below `₹0`), goal progress, and **HISTORY. / GROUPS.** cards.
- **365 Days Saving Challenge (`₹66,795` target)**:
  - 4 summary cards: **Total saved**, **Days completed (`x/365`)**, **Boxes remaining**, **Amount remaining** (starts at `₹66,795`).
  - Progress bar with percentage.
  - **5-per-row grid (`₹1` to `₹365`)** — tap any box in any order, confirm `"Save ₹X today?"`, box disappears and adds to your savings with today's date.
  - **View saved amounts** modal with dates and **Undo** to restore a box to the grid.
  - Challenge entries in **History** are marked with a `365` badge and **cannot be edited separately** (Undo only) so totals always stay in sync.
  - **Restart** resets active boxes while keeping past savings history intact.
  - Persisted per user inside Firestore (`users/{uid}.challenge365`) with duplicate-box protection via `runTransaction`.
- **History & Analytics**: Entries grouped by date, add/edit/delete (for regular entries), 6-month SVG bar chart with electric-lime best-month highlight, current streak, and longest streak.
- **Groups**: Create group, join by 8-character invite code, leave group, member leaderboard sharing **only name and total saved** (never email, phone, or entries), and real-time group text chat.
- **Free Daily Reminders**:
  - In-app reminder banner + optional open-tab time/time-zone check.
  - **Add-to-Calendar** for true closed-app phone alerts at **₹0**: one-tap **`.ics` download** (iPhone, Android, Outlook) and **Google Calendar** recurring daily event link.
- **Admin Console (UID-locked)**: Total users, combined savings, searchable user list (name, email, phone, total, saving count), and per-user entries viewer — enforced server-side in `firestore.rules`.

---

## What Was Skipped (To Stay 100% Free)

1. **Firebase Cloud Functions + Cloud Scheduler** *(background push notifications when the app is closed)* — requires Firebase **Blaze** plan with a card on file. Replaced with free in-app banner, open-tab reminders, and **Add-to-Calendar (`.ics` / Google Calendar)** daily phone alerts.
2. **Custom Domain & Vercel Pro** — using the free `*.vercel.app` HTTPS URL on **Vercel Hobby**.

---

## Privacy & Security

- Strict `firestore.rules` block users from reading another user's email, phone, or entries (admin UID excepted).
- Invite codes allow exact lookup (`get`) only — no listing for non-admins.
- Only group members can read group totals and chat.
- No service account keys or server secrets exist anywhere in this repository. (`firebase-config.js` contains only public Firebase web client identifiers.)

---

## Local Setup & Tests

This is a zero-build static ES-module PWA. Serve the folder locally with any static server:

```bash
python -m http.server 8080 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8080`.

### Run Automated Tests

```bash
node tests/test-logic.mjs
node tests/test-two-accounts.mjs
```

- `tests/test-logic.mjs` covers INR `en-IN` formatting, Savings Town building thresholds & 8-tree cap, SVG rendering, non-negative balance, streaks, monthly chart/best month, goal math, timezone reminders, invite codes, `.ics` / Google Calendar URLs, and 365 Days Saving Challenge math.
- `tests/test-two-accounts.mjs` simulates two accounts, an outsider, and the admin against a strict mirror of `firestore.rules`.

---

## Deploy Your Own Instance (Free Tier)

1. Create a **Firebase** project on the **Spark (Free)** plan → enable **Authentication (Email/Password)** and **Firestore Database (Production mode)**.
2. Copy [`firebase-config.example.js`](./firebase-config.example.js) to `firebase-config.js` and fill in your public Web App config (gitignored so your project config stays out of GitHub).
3. Copy [`firestore.rules.example`](./firestore.rules.example) to `firestore.rules` and [`.firebaserc.example`](./.firebaserc.example) to `.firebaserc`, filling in your Project ID and Admin User UID.
4. Deploy to **Vercel Hobby** (Framework: **Other**, empty build/output command) and add your `*.vercel.app` domain under **Firebase Auth → Settings → Authorized domains**.
5. Publish `firestore.rules` via Firebase Console (**Firestore Database → Rules**) or `firebase deploy --only firestore:rules`.

---

## Project Structure

```text
savings-jar/
├── index.html                  # App shell & dark charcoal bottom nav pill
├── styles.css                  # Concrete-grey & neon-lime 3D design system
├── firebase-config.example.js  # Template for gitignored firebase-config.js
├── firestore.rules.example     # Template for gitignored firestore.rules
├── .firebaserc.example         # Template for gitignored .firebaserc
├── manifest.webmanifest        # PWA install manifest
├── sw.js                       # Network-first offline app-shell service worker
├── vercel.json                 # Security headers & cache rules
├── .vercelignore               # Excludes tests, rules & docs from public site
├── firebase.json               # Firebase rules & indexes config
├── firestore.indexes.json      # Firestore indexes
├── icons/                      # SVG & PNG PWA icons (192, 512, maskable)
├── js/
│   ├── firebase-client.js      # Firebase v11 modular SDK init
│   ├── utils.js                # INR, town, goal, streak, ICS & 365-day logic
│   ├── town-svg.js             # 3D island, fountain, waterfall, coins & icons
│   ├── chart-svg.js            # Monthly SVG bar chart
│   ├── auth.js                 # Sign up, login, reset, profile, delete account
│   ├── savings.js              # Atomic savings/withdrawal transactions & goals
│   ├── challenge.js            # Atomic 365 Days Saving Challenge transactions
│   ├── groups.js               # Invite codes, member totals, group chat
│   ├── admin.js                # Admin-only users & entries viewer
│   ├── notifications.js        # Free reminders + .ics / Google Calendar export
│   └── app.js                  # UI views, modals & routing
└── tests/
    ├── test-logic.mjs          # Core unit tests
    ├── test-two-accounts.mjs   # Two-account, outsider, privacy & admin tests
    └── generate-icons.py       # Pure-Python PWA icon generator
```
