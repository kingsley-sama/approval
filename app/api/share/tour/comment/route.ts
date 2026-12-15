/**
 * API Route: Virtual-tour share comments
 *
 * Lets share-link guests leave a comment at a point inside a shared tour, and
 * take back one they wrote. Mirrors /api/share/panorama/comment, with one extra
 * check: the scene being commented on must belong to the tour the token covers,
 * so a valid token for tour A cannot be used to write onto tour B.
 */

import { NextRequest, NextResponse } from 'next/server';
import { validateShareToken } from '@/app/actions/share-links';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import { checkRateLimit } from '@/lib/rate-limit';
import { z } from 'zod';
import { nanoid } from 'nanoid';
import { markCustomerAuthored } from '@/lib/comment-permissions';
import { retractOwnComment } from '@/lib/comment-retraction';

function clampPitch(v: number) { return Math.max(-90, Math.min(90, Number.isFinite(v) ? v : 0)); }
function clampYaw(v: number) { return Math.max(-180, Math.min(180, Number.isFinite(v) ? v : 0)); }
function clampHfov(v: number) { return Math.max(10, Math.min(150, Number.isFinite(v) ? v : 100)); }

const CommentSchema = z.object({
  token: z.string().min(1),
  sceneId: z.string().uuid(),
  userName: z.string().min(1).max(150),
  content: z.string().min(1).max(5000),
  pitch: z.coerce.number().transform(clampPitch),
  yaw: z.coerce.number().transform(clampYaw),
  hfov: z.coerce.number().transform(clampHfov).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!checkRateLimit(`share-tour-comment:${ip}`, 60_000, 10)) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please try again later.' },
        { status: 429 },
      );
    }

    const validated = CommentSchema.parse(await request.json());

    const { success, shareLink, error } = await validateShareToken(validated.token);
    if (!success || !shareLink) {
      return NextResponse.json({ success: false, error: error || 'Invalid share link' }, { status: 403 });
    }
    if (shareLink.resourceType !== 'tour_project') {
      return NextResponse.json({ success: false, error: 'Not a tour share link' }, { status: 403 });
    }
    if (shareLink.permissions === 'view') {
      return NextResponse.json({ success: false, error: 'You do not have permission to comment' }, { status: 403 });
    }

    // The scene has to belong to the tour this token was issued for.
    const { data: scene, error: sceneError } = await supabase
      .from('tour_scenes')
      .select('id, tour_project_id')
      .eq('id', validated.sceneId)
      .single();

    if (sceneError || !scene) {
      return NextResponse.json({ success: false, error: 'Tour scene not found' }, { status: 404 });
    }
    if ((scene as { tour_project_id: string }).tour_project_id !== shareLink.resourceId) {
      return NextResponse.json({ success: false, error: 'Access denied to this resource' }, { status: 403 });
    }

    // Pin numbers run across the whole tour, not per scene — the team quotes
    // "point 7" to the client and it has to mean one thing.
    const { count } = await supabase
      .from('tour_comments')
      .select('*', { count: 'exact', head: true })
      .eq('tour_project_id', shareLink.resourceId)
      .neq('status', 'deleted')
      .neq('type', 'reply');
    const nextNumber = (count ?? 0) + 1;

    const { data, error: insertError } = await supabase
      .from('tour_comments')
      .insert({
        id: nanoid(),
        tour_project_id: shareLink.resourceId,
        scene_id: validated.sceneId,
        user_name: validated.userName,
        content: validated.content,
        pin_number: nextNumber,
        display_number: nextNumber,
        pitch: validated.pitch,
        yaw: validated.yaw,
        hfov: validated.hfov ?? null,
        status: 'active',
        type: 'comment',
        parent_comment_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      } as never)
      .select()
      .single();

    if (insertError) {
      console.error('Error inserting tour share comment:', JSON.stringify(insertError));
      return NextResponse.json(
        { success: false, error: insertError.message || 'Failed to save comment' },
        { status: 500 },
      );
    }

    // A client's words are the record of what they asked for: mark it customer-
    // authored so the database triggers refuse later edits and deletes.
    await markCustomerAuthored(supabase, 'tour_comments', (data as { id: string }).id);
    return NextResponse.json({ success: true, comment: { ...(data as object), author_role: 'customer' } });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: 'Invalid input data' }, { status: 400 });
    }
    console.error('Tour share comment error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}

// ── DELETE: a guest takes back their own tour comment ─────────────────────
const RetractSchema = z.object({
  token: z.string().min(1),
  commentId: z.string().min(1),
  userName: z.string().trim().min(1).max(150),
});

export async function DELETE(request: NextRequest) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!checkRateLimit(`share-tour-retract:${ip}`, 60_000, 20)) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please try again later.' },
        { status: 429 },
      );
    }

    const parsed = RetractSchema.parse(await request.json());

    const { success, shareLink, error } = await validateShareToken(parsed.token);
    if (!success || !shareLink) {
      return NextResponse.json({ success: false, error: error || 'Invalid share link' }, { status: 403 });
    }
    if (shareLink.resourceType !== 'tour_project') {
      return NextResponse.json({ success: false, error: 'Invalid share link' }, { status: 403 });
    }
    if (shareLink.permissions === 'view') {
      return NextResponse.json(
        { success: false, error: 'You do not have permission to change comments' },
        { status: 403 },
      );
    }

    const result = await retractOwnComment({
      supabase,
      table: 'tour_comments',
      commentId: parsed.commentId,
      userName: parsed.userName,
      // The comment must belong to the tour this token covers.
      verifyAccess: async row =>
        (row as { tour_project_id?: string }).tour_project_id === shareLink.resourceId,
    });

    if (!result.ok) {
      return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    }
    return NextResponse.json({ success: true, commentId: parsed.commentId });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: 'Invalid input data' }, { status: 400 });
    }
    console.error('Tour retract error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
