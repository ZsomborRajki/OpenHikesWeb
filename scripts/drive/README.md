# Does one Drive folder work across clients?

**Unknown.** This manual test is for [web #35](https://github.com/ZsomborRajki/OpenHikesWeb/issues/35)
and [Android #104](https://github.com/ZsomborRajki/OpenHikesAndroid/issues/104#issuecomment-7994430483).
Google documents [application data](https://developers.google.com/workspace/drive/api/guides/appdata)
per app. That alone cannot establish visibility across these two OAuth clients.
`npx vitest run scripts/drive` checks the wire protocol with synthetic replies only.

## Offline format check

All 43 synthetic files in `fixtures/` passed an offline JVM comparison.
The original ten have no places. The other 33 came from
[Android 236b7fa](https://github.com/ZsomborRajki/OpenHikesAndroid/commit/236b7fa47cbf1fd1b4ad5922b28dd80feb233432).
For the latest comparison we used that checkout with four files from
[`feat/google-drive-library-sync` at fb0e5ad](https://github.com/ZsomborRajki/OpenHikesAndroid/commit/fb0e5adeff837c02d6f898e2a078423f009529c7).
Only `DriveHike.kt` and `DriveHikeCodec.kt` of those four run in this
harness. The separate [Room check](#offline-deletion-check) exercises
`DriveLibrary.kt` and `DriveReconciler.kt` too. Neither check builds
the full Android revision.

The codec still calls the format 1 but rejects place-bearing records without
`version.places` marks. These checks cannot establish compatibility with
older folders. The JVM comparison used these `core/common` source digests.

| Source                    | SHA-256                                                            |
| ------------------------- | ------------------------------------------------------------------ |
| `DriveHike.kt`            | `7845b90e539e1ad9342fe7b30c8985306ef880934693b271c0bbd6a6839e6acc` |
| `DriveHikeCodec.kt`       | `911de67980da0b0f98173d531d3ecf342d4aad03a92f5b970cf7674704901fe8` |
| `LibraryArchiveCodec.kt`  | `73db642cd4c086944a11a2fd43a457dd8f68457c461e45fd99adabe21a301ece` |
| `LibraryArchiveFormat.kt` | `69a17b5d29c31ca6bef2a83b66136c03affee9ea416699ec95d5ca8bceb7de25` |

[Golden.kt](Golden.kt) generates the examples with Android’s `DriveHike`
and `DriveHikeCodec`. [The TypeScript replay](vectors.fixtures.ts) takes
the synthetic input hikes from those files and recomputes the versions,
fingerprints and merges with [vectors.ts](vectors.ts). It checks concurrent
edits, walk collisions, tombstones, auto-follow changes, a trimmed recording
with a new walk and place ordering. Both implementations try merges in
both orders and replay uploads. For example, “Fountain” hides “Cold spring”.
Deleting “Fountain” from a copy that never saw “Cold spring” reveals that
edit even after the two changes have been combined into one file. Deleting
the place from that combined file removes both.

The replay handles only the fields and numeric forms in these examples.
It assumes trusted fixtures of one hike. It cannot validate arbitrary
archives, test account reconciliation or exercise the Android sync client.

To repeat the reverse check, use a trusted Android checkout with matching
`:core:common:jar`, `:core:model:jar` and `:core:testing:jar` already built.
From this repository root, with Java 17+, Node 24+, Python 3 and the Gradle
dependency cache versions in [compare.py](compare.py), run

```sh
python3 scripts/drive/compare.py ../OpenHikesAndroid
```

This compiles the harness in a temporary directory, pipes the gzip records
from TypeScript to Kotlin, then checks that Android decodes both sets to
its own results. Append `--write-missing` to recreate missing fixtures
with Kotlin before comparing. The Android checkout is read only. A passing run proves
agreement on these examples only. It provides no evidence of Drive access,
key recovery or agreement on the [proposal](../../AGENTS.md#library-proposal-for-android-and-web).
Format 1 has no withdrawal keys. Before shipping, both clients need to
agree how deleting a hike stops its links across devices and how to resume
after a lost backup. The live test below still needs disposable clients
and accounts.

## Release blockers

**Place loss.** The passing tests reproduce a defect in the pinned draft.
Start with `spring`. One writer deletes the whole hike (`tombstone`).
Another renames the hike to “Ridge” and keeps the spring (`ridge`).
A third branch (`name`) changed the hike without ever seeing the spring.
Joining the deletion and rename keeps the spring (`retained`).

- Joining all three at once keeps the spring (`direct`).
- Joining `tombstone` with `name` first gives `compacted`. Its live clock
  now covers the spring’s write even though the live branch never saw
  it. Joining that result with `ridge` treats the spring as removed
  (`staged`). Both final clocks are identical.
- If both results reach the next reader, the spring is still lost.
  `Golden.kt` feeds Android’s `DriveHikeCodec.Reader` both Kotlin and
  TypeScript uploads, including the ancestor and repeats, in both orders.
  The reader keeps both distinct versions, `direct` and `staged`.
  `DriveHike.merge` returns `staged`, as does the TypeScript replay.

Keep sync disabled until Android fixes this and both clients pass a
regression requiring the spring and its mark to survive both groupings,
including reversed inputs, retries, a codec round trip and a later merge of
both results.

**Deletion and sharing.** The Room check below reproduced a missed deletion
callback and an unintended upload. We traced the effect on public links
through the source at `fb0e5ad`. The test creates no public link.

- `DriveLibrary.kt` records the incoming deletion but keeps a hike with
  local photos. This skips `effects.deleted` and therefore
  `links.onHikeDeleted` in `DriveLibraryChanges.kt`. A confirmed link can
  stay public even on the device holding its key. The foreground check in
  `HikeLinkRepository.kt` cannot identify it as orphaned while the hike
  remains. Even when the row disappears, withdrawal runs asynchronously.
  A completed Drive sync cannot confirm that a link has stopped.
- `DriveReconciler.kt` now records a digest of the retained copy. With a
  matching receipt, changing auto-follow and changing it back before
  syncing leaves the tombstone intact. The photo deletion case in
  `RoomDriveReconcilerTest.kt` expects this and checks that the deletion
  callback did not run. A lasting rename changes the digest. With the
  tombstone checkpoint still present, `record` can then call
  `DriveHike.changed` and sync a live descendant without explicit restore.
  Losing only the device checkpoint also leaves a path to publication.
  Keep the portable receipt and account, then rename the retained copy.
  When the remote tombstone matches the receipt, `recover` can use it
  as the ancestor of a live edit from a fresh writer. If Drive has no
  version of that hike, the same edit can start a new live history.

Before enabling sync, require an Android regression with a local photo,
a confirmed public link and its key, an incoming deletion and a lasting
rename. Repeat with the device checkpoint missing, both with and without
the remote tombstone. Verify the photo survives, withdrawal retries until the server
confirms the link has stopped, and the rename cannot republish the hike
without explicit restore. Restoring must leave the link stopped.

## Offline deletion check

[RoomDrivePhotoRetentionTest.kt](RoomDrivePhotoRetentionTest.kt) reproduces
the risk on three simulated phones. One deletes a synced hike. A second
has a local photo and keeps the hike after seeing that deletion. Its photo
row survives and its deletion callback never runs. A third, fresh phone
syncs after the second phone either leaves the hike alone or renames it.
Each phone uses Android’s own in-memory Room databases. The Drive files
and deletion callback are stand-ins.

| What the second phone still has before it syncs again | Unchanged on phone two | Renamed on phone two |
| ----------------------------------------------------- | ---------------------- | -------------------- |
| Device checkpoint and Drive tombstone                 | Absent on phone three  | Back on phone three  |
| Only the Drive tombstone                              | Absent on phone three  | Back on phone three  |
| Neither                                               | Absent on phone three  | Back on phone three  |

All six tests passed, **reproducing the bug**. The account and portable
receipt survive in every case. The 24 Android reconciler and 18 recovery
tests passed too. The files are synthetic. This says nothing about Google
account access, real photo bytes or withdrawal at the link server.

To repeat in a disposable copy, start with Android `236b7fa` and replace
these Kotlin sources with their `fb0e5ad` versions in the same locations.

- In `core/common`, use `DriveHike` and `DriveHikeCodec`.
- In `core/data`, use `DriveLibrary`, `DriveLibraryChanges`, `DriveReconciler`
  and `HikeLinkRepository`. Include the test sources `RoomDriveFixture`,
  `RoomDriveReconcilerTest` and `RoomDriveRecoveryTest`.
- In `core/database`, use `HikeRevisionDao` and `HikeRevisionEntity`.

Copy this test alongside `RoomDriveFixture.kt`. Use the Android project’s
SDK and cached dependencies. From that copy’s root, set `ROOM_JARS` to
the absolute path of a directory containing the cached instrumented Android
jars. Gradle’s offline flag covers its own dependencies. The init script
passes the separate offline settings to Robolectric in the test JVM.

```sh
test -d "${ROOM_JARS:?Set ROOM_JARS to the Android jar directory}" || exit 1
export ROOM_JARS
init_dir=$(mktemp -d) || exit 1
cat > "$init_dir/room-offline.gradle" <<'GROOVY'
allprojects {
    tasks.withType(org.gradle.api.tasks.testing.Test).configureEach {
        systemProperty 'robolectric.offline', 'true'
        systemProperty 'robolectric.dependency.dir', System.getenv('ROOM_JARS')
    }
}
GROOVY
./gradlew --offline -I "$init_dir/room-offline.gradle" \
    :core:data:testDebugUnitTest --tests '*RoomDrive*'
```

## Prepare a disposable test

1. In a **test** Google Cloud project P, enable Drive API, configure consent
   for test users A and B, and register **two distinct** clients. Use a Web
   application with both JavaScript origins `http://localhost` and
   `http://localhost:8765` and an Android
   application with the tester's exact application ID and debug signing SHA-1.
   Check both under the same project number in the console. Prepare a control
   Web client in another test project Q with both origins, Drive and A.
   Use only fresh accounts and projects with no real files or other grants.
2. On a Google Play device or emulator with only account A, install a scratch
   Kotlin Android app. Start with Android Studio's Empty Activity, replace
   its activity with [MainActivity.kt](MainActivity.kt), adjust the package,
   add the INTERNET manifest permission and
   `implementation("com.google.android.gms:play-services-auth:21.4.0")` to
   the app dependencies. Keep AndroidX Activity. Follow Google's
   [authorization setup](https://developer.android.com/identity/authorization).
   Keep the tester foregrounded, in one orientation, throughout each action.
3. From the web repository root build into an empty temporary directory.
   Never serve the checkout or publish these files.

   ```sh
   site=$(mktemp -d) &&
   node_modules/.bin/tsc --ignoreConfig --strict --target es2022 --module esnext --rewriteRelativeImportExtensions --skipLibCheck --outDir "$site" scripts/drive/browser.ts &&
   cp scripts/drive/index.html "$site/" &&
   python3 -m http.server 8765 --bind 127.0.0.1 --directory "$site"
   ```

Open http://localhost:8765 in a fresh browser profile with A. Enter P's public
Web client ID. This page loads [Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model).
Each action requests only `drive.appdata`. Both clients call Drive directly.
Never enter a secret, transfer a token, enable request logging, or save traces.
Use only these synthetic files. Keep the nonce and both returned file IDs
privately until cleanup. No screenshots of account or authorization screens.

## Run and record

1. **Web → Android.** On P/A choose Create web file once. Record the returned
   Drive ID W and fresh 32-digit hex nonce. Read web file on the same page
   and compare the ID to W. Transfer only the nonce and W to Android P/A.
   Choose Read web. Require success.
2. **Android → web.** With that nonce choose Create Android once. Record the
   returned ID D (distinct from W). Choose Read Android and compare to D.
   Enter D on the web page and Verify Android file. Test both directions even
   if one read fails. Never recreate the other writer's file.
3. Both reads require a complete exact-name list in `appDataFolder`, exactly
   one result with the original ID and exact downloaded bytes. For writer
   `web` or `android`, the file is `oh-probe-<nonce>-<writer>.txt` containing
   UTF-8 `openhikes-probe-v1:<writer>:<nonce>` without newline.
   A wrong ID or changed nonce must fail verification.
4. **Isolation.** While D still exists, in separate clean profiles enter
   the same nonce and D on P/B and Q/A. Choose Check Android file is
   inaccessible. Both must return an empty complete list **and** HTTP 404
   for the media. A denied grant or other error proves nothing. Recheck
   Verify Android file on P/A after the controls.
5. **Always clean up**, including after failure. On P/A use each writer's
   delete button with its own original ID and nonce. If an upload outcome
   was lost, recover the ID first with Read web file or Read Android on its
   writer. Compare against any recorded ID before deletion. Each deletion
   rechecks the list, ID and bytes, then requires HTTP 204. Stop on any
   mismatch or duplicate and report cleanup incomplete. Never bulk delete.
   Close the tabs, stop the server, uninstall the tester and revoke test grants.

Report UTC date, builds, project and account **aliases**, registration checks,
writer readbacks, both cross-reads (list, ID and bytes matched or failed),
controls and cleanup on both issues. Include the failed stage and HTTP status where
shown. Omit IDs and personal data. Only an
entire successful run counts as evidence. A failed or inconclusive check
keeps the library blocked. Repeat with a fresh nonce after resolving errors.
