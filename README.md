**English** · [Türkçe](README.tr.md)

# Pırıl (Sparkle) · cleaning marketplace

A marketplace that connects people who want their home or office cleaned with independent cleaners.
The customer "hangs a request on the door", approved cleaners in that district send offers, the customer picks one and pays.
The payment is held **in escrow** until the job is done and the customer approves it; then the cleaner receives the net amount
and the platform keeps its commission. The interface is in Turkish.

<p align="center"><img src="media/ana-sayfa.png" alt="Pırıl home page: a cleaning request card shaped like a door hanger" width="900"></p>

## Run it

- macOS: double-click `Pırıl.command` → http://127.0.0.1:8782
- Manually: `npm install` → `npm run demo` (sample data) → `npm run dev`

Demo accounts (password for all: `deneme1234`):

| Role | E-mail |
|---|---|
| Admin | yonetim@piril.test |
| Customer | ayse@piril.test, mert@piril.test, zeynep@piril.test |
| Cleaner | fatma@piril.test, hasan@piril.test, elif@piril.test, gulsum@piril.test (approved) · burak@piril.test (pending) · deniz@piril.test (rejected) |

`npm run demo` **deletes** the database and rebuilds it.

## Flow

1. The **customer** opens a request: service type, rooms/m², date and time, duration, district, address, checklist of tasks.
2. The **cleaner** fills in a profile (intro, hourly rate, services, districts); the **admin** approves it.
3. Approved cleaners send offers on open requests in their districts and services (and can update or withdraw them).
4. The customer compares offers by ratings and completed jobs, picks one and pays → the money goes into escrow, other offers close,
   the address is revealed to the cleaner. **Phone numbers are never shown to the other side**; only the Pırıl team sees them.
5. After the start time the cleaner marks the job done. The customer approves it or reports a problem;
   with no answer in 48 hours the payment is released automatically.
6. For a disputed job the admin decides: pay the cleaner or refund the customer.
7. After approval both sides rate each other: the customer rates care, punctuality and communication.

Cancelling: an open request any time; an assigned job with a full refund until 24 hours before the start.
Later than that a **late-cancellation fee** (30% by default, adjustable by the admin) is kept and the rest refunded;
the fee goes to the cleaner minus commission. The customer has to see the fee and tick a box before cancelling.

### More features

- **Chat:** one thread per customer–cleaner pair (opens once there is an offer or a plan). Phone numbers, e-mails, IBANs,
  links, @handles, messaging-app names (also with Turkish suffixes, e.g. "whatsapptan"), numbers written in words or
  split across messages reach the other side as `[gizlendi]` (hidden); the original text is visible only to the admin and the chat is flagged.
- **Regular cleaning:** after an approved job the customer proposes a weekly / every two weeks / every four weeks plan and
  the cleaner accepts. Visits are created a week ahead with the payment held in escrow; a clashing visit is skipped.
  Pause / resume / end.
- **Photos:** before/after photos from the cleaner (up to 6), photos on problem reports and reviews from the customer (up to 4).
  Rotated, resized to 1600 px and stripped of EXIF (including location) on the server. Job photos are visible only to the
  two parties and the admin; review photos are public on the cleaner's page.
- **Notifications:** in-site bell with a counter (offers, acceptance, job done, approval, problems, messages, plans, payouts, 24-hour reminder).
- **Instant booking:** cleaners set weekly hours and switch on instant booking; customers see who is free at that time at list price
  (hourly rate × duration) and book without waiting for offers. A cleaner cannot get two jobs less than 60 minutes apart.
- **Cleaner payouts:** cleaners enter their IBAN (Turkish format, checksum validated). The admin sees the amounts due,
  sends the bank transfer and records it; the related earnings are linked to that payout. It is a ledger; it does not move money.
- Light and dark themes, phone layout with a bottom tab bar.

## Technical

- Astro 7 (server-side, `@astrojs/node`) + TypeScript, SQLite database (`node:sqlite`, `veri/piril.db`).
- Business rules in `src/lib/pazar.ts`, chat `sohbet.ts`, plans `plan.ts`, photos `foto.ts`, payouts `hakedis.ts`, admin `yonetim.ts`;
  schema `db/sema.sql`, migrations `db/gocler/NNN-*.sql` applied in order (`PRAGMA user_version`).
- Scheduled work (48-hour auto-approval, plan visits, reminders) runs at most once a minute when requests arrive.
- Money is stored as integer kuruş; the commission rate is frozen on the payment row at payment time.
- Passwords with scrypt; the session cookie holds a random key, the database only its hash. Cross-site form posts get 403.
- Every state change runs inside a write lock with an "only if still in this state" condition (no double payment or approval).
- Tests: `npm test` (17 business-rule tests), type check: `npm run check`.

## Before going live

- **Payments are in test mode.** Real money needs a payment provider that supports the marketplace (sub-merchant) model
  (e.g. iyzico, PayTR); card data should never touch this server.
- No e-mail/SMS verification, password reset or e-mail/push notifications (notifications are in-site only).
- Cleaner payouts are manual; in production they should use the provider's sub-merchant settlement.
- Chat masking is rule-based and a determined user can still get around it; the admin should review flagged chats.
- Terms of use and the KVKK (Turkish data protection) notice still have to be written.
- Cleaner identity / background checks are a manual admin step for now.
- `npm run build` → `npm start` (run behind HTTPS).
