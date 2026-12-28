# SmartDine for Android

A Trusted Web Activity: the app opens https://smartdine-three.vercel.app full screen in the phone's own browser
engine. Changes to the site reach the app at once; a new app release is needed only for the name, icon, splash
or address.

- App id: `app.vercel.smartdine_three`. It cannot be changed after the first upload to Google Play.
- The address bar is hidden only while the site serves `public/.well-known/assetlinks.json` with this app's id and
  the SHA-256 fingerprint of the key that signed it.
- A new domain needs `app/build.gradle` and `asset_statements` in `res/values/values.xml` changed, then a new release.

## Signing key

`%USERPROFILE%\smartdine-android-key\` holds the key and its password, outside this repository. Back it up and never
commit it: without it, an installed app cannot be updated. Set `SMARTDINE_KEYSTORE_PROPERTIES` to use another place.

## Build

Needs JDK 17, Gradle 8.13 and the Android SDK (platform 36), with `JAVA_HOME` and `ANDROID_HOME` set.

    gradle assembleRelease bundleRelease

The APK (to install directly) and the AAB (for Google Play) are in `app/build/outputs/`.
Raise `versionCode` in `app/build.gradle` before each Play upload.

## Google Play

Play signs the app again with its own key. Copy that key's SHA-256 from Play Console (App signing) and add it to
`sha256_cert_fingerprints` in `assetlinks.json` next to the current one, or Play installs will show an address bar.
