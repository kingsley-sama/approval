'use client';

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Check, Compass, DoorOpen, Info, Trash2 } from 'lucide-react';
import { getOptimizedImageUrl, IMAGE_SIZES } from '@/lib/image-url';

export interface LinkCandidateScene {
  id: string;
  name: string;
  url: string;
}

export type MarkerKind = 'navigate' | 'info';

/** What the dialog hands back; the caller decides create vs update. */
export interface MarkerDraft {
  kind: MarkerKind;
  targetSceneId: string | null;
  label: string;
  body: string;
  linkUrl: string;
}

interface TourLinkModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  /** Scenes the link can point to (every scene except the current one). */
  candidateScenes: LinkCandidateScene[];
  initialKind?: MarkerKind;
  initialTargetId?: string | null;
  initialLabel?: string;
  initialBody?: string;
  initialLinkUrl?: string;
  /** Set when this link already overrides the arrival direction. */
  arrivalView?: { pitch: number; yaw: number } | null;
  isSaving?: boolean;
  onSubmit: (draft: MarkerDraft) => void | Promise<void>;
  onDelete?: () => void;
  /** Start aiming the view a visitor sees on arriving through this link. */
  onAimArrival?: () => void;
  onClearArrival?: () => void;
  onClose: () => void;
}

