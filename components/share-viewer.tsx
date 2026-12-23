/**
 * ShareViewer — guest annotation experience for share-link recipients.
 * Visually identical to the project page. Upload / share actions are hidden
 * because guests are unauthenticated (those features require a session).
 */
'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { TruncatedName } from '@/components/ui/truncated-name';
import DownloadFeedbackButton from '@/components/report/download-feedback-button';
import { useRouter } from 'next/navigation';
import ImageViewer from '@/components/annotation/image-viewer';
import LiveViewer, { type LivePin } from '@/components/website/live-viewer';
import CommentModal from '@/components/annotation/comment-modal';
import CommentsSidebar from '@/components/annotation/comments-sidebar';
import ThumbnailsSidebar from '@/components/annotation/thumbnails-sidebar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useImagePreloader } from '@/hooks/use-image-preloader';
import { useConfirm } from '@/components/confirm-dialog';
import type { ShareLink } from '@/app/actions/share-links';
import type { Shape } from '@/types/drawing';
import type { AttachmentRecord } from '@/app/actions/storage';
import type { PinAnchor } from '@/lib/website/anchor-schema';
import { samePage } from '@/lib/website/url';
import {
  uploadShareCommentAttachments,
  deleteShareCommentAttachment,
} from '@/lib/share-comment-attachments';
import { ArrowLeft, CheckCircle2, CheckCheck } from 'lucide-react';
import { isCustomerComment } from '@/lib/comment-permissions';

type GuestAttachment = AttachmentRecord & { signedUrl: string };

interface Pin {
  id: string;
  number: number;
  x: number;
  y: number;
  content: string;
  author: string;
  timestamp: string;
  status: 'active' | 'resolved';
  drawingData?: Shape | Shape[];
  attachments?: (AttachmentRecord & { signedUrl: string })[];
  /** Website reviews: the element the pin is attached to. */
  anchor?: PinAnchor | null;
  /** 'customer' when written through a share link — locked against edit/delete. */
  authorRole?: string | null;
}

interface ThreadData {
  id: string;
  name: string;
  url: string;
  /** The page this thread reviews. Website reviews only; null for images. */
  sourceUrl: string | null;
  pins: Pin[];
}

interface ShareViewerProps {
  shareLink: ShareLink;
  resourceData: any;
  token: string;
  /**
   * Set when the share points at a website review. Its presence is what swaps
   * the still image for the live site — everything else on this screen
   * (comments, replies, attachments, resolve, PDF) is already shared.
   */
  website?: { projectId: string; siteUrl: string };
}

/** Normalize a pin's drawingData (single shape, array, or none) to a flat array. */
function toShapeArray(drawingData?: Shape | Shape[]): Shape[] {
  if (!drawingData) return [];
  return Array.isArray(drawingData) ? drawingData : [drawingData];
}

function dbCommentToPin(
  c: any,
  attachmentsByComment?: Record<string, (AttachmentRecord & { signedUrl: string })[]>,
): Pin {
  return {
    id: c.id,
    number: c.display_number ?? c.pin_number ?? 1,
    x: c.x_position ?? 50,
    y: c.y_position ?? 50,
    content: c.content,
    author: c.user_name,
    timestamp: c.created_at ? new Date(c.created_at).toLocaleDateString() : '',
    status: c.status === 'resolved' ? 'resolved' : 'active',
    drawingData: c.drawing_data ?? undefined,
    attachments: attachmentsByComment?.[c.id] ?? [],
    anchor: c.anchor ?? null,
    authorRole: c.author_role ?? null,
  };
}

function buildThreads(resourceData: any): ThreadData[] {
  const attachmentsByComment = resourceData.attachmentsByComment;
  if (resourceData.type === 'thread') {
    return [{
      id: resourceData.thread.id,
      name: resourceData.thread.thread_name || resourceData.thread.image_filename || 'Image',
      url: resourceData.thread.image_path,
      sourceUrl: resourceData.thread.source_url ?? null,
      pins: (resourceData.comments || []).map((c: any) => dbCommentToPin(c, attachmentsByComment)),
    }];
  }
  return (resourceData.threads || []).map((t: any, i: number) => ({
    id: t.id,
    name: t.thread_name || t.image_filename || `Image ${i + 1}`,
    url: t.image_path,
    sourceUrl: t.source_url ?? null,
    pins: (resourceData.commentsByThread?.[t.id] || []).map((c: any) =>
      dbCommentToPin(c, attachmentsByComment),
    ),
  }));
}

