'use client';

import React, { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { Orbit, Trash2, X } from 'lucide-react';
import PanoramaCommentModal from '@/components/panorama/panorama-comment-modal';
import CommentBody from '@/components/annotation/comment-body';
import type {
  TourPlayerScene,
  TourPlayerComment,
  TourCommentPlacement,
} from './tour-player';

// Pannellum touches `window` at module scope — load it browser-side only.
const TourPlayer = dynamic(() => import('./tour-player'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center bg-gray-900">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white" />
    </div>
  ),
});

export interface TourShareComment {
  id: string;
  sceneId: string;
  pitch: number;
  yaw: number;
  hfov: number | null;
  content: string;
  author: string;
  status: 'active' | 'resolved';
}

interface TourShareViewerProps {
  tourName: string;
  scenes: TourPlayerScene[];
  startSceneId: string | null;
  /** Slim brand header above the player (share page: yes, iframe embed: no). */
  showHeader?: boolean;
  /** Share token, needed to post comments back. */
  token?: string;
  /** Whether the link's permission allows commenting. */
  canComment?: boolean;
  comments?: TourShareComment[];
  /** Floor plan for the minimap; omit and no minimap is offered. */
  floorPlanUrl?: string | null;
}

const GUEST_NAME_KEY = 'annot8_tour_guest_name';

function getGuestNameStorageKey() {
  if (typeof window === 'undefined') return GUEST_NAME_KEY;
  return `${GUEST_NAME_KEY}:${window.location.hostname}`;
}

