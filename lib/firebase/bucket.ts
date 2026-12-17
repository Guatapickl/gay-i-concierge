/**
 * The Cloud Storage bucket that holds Show and tell pictures. No SDK imports,
 * so the browser and the server name the same bucket.
 *
 * NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET wins when set. Otherwise the project's
 * default bucket (gayiclub.firebasestorage.app, from apphosting.yaml's
 * NEXT_PUBLIC_FIREBASE_PROJECT_ID): "All default Cloud Storage for
 * Firebase buckets created after September 2024 have the name format of
 * PROJECT_ID.firebasestorage.app" (Cloud Storage for Firebase FAQ,
 * firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024).
 */
export function storageBucketName(): string {
  const explicit = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim();
  if (explicit) return explicit;
  return `${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? ''}.firebasestorage.app`;
}
