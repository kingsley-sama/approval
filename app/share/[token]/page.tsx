/**
 * Share Page - Public access via token
 * Allows clients to view, comment, and draw on shared images without authentication
 */

import { notFound, redirect } from 'next/navigation';
import { validateShareToken } from '@/app/actions/share-links';
import { supabaseAdmin as supabase } from '@/lib/supabase';
import ShareViewer from '@/components/share-viewer';
import PanoramaShareViewer from '@/components/panorama/panorama-share-viewer';
import TourShareViewer from '@/components/tour/tour-share-viewer';
import { mapScenesToPlayer } from '@/lib/tours';
import { loadTourShareComments } from '@/lib/tour-share-comments';
import { withWebVariants } from '@/lib/tour-variants-server';
import { getAttachmentsForComments } from '@/app/actions/storage';
import { getUser } from '@/lib/db/queries';

interface SharePageProps {
  params: Promise<{ token: string }>;
}

export default async function SharePage({ params }: SharePageProps) {
  const { token } = await params;

  // Detect logged-in session (non-blocking — null if not authenticated)
  const sessionUser = await getUser();

  // Validate share token
  const { success, shareLink } = await validateShareToken(token);

  if (!success || !shareLink) {
    notFound();
  }

  // ── Virtual tour share ────────────────────────────────────────────────────
  if (shareLink!.resourceType === 'tour_project') {
    const { data: project, error: projectError } = await supabase
      .from('tour_projects')
      .select('id, project_name, start_scene_id, floor_plan_path')
      .eq('id', shareLink!.resourceId)
      .single();

    if (projectError || !project) notFound();

    // Logged-in users get the full editor instead of the guest player.
    if (sessionUser) {
      redirect(`/tours/${project.id}?name=${encodeURIComponent(project.project_name ?? 'Tour')}`);
    }

    const { data: sceneRows } = await supabase
      .from('tour_scenes')
      .select('*')
      .eq('tour_project_id', shareLink!.resourceId)
      .order('scene_index', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });

    const scenes = await withWebVariants(sceneRows || []);
    const { data: hotspotRows } = scenes.length
      ? await supabase
          .from('tour_hotspots')
          .select('*')
          .in('scene_id', scenes.map((s: any) => s.id))
      : { data: [] };

    const hotspotsByScene: Record<string, any[]> = {};
    for (const h of hotspotRows || []) {
      (hotspotsByScene[h.scene_id] ??= []).push(h);
    }

    const tourComments = await loadTourShareComments(supabase, shareLink!.resourceId);

    return (
      <TourShareViewer
        tourName={project.project_name ?? 'Virtual tour'}
        scenes={mapScenesToPlayer(scenes, hotspotsByScene)}
        startSceneId={project.start_scene_id}
        token={token}
        canComment={shareLink!.permissions !== 'view'}
        comments={tourComments}
        floorPlanUrl={(project as { floor_plan_path?: string | null }).floor_plan_path ?? null}
      />
    );
  }

  // ── Panorama project share ────────────────────────────────────────────────
  if (shareLink!.resourceType === 'panorama_project') {
    const { data: project, error: projectError } = await supabase
      .from('panorama_projects')
      .select('id, project_name')
      .eq('id', shareLink!.resourceId)
      .single();

    if (projectError || !project) notFound();

    // Logged-in users get the full workspace instead of the guest viewer.
    if (sessionUser) {
      redirect(`/panoramas/${(project as any).id}?name=${encodeURIComponent((project as any).project_name ?? 'Panorama')}`);
    }

    const { data: imageRows } = await supabase
      .from('panorama_images')
      .select('*')
      .eq('panorama_project_id', shareLink!.resourceId)
      .order('image_index', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });

    const images = imageRows || [];
    const { data: commentRows } = await supabase
      .from('panorama_comments')
      .select('*')
      .neq('status', 'deleted')
      .in('panorama_image_id', images.map((i: any) => i.id).length ? images.map((i: any) => i.id) : ['__none__'])
      .neq('type', 'reply')
      .order('created_at', { ascending: true });

    const commentsByImage: Record<string, any[]> = {};
    for (const c of commentRows || []) {
      (commentsByImage[c.panorama_image_id] ??= []).push(c);
    }

    // Continuous numbering across images, matching the workspace.
    let counter = 0;
    const shareImages = images.map((img: any) => ({
      id: img.id,
      name: img.name || img.image_filename || 'Panorama',
      url: img.image_path,
      comments: (commentsByImage[img.id] ?? []).map((c: any) => ({
        id: c.id,
        number: ++counter,
        pitch: c.pitch,
        yaw: c.yaw,
        content: c.content,
        author: c.user_name,
        status: c.status === 'resolved' ? 'resolved' as const : 'active' as const,
      })),
    }));

    return (
      <PanoramaShareViewer
        projectName={(project as any).project_name ?? 'Panorama'}
        images={shareImages}
        token={token}
        canComment={shareLink!.permissions !== 'view'}
      />
    );
  }

  let resourceData: any;

  const hydrateDrawingData = async (comments: any[]) => {
    const visible = comments.filter((c: any) => c.type !== 'reply' && !c.parent_comment_id);
    const drawingIds = Array.from(new Set(
      visible
        .map((c: any) => c.drawing_id)
        .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0),
    ));

    if (drawingIds.length === 0) return visible;

    const { data: drawings } = await supabase
      .from('markup_drawings')
      .select('id, drawing_data')
      .in('id', drawingIds);

    const byId = new Map<string, any>((drawings || []).map((d: any) => [d.id, d.drawing_data]));

    return visible.map((comment: any) => {
      if (comment.drawing_data != null) return comment;
      if (!comment.drawing_id) return comment;
      const drawingData = byId.get(comment.drawing_id);
      if (drawingData == null) return comment;
      return { ...comment, drawing_data: drawingData };
    });
  };

  if (shareLink!.resourceType === 'thread') {
    // Single image/thread share
    const { data: thread, error } = await supabase
      .from('markup_threads')
      .select('*, markup_projects(project_name, kind, site_url)')
      .eq('id', shareLink!.resourceId)
      .single();

    if (error || !thread) notFound();

    const { data: comments } = await supabase
      .from('markup_comments')
      .select('*')
      .eq('thread_id', shareLink!.resourceId)
      .neq('status', 'deleted')
      .order('created_at', { ascending: true })
      .order('display_number', { ascending: true, nullsFirst: false });

    const allComments = await hydrateDrawingData(comments || []);
    const attachmentsByComment = await getAttachmentsForComments(allComments.map((c: any) => c.id));

    resourceData = {
      type: 'thread',
      thread,
      comments: allComments,
      attachmentsByComment,
    };
  } else {
    // Full project share
    const { data: project, error: projectError } = await supabase
      .from('markup_projects')
      .select('*')
      .eq('id', shareLink!.resourceId)
      .single();

    if (projectError || !project) notFound();

    // A website review annotates the live page, not a screenshot, so its
    // threads are useful to a guest with no image at all. An image project's
    // threads are not: the viewer would show a broken tile, so those stay out.
    const isWebsiteProject =
      shareLink!.resourceType === 'website_project' || (project as any).kind === 'website';

    let threadQuery = supabase
      .from('markup_threads')
      .select('*')
      .eq('project_id', shareLink!.resourceId);

    if (!isWebsiteProject) threadQuery = threadQuery.not('image_path', 'is', null);

    const { data: threads, error: threadsError } = await threadQuery
      .order('image_index', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });

    if (threadsError) notFound();

    // Fetch comments for all threads in parallel
    const threadList = threads || [];
    const commentResults = await Promise.all(
      threadList.map((t: any) =>
        supabase
          .from('markup_comments')
          .select('*')
          .eq('thread_id', t.id)
          .neq('status', 'deleted')
          .order('created_at', { ascending: true })
          .order('display_number', { ascending: true, nullsFirst: false })
          .then(async ({ data }) => ({
            threadId: t.id,
            comments: await hydrateDrawingData(data || []),
          }))
      )
    );

    const commentsByThread: Record<string, any[]> = {};
    for (const r of commentResults) {
      commentsByThread[r.threadId] = r.comments;
    }

    const allCommentIds = Object.values(commentsByThread).flat().map((c: any) => c.id);
    const attachmentsByComment = await getAttachmentsForComments(allCommentIds);

    resourceData = {
      type: 'project',
      project,
      threads: threadList,
      commentsByThread,
      attachmentsByComment,
    };
  }

  // Resolve the project ID and name regardless of resource type. A website
  // review shares markup_projects with an image project, so both resolve the
  // same way — only the destination route differs.
  const isProjectScoped =
    shareLink!.resourceType === 'project' || shareLink!.resourceType === 'website_project';

  const projectId = isProjectScoped
    ? shareLink!.resourceId
    : (resourceData.thread as any)?.project_id ?? null;

  const projectName = isProjectScoped
    ? (resourceData.project as any)?.project_name ?? 'Project'
    : (resourceData.thread as any)?.markup_projects?.project_name ?? 'Project';

  const isWebsite =
    shareLink!.resourceType === 'website_project' ||
    (resourceData.project as any)?.kind === 'website' ||
    (resourceData.thread as any)?.markup_projects?.kind === 'website';

  // The live viewer needs the site it is allowed to browse, and the proxy needs
  // the project it belongs to. Both are resolved here so the guest component
  // never has to know which shape of share link it was handed.
  const siteUrl: string | null = isWebsite
    ? (resourceData.project as any)?.site_url ??
      (resourceData.thread as any)?.markup_projects?.site_url ??
      null
    : null;

  // Logged-in users: auto-save project access then redirect to the real project page.
  // They get the full app UI (with role-based feature gating) instead of a guest viewer.
  if (sessionUser && projectId) {
    if (sessionUser.role !== 'admin') {
      await supabase
        .from(isWebsite ? 'website_project_access' : 'project_access')
        .upsert(
          { project_id: projectId, user_email: sessionUser.email, granted_by: 'share_link' },
          { onConflict: 'project_id,user_email' }
        );
    }
    redirect(
      `/${isWebsite ? 'websites' : 'projects'}/${projectId}?name=${encodeURIComponent(projectName)}`
    );
  }

  return (
    <ShareViewer
      shareLink={shareLink!}
      resourceData={resourceData}
      token={token}
      website={isWebsite && siteUrl && projectId ? { projectId, siteUrl } : undefined}
    />
  );
}
