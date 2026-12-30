# M-Pesa setup, easy version

Customers pay Business (KES 500 a year) with M-Pesa through PayHero. They enter their number, get a PIN prompt, and the plan unlocks automatically once PayHero confirms the payment.

## 1. Set up PayHero
1. Sign up at app.payhero.co.ke and verify your account.
2. Add a payment channel for your **M-Pesa Paybill or Till**. Not a card or bank channel.
3. Copy the API username, API password and the channel ID.
4. In Cloudflare, open the `switchflow-ai` Worker > Settings > Variables and Secrets, and add:
   - `PAYHERO_USERNAME` (Secret)
   - `PAYHERO_PASSWORD` (Secret)
   - `PAYHERO_CHANNEL_ID` (Text)

## 2. Upload the code
Paste the new `worker.js` into Cloudflare and click **Deploy**. Then run `firebase deploy` for the site.

## 3. Check it
Open https://switchflow-ai.jagn06921.workers.dev/. You should see `"ready": true` under `payhero`. If something is listed under `missing`, add it and deploy again.

## Test it
Pay with your own Safaricom number. You should get a PIN prompt, and the plan should unlock after you enter your PIN. If it doesn't, tap **Restore**.

Note: the Android app uses Google Play billing and shows only that option. M-Pesa is for the website.
