'use server';

/**
 * The floor plan ("plan" in the PM's request) and where each point sits on it.
 *
 * Biganto draws its minimap from the 3D model behind the tour. A tour built
 * from panorama photographs has no geometry to derive one from, so the plan is
 * an image the team uploads and each scene records its spot on it, in percent
 * of the image. Placed once per tour by hand; cheap, and it gives the reviewer
 * the thing the minimap is actually for — knowing which room they are standing
 * in and jumping straight to another.
 */

import { supabaseAdmin } from '@/lib/supabase';
import { requireTourAccess } from '@/lib/auth/require-user';
import { SignedUploadUrlSchema } from '@/lib/validation/schemas';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

const BUCKET = process.env.NEXT_PUBLIC_SUPABASE_BUCKET_NAME || 'screenshots';

function floorPlanStoragePath(projectId: string, fileName: string): string {
  const sanitized = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `tours/${projectId}/plan/${Date.now()}-${sanitized}`;
}

/** Step 1 — presigned URL so the browser uploads the plan straight to storage. */
export async function getTourFloorPlanUploadUrl(
  projectId: string,
  fileName: string,
): Promise<{ success: boolean; signedUrl?: string; storagePath?: string; error?: string }> {
  try {
    await requireTourAccess(projectId);

    const parsed = SignedUploadUrlSchema.safeParse({ fileName });
    if (!parsed.success) return { success: false, error: 'Invalid file name' };

    const storagePath = floorPlanStoragePath(projectId, fileName);
    const { data, error } = await supabaseAdmin.storage
      .from(BUCKET)
      .createSignedUploadUrl(storagePath);

    if (error || !data?.signedUrl) {
      return { success: false, error: error?.message || 'Could not create signed URL' };
    }
    return { success: true, signedUrl: data.signedUrl, storagePath };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Failed to generate upload URL' };
  }
}

/** Step 2 — record the uploaded plan against the tour. */
export async function setTourFloorPlan(
  projectId: string,
  storagePath: string,
): Promise<{ success: boolean; floorPlanPath?: string; error?: string }> {
  await requireTourAccess(projectId);

  const parsed = z.object({
    projectId: z.string().uuid(),
    storagePath: z.string().min(1).max(500),
  }).safeParse({ projectId, storagePath });
  if (!parsed.success) return { success: false, error: 'Invalid input' };

  const { data: pub } = supabaseAdmin.storage.from(BUCKET).getPublicUrl(storagePath);
  const publicUrl = pub?.publicUrl;
  if (!publicUrl) return { success: false, error: 'Could not resolve public URL' };

  const { error } = await supabaseAdmin
    .from('tour_projects')
    .update({ floor_plan_path: publicUrl } as never)
    .eq('id', projectId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/tours/${projectId}`);
  return { success: true, floorPlanPath: publicUrl };
}

/**
 * Remove the plan. Scene positions go with it: they are percentages of *that*
 * image, so against a different plan they would place points in the wrong rooms.
 */
export async function clearTourFloorPlan(
  projectId: string,
): Promise<{ success: boolean; error?: string }> {
  await requireTourAccess(projectId);

  if (!z.string().uuid().safeParse(projectId).success) {
    return { success: false, error: 'Invalid project id' };
  }

  const { error } = await supabaseAdmin
    .from('tour_projects')
    .update({ floor_plan_path: null } as never)
    .eq('id', projectId);
  if (error) return { success: false, error: error.message };

  const { error: scenesError } = await supabaseAdmin
    .from('tour_scenes')
    .update({ plan_x: null, plan_y: null } as never)
    .eq('tour_project_id', projectId);
  if (scenesError) return { success: false, error: scenesError.message };

  revalidatePath(`/tours/${projectId}`);
  return { success: true };
}

const PlanPositionSchema = z.object({
  sceneId: z.string().uuid(),
  projectId: z.string().uuid(),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});

/** Put a scene at this point on the plan, in percent of the image. */
export async function setTourScenePlanPosition(
  sceneId: string,
  projectId: string,
  x: number,
  y: number,
): Promise<{ success: boolean; error?: string }> {
  await requireTourAccess(projectId);

  const parsed = PlanPositionSchema.safeParse({
    sceneId,
    projectId,
    x: Math.max(0, Math.min(100, Number.isFinite(x) ? x : 0)),
    y: Math.max(0, Math.min(100, Number.isFinite(y) ? y : 0)),
  });
  if (!parsed.success) return { success: false, error: 'Invalid position' };

  const { error } = await supabaseAdmin
    .from('tour_scenes')
    .update({ plan_x: parsed.data.x, plan_y: parsed.data.y } as never)
    .eq('id', sceneId)
    .eq('tour_project_id', projectId); // a scene can only be placed on its own tour's plan

  if (error) return { success: false, error: error.message };

  revalidatePath(`/tours/${projectId}`);
  return { success: true };
}

/** Take a scene back off the plan without disturbing the others. */
export async function clearTourScenePlanPosition(
  sceneId: string,
  projectId: string,
): Promise<{ success: boolean; error?: string }> {
  await requireTourAccess(projectId);

  const parsed = z.object({
    sceneId: z.string().uuid(),
    projectId: z.string().uuid(),
  }).safeParse({ sceneId, projectId });
  if (!parsed.success) return { success: false, error: 'Invalid input' };

  const { error } = await supabaseAdmin
    .from('tour_scenes')
    .update({ plan_x: null, plan_y: null } as never)
    .eq('id', sceneId)
    .eq('tour_project_id', projectId);

  if (error) return { success: false, error: error.message };

  revalidatePath(`/tours/${projectId}`);
  return { success: true };
}
