// app.json is the App Store app. APP_VARIANT=dev builds "Saff Dev" instead: its own bundle id, so it installs next
// to the App Store app, and it keeps every prayer recording (for checking results, evals and training examples),
// readable in the Files app. The App Store app deletes the audio once the ayahs are found, as the privacy page says.
import type { ConfigContext, ExpoConfig } from "expo/config";

export const IS_DEV_VARIANT = process.env.APP_VARIANT === "dev";

// Added by Expo's template and libraries. Saff never draws over other apps, only writes to its own folder, and reads
// the Quran ID tokens without asking for a fingerprint. (The dev build keeps them: the dev menu may use the overlay.)
const UNUSED_ANDROID_PERMISSIONS = [
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.READ_EXTERNAL_STORAGE",
  "android.permission.WRITE_EXTERNAL_STORAGE",
  "android.permission.USE_BIOMETRIC",
  "android.permission.USE_FINGERPRINT",
];

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
  if (!IS_DEV_VARIANT) {
    return {
      ...base,
      android: { ...base.android, blockedPermissions: UNUSED_ANDROID_PERMISSIONS },
      extra: { ...base.extra, keepRecordings: false },
    };
  }
  return {
    ...base,
    name: "Saff Dev",
    // Not "saff": the App Store app's widget opens saff://pray. Quran ID sign-in still returns to saff://auth, which
    // the auth session catches itself, so it needs no registered scheme.
    scheme: "saff-dev",
    ios: {
      ...base.ios,
      bundleIdentifier: "com.rahatcodes.saff.dev",
      infoPlist: { ...base.ios?.infoPlist, UIFileSharingEnabled: true, LSSupportsOpeningDocumentsInPlace: true },
    },
    android: { ...base.android, package: "com.rahatcodes.saff.dev" },
    extra: { ...base.extra, keepRecordings: true },
  };
};
