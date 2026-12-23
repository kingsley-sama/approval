'use server';

/**
 * Comments on a virtual tour.
 *
 * A tour review is the panorama review with one more axis: a panorama comment
 * says "where on this sphere", a tour comment also says "at which point of the
 * tour". Everything else — pin numbering, replies, resolve, the customer lock —
 * deliberately mirrors `panorama-comments.ts` so the three review surfaces
 * behave the same way and a fix in one is obvious in the others.
 *
 * Pin numbers run across the whole tour rather than per scene: the team quotes
 * "point 7" to the client, and that has to mean one thing in a tour of twenty
 * rooms. This is the same reasoning as `allocateProjectCommentNumber` for image
 * revisions.
 */

import { createClient } from '@/lib/supabase/server';
import { requireTourAccess, requireTourAccessForComment } from '@/lib/auth/require-user';
import {
  CreateTourCommentSchema,
  CreateTourReplySchema,
  ResolveCommentSchema,
  DeleteCommentSchema,
  UpdateCommentContentSchema,
  UpdateTourCommentPositionSchema,
} from '@/lib/validation/schemas';
import { revalidatePath } from 'next/cache';
import { nanoid } from 'nanoid';
import {
  isCustomerComment,
  CUSTOMER_COMMENT_EDIT_ERROR,
  CUSTOMER_COMMENT_DELETE_ERROR,
} from '@/lib/comment-permissions';

export interface TourComment {
  id: string;
  tour_project_id: string;
  scene_id: string | null;
  user_name: string;
  content: string;
  pin_number: number;
  display_number: number | null;
  pitch: number;
  yaw: number;
  hfov: number | null;
  status: string | null;
  type?: string | null;
  parent_comment_id?: string | null;
  author_role?: string | null;
  created_at: string | null;
  updated_at: string | null;
  reply_count?: number;
}

export interface CreateTourCommentResult {
  success: boolean;
  comment?: TourComment;
  error?: string;
}

function clampPitch(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-90, Math.min(90, v));
}

function clampYaw(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(-180, Math.min(180, v));
}

function clampHfov(v: number | undefined): number | null {
  if (v === undefined || !Number.isFinite(v)) return null;
  return Math.max(10, Math.min(150, v));
}

/** Next pin number for the tour as a whole — see the note at the top. */
async function getNextPinNumber(
  supabase: Awaited<ReturnType<typeof createClient>>,
  tourProjectId: string,
): Promise<number> {
  const { count } = await supabase
    .from('tour_comments')
    .select('*', { count: 'exact', head: true })
    .eq('tour_project_id', tourProjectId)
    .neq('status', 'deleted')
    .neq('type', 'reply');
  return (count ?? 0) + 1;
}

/**
 * Every pin of a tour, keyed by scene id, so the player can render the pins of
 * whichever scene the viewer is standing in. Replies are counted, not listed.
 */
export async function getTourCommentsByScene(
  tourProjectId: string,
): Promise<Record<string, TourComment[]>> {
  const byScene: Record<string, TourComment[]> = {};
  if (!tourProjectId) return byScene;
  await requireTourAccess(tourProjectId);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('tour_comments')
    .select('*')
    .eq('tour_project_id', tourProjectId)
    .neq('status', 'deleted')
    .order('created_at', { ascending: true });

  if (error || !data) {
    if (error) console.error('Error loading tour comments:', error);
    return byScene;
  }

  const rows = data as TourComment[];
  const replyCounts = new Map<string, number>();
  for (const r of rows) {
    if (r.type === 'reply' && r.parent_comment_id) {
      replyCounts.set(r.parent_comment_id, (replyCounts.get(r.parent_comment_id) ?? 0) + 1);
    }
  }

  for (const r of rows) {
    if (r.type === 'reply' || !r.scene_id) continue;
    (byScene[r.scene_id] ??= []).push({ ...r, reply_count: replyCounts.get(r.id) ?? 0 });
  }
  return byScene;
}

/** Replies on one tour comment, oldest first. */
export async function getTourReplies(commentId: string): Promise<TourComment[]> {
  if (!commentId) return [];
  // Guests read replies through the share API, which carries its own token
  // check — this path is the signed-in one and is checked against the tour.
  await requireTourAccessForComment(commentId);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('tour_comments')
    .select('*')
    .eq('parent_comment_id', commentId)
    .eq('type', 'reply')
    .neq('status', 'deleted')
    .order('created_at', { ascending: true });

  if (error) {
    console.error('Error loading tour replies:', error);
    return [];
  }
  return (data ?? []) as TourComment[];
}

