import { notFound } from 'next/navigation';
import { validateShareToken } from '@/app/actions/share-links';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import TourShareViewer from '@/components/tour/tour-share-viewer';
import { mapScenesToPlayer } from '@/lib/tours';
import { withWebVariants } from '@/lib/tour-variants-server';
import { loadTourShareComments } from '@/lib/tour-share-comments';

interface TourEmbedPageProps {
  params: Promise<{ token: string }>;
}

export default async function TourEmbedPage({ params }: TourEmbedPageProps) {
  const { token } = await params;
  const { success, shareLink } = await validateShareToken(token);

  if (!success || !shareLink || shareLink.resourceType !== 'tour_project') {
    notFound();
  }

  const { data: project, error: projectError } = await supabase
    .from('tour_projects')
    .select('id, project_name, start_scene_id, floor_plan_path')
    .eq('id', shareLink.resourceId)
    .single();

  if (projectError || !project) notFound();

  const { data: sceneRows } = await supabase
    .from('tour_scenes')
    .select('*')
    .eq('tour_project_id', shareLink.resourceId)
    .order('scene_index', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });

  const scenes = await withWebVariants(sceneRows || []);
  const { data: hotspotRows } = scenes.length
    ? await supabase
        .from('tour_hotspots')
        .select('*')
        .in('scene_id', scenes.map((s) => s.id))
    : { data: [] };

  const hotspotsByScene: Record<string, any[]> = {};
  for (const h of hotspotRows || []) {
    (hotspotsByScene[h.scene_id] ??= []).push(h);
  }

  const comments = await loadTourShareComments(supabase, shareLink.resourceId);

  return (
    <TourShareViewer
      tourName={project.project_name ?? 'Virtual tour'}
      scenes={mapScenesToPlayer(scenes, hotspotsByScene)}
      startSceneId={project.start_scene_id}
      showHeader={false}
      token={token}
      canComment={shareLink.permissions !== 'view'}
      comments={comments}
      floorPlanUrl={project.floor_plan_path ?? null}
    />
  );
}
