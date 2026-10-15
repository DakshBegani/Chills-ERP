# Mobile App Testing

The mobile app is a Capacitor shell for the existing Next.js application.

## Local Testing

1. Start the web app:

   ```bash
   npm run dev -- --hostname 0.0.0.0
   ```

2. Build or sync the mobile shell with the URL your phone/emulator can reach:

   ```bash
   CAPACITOR_SERVER_URL=http://YOUR_LAN_IP:3000 npm run mobile:sync
   npx cap open android
   npx cap open ios
   ```

   Use `http://10.0.2.2:3000` for the Android emulator, `http://127.0.0.1:3000` for the iOS simulator, or your Mac LAN IP for a real phone on the same Wi-Fi.

## Automatic Web Updates

For production builds, set `CAPACITOR_SERVER_URL` to the deployed Chills ERP URL before syncing/building the native app. The installed app loads the web app from that URL, so pushed and deployed web code changes are available without reinstalling the mobile app.

Native changes, such as adding Capacitor plugins or changing app permissions, still require a new native build.

## Invoice SMS

The invoice screen includes a `Send SMS` action. Configure one provider before using it:

```bash
SMS_PROVIDER=twilio
TWILIO_ACCOUNT_SID=...
TWILIO_AUTH_TOKEN=...
TWILIO_FROM_NUMBER=...
```

or:

```bash
SMS_PROVIDER=msg91
MSG91_AUTH_KEY=...
MSG91_SENDER_ID=...
MSG91_ROUTE=4
MSG91_COUNTRY=91
```
