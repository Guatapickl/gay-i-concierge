/**
 * Fields the Profile page writes to `user_profiles/{uid}`.
 *
 * The page merges this payload into the existing document (`setDoc` with
 * `{ merge: true }`). `created_at` is deliberately absent so the account
 * creation time written at sign-up, or by scripts/backfill-user-profiles.ts,
 * survives every later save. Timestamps are ISO strings here; the caller runs
 * the result through `payloadOf` to store Firestore Timestamps.
 */
export type ProfileSaveInput = {
  userId: string;
  fullName: string;
  betaOptIn: boolean;
  /** Private convenience copy of the sign-in email; rules hide it from other members. */
  email: string | null;
  updatedAt: string;
} & (
  | { workingOn: string; tools: string; links: string }
  | { experienceLevel: string; interests: string[] }
);

export function profileSavePayload(input: ProfileSaveInput) {
  // Only write fields supplied by the editor. Existing experience and
  // interest data survives a merge from the simplified profile.
  const details = 'workingOn' in input
    ? { working_on: input.workingOn, tools: input.tools, links: input.links }
    : { experience_level: input.experienceLevel, interests: input.interests };
  return {
    id: input.userId,
    full_name: input.fullName.trim() || null,
    beta_opt_in: input.betaOptIn,
    ...details,
    email: input.email,
    updated_at: input.updatedAt,
  };
}
