/**
 * Letting a client take back a comment they wrote.
 *
 * Migration 024 makes a customer's comment permanent: it cannot be edited or
 * deleted, because it is the record of what they asked for. Retraction is the
 * narrow exception to that — the author, and only the author, may take their
 * own comment out of view.
 *
 * It is not a delete. The row stays exactly as written and only its `status`
 * moves to 'deleted', which the database already allows (the update trigger
 * from 024 guards `content`, `author_role` and `drawing_data`, not `status`),
 * so no migration and no weakening of that trigger is involved. Every list
 * query filters the value out, and the row can be restored by hand.
 *
 * Replies written by other people are deliberately left untouched: retracting
 * a pin hides the thread from view, but it must not quietly delete the team's
 * own words.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export type CommentTable = 'markup_comments' | 'panorama_comments' | 'tour_comments';

export const RETRACT_NOT_FOUND = 'That comment no longer exists.';
export const RETRACT_NOT_YOURS = 'You can only remove a comment you wrote yourself.';
export const RETRACT_NOT_CUSTOMER =
  'That comment was written by the team and cannot be removed from here.';
export const RETRACT_NO_ACCESS = 'Access denied to this resource.';

/**
 * Confirm-dialog copy for a client removing their own comment or reply. Same
 * dialog the team gets for Delete, worded as "Remove" because it is one.
 */
export function removeOwnCommentConfirm(kind: 'comment' | 'reply' = 'comment') {
  return {
    title: `Remove your ${kind}?`,
    description:
      kind === 'comment'
        ? 'It will be taken out of this review and the team will no longer see it. You will not be able to bring it back yourself.'
        : 'It will be taken out of this conversation. You will not be able to bring it back yourself.',
    confirmText: 'Remove',
    cancelText: 'Cancel',
    destructive: true,
  };
}

/** Case-insensitive, whitespace-trimmed author match, empty never matching. */
export function isSameAuthor(stored: string | null | undefined, requester: string): boolean {
  const a = (stored ?? '').trim().toLowerCase();
  const b = (requester ?? '').trim().toLowerCase();
  return a.length > 0 && a === b;
}

export type RetractResult =
  | { ok: true; row: Record<string, any> }
  | { ok: false; status: number; error: string };

/**
 * Marks a customer-written comment as retracted.
 *
 * `verifyAccess` is where the caller proves the share token actually covers
 * this comment; it runs before anything is written.
 */
export async function retractOwnComment(opts: {
  supabase: SupabaseClient<any, any, any>;
  table: CommentTable;
  commentId: string;
  userName: string;
  verifyAccess?: (row: Record<string, any>) => boolean | Promise<boolean>;
}): Promise<RetractResult> {
  const { supabase, table, commentId, userName, verifyAccess } = opts;

  const { data } = await supabase.from(table).select('*').eq('id', commentId).maybeSingle();
  const row = data as Record<string, any> | null;
  if (!row || row.status === 'deleted') {
    return { ok: false, status: 404, error: RETRACT_NOT_FOUND };
  }

  // Only the client's own words are retractable here. A team comment has its
  // own authenticated delete and must not be reachable through a share token.
  if (row.author_role !== 'customer') {
    return { ok: false, status: 403, error: RETRACT_NOT_CUSTOMER };
  }

  if (!isSameAuthor(row.user_name, userName)) {
    return { ok: false, status: 403, error: RETRACT_NOT_YOURS };
  }

  if (verifyAccess && !(await verifyAccess(row))) {
    return { ok: false, status: 403, error: RETRACT_NO_ACCESS };
  }

  const { error } = await supabase
    .from(table)
    .update({ status: 'deleted', updated_at: new Date().toISOString() } as any)
    .eq('id', commentId);

  if (error) {
    return { ok: false, status: 500, error: error.message || 'Could not remove that comment.' };
  }

  return { ok: true, row };
}
