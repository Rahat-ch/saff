import Constants from "expo-constants";

/** Saff Dev (APP_VARIANT=dev, see app.config.ts) keeps every prayer's audio; the App Store app deletes it once analyzed. */
export const KEEP_RECORDINGS = Constants.expoConfig?.extra?.keepRecordings === true;
