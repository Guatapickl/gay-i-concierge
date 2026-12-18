/**
 * Neutral label for members whose profile has no `full_name` yet.
 *
 * Accounts get a basic `user_profiles/{uid}` document at sign-up (see
 * lib/firebase/userProfiles.ts) with `full_name` taken from the Auth display
 * name, or null when the account has none. Member surfaces must show this
 * label for a missing name; they never fall back to the email address.
 */
export const MISSING_NAME_LABEL = 'New member';

/** Use the same rule for provider suggestions, sign-in and profile edits. */
export function publicNameOf(displayName: unknown): string | null {
  const name = typeof displayName === 'string' ? displayName.trim() : '';
  if (!name || name.includes('@')) return null;
  return name;
}

/** The fallback label itself does not identify a member. */
export function chosenName(value: unknown): string | null {
  const name = publicNameOf(value);
  return name?.toLowerCase() === MISSING_NAME_LABEL.toLowerCase() ? null : name;
}

export function memberDisplayName(fullName: string | null | undefined): string {
  return publicNameOf(fullName) ?? MISSING_NAME_LABEL;
}
