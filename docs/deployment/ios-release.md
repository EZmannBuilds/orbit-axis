# Releasing the iPhone app

Orbit Axis ships to iPhone as a Capacitor shell (`ios/App`) around the same
`public/` front end the website serves. The app is **free on iOS**: it sells
nothing and links to no web purchase (Apple guideline 3.1.1). Purchase and
billing rows are hidden whenever `isNativeApp()` is true.

## What is already in the repository

| Requirement | Where |
|---|---|
| Privacy manifest (no tracking, no required-reason APIs) | `ios/App/App/PrivacyInfo.xcprivacy` |
| Export compliance: HTTPS only, no custom encryption | `ITSAppUsesNonExemptEncryption = false` in `ios/App/App/Info.plist` |
| 1024 px app icon, no alpha | `ios/App/App/Assets.xcassets/AppIcon.appiconset` |
| In-app account deletion (guideline 5.1.1(v)) | You → Account → Delete account |
| Privacy Policy and Terms, including the App Store clause | `/privacy`, `/terms` |
| Legal pages open in the system browser, not the app's WebView | `externalPageUrl()` in `public/platform.js` |

## Building the app

The API origin is compiled in. **Confirm it with Erik first** (CLAUDE.md). As of
2026-12-08 it is `https://www.orbitaxis.app`. `orbit-axis-omega.vercel.app`
308-redirects there, and Capacitor's requests do not survive the redirect.

```bash
ORBIT_APP_API_BASE_URL=https://www.orbitaxis.app npm run app:config
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 npm run app:build
npm run app:config        # restore the inert web default; never commit a real origin
```

Then, to install on a paired phone:

```bash
xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Debug \
  -destination 'platform=iOS,id=<UDID>' -allowProvisioningUpdates \
  CURRENT_PROJECT_VERSION=<N> build
```

For TestFlight or the App Store, use Product → Archive in Xcode with the
**Release** configuration, then Distribute App → App Store Connect. Every
upload needs a higher build number than the last one.

## What only Erik can do

1. **Apple Developer Program.** It costs $99 a year and is required for
   TestFlight and the App Store. A free Apple ID can only install on your own
   phone, and that install expires after 7 days.
2. **The four legal values,** set in Vercel's Production environment variables:
   `ORBIT_LEGAL_ENTITY`, `ORBIT_SUPPORT_EMAIL`, `ORBIT_GOVERNING_JURISDICTION`
   and `ORBIT_MINIMUM_AGE`. Until they are set, the legal pages read
   "not yet published", and Apple will reject a Privacy Policy like that.
3. **App Store Connect → My Apps → New App.** Choose iOS, use the bundle ID
   `dev.orbitaxis.app`, the name "Orbit Axis", and set the price to Free.
4. **App Privacy questionnaire.** Answer it to match `PrivacyInfo.xcprivacy`:
   - Data used to track you: **No**.
   - Contact Info → Email Address: linked to the user, App Functionality.
   - Identifiers → User ID: linked, App Functionality.
   - User Content → Other User Content: linked, App Functionality.
   - Usage Data: **not collected.** `public/analytics.js` records nothing
     inside the app. If that ever changes, add Product Interaction
     (Analytics) here and in the manifest.
   - Keep **Apple's standard licence agreement (EULA)**. Don't upload the
     Terms as a custom EULA: a custom one must also give a mailing address and
     a phone number. Terms §19 already covers the clauses Apple wants.
5. **URLs.** The Privacy Policy URL is `https://www.orbitaxis.app/privacy` and
   the Support URL is `https://www.orbitaxis.app/support`.
6. **Age rating.** No mature content. Set the age to match `ORBIT_MINIMUM_AGE`.
7. **Review notes,** for the App Store only. Apple needs a working sign-in it can
   use. Create a dedicated review account yourself and type its details into
   App Store Connect. Never put them in the repository.

## Licence note (AGPL)

The app binary holds only `public/` (Erik's own AGPL code) and Capacitor (MIT).
Swiss Ephemeris and the engine run on the server and are not in the binary.
Apple's distribution terms clash with the AGPL only for code *someone else*
licensed under it. As the copyright holder of the app's own code, Erik can
distribute it through Apple. Keep it that way: never bundle a third party's
GPL or AGPL code into the iOS target without checking first.

## Two people you know: use TestFlight

For a handful of friends, **TestFlight is the release.** There is no public
listing, no screenshots and no marketing text.

- **Internal testers** install with no Apple review at all. Each one must be
  added as a user on your App Store Connect team; the Customer Support role is
  enough.
- **External testers** are invited by email or a public link. The first build
  goes through Beta App Review, which is usually about a day, and needs a
  Privacy Policy URL and test information.

Each tester installs Apple's TestFlight app and taps the invite. TestFlight
builds expire after 90 days, so upload a new one before then.

## Before a public App Store release, additionally

- Screenshots for 6.9" and 6.5" iPhones, a description, keywords and a
  support URL.
- Full App Review, usually 1–2 days. Watch especially for 4.2 (minimum
  functionality: the app must feel native, not like a website in a frame),
  5.1.1 (data and account deletion) and 3.1.1 (no purchases outside Apple).
