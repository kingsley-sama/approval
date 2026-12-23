'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { TruncatedName } from '@/components/ui/truncated-name';
import { ArrowLeft, Compass, Loader2, Map as MapIcon, MessageSquare, Pencil, Upload } from 'lucide-react';
import ShareLinkManager from '@/components/share-link-manager';
import TourAccessManager from '@/components/tour/tour-access-manager';
import TourScenesSidebar, { type TourSidebarScene } from '@/components/tour/tour-scenes-sidebar';
import TourLinkModal, { type LinkCandidateScene, type MarkerDraft } from '@/components/tour/tour-link-modal';
// The review surfaces share one sidebar and one composer, so a pin behaves the
// same whether it sits on an image, a panorama or a point inside a tour.
import TourPlanModal, { type PlanScene } from '@/components/tour/tour-plan-modal';
import PanoramaCommentsSidebar from '@/components/panorama/panorama-comments-sidebar';
import PanoramaCommentModal from '@/components/panorama/panorama-comment-modal';
import type { TourPlayerComment, TourCommentPlacement } from '@/components/tour/tour-player';
import { Button } from '@/components/ui/button';
import { IconTooltip } from '@/components/ui/icon-tooltip';
import { useToast } from '@/hooks/use-toast';
import { useConfirm } from '@/components/confirm-dialog';
import { mapScenesToPlayer, tourSceneName } from '@/lib/tours';
import { backfillSceneWebVariant } from '@/lib/tour-web-variant-client';
import {
  getTourWorkspaceData,
  type TourHotspotRecord,
  type TourWorkspaceData,
} from '@/app/actions/tour-projects';
import {
  deleteTourScene,
  renameTourScene,
  reorderTourScenes,
  setTourStartScene,
  updateTourSceneView,
} from '@/app/actions/tour-scenes';
import {
  createTourHotspot,
  deleteTourHotspot,
  updateTourHotspot,
} from '@/app/actions/tour-hotspots';
import {
  createTourComment,
  createTourReply,
  deleteTourComment,
  getTourReplies,
  resolveTourComment,
  updateTourComment,
  type TourComment,
} from '@/app/actions/tour-comments';

// Pannellum touches `window` at module scope — load the viewers browser-side only.
const viewerLoading = () => (
  <div className="flex-1 flex items-center justify-center bg-gray-900">
    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white" />
  </div>
);
const TourEditorViewer = dynamic(() => import('@/components/tour/tour-editor-viewer'), {
  ssr: false,
  loading: viewerLoading,
});
const TourPlayer = dynamic(() => import('@/components/tour/tour-player'), {
  ssr: false,
  loading: viewerLoading,
});

interface TourEditorProps {
  projectId: string;
  initialData: TourWorkspaceData;
  fallbackName?: string;
}

