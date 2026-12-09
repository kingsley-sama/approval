/**
 * API Route: Share Comment Retract
 *
 * Lets a reviewer using a share link take back a comment or reply they wrote
 * themselves. Author identity is established by matching the supplied
 * `userName` against the comment's stored `user_name`, the same rule the edit
 * and attachment routes use.
 *
 * This is not a delete — see lib/comment-retraction.ts. The row stays and only
 * its status moves to 'deleted', so migration 024's guarantee that a
 * customer's words are never destroyed still holds.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { validateShareToken } from '@/app/actions/share-links';
import { shareCoversThread } from '@/lib/share-access';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { checkRateLimit } from '@/lib/rate-limit';
import { retractOwnComment } from '@/lib/comment-retraction';

const RetractSchema = z.object({
  token: z.string().min(1),
  commentId: z.string().min(1),
  userName: z.string().trim().min(1).max(150),
});

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!checkRateLimit(`share-comment-retract:${ip}`, 60_000, 20)) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please try again later.' },
        { status: 429 },
      );
    }

    const parsed = RetractSchema.parse(await request.json());

    const { success, shareLink, error } = await validateShareToken(parsed.token);
    if (!success || !shareLink) {
      return NextResponse.json(
        { success: false, error: error || 'Invalid share link' },
        { status: 403 },
      );
    }
    if (shareLink.permissions === 'view') {
      return NextResponse.json(
        { success: false, error: 'You do not have permission to change comments' },
        { status: 403 },
      );
    }

    const result = await retractOwnComment({
      supabase,
      table: 'markup_comments',
      commentId: parsed.commentId,
      userName: parsed.userName,
      // A reply carries no thread of its own; resolve through its parent.
      verifyAccess: async row => {
        let threadId: string | null = row.thread_id ?? null;
        if (!threadId && row.parent_comment_id) {
          const { data: parent } = await supabase
            .from('markup_comments')
            .select('thread_id')
            .eq('id', row.parent_comment_id)
            .maybeSingle();
          threadId = (parent as { thread_id: string } | null)?.thread_id ?? null;
        }
        if (!threadId) return false;

        const { data: thread } = await supabase
          .from('markup_threads')
          .select('id, project_id')
          .eq('id', threadId)
          .maybeSingle();
        const t = thread as { id: string; project_id: string } | null;
        if (!t) return false;

        return shareCoversThread(shareLink, t.id, t.project_id);
      },
    });

    if (!result.ok) {
      return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    }

    return NextResponse.json({ success: true, commentId: parsed.commentId });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: 'Invalid input data' }, { status: 400 });
    }
    console.error('Share comment retract error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
