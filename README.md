# switchflow: M-Pesa payments through PayHero

Customers pay Business (KES 500 a year) with M-Pesa. They enter their number on the paywall, get a PIN prompt, and the plan unlocks once PayHero confirms the payment. The setup steps are in `SETUP-EASY.md`.

## Files
- `worker.js`: AI proxy and PayHero payments (`/payhero/initiate`, `/payhero/status`, `/payhero/callback`)
- `billing.js`: Google Play purchases for the Android app
- `index.html`: the app; the paywall is in the "PLANS" section
- `site-config.js`: company details used on the legal pages
- `firebase.json`: security headers (Content-Security-Policy)
- `firestore-chat.rules`: Firestore rules for chat, to paste into Firebase Console

## If something goes wrong
| Problem | Check |
|---|---|
| `"ready": false` on the check page | Fill in the names listed under `missing` |
| "PayHero couldn't send the prompt." | API credentials, channel ID, and the Worker logs |
| "Enter a valid Safaricom number." | Use a number such as 0712 345 678 |
| Paid but not unlocked | Tap **Restore**. Check the Worker logs |
| "Origin not allowed" | Add your site address to `EXTRA_ORIGINS` |

## Android app
Google Play billing is separate and uses `billing.js`.