export default function TourEditor({ projectId, initialData, fallbackName }: TourEditorProps) {
  const router = useRouter();
  const { toast } = useToast();
  const confirm = useConfirm();

  const [projectName, setProjectName] = useState(initialData.projectName ?? fallbackName ?? 'Tour');
  useDocumentTitle(projectName);
  const [scenes, setScenes] = useState(initialData.scenes);
  const [hotspotsByScene, setHotspotsByScene] = useState(initialData.hotspotsByScene);
  const [startSceneId, setStartSceneId] = useState(initialData.startSceneId);
  const [currentSceneId, setCurrentSceneId] = useState<string>(
    initialData.startSceneId ?? initialData.scenes[0]?.id ?? ''
  );
  const [mode, setMode] = useState<'edit' | 'review'>('edit');
  const [linkMode, setLinkMode] = useState(false);
  const [pendingCoords, setPendingCoords] = useState<{ pitch: number; yaw: number } | null>(null);
  const [editingHotspot, setEditingHotspot] = useState<TourHotspotRecord | null>(null);
  /** Set while the studio is aiming the arrival view for one navigation link. */
  const [aimingLink, setAimingLink] = useState<{
    hotspotId: string;
    fromSceneName: string;
    returnSceneId: string | null;
  } | null>(null);
  const [isSavingLink, setIsSavingLink] = useState(false);
  const [isSavingView, setIsSavingView] = useState(false);

  // ── review ────────────────────────────────────────────────────────────────
  const [floorPlanPath, setFloorPlanPath] = useState(initialData.floorPlanPath);
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [commentsByScene, setCommentsByScene] = useState(initialData.commentsByScene);
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(null);
  /** Incremented on every explicit pick so re-picking the same pin flies again. */
  const [commentFocusNonce, setCommentFocusNonce] = useState(0);
  const [commentMode, setCommentMode] = useState(false);
  const [pendingPlacement, setPendingPlacement] = useState<TourCommentPlacement | null>(null);
  const [commentTab, setCommentTab] = useState<'active' | 'resolved'>('active');
  /** Scene the player is standing in; only meaningful in review mode. */
  const [viewingSceneId, setViewingSceneId] = useState<string | null>(initialData.startSceneId);

  const currentUserName = initialData.currentUser.name || 'Anonymous';
  const currentUserRole = initialData.currentUser.role || 'member';
  const canEdit = currentUserRole !== 'guest';

  // Variants made this session, layered over `scenes` (which mirrors the server).
  const [webOverrides, setWebOverrides] = useState<Record<string, string>>({});
  const webOverridesRef = useRef(webOverrides);
  webOverridesRef.current = webOverrides;
  const viewScenes = useMemo(
    () => scenes.map(s => (!s.web_url && webOverrides[s.id] ? { ...s, web_url: webOverrides[s.id] } : s)),
    [scenes, webOverrides],
  );

  const currentScene = viewScenes.find(s => s.id === currentSceneId) ?? viewScenes[0] ?? null;
  const sceneNameById = useMemo(
    () => new Map(scenes.map(s => [s.id, tourSceneName(s)])),
    [scenes],
  );

  const editorHotspots = useMemo(() => {
    if (!currentScene) return [];
    return (hotspotsByScene[currentScene.id] ?? [])
      // A navigation link to a deleted scene can't be walked; a tag has no target.
      .filter(h => h.kind === 'info' || sceneNameById.has(h.target_scene_id ?? ''))
      .map(h => ({
        id: h.id,
        kind: h.kind,
        pitch: h.pitch,
        yaw: h.yaw,
        label: h.label || sceneNameById.get(h.target_scene_id ?? '') || 'Scene',
      }));
  }, [currentScene, hotspotsByScene, sceneNameById]);

  const playerScenes = useMemo(
    () => mapScenesToPlayer(viewScenes, hotspotsByScene),
    [viewScenes, hotspotsByScene],
  );

  const sidebarScenes = useMemo<TourSidebarScene[]>(
    () => viewScenes.map(s => ({
      id: s.id,
      name: tourSceneName(s),
      url: s.web_url || s.image_path,
      hotspotCount: (hotspotsByScene[s.id] ?? []).length,
      isStart: s.id === startSceneId,
    })),
    [viewScenes, hotspotsByScene, startSceneId],
  );

  /**
   * Pin numbers run across the whole tour, in walking order, and are recomputed
   * here so the list a reviewer reads is always 1..N with no gaps left by a
   * deletion — the same treatment image revisions and panoramas get.
   */
  const numberedComments = useMemo(() => {
    let counter = 0;
    const out: (TourComment & { number: number })[] = [];
    for (const scene of viewScenes) {
      for (const c of commentsByScene[scene.id] ?? []) {
        out.push({ ...c, number: ++counter });
      }
    }
    return out;
  }, [viewScenes, commentsByScene]);

  const playerComments = useMemo<TourPlayerComment[]>(
    () => numberedComments
      .filter(c => (commentTab === 'resolved' ? c.status === 'resolved' : c.status !== 'resolved'))
      .map(c => ({
        id: c.id,
        sceneId: c.scene_id as string,
        number: c.number,
        pitch: c.pitch,
        yaw: c.yaw,
        hfov: c.hfov,
        status: c.status === 'resolved' ? 'resolved' as const : 'active' as const,
        content: c.content,
      })),
    [numberedComments, commentTab],
  );

  // The shared sidebar groups pins by "image"; for a tour that grouping is the
  // scene, which is exactly how a reviewer thinks about it ("the kitchen").
  const commentGroups = useMemo(
    () => viewScenes.map(scene => ({
      id: scene.id,
      name: tourSceneName(scene),
      pins: numberedComments
        .filter(c => c.scene_id === scene.id)
        .map(c => ({
          id: c.id,
          number: c.number,
          content: c.content,
          author: c.user_name,
          status: c.status === 'resolved' ? 'resolved' as const : 'active' as const,
          timestamp: c.created_at ? new Date(c.created_at).toLocaleDateString() : '',
          replyCount: c.reply_count ?? 0,
          authorRole: c.author_role ?? null,
        })),
    })),
    [viewScenes, numberedComments],
  );

  const planScenes = useMemo<PlanScene[]>(
    () => viewScenes.map(s => ({
      id: s.id,
      name: tourSceneName(s),
      planX: s.plan_x ?? null,
      planY: s.plan_y ?? null,
    })),
    [viewScenes],
  );

  const candidateScenes = useMemo<LinkCandidateScene[]>(
    () => viewScenes
      .filter(s => s.id !== currentScene?.id)
      .map(s => ({ id: s.id, name: tourSceneName(s), url: s.web_url || s.image_path })),
    [viewScenes, currentScene],
  );

  const refreshWorkspace = useCallback(async () => {
    try {
      const data = await getTourWorkspaceData(projectId);
      if (data.projectName) setProjectName(data.projectName);
      setScenes(data.scenes);
      setHotspotsByScene(data.hotspotsByScene);
      setCommentsByScene(data.commentsByScene);
      setFloorPlanPath(data.floorPlanPath);
      setStartSceneId(data.startSceneId);
      setCurrentSceneId(prev => (
        data.scenes.some(s => s.id === prev)
          ? prev
          : data.startSceneId ?? data.scenes[0]?.id ?? ''
      ));
    } catch (error) {
      console.error('Failed to refresh tour workspace', error);
    }
  }, [projectId]);

  // ── fast-loading copies ───────────────────────────────────────────────────
  // Scenes uploaded before web variants existed (or whose variant failed) get
  // one generated here, one at a time in the background, so the tour loads fast
  // for every visitor from then on. Each scene is attempted once per session.
  const backfillTriedRef = useRef(new Set<string>());
  const [optimizing, setOptimizing] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => {
    if (!canEdit) return;
    const pending = scenes.filter(s => !s.web_url && !backfillTriedRef.current.has(s.id));
    if (pending.length === 0) return;
    for (const s of pending) backfillTriedRef.current.add(s.id);

    let cancelled = false;
    (async () => {
      setOptimizing({ done: 0, total: pending.length });
      for (let i = 0; i < pending.length; i++) {
        if (cancelled) return;
        const scene = pending[i];
        const webUrl = await backfillSceneWebVariant(scene.id, scene.image_path);
        if (cancelled) return;
        if (webUrl) setWebOverrides(prev => ({ ...prev, [scene.id]: webUrl }));
        setOptimizing({ done: i + 1, total: pending.length });
      }
      setOptimizing(null);
    })();
    return () => {
      cancelled = true;
      // Let an interrupted run (e.g. a refresh replaced `scenes`) pick these up again.
      for (const s of pending) {
        if (!webOverridesRef.current[s.id]) backfillTriedRef.current.delete(s.id);
      }
      setOptimizing(null);
    };
  }, [scenes, canEdit]);

  // ── scenes ────────────────────────────────────────────────────────────────

  const handleSelectScene = useCallback((id: string) => {
    setCurrentSceneId(id);
    setPendingCoords(null);
    setEditingHotspot(null);
    // link-mode persists across scene switches until toggled off
  }, []);

  const handleSetStart = async (sceneId: string) => {
    const previous = startSceneId;
    setStartSceneId(sceneId);
    const result = await setTourStartScene(projectId, sceneId);
    if (!result.success) {
      setStartSceneId(previous);
      toast({ title: 'Failed to set start scene', description: result.error ?? 'Please try again.', variant: 'destructive' });
    }
  };

  const handleRenameScene = async (sceneId: string, name: string) => {
    const result = await renameTourScene(sceneId, name, projectId);
    if (result.success) {
      setScenes(prev => prev.map(s => s.id === sceneId ? { ...s, name } : s));
    }
    return result;
  };

  const handleMoveScene = async (sceneId: string, direction: 'up' | 'down') => {
    const index = scenes.findIndex(s => s.id === sceneId);
    const swapWith = direction === 'up' ? index - 1 : index + 1;
    if (index === -1 || swapWith < 0 || swapWith >= scenes.length) return;

    const reordered = [...scenes];
    [reordered[index], reordered[swapWith]] = [reordered[swapWith], reordered[index]];
    const previous = scenes;
    setScenes(reordered);

    const result = await reorderTourScenes(projectId, reordered.map(s => s.id));
    if (!result.success) {
      setScenes(previous);
      toast({ title: 'Failed to reorder scenes', description: result.error ?? 'Please try again.', variant: 'destructive' });
    }
  };

  const handleDeleteScene = async (sceneId: string) => {
    const scene = scenes.find(s => s.id === sceneId);
    const ok = await confirm({
      title: `Delete "${scene ? tourSceneName(scene) : 'this scene'}"?`,
      description: 'Navigation links pointing to and from this scene will be removed too. This cannot be undone.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      destructive: true,
    });
    if (!ok) return;

    const result = await deleteTourScene(sceneId, projectId);
    if (!result.success) {
      toast({ title: 'Failed to delete scene', description: result.error ?? 'Please try again.', variant: 'destructive' });
      return;
    }
    // Deletion cascades (hotspots in/out, start scene fallback) — re-sync from the server.
    await refreshWorkspace();
  };

  const handleCaptureView = async (view: { pitch: number; yaw: number; hfov: number }) => {
    if (!currentScene) return;

    // While aiming, the same control saves the arrival view of one link rather
    // than the scene's own entry view.
    if (aimingLink) {
      setIsSavingView(true);
      const result = await updateTourHotspot(
        { hotspotId: aimingLink.hotspotId, targetPitch: view.pitch, targetYaw: view.yaw },
        projectId,
      );
      setIsSavingView(false);
      if (!result.success || !result.hotspot) {
        toast({ title: 'Failed to save arrival view', description: result.error ?? 'Please try again.', variant: 'destructive' });
        return;
      }
      const updated = result.hotspot;
      setHotspotsByScene(prev => ({
        ...prev,
        [updated.scene_id]: (prev[updated.scene_id] ?? []).map(h => h.id === updated.id ? updated : h),
      }));
      const back = aimingLink.returnSceneId;
      const from = aimingLink.fromSceneName;
      setAimingLink(null);
      if (back) handleSelectScene(back);
      toast({
        title: 'Arrival view saved',
        description: `Visitors arriving from ${from} will face this direction.`,
      });
      return;
    }

    setIsSavingView(true);
    const result = await updateTourSceneView(currentScene.id, view, projectId);
    setIsSavingView(false);
    if (!result.success) {
      toast({ title: 'Failed to save entry view', description: result.error ?? 'Please try again.', variant: 'destructive' });
      return;
    }
    setScenes(prev => prev.map(s => s.id === currentScene.id
      ? { ...s, initial_pitch: view.pitch, initial_yaw: view.yaw, initial_hfov: view.hfov }
      : s
    ));
    toast({ title: 'Entry view saved', description: 'Visitors will arrive in this scene facing this direction.' });
  };

  // ── navigation links (hotspots) ───────────────────────────────────────────

  const handleToggleLinkMode = () => {
    setLinkMode(v => !v);
    setPendingCoords(null);
    setEditingHotspot(null);
  };

  const handlePlaceHotspot = useCallback((pitch: number, yaw: number) => {
    setEditingHotspot(null);
    setPendingCoords({ pitch, yaw });
  }, []);

  const handleSelectHotspot = useCallback((id: string) => {
    const hotspot = Object.values(hotspotsByScene).flat().find(h => h.id === id);
    if (!hotspot) return;
    // Link mode ON: clicking an existing marker opens it for editing.
    if (linkMode) {
      setPendingCoords(null);
      setEditingHotspot(hotspot);
      return;
    }
    // Link mode OFF: a navigation marker walks to its target, like the player.
    // A tag has nowhere to walk, so it opens for editing instead of doing
    // nothing, which would read as a broken marker.
    if (hotspot.kind === 'info') {
      setEditingHotspot(hotspot);
      return;
    }
    if (hotspot.target_scene_id && sceneNameById.has(hotspot.target_scene_id)) {
      handleSelectScene(hotspot.target_scene_id);
    }
  }, [hotspotsByScene, linkMode, sceneNameById, handleSelectScene]);

  const closeLinkModal = () => {
    setPendingCoords(null);
    setEditingHotspot(null);
  };

  const handleSubmitLink = async (draft: MarkerDraft) => {
    if (!currentScene) return;
    const isTag = draft.kind === 'info';
    setIsSavingLink(true);

    if (pendingCoords) {
      const result = await createTourHotspot({
        sceneId: currentScene.id,
        kind: draft.kind,
        targetSceneId: draft.targetSceneId ?? undefined,
        pitch: pendingCoords.pitch,
        yaw: pendingCoords.yaw,
        label: draft.label || undefined,
        body: draft.body || undefined,
        linkUrl: draft.linkUrl || undefined,
      }, projectId);
      setIsSavingLink(false);
      if (!result.success || !result.hotspot) {
        toast({
          title: isTag ? 'Failed to add tag' : 'Failed to add link',
          description: result.error ?? 'Please try again.',
          variant: 'destructive',
        });
        return;
      }
      const hotspot = result.hotspot;
      setHotspotsByScene(prev => ({
        ...prev,
        [currentScene.id]: [...(prev[currentScene.id] ?? []), hotspot],
      }));
      // Keep link-mode ON so several exits can be placed in a row (like comment mode).
      closeLinkModal();
      return;
    }

    if (editingHotspot) {
      const result = await updateTourHotspot({
        hotspotId: editingHotspot.id,
        // The kind never changes after creation, so only that kind's own
        // fields are sent.
        ...(isTag
          ? { label: draft.label || null, body: draft.body || null, linkUrl: draft.linkUrl || null }
          : { targetSceneId: draft.targetSceneId ?? undefined, label: draft.label || null }),
      }, projectId);
      setIsSavingLink(false);
      if (!result.success || !result.hotspot) {
        toast({
          title: isTag ? 'Failed to update tag' : 'Failed to update link',
          description: result.error ?? 'Please try again.',
          variant: 'destructive',
        });
        return;
      }
      const hotspot = result.hotspot;
      setHotspotsByScene(prev => ({
        ...prev,
        [hotspot.scene_id]: (prev[hotspot.scene_id] ?? []).map(h => h.id === hotspot.id ? hotspot : h),
      }));
      closeLinkModal();
    }
  };

  // ── arrival direction ─────────────────────────────────────────────────────
  // Aiming happens in the target scene: the studio walks there, turns the view
  // to what a visitor should see on arrival, and saves it against this link.

  const handleAimArrival = () => {
    if (!editingHotspot?.target_scene_id) return;
    setAimingLink({
      hotspotId: editingHotspot.id,
      fromSceneName: currentScene ? tourSceneName(currentScene) : 'the previous scene',
      returnSceneId: currentScene?.id ?? null,
    });
    closeLinkModal();
    handleSelectScene(editingHotspot.target_scene_id);
  };

  const handleClearArrival = async () => {
    if (!editingHotspot) return;
    const hotspot = editingHotspot;
    setIsSavingLink(true);
    const result = await updateTourHotspot(
      { hotspotId: hotspot.id, targetPitch: null, targetYaw: null },
      projectId,
    );
    setIsSavingLink(false);
    if (!result.success || !result.hotspot) {
      toast({ title: 'Failed to clear arrival view', description: result.error ?? 'Please try again.', variant: 'destructive' });
      return;
    }
    const updated = result.hotspot;
    setHotspotsByScene(prev => ({
      ...prev,
      [updated.scene_id]: (prev[updated.scene_id] ?? []).map(h => h.id === updated.id ? updated : h),
    }));
    setEditingHotspot(updated);
    toast({ title: 'Arrival view cleared', description: "Visitors will arrive facing this scene's own entry view." });
  };

  const cancelAiming = () => {
    const back = aimingLink?.returnSceneId;
    setAimingLink(null);
    if (back) handleSelectScene(back);
  };

  const handleDeleteLink = async () => {
    if (!editingHotspot) return;
    const hotspot = editingHotspot;
    closeLinkModal();

    const snapshot = hotspotsByScene;
    setHotspotsByScene(prev => ({
      ...prev,
      [hotspot.scene_id]: (prev[hotspot.scene_id] ?? []).filter(h => h.id !== hotspot.id),
    }));

    const result = await deleteTourHotspot(hotspot.id, projectId);
    if (!result.success) {
      setHotspotsByScene(snapshot);
      toast({ title: 'Failed to remove link', description: result.error ?? 'Please try again.', variant: 'destructive' });
    }
  };

  // ── review: comments ──────────────────────────────────────────────────────

  const handleToggleCommentMode = useCallback(() => {
    setCommentMode(v => !v);
    setPendingPlacement(null);
    setSelectedCommentId(null);
  }, []);

  const handlePlaceComment = useCallback((placement: TourCommentPlacement) => {
    setSelectedCommentId(null);
    setPendingPlacement(placement);
  }, []);

  const handleSelectComment = useCallback((id: string) => {
    // An empty id is the thread panel's "back" button clearing the selection.
    setSelectedCommentId(id || null);
    if (id) setCommentFocusNonce(n => n + 1);
    setPendingPlacement(null);
  }, []);

  const handleSubmitComment = async (text: string) => {
    const placement = pendingPlacement;
    if (!placement) return;
    // Comment mode stays on so several points can be marked in a row; only the
    // composer closes.
    setPendingPlacement(null);

    const result = await createTourComment(
      projectId,
      placement.sceneId,
      text,
      currentUserName,
      placement.pitch,
      placement.yaw,
      placement.hfov || undefined,
    );
    if (!result.success || !result.comment) {
      toast({ title: 'Failed to add comment', description: result.error ?? 'Please try again.', variant: 'destructive' });
      return;
    }
    const created = result.comment;
    setCommentsByScene(prev => ({
      ...prev,
      [placement.sceneId]: [...(prev[placement.sceneId] ?? []), created],
    }));
    setSelectedCommentId(created.id);
  };

  /** Apply a change to one comment wherever it sits, leaving the rest alone. */
  const patchComment = (id: string, change: (c: TourComment) => TourComment) =>
    setCommentsByScene(prev => {
      const next: Record<string, TourComment[]> = {};
      for (const [sceneId, list] of Object.entries(prev)) {
        next[sceneId] = list.map(c => (c.id === id ? change(c) : c));
      }
      return next;
    });

  const handleResolveComment = async (id: string) => {
    const flip = (c: TourComment): TourComment => ({
      ...c,
      status: c.status === 'resolved' ? 'active' : 'resolved',
    });
    patchComment(id, flip);
    const result = await resolveTourComment(id);
    if (!result.success) {
      patchComment(id, flip); // toggle back
      toast({ title: 'Failed to update status', description: result.error ?? 'Please try again.', variant: 'destructive' });
    }
  };

  const handleEditComment = async (id: string, text: string) => {
    let previous = '';
    patchComment(id, c => { previous = c.content; return { ...c, content: text }; });
    const result = await updateTourComment(id, text);
    if (!result.success) {
      patchComment(id, c => ({ ...c, content: previous }));
      toast({ title: 'Failed to update comment', description: result.error ?? 'Please try again.', variant: 'destructive' });
    }
    return result;
  };

  const handleDeleteComment = async (id: string) => {
    const ok = await confirm({
      title: 'Delete this comment?',
      description: 'Its replies will be removed too. This cannot be undone.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      destructive: true,
    });
    if (!ok) return;

    const snapshot = commentsByScene;
    setCommentsByScene(prev => {
      const next: Record<string, TourComment[]> = {};
      for (const [sceneId, list] of Object.entries(prev)) {
        next[sceneId] = list.filter(c => c.id !== id);
      }
      return next;
    });
    setSelectedCommentId(null);

    const result = await deleteTourComment(id);
    if (!result.success) {
      setCommentsByScene(snapshot);
      toast({ title: 'Failed to delete comment', description: result.error ?? 'Please try again.', variant: 'destructive' });
    }
  };

  const switchMode = (next: 'edit' | 'review') => {
    setMode(next);
    setLinkMode(false);
    closeLinkModal();
    setCommentMode(false);
    setSelectedCommentId(null);
    setPendingPlacement(null);
  };

  const linkModalOpen = !!pendingCoords || !!editingHotspot;

  return (
    <div className="h-screen bg-background text-foreground flex flex-col">
      {/* ── top nav ── */}
      <header className="h-14 flex items-center justify-between px-4 border-b border-border/50 bg-background shrink-0 z-10">
        <div className="flex items-center gap-3 min-w-0">
          <IconTooltip label="Back to tours">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              onClick={() => router.push('/tours')}
              aria-label="Back to tours"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </IconTooltip>
          <div className="w-8 h-8 flex items-center justify-center overflow-hidden shrink-0">
            <Image src="/logo.png" alt="Company logo" width={32} height={32} className="object-contain h-full w-full" />
          </div>
          <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
            — ExposéProfi
          </div>
          <TruncatedName name={projectName} className="text-sm font-medium text-foreground truncate max-w-[16rem]" />
        </div>

        {/* Edit / Preview segmented toggle */}
        <div className="flex items-center rounded-lg bg-muted p-0.5">
          <button
            onClick={() => switchMode('edit')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              mode === 'edit' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Pencil size={12} />
            Edit
          </button>
          <button
            onClick={() => switchMode('review')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
              mode === 'review' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <MessageSquare size={12} />
            Review
          </button>
        </div>

        <div className="flex items-center gap-2">
          {optimizing && (
            <span
              className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground"
              title="Creating fast-loading copies of older scenes. Originals are kept."
            >
              <Loader2 size={12} className="animate-spin" />
              Optimizing scenes {optimizing.done}/{optimizing.total}
            </span>
          )}
          {canEdit && scenes.length > 0 && (
            <IconTooltip label="Floor plan">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsPlanModalOpen(true)}
                className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <MapIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Plan</span>
              </Button>
            </IconTooltip>
          )}
          {currentUserRole === 'admin' && (
            <TourAccessManager projectId={projectId} tourName={projectName} />
          )}
          {currentUserRole !== 'supplier' && (
            // Suppliers deliver into the tour; sending it to a client is the
            // agency's call, and the action refuses them anyway.
            <ShareLinkManager
              resourceType="tour_project"
              resourceId={projectId}
              createdBy="user"
              resourceName={projectName}
            />
          )}
        </div>
      </header>

      {/* ── body ── */}
      <div className="flex-1 flex overflow-hidden">
        {scenes.length === 0 ? (
          <div className="flex-1 flex items-center justify-center bg-gray-100">
            <div className="bg-white p-8 rounded-lg shadow-lg max-w-md w-full text-center">
              <div className="mb-4 flex justify-center">
                <div className="p-4 bg-blue-50 rounded-full">
                  <Upload className="h-8 w-8 text-blue-600" />
                </div>
              </div>
              <h2 className="text-xl font-semibold mb-2">No scenes yet</h2>
              <p className="text-gray-500">
                Use “Add scenes” in the right panel to upload one 360° equirectangular
                photo per room, then link them into a walkable tour.
              </p>
            </div>
          </div>
        ) : mode === 'review' ? (
          <>
            <PanoramaCommentsSidebar
              images={commentGroups}
              currentImageId={viewingSceneId ?? ''}
              selectedPinId={selectedCommentId}
              onSelectPin={handleSelectComment}
              onResolve={handleResolveComment}
              onTabChange={setCommentTab}
              currentUser={currentUserName}
              userRole={currentUserRole}
              projectId={projectId}
              onEditComment={handleEditComment}
              onDeleteComment={handleDeleteComment}
              loadReplies={getTourReplies}
              sendReply={createTourReply}
              emptyHint={'No comments yet. Click \u201cAdd comment\u201d, then click anywhere in the tour.'}
            />
            <TourPlayer
              tourName={projectName}
              scenes={playerScenes}
              startSceneId={startSceneId}
              comments={playerComments}
              selectedCommentId={selectedCommentId}
              commentFocusNonce={commentFocusNonce}
              commentMode={commentMode}
              onToggleCommentMode={handleToggleCommentMode}
              onPlaceComment={handlePlaceComment}
              onSelectComment={handleSelectComment}
              canComment={canEdit}
              onSceneChange={setViewingSceneId}
              floorPlanUrl={floorPlanPath}
            />
          </>
        ) : currentScene ? (
          <>
          {aimingLink && (
            <div className="absolute inset-x-0 top-0 z-30 flex flex-wrap items-center justify-center gap-3 bg-orange-600/95 px-4 py-2.5 text-white shadow-lg">
              <Compass className="h-4 w-4 shrink-0" />
              <p className="text-sm font-medium">
                Turn the view to what a visitor should see arriving from{' '}
                <span className="font-semibold">{aimingLink.fromSceneName}</span>, then save it.
              </p>
              <button
                type="button"
                onClick={cancelAiming}
                className="rounded-md px-2 py-1 text-xs font-semibold text-white/85 transition-colors hover:bg-white/15 hover:text-white"
              >
                Cancel
              </button>
            </div>
          )}
          <TourEditorViewer
            scene={{
              id: currentScene.id,
              name: tourSceneName(currentScene),
              url: currentScene.web_url || currentScene.image_path,
              initialPitch: currentScene.initial_pitch ?? 0,
              initialYaw: currentScene.initial_yaw ?? 0,
              initialHfov: currentScene.initial_hfov ?? 110,
            }}
            hotspots={editorHotspots}
            selectedHotspotId={editingHotspot?.id ?? null}
            linkMode={linkMode}
            onToggleLinkMode={handleToggleLinkMode}
            onPlaceHotspot={handlePlaceHotspot}
            onSelectHotspot={handleSelectHotspot}
            onCaptureView={handleCaptureView}
            isSavingView={isSavingView}
            readOnly={!canEdit}
          />
          </>
        ) : null}

        {mode === 'edit' && (
          <TourScenesSidebar
            scenes={sidebarScenes}
            currentSceneId={currentScene?.id ?? ''}
            projectId={projectId}
            onSelectScene={handleSelectScene}
            onScenesChanged={refreshWorkspace}
            onSetStart={handleSetStart}
            onRename={handleRenameScene}
            onMove={handleMoveScene}
            onDelete={handleDeleteScene}
            canEdit={canEdit}
          />
        )}
      </div>

      {/* Floating composer for a brand-new pin; existing comments open in the
          sidebar's slide-in thread, exactly as on the other review surfaces. */}
      {pendingPlacement && (
        <PanoramaCommentModal
          position={pendingPlacement.screen}
          isNew
          currentUser={currentUserName}
          userRole={currentUserRole}
          projectId={projectId}
          onClose={() => setPendingPlacement(null)}
          onSubmit={handleSubmitComment}
        />
      )}

      <TourPlanModal
        open={isPlanModalOpen}
        projectId={projectId}
        planUrl={floorPlanPath}
        scenes={planScenes}
        onClose={() => setIsPlanModalOpen(false)}
        onChanged={refreshWorkspace}
      />

      <TourLinkModal
        open={linkModalOpen}
        mode={pendingCoords ? 'create' : 'edit'}
        candidateScenes={candidateScenes}
        initialKind={editingHotspot?.kind ?? 'navigate'}
        initialTargetId={editingHotspot?.target_scene_id ?? null}
        initialLabel={editingHotspot?.label ?? ''}
        initialBody={editingHotspot?.body ?? ''}
        initialLinkUrl={editingHotspot?.link_url ?? ''}
        arrivalView={
          editingHotspot?.target_pitch != null && editingHotspot?.target_yaw != null
            ? { pitch: editingHotspot.target_pitch, yaw: editingHotspot.target_yaw }
            : null
        }
        isSaving={isSavingLink}
        onSubmit={handleSubmitLink}
        onDelete={editingHotspot ? handleDeleteLink : undefined}
        onAimArrival={editingHotspot?.kind !== 'info' ? handleAimArrival : undefined}
        onClearArrival={handleClearArrival}
        onClose={closeLinkModal}
      />
    </div>
  );
}
