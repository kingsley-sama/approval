/**
 * Loads a shared tour's comment pins for the guest player.
 *
 * Shared by the share page and the iframe embed so the two cannot drift —
 * notably on the filters: retracted comments (status 'deleted') and replies
 * must never reach the viewer, and a missed `.neq` on either page would quietly
 * show a client a comment they had already taken back.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { TourShareComment } from '@/components/tour/tour-share-viewer';

export async function loadTourShareComments(
  supabase: SupabaseClient<any, any, any>,
  tourProjectId: string,
): Promise<TourShareComment[]> {
  const { data, error } = await supabase
    .from('tour_comments')
    .select('id, scene_id, pitch, yaw, hfov, content, user_name, status')
    .eq('tour_project_id', tourProjectId)
    .neq('status', 'deleted')
    .neq('type', 'reply')
    .order('created_at', { ascending: true });

  if (error) {
    console.error('Error loading shared tour comments:', error);
    return [];
  }

  return (data ?? [])
    .filter((row: any) => !!row.scene_id)
    .map((row: any) => ({
      id: row.id as string,
      sceneId: row.scene_id as string,
      pitch: Number(row.pitch) || 0,
      yaw: Number(row.yaw) || 0,
      hfov: row.hfov == null ? null : Number(row.hfov),
      content: (row.content ?? '') as string,
      author: (row.user_name ?? 'Guest') as string,
      status: row.status === 'resolved' ? 'resolved' : 'active',
    }));
}
