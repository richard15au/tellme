# TellMe

Your own price-drop alert app for Android. Share a product from any Australian store, set a target price or % off, and TellMe notifies you when it's reached.

## What it does

- **Share to add:** in a store's app or website, tap **Share → TellMe**. Or copy the link and tap **+ Add item** (it picks up the copied link).
- **Your target:** "% off" (from the price when you added it) or "at or below $X".
- **Automatic checks:** every 6, 12 or 24 hours in the background (Settings). Pull down on the list to check straight away.
- **Alerts:** one notification when the price reaches your target, another only if it drops even lower. When the price goes back up, the next sale alerts again.
- **History:** current, target and lowest-seen price, plus a price log for each item.

## Security and privacy

- Everything stays on your phone. There's no account, server, ads, analytics or tracking.
- It only contacts the product pages you add, and only over secure `https` links. Home-network addresses, bare IP addresses, links with login details and unsafe redirects are refused.
- Optional **fingerprint / face / PIN lock** (Settings). It re-locks after 30 seconds in the background.
- Android backup is turned off, so your list isn't copied to the cloud.
- Unneeded permissions (camera, microphone, location, contacts, storage, overlays) are explicitly blocked. It uses only internet, notifications, biometrics and background work.
- It reads prices from the public product data stores publish for search engines. It doesn't use any store's private API.

## Install it on your Android phone (free)

You need a computer for the one-time build. The build itself runs in Expo's cloud, so you don't need Android Studio.

1. Install **Node.js LTS** from https://nodejs.org
2. Unzip this folder, open a terminal in it, and run:
   ```
   npm install
   ```
3. Create a free account at https://expo.dev, then run:
   ```
   npx eas-cli@latest login
   npm run build:apk
   ```
   Answer **Yes** when it asks to create the project and to generate an Android keystore. The build takes about 10–20 minutes on the free plan.
4. When it finishes, open the link it prints (or scan the QR code) **on your phone**, download the `.apk`, and install it. Android will ask you to allow installs from your browser the first time.
5. Open TellMe and allow notifications. In Settings, tap **Send a test notification**.
6. Recommended: in your phone's **Settings → Apps → TellMe → Battery**, choose **Unrestricted** so background checks aren't delayed.

## Which stores work?

Any store whose product pages publish standard product data (most do). If a store can't be read, TellMe tells you when you add the item. You can still save it with the price you see, but it won't update automatically. Things that can get in the way:

- **Bot protection** (some sites block automatic checks; Coles and Woolworths are the most likely).
- **Prices set by your chosen store or postcode** (supermarkets): TellMe sees the website's default price, which may differ from yours.

## For tinkering

```
npm test           # price-reading and alert logic tests
npm run typecheck  # TypeScript check
```

- `src/logic/price.ts` reads prices from page HTML
- `src/logic/url.ts` checks links are safe and names stores
- `src/logic/items.ts` works out targets and when to alert
- `src/checker.ts` fetches pages and sends notifications
- `src/background.ts` runs the scheduled background checks
- `App.tsx` is the app screens

TellMe uses Expo SDK 58. Sharing, background checks and the lock need the built app, so they won't work in the Expo Go app.