export default function TourLinkModal({
  open,
  mode,
  candidateScenes,
  initialKind = 'navigate',
  initialTargetId,
  initialLabel,
  initialBody,
  initialLinkUrl,
  arrivalView,
  isSaving = false,
  onSubmit,
  onDelete,
  onAimArrival,
  onClearArrival,
  onClose,
}: TourLinkModalProps) {
  const [kind, setKind] = useState<MarkerKind>(initialKind);
  const [targetId, setTargetId] = useState<string | null>(initialTargetId ?? null);
  const [label, setLabel] = useState(initialLabel ?? '');
  const [body, setBody] = useState(initialBody ?? '');
  const [linkUrl, setLinkUrl] = useState(initialLinkUrl ?? '');

  // Re-seed local state each time the modal opens for a different hotspot/point.
  useEffect(() => {
    if (open) {
      setKind(initialKind);
      setTargetId(initialTargetId ?? null);
      setLabel(initialLabel ?? '');
      setBody(initialBody ?? '');
      setLinkUrl(initialLinkUrl ?? '');
    }
  }, [open, initialKind, initialTargetId, initialLabel, initialBody, initialLinkUrl]);

  const targetName = candidateScenes.find(s => s.id === targetId)?.name;
  const isNavigate = kind === 'navigate';

  // A link needs somewhere to go; a tag needs something to say.
  const linkLooksValid = !linkUrl.trim() || /^https?:\/\/\S+$/i.test(linkUrl.trim());
  const canSave = isNavigate ? Boolean(targetId) : Boolean(label.trim()) && linkLooksValid;

  const submit = () => {
    if (!canSave) return;
    onSubmit({
      kind,
      targetSceneId: isNavigate ? targetId : null,
      label: label.trim(),
      body: isNavigate ? '' : body.trim(),
      linkUrl: isNavigate ? '' : linkUrl.trim(),
    });
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !isSaving) onClose(); }}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>
            {mode === 'create'
              ? 'Add a marker'
              : isNavigate ? 'Edit navigation link' : 'Edit information tag'}
          </DialogTitle>
          <DialogDescription>
            {isNavigate
              ? 'Visitors who click this spot will walk to the selected scene.'
              : 'Visitors who click this spot will read what you write here.'}
          </DialogDescription>
        </DialogHeader>

        {/* Kind is fixed once a marker exists: switching would silently discard
            either the destination or the text that was written. */}
        {mode === 'create' && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setKind('navigate')}
              className={`flex items-center gap-2 rounded-lg border-2 px-3 py-2.5 text-left transition-colors ${
                isNavigate ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'
              }`}
            >
              <DoorOpen size={16} className="shrink-0 text-muted-foreground" />
              <span>
                <span className="block text-sm font-medium leading-tight">Go to a scene</span>
                <span className="block text-[11px] text-muted-foreground">A doorway or stairs</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setKind('info')}
              className={`flex items-center gap-2 rounded-lg border-2 px-3 py-2.5 text-left transition-colors ${
                !isNavigate ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'
              }`}
            >
              <Info size={16} className="shrink-0 text-muted-foreground" />
              <span>
                <span className="block text-sm font-medium leading-tight">Information tag</span>
                <span className="block text-[11px] text-muted-foreground">A note on something</span>
              </span>
            </button>
          </div>
        )}

        <div className="grid gap-4 py-2">
          {isNavigate ? (
            <>
              {candidateScenes.length === 0 ? (
                <p className="text-sm text-muted-foreground rounded-md bg-muted px-3 py-4 text-center">
                  This tour needs at least one other scene to link to. Upload more scenes first.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
                  {candidateScenes.map((scene) => {
                    const isSelected = scene.id === targetId;
                    return (
                      <button
                        key={scene.id}
                        type="button"
                        onClick={() => setTargetId(scene.id)}
                        className={`group relative rounded-lg overflow-hidden border-2 text-left transition-colors ${
                          isSelected ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-primary/50'
                        }`}
                      >
                        <div className="relative aspect-video bg-muted">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={getOptimizedImageUrl(scene.url, IMAGE_SIZES.SIDEBAR_THUMB)}
                            alt={scene.name}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                          {isSelected && (
                            <span className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                              <Check size={12} />
                            </span>
                          )}
                        </div>
                        <span className="block truncate px-1.5 py-1 text-[11px] font-medium text-foreground">
                          {scene.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="tour-link-label">Label (optional)</Label>
                <Input
                  id="tour-link-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={targetName ? `Defaults to “${targetName}”` : 'e.g. Living room'}
                  maxLength={200}
                  disabled={isSaving}
                />
              </div>

              {/* Arrival direction only makes sense once the link exists, since
                  aiming it means loading the target scene in the editor. */}
              {mode === 'edit' && onAimArrival && (
                <div className="rounded-lg border bg-muted/40 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        <Compass size={14} className="text-muted-foreground" />
                        Arrival view
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {arrivalView
                          ? `Facing ${Math.round(arrivalView.yaw)}°, ${Math.round(arrivalView.pitch)}° up`
                          : "Uses the target scene's own entry view"}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {arrivalView && onClearArrival && (
                        <Button variant="ghost" size="sm" onClick={onClearArrival} disabled={isSaving}>
                          Clear
                        </Button>
                      )}
                      <Button variant="outline" size="sm" onClick={onAimArrival} disabled={isSaving || !targetId}>
                        {arrivalView ? 'Change' : 'Set'}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="tour-tag-title">Title</Label>
                <Input
                  id="tour-tag-title"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Oak parquet, natural oiled"
                  maxLength={200}
                  disabled={isSaving}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tour-tag-body">Details (optional)</Label>
                <Textarea
                  id="tour-tag-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Anything the viewer should know about this spot."
                  maxLength={2000}
                  rows={4}
                  disabled={isSaving}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tour-tag-url">Link (optional)</Label>
                <Input
                  id="tour-tag-url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://…"
                  maxLength={2000}
                  disabled={isSaving}
                />
                {!linkLooksValid && (
                  <p className="text-[11px] text-destructive">
                    A link must start with http:// or https://
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          {mode === 'edit' && onDelete ? (
            <Button
              variant="ghost"
              className="text-destructive hover:text-destructive gap-1.5"
              onClick={onDelete}
              disabled={isSaving}
            >
              <Trash2 size={14} />
              {isNavigate ? 'Remove link' : 'Remove tag'}
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={isSaving}>Cancel</Button>
            <Button onClick={submit} disabled={isSaving || !canSave}>
              {isSaving
                ? 'Saving…'
                : mode === 'create'
                  ? isNavigate ? 'Add link' : 'Add tag'
                  : 'Save'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
