# Can CloudKit JS read a mirrored library?

**Wait.** [Web #66](https://github.com/ZsomborRajki/OpenHikesWeb/issues/66)
remains open. Private zone access, real route decoding, the effect of Advanced
Data Protection (ADP) and cold load time are all **untested**. Synthetic
results cannot answer them. Keep this page outside the site and any deployment.
The separate [Drive check](https://github.com/ZsomborRajki/OpenHikesWeb/issues/35)
remains a prerequisite for a web library.

## Offline check

Run `npx vitest run scripts/icloud`. The doubles simulate a 301-hike library,
paginated across two zones, and denied or partial access. They never sign in or
load Apple's SDK. No account, registration or device is needed for this step.

The 166-byte sample in `reader.test.ts` came from a fresh local SwiftData
store on macOS 27.3 with Swift 6.4.4. To reproduce it, use the
`v1.8.1-1` OpenHikes `RouteCoordinate` and its three enums from
`HikeSupportingTypes.swift` in a minimal `@Model` named `Hike` with
`@Attribute(.externalStorage) var route: [RouteCoordinate] = []`. The stored
fields and enum cases match all `v1.8.0` tags and `v2.0.0-1`. Set
`cloudKitDatabase: .none`, save the two points shown in the sample
(timestamp in seconds since Apple’s reference date) and read `ZROUTE` from
`ZHIKE` in that disposable SQLite file. The UTF-8 JSON matched the decoded
`JSONEncoder` array. Key order can vary. Both delivery paths are simulated.
Apple sign-in, iOS storage, CloudKit mirroring, asset access and ADP remain
unverified.

## Manual test only

1. Obtain permission from the app's developer team and a **dedicated**
   [CloudKit JS API token](https://developer.apple.com/documentation/cloudkitjs/cloudkit.containerconfig)
   for the development environment of `iCloud.tappium.com.OpenHikes`,
   restricted to the exact page origin `http://localhost:8766`. Follow Apple's
   [token setup](https://developer.apple.com/documentation/cloudkit/obtaining-an-api-token-for-an-icloud-container)
   under Settings → Tokens & Keys → New API Token. Keep the default
   CloudKit JS sign-in callback for the SDK popup. This page has no custom
   callback handler. If registration or development access is unavailable,
   stop. Never use a Worker credential, server key or production
   build. There is no registration or provisioning step in this script.
2. Use a disposable Apple Account on a dedicated test iPhone with two-factor
   authentication, a passcode, iCloud sync, access to the development
   container and a signed Xcode development build. Prepare only synthetic
   hikes through the iOS app, with sync complete before testing. Include
   short and long lines of at least two points, timed and untimed. Aim for
   300 hikes. Note expected counts and verify both representations in the
   development schema with the team. No other device should change the
   library during a run. Never edit SwiftData records in CloudKit.
3. Build from the repository root and serve only the temporary directory.

   ```sh
   site=$(mktemp -d) &&
   node_modules/.bin/tsc --ignoreConfig --strict --target es2022 --module esnext --rewriteRelativeImportExtensions --skipLibCheck --outDir "$site" scripts/icloud/browser.ts &&
   cp scripts/icloud/index.html "$site/" &&
   python3 -m http.server 8766 --bind 127.0.0.1 --directory "$site"
   ```

4. In a clean temporary desktop browser profile, open http://localhost:8766.
   Enter the dedicated token in the page only, allow the Apple sign-in popup
   and authenticate the disposable account with its trusted device. Decline
   password saving and never capture logs, URLs, screenshots or traces.
   The [Apple SDK](https://cdn.apple-cloudkit.com/ck/2/cloudkit.js) handles
   authentication with session persistence off. If sign-in stalls or fails,
   record that stage and stop. Check the account before choosing **Read
   disposable library once**. The page asks the private database for
   [zones](https://developer.apple.com/documentation/cloudkitjs/cloudkit.database/fetchallrecordzones)
   first and [queries](https://developer.apple.com/documentation/cloudkitjs/cloudkit.database/performquery)
   only `CD_Hike` in each returned zone. It requests no photos and makes
   no library writes.
5. Run three cold trials with ADP off in fresh profiles, then repeat with
   ADP enabled **only on the disposable account**, if eligible under
   [Apple's requirements](https://support.apple.com/en-gb/108756). Arrange
   a recovery method and compatible trusted devices first. Note web access
   settings and approval prompts in each case. Leave protections in place.
   A failed query alone cannot establish ADP as the cause.
6. After each run, sign out, close and discard the profile even on failure.
   Stop the server after testing and have the team revoke the test token.

## Evidence for the issue

Report only UTC date, OS/browser and app builds, network type and the
following for each ADP state. Never include identifiers or payloads.

- Did sign-in and zone listing succeed? Record zones read versus listed,
  page count, expected versus observed hike count and any failed stage.
  An empty zone list means the lookup succeeded but returned no zones.
  A partial scan or empty library is inconclusive. Distinguish an SDK or
  transport failure from a malformed response (`shape`) or inconsistent
  pagination (`cursor`). Only selected CloudKit codes appear. Access denial
  differs from a rejected query (`BAD_REQUEST`), which alone cannot establish
  a missing index. A confirmed index error is a
  blocker to investigate, never permission to add an index.
- Record decoded versus found for both inline and asset routes, missing or
  ambiguous records and invalid numeric fields. Distance is required,
  duration optional. The
  [mirrored schema](https://github.com/ZsomborRajki/OpenHikes/blob/655b33a/OpenHikesData/Tests/OpenHikesDataTests/Sync/MirroredCloudKitSchema.swift)
  and [external fields](https://github.com/ZsomborRajki/OpenHikes/blob/655b33a/OPERATIONS.md)
  establish field names only. The probe tests Base64 inline bytes or a direct
  HTTPS asset GET on a subdomain of `icloud.com` or the exact host
  `cvws.icloud-content.com` for UTF-8 JSON arrays of valid
  latitude/longitude pairs. A binary plist signature, unknown format,
  rejected URL (`unsupportedOrigin`), HTTP error (`http`), route over the
  probe's 16 MiB limit (`tooLarge`) or browser failure (`networkOrCors`)
  needs investigation. Private asset downloads and CORS remain unverified.
  The browser may report redirects as network failures. Require
  both forms decoded, no anomalies and complete matching counts before
  recommending further work. This checks shapes, not accuracy of totals.
- Compare failures or approvals with and without ADP on the same fixtures.
- Report each cold trial and median milliseconds to list zones, receive the
  first query page and finish all pages including serial asset reads. Each
  starts at the read button and excludes sign-in. Keep incomplete runs
  separate. Decide whether to proceed, wait or drop the idea with the team
  based on reproducibility, compatibility and acceptable load time.