export default function TourShareViewer({
  tourName,
  scenes,
  startSceneId,
  showHeader = true,
  token,
  canComment = false,
  comments = [],
  floorPlanUrl = null,
}: TourShareViewerProps) {
  useDocumentTitle(tourName);

  const [commentsState, setCommentsState] = useState<TourShareComment[]>(comments);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);
  const [commentMode, setCommentMode] = useState(false);
  const [pending, setPending] = useState<TourCommentPlacement | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestNameDraft, setGuestNameDraft] = useState('');
  const [isGuestNameModalOpen, setIsGuestNameModalOpen] = useState(false);
  const [retractArmed, setRetractArmed] = useState(false);
  const [isRetracting, setIsRetracting] = useState(false);
  const [retractError, setRetractError] = useState<string | null>(null);

  const commentingEnabled = canComment && !!token;

  /**
   * Numbered in walking order across the whole tour, exactly as the team's
   * review screen numbers them — so "point 7" means the same thing in the
   * client's browser and in the studio.
   */
  const numbered = useMemo(() => {
    let counter = 0;
    const out: (TourShareComment & { number: number })[] = [];
    for (const scene of scenes) {
      for (const c of commentsState) {
        if (c.sceneId === scene.id) out.push({ ...c, number: ++counter });
      }
    }
    return out;
  }, [scenes, commentsState]);

  const playerComments = useMemo<TourPlayerComment[]>(
    () => numbered
      .filter(c => c.status !== 'resolved')
      .map(c => ({
        id: c.id,
        sceneId: c.sceneId,
        number: c.number,
        pitch: c.pitch,
        yaw: c.yaw,
        hfov: c.hfov,
        status: 'active' as const,
        content: c.content,
      })),
    [numbered],
  );

  const selected = numbered.find(c => c.id === selectedId) ?? null;

  // A guest may take back a comment they wrote: the row survives with status
  // 'deleted' (lib/comment-retraction.ts), it just leaves the tour.
  const canRetract =
    commentingEnabled &&
    !!selected &&
    !!guestName &&
    selected.author.trim().toLowerCase() === guestName.trim().toLowerCase();

  /** Ask for a display name once (stored per-host) before a guest can comment. */
  const persistGuestName = (name: string) => {
    const normalized = name.trim() || 'Guest';
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(getGuestNameStorageKey(), normalized);
    }
    setGuestName(normalized);
    return normalized;
  };

  const ensureGuestName = (): string | null => {
    if (guestName) return guestName;
    const stored = typeof window !== 'undefined'
      ? window.localStorage.getItem(getGuestNameStorageKey())
      : null;
    if (stored) { setGuestName(stored); return stored; }

    setGuestNameDraft('');
    setIsGuestNameModalOpen(true);
    return null;
  };

  const handleToggleCommentMode = () => {
    if (!commentMode) {
      const name = ensureGuestName();
      if (!name) return; // the name modal turns comment mode on once answered
      setSelectedId(null);
    }
    setCommentMode(v => !v);
    setPending(null);
  };

  const handleGuestNameSubmit = () => {
    persistGuestName(guestNameDraft);
    setIsGuestNameModalOpen(false);
    setCommentMode(true);
    setSelectedId(null);
  };

  const handleSelectComment = (id: string) => {
    setSelectedId(id || null);
    if (id) setFocusNonce(n => n + 1);
    setRetractArmed(false);
    setRetractError(null);
  };

  const handleSubmit = async (text: string) => {
    const placement = pending;
    if (!placement || !token) return;
    const name = ensureGuestName();
    if (!name) return;
    // Comment mode stays on so several points can be marked in a row.
    setPending(null);

    try {
      const res = await fetch('/api/share/tour/comment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          sceneId: placement.sceneId,
          userName: name,
          content: text,
          pitch: placement.pitch,
          yaw: placement.yaw,
          hfov: placement.hfov || undefined,
        }),
      });
      const json = await res.json();
      if (!json?.success || !json.comment) return;
      const c = json.comment;
      setCommentsState(prev => [...prev, {
        id: c.id,
        sceneId: placement.sceneId,
        pitch: c.pitch,
        yaw: c.yaw,
        hfov: c.hfov ?? null,
        content: c.content,
        author: c.user_name,
        status: 'active',
      }]);
    } catch {
      /* swallow — the guest can simply try again */
    }
  };

  const handleRetract = async () => {
    if (!selected || !token) return;
    if (!retractArmed) { setRetractArmed(true); return; }
    setIsRetracting(true);
    setRetractError(null);
    const res = await fetch('/api/share/tour/comment', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, commentId: selected.id, userName: guestName }),
    })
      .then(r => r.json())
      .catch(() => ({ success: false, error: 'Could not reach the server' }));
    setIsRetracting(false);
    if (!res?.success) {
      setRetractError(res?.error || 'Could not remove that comment.');
      setRetractArmed(false);
      return;
    }
    setCommentsState(prev => prev.filter(c => c.id !== selected.id));
    setSelectedId(null);
    setRetractArmed(false);
  };

  return (
    <div className="h-screen flex flex-col bg-gray-950">
      {showHeader && (
        <header className="h-12 shrink-0 flex items-center justify-between px-4 border-b border-white/10 bg-gray-950">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 flex items-center justify-center overflow-hidden shrink-0">
              <Image src="/logo.png" alt="Company logo" width={28} height={28} className="object-contain h-full w-full" />
            </div>
            <span className="text-sm font-medium text-white truncate">{tourName}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {numbered.length > 0 && (
              <span className="text-[11px] text-white/60">
                {numbered.length} {numbered.length === 1 ? 'comment' : 'comments'}
              </span>
            )}
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-white/70 text-[11px] font-medium">
              <Orbit size={11} />
              Virtual tour
            </span>
          </div>
        </header>
      )}

      <div className="flex-1 relative flex">
        <TourPlayer
          tourName={tourName}
          scenes={scenes}
          startSceneId={startSceneId}
          showTitle={!showHeader}
          comments={playerComments}
          selectedCommentId={selectedId}
          commentFocusNonce={focusNonce}
          commentMode={commentMode}
          onToggleCommentMode={commentingEnabled ? handleToggleCommentMode : undefined}
          onPlaceComment={setPending}
          onSelectComment={handleSelectComment}
          canComment={commentingEnabled}
          floorPlanUrl={floorPlanUrl}
        />

        {/* The selected pin's text, floating clear of the scene strip. */}
        {selected && (
          <div className="absolute left-3 bottom-28 z-30 w-72 rounded-xl border border-white/10 bg-black/75 p-3 text-white shadow-2xl backdrop-blur-sm">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-orange-500 text-[10px] font-bold">
                {selected.number}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-white/80">{selected.author}</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed">
                  <CommentBody content={selected.content} />
                </p>
              </div>
              <button
                onClick={() => { setSelectedId(null); setRetractArmed(false); setRetractError(null); }}
                aria-label="Close comment"
                className="shrink-0 rounded-full p-1 text-white/60 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X size={13} />
              </button>
            </div>

            {retractError && <p className="mt-2 text-[11px] text-red-300">{retractError}</p>}

            {canRetract && (
              <div className="mt-2 flex items-center justify-end gap-1.5">
                {retractArmed && (
                  <button
                    onClick={() => setRetractArmed(false)}
                    className="rounded px-2 py-0.5 text-[11px] text-white/60 transition-colors hover:bg-white/10"
                  >
                    Keep
                  </button>
                )}
                <button
                  onClick={handleRetract}
                  disabled={isRetracting}
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    retractArmed
                      ? 'bg-red-500/90 text-white hover:bg-red-500'
                      : 'bg-white/10 text-white/80 hover:bg-white/20'
                  }`}
                >
                  <Trash2 size={11} />
                  {isRetracting ? 'Removing…' : retractArmed ? 'Really remove' : 'Remove'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Composer for a new pin. */}
      {pending && (
        <PanoramaCommentModal
          position={pending.screen}
          isNew
          currentUser={guestName || 'Guest'}
          userRole="guest"
          projectId=""
          onClose={() => setPending(null)}
          onSubmit={handleSubmit}
        />
      )}

      {/* Asked once, then remembered, so comments are attributable. */}
      {isGuestNameModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl">
            <h3 className="text-base font-semibold text-gray-900">What’s your name?</h3>
            <p className="mt-1 text-sm text-gray-500">
              Shown with your comments so the team knows who asked for what.
            </p>
            <input
              autoFocus
              value={guestNameDraft}
              onChange={e => setGuestNameDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleGuestNameSubmit(); }}
              placeholder="Your name"
              className="mt-3 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/40"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setIsGuestNameModalOpen(false)}
                className="rounded-md px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                onClick={handleGuestNameSubmit}
                className="rounded-md bg-orange-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-600"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
