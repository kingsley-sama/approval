/**
 * The shape the comment thread UI needs from whichever table a comment lives in.
 *
 * Image revisions, 360° panoramas and virtual tours each store comments in
 * their own table, but a reviewer sees the same thread panel on all three. The
 * panel takes its data layer as props typed against these aliases rather than
 * importing one surface's server actions, so a new surface reuses the UI by
 * passing its own loaders.
 */

export interface ThreadReply {
  id: string;
  user_name: string;
  content: string;
  created_at: string | null;
}

/** Fetch the replies on a comment, oldest first. */
export type LoadReplies = (commentId: string) => Promise<ThreadReply[]>;

/**
 * Post a reply. `projectId` is accepted for the surfaces that revalidate a
 * project path; loaders that derive it from the parent row may ignore it.
 */
export type SendReply = (
  commentId: string,
  content: string,
  author: string,
  projectId: string,
) => Promise<{ success: boolean; error?: string }>;