export default function ShareViewer({ shareLink, resourceData, token, website }: ShareViewerProps) {
  const canComment = shareLink.permissions === 'comment' || shareLink.permissions === 'draw_and_comment';
  const canDraw = shareLink.permissions === 'draw_and_comment';
  const { toast } = useToast();
  const confirm = useConfirm();

  // Guest name — persisted in localStorage
  const [guestName, setGuestName] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [nameConfirmed, setNameConfirmed] = useState(false);

  const [threads, setThreads] = useState<ThreadData[]>(() => buildThreads(resourceData));
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [modalPosition, setModalPosition] = useState({ x: 0, y: 0 });
  const [pendingPinPos, setPendingPinPos] = useState<{ x: number; y: number; anchor?: PinAnchor } | null>(null);
  const [pendingShapes, setPendingShapes] = useState<Shape[]>([]);
  const [selectedPin, setSelectedPin] = useState<string | null>(null);
  const [isNewPin, setIsNewPin] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hoveredPin, setHoveredPin] = useState<string | null>(null);
  const [commentTab, setCommentTab] = useState<'active' | 'resolved'>('active');

  const [hasAddedComment, setHasAddedComment] = useState(false);
  const [ownCommentCount, setOwnCommentCount] = useState(0);
  const [reviewIntent, setReviewIntent] = useState<'leave' | 'done' | null>(null);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [thanksOpen, setThanksOpen] = useState(false);
  const pendingNavigationRef = useRef(false);
  const allowNavigationRef = useRef(false);
  // Guards against sending the review-complete notification more than once.
  const reviewSendRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    try {
      const visited: string[] = JSON.parse(localStorage.getItem('share_visited_tokens') || '[]');
      if (!visited.includes(token)) {
        visited.push(token);
        localStorage.setItem('share_visited_tokens', JSON.stringify(visited));
      }
    } catch { /* ignore */ }

    const stored = localStorage.getItem('share_guest_name');
    if (stored) {
      setGuestName(stored);
      setNameInput(stored);
      setNameConfirmed(true);
    }
  }, [token]);

  const confirmName = () => {
    const n = nameInput.trim();
    if (!n) return;
    setGuestName(n);
    setNameConfirmed(true);
    localStorage.setItem('share_guest_name', n);
  };

  // Pin numbers come from the stored `display_number` allocated server-side per
  // project (see mapping above). They are deliberately NOT re-derived from array
  // position: the supplier and the project owner quote these numbers to each
  // other, so both views must show the same immutable number for a comment.
  const currentThread = threads[currentIndex];
  const threadPins = currentThread?.pins || [];

  // ── website reviews: which page the frame is showing ────────────────────
  // A guest may follow links off the reviewed page, so the address is its own
  // state rather than a read of the current thread. Commenting is only offered
  // while the address matches a page that is actually part of the review —
  // a guest cannot add pages, so a comment elsewhere would have nowhere to go.
  const [liveUrl, setLiveUrl] = useState<string>('');
  useEffect(() => {
    if (!website) return;
    const next = currentThread?.sourceUrl || website.siteUrl;
    if (next) setLiveUrl(next);
  }, [website, currentThread?.sourceUrl]);

  // Same notion of "the same page" as the workspace (lib/website/url).
  const liveThreadIndex = website && liveUrl
    ? threads.findIndex(t => samePage(t.sourceUrl, liveUrl))
    : -1;
  const isTrackedPage = liveThreadIndex !== -1;

  // Pins belong to the page in the frame. On a page that is not part of the
  // review there are none — the previous page's must not stay up over it.
  const pins = useMemo(
    () => (website && liveUrl && !isTrackedPage ? [] : threadPins),
    [website, liveUrl, isTrackedPage, threadPins],
  );

  /** The frame moved: whatever was being written belongs to the old page. */
  const liveUrlRef = useRef(liveUrl);
  liveUrlRef.current = liveUrl;
  const handleFrameUrlChange = useCallback((next: string) => {
    if (!samePage(liveUrlRef.current, next)) {
      setShowModal(false);
      setIsNewPin(false);
      setSelectedPin(null);
      setPendingPinPos(null);
      setPendingShapes([]);
    }
    setLiveUrl(next);
  }, []);

  // Following a link to another page of the review moves the whole screen —
  // sidebar, pin numbering and all — onto that page's thread.
  useEffect(() => {
    if (liveThreadIndex !== -1 && liveThreadIndex !== currentIndex) setCurrentIndex(liveThreadIndex);
  }, [liveThreadIndex]);

  // Warm the browser cache for full-size images so switching is instant. The
  // viewer renders originals unoptimized, so an unwarmed switch otherwise stalls
  // on a fresh multi-MB fetch + decode.
  const imageUrls = useMemo(() => threads.map(t => t.url).filter(Boolean), [threads]);
  useImagePreloader(imageUrls, currentIndex);
  // Pins shown on the image follow the sidebar's active/resolved tab, so resolved
  // pins only appear while viewing the Resolved tab (matching the main project
  // view). Without this, resolved pins linger on the image alongside active ones.
  const visiblePins = pins.filter(p =>
    commentTab === 'resolved' ? p.status === 'resolved' : p.status !== 'resolved'
  );
  // Drawings render only for the active pin (selected click takes priority over
  // hover), matching the main project view.
  const drawnShapes: Shape[] = (() => {
    const activeId = selectedPin ?? hoveredPin;
    if (!activeId) return [];
    const pin = visiblePins.find(p => p.id === activeId);
    if (!pin?.drawingData) return [];
    return Array.isArray(pin.drawingData) ? pin.drawingData : [pin.drawingData];
  })();

  const handleImageClick = (x: number, y: number, anchor?: PinAnchor) => {
    if (!canComment || !nameConfirmed) return;
    setPendingPinPos({ x, y, anchor });
    setModalPosition({ x, y });
    setSelectedPin(null);
    setIsNewPin(true);
    setShowModal(true);
  };

  // Guests may only undo their own saved drawings on the current image.
  const guestKey = guestName.trim().toLowerCase();
  const isOwnSavedDrawing = useCallback(
    (pin: Pin) =>
      !pin.id.startsWith('local_') &&
      !isCustomerComment(pin) &&
      (pin.author ?? '').trim().toLowerCase() === guestKey &&
      guestKey.length > 0 &&
      toShapeArray(pin.drawingData).length > 0,
    [guestKey],
  );
  const canUndoDrawing = pendingShapes.length > 0 || pins.some(isOwnSavedDrawing);

  const handleUndoDrawing = useCallback(async () => {
    // 1) Peel unsaved strokes first.
    if (pendingShapes.length > 0) {
      setPendingShapes(prev => prev.slice(0, -1));
      return;
    }
    // 2) Then peel the last shape off the most recent saved drawing of mine.
    const thread = threads[currentIndex];
    if (!thread) return;
    const target = [...thread.pins].reverse().find(isOwnSavedDrawing);
    if (!target) return;

    const nextShapes = toShapeArray(target.drawingData).slice(0, -1);
    const willDelete = nextShapes.length === 0;
    // Removing the last shape deletes the whole annotation — confirm first so
    // the user sees that the pin and its comment go with it.
    if (willDelete) {
      const ok = await confirm({
        title: 'Remove this drawing?',
        description: target.content
          ? `This deletes the pin, its drawing, and the comment "${target.content}". This cannot be undone.`
          : 'This deletes the pin and its drawing. This cannot be undone.',
        confirmText: 'Remove',
        cancelText: 'Cancel',
        destructive: true,
      });
      if (!ok) return;
    }
    const snapshot = threads;
    setThreads(prev => prev.map((t, i) =>
      i !== currentIndex ? t : {
        ...t,
        pins: willDelete
          // Last shape removed — drop the whole pin/comment.
          ? t.pins.filter(p => p.id !== target.id)
          : t.pins.map(p => p.id === target.id ? { ...p, drawingData: nextShapes } : p),
      }
    ));
    if (willDelete && selectedPin === target.id) {
      setSelectedPin(null);
      setShowModal(false);
    }

    fetch('/api/share/comment/drawing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        commentId: target.id,
        userName: guestName,
        drawingData: nextShapes,
      }),
    })
      .then(async (res) => {
        const r = await res.json().catch(() => ({}));
        if (!r.success) throw new Error(r.error || `Request failed (${res.status})`);
      })
      .catch((e) => {
        setThreads(snapshot);
        toast({
          title: 'Unable to undo drawing',
          description: e?.message || 'Please try again.',
          variant: 'destructive',
        });
      });
  }, [pendingShapes.length, threads, currentIndex, isOwnSavedDrawing, selectedPin, token, guestName, confirm, toast]);

  const handleShapeComplete = (shape: Shape, center: { x: number; y: number }, anchor?: PinAnchor) => {
    if (!canComment || !nameConfirmed) return;
    setPendingShapes(prev => [...prev, shape]);
    setPendingPinPos(prev => prev ?? { ...center, anchor });
    setModalPosition(prev => (showModal ? prev : center));
    if (!showModal) {
      setSelectedPin(null);
      setIsNewPin(true);
      setShowModal(true);
    }
  };

  /**
   * Takes back a comment this guest wrote. The row survives with status
   * 'deleted' (see lib/comment-retraction.ts); here it simply leaves the view.
   */
  const handleRetractComment = useCallback(async (commentId: string) => {
    if (!guestName) return { success: false, error: 'Please confirm your name first' };

    const res = await fetch('/api/share/comment/retract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, commentId, userName: guestName }),
    })
      .then(r => r.json())
      .catch(() => ({ success: false, error: 'Could not reach the server' }));

    if (res?.success) {
      // Drop it locally rather than refetching the whole review.
      setThreads(prev =>
        prev.map(t => ({ ...t, pins: t.pins.filter(p => p.id !== commentId) })),
      );
      setSelectedPin(null);
    }
    return res as { success: boolean; error?: string };
  }, [guestName, token]);

  const handleEditComment = useCallback(async (commentId: string, newText: string) => {
    const trimmed = newText.trim();
    if (!trimmed) return { success: false, error: 'Comment cannot be empty' };
    if (!guestName) return { success: false, error: 'Please confirm your name first' };

    let previousContent = '';
    setThreads(prev => prev.map(t => {
      if (!t.pins.some(p => p.id === commentId)) return t;
      return {
        ...t,
        pins: t.pins.map(pin => {
          if (pin.id !== commentId) return pin;
          previousContent = pin.content;
          return { ...pin, content: trimmed };
        }),
      };
    }));

    try {
      const res = await fetch('/api/share/comment/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          commentId,
          userName: guestName,
          content: trimmed,
        }),
      });
      const result = await res.json();
      if (!result.success) {
        setThreads(prev => prev.map(t => {
          if (!t.pins.some(p => p.id === commentId)) return t;
          return {
            ...t,
            pins: t.pins.map(p => p.id === commentId ? { ...p, content: previousContent } : p),
          };
        }));
        toast({
          title: 'Failed to update comment',
          description: result.error ?? 'Please try again.',
          variant: 'destructive',
        });
        return { success: false, error: result.error ?? 'Failed to update comment' };
      }
      return { success: true };
    } catch (e: any) {
      setThreads(prev => prev.map(t => {
        if (!t.pins.some(p => p.id === commentId)) return t;
        return {
          ...t,
          pins: t.pins.map(p => p.id === commentId ? { ...p, content: previousContent } : p),
        };
      }));
      toast({
        title: 'Failed to update comment',
        description: e?.message || 'Please try again.',
        variant: 'destructive',
      });
      return { success: false, error: e?.message ?? 'Failed to update comment' };
    }
  }, [guestName, token, toast]);

  // ── Guest attachments & replies ───────────────────────────────────────────
  // Guests are unauthenticated, so attachment/reply writes go through the
  // token-validated share API (the server derives the project and enforces that
  // a guest only touches their own comments).

  const updatePinAttachments = useCallback((
    commentId: string,
    updater: (prev: GuestAttachment[]) => GuestAttachment[],
  ) => {
    setThreads(prev => prev.map(t => {
      if (!t.pins.some(p => p.id === commentId)) return t;
      return {
        ...t,
        pins: t.pins.map(p =>
          p.id === commentId ? { ...p, attachments: updater(p.attachments ?? []) } : p,
        ),
      };
    }));
  }, []);

  const handleGuestAddAttachment = useCallback(async (commentId: string, files: File[]) => {
    if (!guestName) return;
    const { uploaded, failed } = await uploadShareCommentAttachments(token, commentId, guestName, files);
    if (uploaded.length) {
      updatePinAttachments(commentId, prev => [...prev, ...uploaded]);
    }
    if (failed.length) {
      toast({
        title: 'Some attachments failed to upload',
        description: failed.join(', '),
        variant: 'destructive',
      });
    }
  }, [guestName, token, toast, updatePinAttachments]);

  const handleGuestDeleteAttachment = useCallback(async (commentId: string, attachmentId: string) => {
    if (!guestName) return;
    let removed: GuestAttachment | undefined;
    updatePinAttachments(commentId, prev => {
      removed = prev.find(a => a.id === attachmentId);
      return prev.filter(a => a.id !== attachmentId);
    });
    const result = await deleteShareCommentAttachment(token, attachmentId, guestName);
    if (!result.success) {
      if (removed) updatePinAttachments(commentId, prev => [...prev, removed!]);
      toast({
        title: 'Failed to remove attachment',
        description: result.error ?? 'Please try again.',
        variant: 'destructive',
      });
    }
  }, [guestName, token, toast, updatePinAttachments]);

  // Used by the thread-detail reply composer to upload attachments on a reply.
  const handleGuestUploadAttachments = useCallback(async (commentId: string, files: File[]) => {
    if (!guestName) return { failed: files.map(f => f.name) };
    const { failed } = await uploadShareCommentAttachments(token, commentId, guestName, files);
    return { failed };
  }, [guestName, token]);

  const handleGuestCreateReply = useCallback(async (commentId: string, content: string, userName: string) => {
    try {
      const res = await fetch('/api/share/comment/reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, commentId, userName, content }),
      });
      const result = await res.json();
      if (result.success && result.reply) {
        return { success: true, reply: result.reply };
      }
      return { success: false, error: result.error || 'Failed to send reply' };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Failed to send reply' };
    }
  }, [token]);

  // Reviewers with comment access can toggle a comment's resolved state to
  // confirm a revision is done. Optimistically flips the pin, then persists.
  const handleResolve = useCallback(async (commentId: string) => {
    if (commentId.startsWith('local_')) return; // not saved yet

    let previousStatus: 'active' | 'resolved' = 'active';
    setThreads(prev => prev.map(t => {
      if (!t.pins.some(p => p.id === commentId)) return t;
      return {
        ...t,
        pins: t.pins.map(pin => {
          if (pin.id !== commentId) return pin;
          previousStatus = pin.status;
          return { ...pin, status: pin.status === 'resolved' ? 'active' : 'resolved' };
        }),
      };
    }));

    const revert = () => setThreads(prev => prev.map(t => {
      if (!t.pins.some(p => p.id === commentId)) return t;
      return {
        ...t,
        pins: t.pins.map(p => p.id === commentId ? { ...p, status: previousStatus } : p),
      };
    }));

    try {
      const res = await fetch('/api/share/comment/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, commentId }),
      });
      const result = await res.json();
      if (!result.success) {
        revert();
        toast({
          title: 'Failed to update status',
          description: result.error ?? 'Please try again.',
          variant: 'destructive',
        });
      }
    } catch (e: any) {
      revert();
      toast({
        title: 'Failed to update status',
        description: e?.message || 'Please try again.',
        variant: 'destructive',
      });
    }
  }, [token, toast]);

  const handleAddComment = async (text: string, attachmentFiles: File[] = []) => {
    if (!currentThread || !pendingPinPos) return;
    setSaveError(null);

    const localId = `local_${Date.now()}`;
    const optimisticPin: Pin = {
      id: localId,
      // Provisional only — the server allocates the real project-wide number and
      // it replaces this when the comment is confirmed below.
      number: threads.reduce(
        (max, t) => t.pins.reduce((m, pin) => Math.max(m, pin.number ?? 0), max),
        0
      ) + 1,
      x: pendingPinPos.x,
      y: pendingPinPos.y,
      content: text,
      author: guestName || 'Guest',
      timestamp: new Date().toLocaleDateString(),
      status: 'active',
      drawingData: pendingShapes.length > 0 ? pendingShapes : undefined,
      anchor: pendingPinPos.anchor ?? null,
      // The server tags every share-link comment as customer-written. Say so
      // up front too, or the team-only Edit button flashes on this pin until
      // the save returns.
      authorRole: 'customer',
    };
    setThreads(prev =>
      prev.map((t, i) => i === currentIndex ? { ...t, pins: [...t.pins, optimisticPin] } : t),
    );
    setSelectedPin(localId);
    setShowModal(false);
    setIsNewPin(false);
    const savedPos = pendingPinPos;
    const savedShapes = pendingShapes;
    setPendingPinPos(null);
    setPendingShapes([]);

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/share/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          threadId: currentThread.id,
          userName: guestName,
          content: text,
          xPosition: savedPos.x,
          yPosition: savedPos.y,
          drawingData: savedShapes.length > 0 ? savedShapes : null,
          anchor: savedPos.anchor,
        }),
      });
      const result = await res.json();
      if (result.success && result.comment) {
        const realPin = dbCommentToPin(result.comment);
        setThreads(prev =>
          prev.map((t, i) =>
            i === currentIndex
              ? { ...t, pins: t.pins.map(p => p.id === localId ? realPin : p) }
              : t,
          ),
        );
        setSelectedPin(realPin.id);
        setHasAddedComment(true);
        setOwnCommentCount(c => c + 1);

        // Upload any attachments now that we have the real comment id.
        if (attachmentFiles.length > 0) {
          const { uploaded, failed } = await uploadShareCommentAttachments(
            token, realPin.id, guestName, attachmentFiles,
          );
          if (uploaded.length) {
            updatePinAttachments(realPin.id, prev => [...prev, ...uploaded]);
          }
          if (failed.length) {
            toast({
              title: 'Some attachments failed to upload',
              description: failed.join(', '),
              variant: 'destructive',
            });
          }
        }
      } else {
        throw new Error(result.error || 'Save failed');
      }
    } catch (e: any) {
      setThreads(prev =>
        prev.map((t, i) =>
          i === currentIndex
            ? { ...t, pins: t.pins.filter(p => p.id !== localId) }
            : t,
        ),
      );
      setSelectedPin(null);
      toast({
        title: 'Comment failed to save',
        description: e?.message || 'Could not save comment. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // The report is per-project; a single-image share still belongs to one, and
  // the API accepts that case for the owning project.
  const reportProjectId: string | null =
    resourceData.project?.id ?? resourceData.thread?.project_id ?? null;

  const projectName =
    resourceData.type === 'project'
      ? resourceData.project?.project_name
      : resourceData.thread?.markup_projects?.project_name || 'Shared Project';

  useDocumentTitle(projectName);

  // Kick off the notification in the background so the thank-you state appears
  // immediately, but still report a failure when one comes back. `reviewSendRef`
  // makes this idempotent: the confirm button, the leave guard, and the
  // back-button guard can all reach it, and the reviewer must not trigger two
  // emails for one review.
  const submitReviewCompleteBackground = useCallback(() => {
    if (reviewSendRef.current) return;
    reviewSendRef.current = true;

    fetch('/api/share/review-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        reviewerName: guestName || 'Guest',
        commentCount: ownCommentCount,
      }),
      keepalive: true,
    })
      .then(async (res) => {
        if (!res.ok) {
          const result = await res.json().catch(() => ({}));
          throw new Error(result?.error || `Request failed (${res.status})`);
        }
      })
      .catch((e) => {
        console.error('[review-complete] notify failed', e);
        // Allow a retry: the email demonstrably did not go out.
        reviewSendRef.current = false;
        toast({
          title: 'Notification was not sent',
          description: e?.message || 'Your comments are saved. Please let the team know directly.',
          variant: 'destructive',
        });
      });
  }, [token, guestName, ownCommentCount, toast]);

  const closeReviewModal = useCallback(() => {
    setReviewIntent(null);
  }, []);

  const handleLeaveAttempt = useCallback((e: React.MouseEvent) => {
    if (!hasAddedComment || reviewSubmitted || allowNavigationRef.current) return;
    e.preventDefault();
    setReviewIntent('leave');
  }, [hasAddedComment, reviewSubmitted]);

  const handleDoneClick = useCallback(() => {
    if (reviewSubmitted) return;
    setReviewIntent('done');
  }, [reviewSubmitted]);

  const handleConfirmDone = useCallback(() => {
    pendingNavigationRef.current = reviewIntent === 'leave';
    setReviewIntent(null);
    setReviewSubmitted(true);
    setThanksOpen(true);
    submitReviewCompleteBackground();
  }, [reviewIntent, submitReviewCompleteBackground]);

  const handleThanksClose = useCallback(() => {
    setThanksOpen(false);
    if (pendingNavigationRef.current) {
      pendingNavigationRef.current = false;
      allowNavigationRef.current = true;
      router.push('/');
    }
  }, [router]);

  const handleLeaveAnyway = useCallback(() => {
    setReviewIntent(null);
    allowNavigationRef.current = true;
    router.push('/');
  }, [router]);

  // Native browser-close warning when there are unconfirmed comments
  useEffect(() => {
    if (!hasAddedComment || reviewSubmitted) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasAddedComment, reviewSubmitted]);

  // Browser back-button guard: push a sentinel state and re-push on popstate
  useEffect(() => {
    if (!hasAddedComment || reviewSubmitted) return;
    if (typeof window === 'undefined') return;

    const SENTINEL = { __reviewGuard: true };
    window.history.pushState(SENTINEL, '', window.location.href);

    const onPopState = () => {
      if (allowNavigationRef.current) return;
      window.history.pushState(SENTINEL, '', window.location.href);
      setReviewIntent('leave');
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [hasAddedComment, reviewSubmitted]);

  // ── Guest name gate (only if commenting is enabled and name not yet set) ──────
  if (canComment && !nameConfirmed) {
    return (
      <div className="h-screen flex items-center justify-center bg-muted/30 px-4">
        <div className="w-full sm:max-w-md rounded-2xl border border-border/60 bg-background shadow-xl overflow-hidden">
          <div className="px-8 pt-9 pb-7 text-center">
            <div className="mx-auto w-14 h-14 rounded-full bg-primary/[0.04] ring-1 ring-primary/10 flex items-center justify-center text-primary">
              <CheckCircle2 className="h-7 w-7" strokeWidth={2} />
            </div>
            <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
              Exposeprofi <span className="text-accent mx-0.5">·</span> Revision
            </p>
            <h2 className="mt-2 text-lg font-semibold text-primary">Enter your name</h2>
            <p className="mt-1.5 text-sm text-muted-foreground leading-relaxed">
              Shown with your comments on{' '}
              <span className="font-semibold text-accent">{projectName}</span>.
            </p>
            <input
              type="text"
              className="mt-6 w-full border border-border rounded-full px-4 py-2.5 text-sm text-center outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
              placeholder="Your name"
              value={nameInput}
              onChange={e => setNameInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && confirmName()}
              autoFocus
            />
            <div className="mt-7 flex justify-center">
              <button
                onClick={confirmName}
                disabled={!nameInput.trim()}
                className="px-6 py-2.5 text-sm font-semibold rounded-full bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground active:scale-[0.98] transition-all duration-200 ease-out disabled:opacity-40 disabled:hover:bg-primary/10 disabled:hover:text-primary disabled:active:scale-100"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`h-screen bg-background text-foreground flex flex-col ${isFullscreen ? 'fixed inset-0' : ''}`}>

      {/* ── Top nav — mirrors ProjectTopNav ───────────────────────────────── */}
      {!isFullscreen && (
        <header className="h-14 flex items-center justify-between px-4 border-b border-border/50 bg-background shrink-0 z-10">
          {/* Left */}
          <div className="flex items-center gap-3">
            <Link
              href="/projects"
              onClick={handleLeaveAttempt}
              className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 flex items-center justify-center overflow-hidden">
                <Image src="/logo.png" alt="Logo" width={32} height={32} className="object-contain h-full w-full" />
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-muted text-muted-foreground text-xs font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                — ExposéProfi
              </div>
            </div>
          </div>

          {/* Center — project name */}
          <div className="flex items-center gap-2">
            <TruncatedName name={projectName} className="text-sm font-medium text-foreground truncate max-w-xs" />
          </div>

          {/* Right — guest identity */}
          <div className="flex items-center gap-4 text-sm">
            {reportProjectId && (
              <DownloadFeedbackButton projectId={reportProjectId} token={token} withLabel />
            )}
            {nameConfirmed && canComment && (
              <>
                {reviewSubmitted ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-semibold ring-1 ring-emerald-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Review submitted
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleDoneClick}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent/10 text-accent text-sm font-semibold hover:bg-accent hover:text-accent-foreground active:scale-[0.98] transition-all duration-200 ease-out"
                  >
                    <CheckCheck className="h-4 w-4" />
                    Done reviewing
                  </button>
                )}
                <span className="w-px h-4 bg-border" />
                <div className="flex items-center gap-2 text-muted-foreground">
                  <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-xs font-semibold text-primary">
                    {guestName[0]?.toUpperCase()}
                  </div>
                  <span className="text-sm">{guestName}</span>
                  <button
                    onClick={() => { setNameConfirmed(false); localStorage.removeItem('share_guest_name'); }}
                    className="text-xs underline underline-offset-2 hover:text-foreground transition-colors"
                  >
                    Change
                  </button>
                </div>
              </>
            )}
          </div>
        </header>
      )}

      {/* ── Error banner ──────────────────────────────────────────────────── */}
      {saveError && (
        <div className="bg-red-50 border-b border-red-200 px-6 py-2 flex items-center justify-between text-sm text-red-700">
          <span>⚠ {saveError}</span>
          <button onClick={() => setSaveError(null)} className="ml-4 text-red-500 hover:text-red-700 font-medium">
            Dismiss
          </button>
        </div>
      )}

      {/* ── Body — identical layout to project page ───────────────────────── */}
      <div className="flex-1 flex overflow-hidden">

        {/* Comments sidebar — read-only for guests */}
        {!isFullscreen && (
          <CommentsSidebar
            allImages={threads.map(t => ({ id: t.id, name: t.name, pins: t.pins }))}
            currentImageId={currentThread?.id || ''}
            selectedPinId={selectedPin}
            onSelectPin={(pinId) => {
              setSelectedPin(pinId);
              const ownerThread = threads.find(t => t.pins.some(p => p.id === pinId));
              if (ownerThread) {
                const idx = threads.indexOf(ownerThread);
                setCurrentIndex(idx);
                const pin = ownerThread.pins.find(p => p.id === pinId);
                if (pin) {
                  setModalPosition({ x: pin.x, y: pin.y });
                  setIsNewPin(false);
                  setShowModal(true);
                }
              }
            }}
            onResolve={canComment ? handleResolve : () => {}}
            onTabChange={setCommentTab}
            readOnly
            canResolve={canComment}
            onEditComment={canComment ? handleEditComment : undefined}
            onRetractComment={canComment ? handleRetractComment : undefined}
            onDeleteAttachment={canComment ? handleGuestDeleteAttachment : undefined}
            allowReply={canComment}
            createReplyFn={canComment ? handleGuestCreateReply : undefined}
            uploadAttachmentsFn={canComment ? handleGuestUploadAttachments : undefined}
            restrictAttachmentsToOwn
            currentUser={guestName || 'Guest'}
            userRole="member"
            uploaderRole="customer"
          />
        )}

        {/* The reviewed surface: the live site for a website, else the image */}
        {website ? (
          <LiveViewer
            projectId={website.projectId}
            token={token}
            url={liveUrl || website.siteUrl}
            onUrlChange={handleFrameUrlChange}
            pins={visiblePins.map((p): LivePin => ({
              id: p.id,
              number: p.number,
              x: p.x,
              y: p.y,
              resolved: p.status === 'resolved',
              anchor: p.anchor,
            }))}
            selectedPinId={selectedPin}
            onSelectPin={(pinId, at) => {
              setSelectedPin(pinId);
              const pin = pins.find(p => p.id === pinId);
              if (pin) {
                // An anchored pin is drawn where its element is now.
                setModalPosition(at ?? { x: pin.x, y: pin.y });
                setIsNewPin(false);
                setShowModal(true);
              }
            }}
            onPlacePin={handleImageClick}
            hoveredPin={hoveredPin}
            onPinHover={setHoveredPin}
            drawnShapes={drawnShapes}
            pendingShapes={pendingShapes}
            onShapeComplete={canDraw && nameConfirmed ? handleShapeComplete : undefined}
            onEraseShape={canDraw && nameConfirmed
              ? (id) => setPendingShapes(prev => prev.filter(sh => sh.id !== id))
              : undefined}
            onUndoShape={canDraw ? handleUndoDrawing : () => setPendingShapes(prev => prev.slice(0, -1))}
            canUndo={canDraw ? canUndoDrawing : pendingShapes.length > 0}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => setIsFullscreen(!isFullscreen)}
            currentIndex={currentIndex}
            totalPages={threads.length}
            onNavigate={(dir) => {
              const next = dir === 'prev' ? currentIndex - 1 : currentIndex + 1;
              if (next < 0 || next >= threads.length) return;
              setCurrentIndex(next);
              const target = threads[next]?.sourceUrl;
              if (target) setLiveUrl(target);
            }}
            canComment={canComment && nameConfirmed}
            canDraw={canDraw && nameConfirmed}
            isTrackedPage={isTrackedPage}
          />
        ) : currentThread ? (
          <ImageViewer
            pins={visiblePins}
            selectedPin={selectedPin}
            drawnShapes={drawnShapes}
            pendingShapes={pendingShapes}
            onShapeComplete={canDraw && nameConfirmed ? handleShapeComplete : () => {}}
            onEraseShape={canDraw && nameConfirmed
              ? (id) => setPendingShapes(prev => prev.filter(sh => sh.id !== id))
              : undefined}
            onPinClick={(x, y, pinId) => {
              if (pinId) {
                setSelectedPin(pinId);
                const pin = pins.find(p => p.id === pinId);
                if (pin) {
                  setModalPosition({ x: pin.x, y: pin.y });
                  setIsNewPin(false);
                  setShowModal(true);
                }
              } else {
                handleImageClick(x, y);
              }
            }}
            hoveredPin={hoveredPin}
            onPinHover={setHoveredPin}
            currentImageUrl={currentThread.url}
            currentImageIndex={currentIndex}
            totalImages={threads.length}
            onNavigate={(dir) => {
              if (dir === 'prev' && currentIndex > 0) setCurrentIndex(currentIndex - 1);
              if (dir === 'next' && currentIndex < threads.length - 1) setCurrentIndex(currentIndex + 1);
            }}
            isFullscreen={isFullscreen}
            onToggleFullscreen={() => setIsFullscreen(!isFullscreen)}
            showDrawingTools={canDraw && nameConfirmed}
            currentImageName={currentThread.name}
            onUndoShape={canDraw ? handleUndoDrawing : () => setPendingShapes(prev => prev.slice(0, -1))}
            canUndo={canDraw ? canUndoDrawing : pendingShapes.length > 0}
          />
        ) : (
          <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
            No images in this project.
          </div>
        )}

        {/* Thumbnails sidebar — upload disabled for guests */}
        {!isFullscreen && (
          <ThumbnailsSidebar
            images={threads.map(t => ({
              id: t.id, name: t.name, url: t.url, pins: t.pins, sourceUrl: t.sourceUrl,
            }))}
            currentImageId={currentThread?.id || ''}
            onSelectImage={(id) => {
              const idx = threads.findIndex(t => t.id === id);
              if (idx === -1) return;
              setCurrentIndex(idx);
              const target = threads[idx]?.sourceUrl;
              if (target) setLiveUrl(target);
            }}
            projectId=""
            readOnly
            variant={website ? 'website' : 'image'}
            shareToken={token}
          />
        )}
      </div>

      {/* Review-complete confirmation */}
      <Dialog
        open={reviewIntent !== null}
        onOpenChange={(open) => { if (!open) closeReviewModal(); }}
      >
        <DialogContent className="sm:max-w-md rounded-2xl border-border/60 p-0 overflow-hidden">
          <div className="px-8 pt-9 pb-7 text-center">
            <DialogHeader className="items-center text-center">
              <div className="mx-auto w-14 h-14 rounded-full bg-primary/[0.04] ring-1 ring-primary/10 flex items-center justify-center text-primary">
                <CheckCircle2 className="h-7 w-7" strokeWidth={2} />
              </div>
              <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
                Exposeprofi <span className="text-accent mx-0.5">·</span> Revision
              </p>
              <DialogTitle className="mt-2 text-lg font-semibold text-primary text-center">
                {reviewIntent === 'leave' ? 'Are you done reviewing?' : 'Mark review as complete?'}
              </DialogTitle>
              <DialogDescription className="mt-1.5 text-center leading-relaxed">
                {ownCommentCount > 0 ? (
                  <>
                    You&apos;ve left {ownCommentCount}{' '}
                    {ownCommentCount === 1 ? 'comment' : 'comments'} on{' '}
                    <span className="font-semibold text-accent">{projectName}</span>.
                  </>
                ) : (
                  <>
                    Confirm you&apos;ve finished reviewing{' '}
                    <span className="font-semibold text-accent">{projectName}</span>.
                  </>
                )}
              </DialogDescription>
            </DialogHeader>
            <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
              Letting us know helps the team start working on your feedback right away.
            </p>
            <DialogFooter className="mt-7 flex-col sm:flex-row sm:justify-center gap-2">
              <button
                type="button"
                onClick={closeReviewModal}
                className="px-6 py-2.5 text-sm font-semibold rounded-full bg-accent/10 text-accent hover:bg-accent hover:text-accent-foreground active:scale-[0.98] transition-all duration-200 ease-out"
              >
                Cancel
              </button>
              {reviewIntent === 'leave' && (
                <button
                  type="button"
                  onClick={handleLeaveAnyway}
                  className="px-6 py-2.5 text-sm font-medium rounded-full text-muted-foreground hover:text-foreground hover:bg-muted active:scale-[0.98] transition-all"
                >
                  Leave without confirming
                </button>
              )}
              <button
                type="button"
                onClick={handleConfirmDone}
                className="px-6 py-2.5 text-sm font-semibold rounded-full bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground active:scale-[0.98] transition-all duration-200 ease-out"
              >
                Yes, I&apos;m done
              </button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Thank-you confirmation (shown after Yes, I'm done) */}
      <Dialog
        open={thanksOpen}
        onOpenChange={(open) => { if (!open) handleThanksClose(); }}
      >
        <DialogContent className="sm:max-w-md rounded-2xl border-border/60 p-0 overflow-hidden">
          <div className="px-8 pt-9 pb-7 text-center">
            <DialogHeader className="items-center text-center">
              <div className="mx-auto w-14 h-14 rounded-full bg-primary/[0.04] ring-1 ring-primary/10 flex items-center justify-center text-primary">
                <CheckCircle2 className="h-7 w-7" strokeWidth={2} />
              </div>
              <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
                Exposeprofi <span className="text-accent mx-0.5">·</span> Revision
              </p>
              <DialogTitle className="mt-2 text-lg font-semibold text-primary text-center">
                Thank you for your feedback
              </DialogTitle>
              <DialogDescription className="mt-1.5 text-center leading-relaxed">
                Your review of{' '}
                <span className="font-semibold text-accent">{projectName}</span>{' '}
                has been marked complete. The team will take it from here.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-7 sm:justify-center">
              <button
                type="button"
                onClick={handleThanksClose}
                className="px-6 py-2.5 text-sm font-semibold rounded-full bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground active:scale-[0.98] transition-all duration-200 ease-out"
              >
                {pendingNavigationRef.current ? 'Continue' : 'Close'}
              </button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      {/* Comment modal */}
      {showModal && (() => {
        const existingPin = isNewPin ? undefined : pins.find(p => p.id === selectedPin);
        // Guests may only manage attachments on comments they authored.
        const guestOwnsPin =
          !!existingPin &&
          (existingPin.author ?? '').trim().toLowerCase() === guestName.trim().toLowerCase();
        const canManageOwnAttachments = canComment && !isNewPin && guestOwnsPin;
        return (
          <CommentModal
            position={modalPosition}
            isNewPin={isNewPin}
            existingPin={existingPin as any}
            currentUser={guestName || 'Guest'}
            userRole="member"
            uploaderRole="customer"
            onClose={() => {
              setShowModal(false);
              setIsNewPin(false);
              setPendingPinPos(null);
              setPendingShapes([]);
            }}
            onSubmit={canComment ? handleAddComment : async () => {}}
            onResolve={canComment && !isNewPin ? handleResolve : undefined}
            onEditComment={canComment ? handleEditComment : undefined}
            onRetractComment={canComment ? handleRetractComment : undefined}
            createReplyFn={canComment ? handleGuestCreateReply : undefined}
            isFullscreen={isFullscreen}
            disableAttachments={!canComment}
            onAddAttachment={canManageOwnAttachments ? handleGuestAddAttachment : undefined}
            onDeleteAttachment={canManageOwnAttachments ? handleGuestDeleteAttachment : undefined}
            onUndoShape={isNewPin ? () => setPendingShapes(prev => prev.slice(0, -1)) : undefined}
            canUndoShape={pendingShapes.length > 0}
          />
        );
      })()}
    </div>
  );
}