export async function createTourComment(
  tourProjectId: string,
  sceneId: string,
  content: string,
  userName: string,
  pitch: number,
  yaw: number,
  hfov?: number,
): Promise<CreateTourCommentResult> {
  await requireTourAccess(tourProjectId);

  const safePitch = clampPitch(pitch);
  const safeYaw = clampYaw(yaw);
  const safeHfov = clampHfov(hfov);

  const parsed = CreateTourCommentSchema.safeParse({
    sceneId,
    content: content.trim(),
    userName,
    pitch: safePitch,
    yaw: safeYaw,
    ...(safeHfov !== null ? { hfov: safeHfov } : {}),
  });
  if (!parsed.success) {
    return { success: false, error: 'Invalid input: ' + parsed.error.issues[0]?.message };
  }

  const supabase = await createClient();
  const nextNumber = await getNextPinNumber(supabase, tourProjectId);

  const { data, error } = await supabase
    .from('tour_comments')
    .insert({
      id: nanoid(),
      tour_project_id: tourProjectId,
      scene_id: sceneId,
      user_name: userName,
      content: content.trim(),
      pin_number: nextNumber,
      display_number: nextNumber,
      pitch: safePitch,
      yaw: safeYaw,
      hfov: safeHfov,
      status: 'active',
      type: 'comment',
      parent_comment_id: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as any)
    .select()
    .single();

  if (error) {
    console.error('Error creating tour comment:', error);
    return { success: false, error: error.message };
  }

  revalidatePath(`/tours/${tourProjectId}`);
  return { success: true, comment: data as TourComment };
}

/** Add a reply. It inherits the parent's tour; it has no place of its own. */
export async function createTourReply(
  parentCommentId: string,
  content: string,
  userName: string,
): Promise<CreateTourCommentResult> {
  await requireTourAccessForComment(parentCommentId);

  const parsed = CreateTourReplySchema.safeParse({
    parentCommentId,
    content: content.trim(),
    userName,
  });
  if (!parsed.success) {
    return { success: false, error: 'Invalid input: ' + parsed.error.issues[0]?.message };
  }

  const supabase = await createClient();

  const { data: parent, error: parentErr } = await supabase
    .from('tour_comments')
    .select('tour_project_id')
    .eq('id', parentCommentId)
    .single();
  if (parentErr || !parent) {
    return { success: false, error: 'Parent comment not found' };
  }

  const tourProjectId = (parent as any).tour_project_id as string;

  const { data, error } = await supabase
    .from('tour_comments')
    .insert({
      id: nanoid(),
      tour_project_id: tourProjectId,
      scene_id: null,
      user_name: userName,
      content: content.trim(),
      pin_number: 0,
      display_number: null,
      pitch: 0,
      yaw: 0,
      hfov: null,
      status: 'active',
      type: 'reply',
      parent_comment_id: parentCommentId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } as any)
    .select()
    .single();

  if (error) {
    console.error('Error creating tour reply:', error);
    return { success: false, error: error.message };
  }

  revalidatePath(`/tours/${tourProjectId}`);
  return { success: true, comment: data as TourComment };
}

/** Toggle resolved / active. */
export async function resolveTourComment(
  commentId: string,
): Promise<{ success: boolean; status?: string; error?: string }> {
  await requireTourAccessForComment(commentId);

  const parsed = ResolveCommentSchema.safeParse({ commentId });
  if (!parsed.success) return { success: false, error: 'Invalid comment id' };

  const supabase = await createClient();
  const { data: existing, error: readErr } = await supabase
    .from('tour_comments')
    .select('status, tour_project_id')
    .eq('id', commentId)
    .single();
  if (readErr || !existing) return { success: false, error: 'Comment not found' };

  const next = (existing as any).status === 'resolved' ? 'active' : 'resolved';
  const { error } = await supabase
    .from('tour_comments')
    .update({ status: next, updated_at: new Date().toISOString() } as any)
    .eq('id', commentId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/tours/${(existing as any).tour_project_id}`);
  return { success: true, status: next };
}

/** Drag a pin to a new spot on the sphere. */
export async function updateTourCommentPosition(
  commentId: string,
  pitch: number,
  yaw: number,
): Promise<{ success: boolean; error?: string }> {
  await requireTourAccessForComment(commentId);

  const safePitch = clampPitch(pitch);
  const safeYaw = clampYaw(yaw);

  const parsed = UpdateTourCommentPositionSchema.safeParse({
    commentId,
    pitch: safePitch,
    yaw: safeYaw,
  });
  if (!parsed.success) return { success: false, error: 'Invalid position' };

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from('tour_comments')
    .select('*')
    .eq('id', commentId)
    .single();
  if (!existing) return { success: false, error: 'Comment not found' };

  // Moving a customer's pin rewrites what they pointed at.
  if (isCustomerComment(existing as any)) {
    return { success: false, error: CUSTOMER_COMMENT_EDIT_ERROR };
  }

  const { error } = await supabase
    .from('tour_comments')
    .update({ pitch: safePitch, yaw: safeYaw, updated_at: new Date().toISOString() } as any)
    .eq('id', commentId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/tours/${(existing as any).tour_project_id}`);
  return { success: true };
}

export async function updateTourComment(
  commentId: string,
  content: string,
): Promise<{ success: boolean; error?: string }> {
  await requireTourAccessForComment(commentId);

  const parsed = UpdateCommentContentSchema.safeParse({ commentId, content: content.trim() });
  if (!parsed.success) {
    return { success: false, error: 'Invalid input: ' + parsed.error.issues[0]?.message };
  }

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from('tour_comments')
    .select('*')
    .eq('id', commentId)
    .single();
  if (!existing) return { success: false, error: 'Comment not found' };

  if (isCustomerComment(existing as any)) {
    return { success: false, error: CUSTOMER_COMMENT_EDIT_ERROR };
  }

  const { error } = await supabase
    .from('tour_comments')
    .update({ content: content.trim(), updated_at: new Date().toISOString() } as any)
    .eq('id', commentId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/tours/${(existing as any).tour_project_id}`);
  return { success: true };
}

export async function deleteTourComment(
  commentId: string,
): Promise<{ success: boolean; error?: string }> {
  await requireTourAccessForComment(commentId);

  const parsed = DeleteCommentSchema.safeParse({ commentId });
  if (!parsed.success) return { success: false, error: 'Invalid comment id' };

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from('tour_comments')
    .select('*')
    .eq('id', commentId)
    .single();
  if (!existing) return { success: false, error: 'Comment not found' };

  if (isCustomerComment(existing as any)) {
    return { success: false, error: CUSTOMER_COMMENT_DELETE_ERROR };
  }

  // Replies cascade through parent_comment_id.
  const { error } = await supabase.from('tour_comments').delete().eq('id', commentId);
  if (error) return { success: false, error: error.message };

  revalidatePath(`/tours/${(existing as any).tour_project_id}`);
  return { success: true };
}
