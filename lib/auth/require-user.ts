import { getUser } from '@/lib/db/queries';
import { supabaseAdmin } from '@/lib/supabase';

export async function requireUser() {
  const user = await getUser();
  if (!user) throw new Error('Unauthorized');
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== 'admin') throw new Error('Forbidden');
  return user;
}

export async function requireProjectAccess(projectId: string) {
  const user = await requireUser();
  if (user.role === 'admin') return user;

  const { data } = await (supabaseAdmin as any)
    .from('project_access')
    .select('project_id')
    .eq('project_id', projectId)
    .eq('user_email', user.email)
    .single();

  if (!data) throw new Error('Forbidden');
  return user;
}

/**
 * Whether the signed-in user may open a website review.
 *
 * Admins see every review; a member sees one only once an admin has given it
 * to them (or they opened a share link for it while signed in). This mirrors
 * the check in the website proxy so the page and the frame inside it agree —
 * they used to disagree, which produced a workspace that rendered fully and
 * then refused to load the site inside it.
 */
export async function hasWebsiteProjectAccess(projectId: string): Promise<boolean> {
  const user = await getUser();
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!user.email) return false;

  const { data } = await (supabaseAdmin as any)
    .from('website_project_access')
    .select('project_id')
    .eq('project_id', projectId)
    .eq('user_email', user.email)
    .maybeSingle();

  return Boolean(data);
}

// ───────────────────────────── tours ─────────────────────────────────────────

/**
 * Whether this user may open or change one tour.
 *
 * `tour_project_access` used to be consulted in exactly three places — the
 * dashboard listing and grant/revoke — so it filtered what a member saw on the
 * dashboard but stopped nothing: anyone signed in could open or edit any tour
 * whose id they had, because every scene, floor-plan and comment action checked
 * only that *somebody* was signed in and then wrote through the service-role
 * client, which bypasses RLS. That was survivable while every login belonged to
 * staff. It is not survivable with a supplier login, so the table is now a
 * permission everywhere, not a list filter.
 */
export async function requireTourAccess(projectId: string) {
  const user = await requireUser();
  if (user.role === 'admin') return user;
  if (!projectId) throw new Error('Forbidden');

  const { data } = await (supabaseAdmin as any)
    .from('tour_project_access')
    .select('tour_project_id')
    .eq('tour_project_id', projectId)
    .eq('user_email', user.email)
    .maybeSingle();

  if (!data) throw new Error('Forbidden');
  return user;
}

/** The tour a scene belongs to, for the few actions that only carry a scene id. */
async function tourProjectIdForScene(sceneId: string): Promise<string | null> {
  if (!sceneId) return null;
  const { data } = await (supabaseAdmin as any)
    .from('tour_scenes')
    .select('tour_project_id')
    .eq('id', sceneId)
    .maybeSingle();
  return data?.tour_project_id ?? null;
}

/** The tour a comment belongs to, for actions that only carry a comment id. */
async function tourProjectIdForComment(commentId: string): Promise<string | null> {
  if (!commentId) return null;
  const { data } = await (supabaseAdmin as any)
    .from('tour_comments')
    .select('tour_project_id')
    .eq('id', commentId)
    .maybeSingle();
  return data?.tour_project_id ?? null;
}

/** Guard for an action that only carries a scene id. */
export async function requireTourAccessForScene(sceneId: string) {
  const projectId = await tourProjectIdForScene(sceneId);
  if (!projectId) throw new Error('Forbidden');
  return requireTourAccess(projectId);
}

/** Guard for an action that only carries a comment id. */
export async function requireTourAccessForComment(commentId: string) {
  const projectId = await tourProjectIdForComment(commentId);
  if (!projectId) throw new Error('Forbidden');
  return requireTourAccess(projectId);
}

/** The tour a navigation link belongs to, via the scene it sits in. */
async function tourProjectIdForHotspot(hotspotId: string): Promise<string | null> {
  if (!hotspotId) return null;
  const { data } = await (supabaseAdmin as any)
    .from('tour_hotspots')
    .select('scene_id')
    .eq('id', hotspotId)
    .maybeSingle();
  return data?.scene_id ? tourProjectIdForScene(data.scene_id) : null;
}

/**
 * Guard for an action that only carries a navigation-link id. The tour is
 * resolved from the link itself rather than from a projectId the caller sent,
 * which a caller could otherwise set to a tour they do have access to.
 */
export async function requireTourAccessForHotspot(hotspotId: string) {
  const projectId = await tourProjectIdForHotspot(hotspotId);
  if (!projectId) throw new Error('Forbidden');
  return requireTourAccess(projectId);
}
