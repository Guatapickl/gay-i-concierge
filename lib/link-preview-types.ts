/** A link's preview as the stream shows it. Shared by the preview API and the post card. */
export type LinkPreview = {
  /** The address that was previewed, as the server normalized it (https:// added when it was left off). */
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  /** Storage path of the club's own copy of the page's picture (link-previews/...), or null. */
  imagePath: string | null;
  /** The page's description of its picture, used as the picture's alt text. */
  imageAlt: string | null;
};

/** True when a preview has anything beyond the bare address to show. */
export function hasPreviewContent(preview: LinkPreview | null | undefined): preview is LinkPreview {
  return !!preview && !!(preview.title || preview.description || preview.imagePath);
}
