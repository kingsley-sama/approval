/**
 * Who gets their attachments re-encoded, and who keeps the file they chose.
 *
 * Background (PM call, 23 Dec 2026): attachments were compressed for everyone,
 * which quietly degraded material we are contractually required to use. The
 * case Sonia raised: a customer sends a final render, it is attached to a
 * revision, and the supplier works from a 2560px JPEG of it instead of the
 * original.
 *
 * The rule agreed on that call:
 *
 *   - A customer's attachment is never compressed. Customers upload through a
 *     share link, they cannot create revisions, and they cannot be expected to
 *     judge whether a file needs full quality. Their uploads are the ones most
 *     likely to be the authoritative asset, so they always arrive intact.
 *
 *   - The team chooses. We know which of our own uploads matter, so the
 *     workspace carries a switch. It is remembered per browser, because the
 *     people who need full quality (brochure revisions) need it every time and
 *     should not have to remember a toggle on each comment.
 *
 * A prompt at upload time was considered and rejected: it puts the decision in
 * front of the person least able to answer it.
 */

/** Mirrors `comment_attachments.uploader_role` (migration 018). */
export type AttachmentUploader = 'team' | 'customer';

/** Where the team's full-quality choice is remembered. */
const FULL_QUALITY_PREF_KEY = 'annot8_attachment_full_quality';

/**
 * Should this attachment be re-encoded before upload?
 *
 * `teamPrefersFullQuality` is ignored for customers — their files are never
 * compressed, whatever the viewing browser happens to have remembered.
 */
export function shouldCompressAttachment(
  uploader: AttachmentUploader,
  teamPrefersFullQuality: boolean,
): boolean {
  if (uploader === 'customer') return false;
  return !teamPrefersFullQuality;
}

/**
 * The team's remembered choice. Defaults to compressing, which is what the tool
 * did before this setting existed, so nobody's storage bill changes until they
 * ask for it. localStorage can throw (Safari private mode, blocked storage), so
 * a failure reads as the default rather than breaking the upload.
 */
export function readFullQualityPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(FULL_QUALITY_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Remembers the team's choice. Silently does nothing if storage is unavailable. */
export function writeFullQualityPreference(fullQuality: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FULL_QUALITY_PREF_KEY, fullQuality ? 'true' : 'false');
  } catch {
    /* A browser that refuses storage still gets the choice for this session. */
  }
}
