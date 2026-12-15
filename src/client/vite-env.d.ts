interface ImportMetaEnv {
  /** Public `phc_` project key. Without it the build sends no analytics. */
  readonly VITE_POSTHOG_KEY?: string;
  /** `https://us.i.posthog.com` (default) or `https://eu.i.posthog.com`. */
  readonly VITE_POSTHOG_HOST?: string;
}
